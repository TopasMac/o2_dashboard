"""Offline operator tests. No local credentials, PHP, AWS or shared DB."""
import contextlib
import datetime
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import hausin_preview as h


class PreviewTest(unittest.TestCase):
    def setUp(self):
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        root = Path(self.stack.enter_context(tempfile.TemporaryDirectory())).resolve()
        self.stack.callback(os.chdir, Path.cwd())
        os.chdir(root)
        self.stack.callback(os.umask, os.umask(0o077))
        self.output = self.stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        self.name = "feature/test"
        self.stack.enter_context(patch.object(h, "COMMON", root / "primary/.git"))
        def git(*args):
            return {"--show-toplevel": str(root), "--git-common-dir": str(h.COMMON),
                    "--absolute-git-dir": str(h.COMMON / "worktrees/test"),
                    "--show-current": self.name}.get(args[-1], "")
        self.stack.enter_context(patch.object(h, "git", side_effect=git))
        self.aws = self.stack.enter_context(patch.object(h, "aws"))
        self.identity = self.stack.enter_context(patch.object(h, "identity"))
        self.clock = self.stack.enter_context(patch.object(h.time, "time", return_value=10000))
        self.response = {"AssumedRoleUser": {"Arn": h.SESSION}, "Credentials": {
            "Expiration": datetime.datetime.fromtimestamp(13600, datetime.timezone.utc).isoformat(),
            "AccessKeyId": "synthetic", "SecretAccessKey": "private-value", "SessionToken": "tmp"}}
        self.aws.return_value = self.response
        self.local = h.Local()
        self.local.verify(create=True)

    def test_branch_changed_during_renewal(self):
        def changed():
            self.name = "feature/other"
        self.identity.side_effect = changed
        with self.assertRaises(h.Guard):
            self.local.refresh()
        self.assertFalse(self.local.file.exists())

    def test_main_and_repo_boundaries(self):
        with patch.object(h, "COMMON", Path("/unrelated")), patch.object(
                h, "git", return_value=str(Path.cwd())):
            with self.assertRaises(h.Guard):
                h.branch()
        with patch.object(h, "git", return_value=str(Path.cwd())), patch.object(
                h, "COMMON", Path.cwd()):
            with self.assertRaises(h.Guard):
                h.branch()
        self.aws.assert_not_called()

    def test_scope(self):
        for self.name in ("main", "", "feature/webpage", "feature/webTest", "feature/web1",
                          "feature/web-abc", "docs/release"):
            with self.assertRaises(h.Guard):
                h.Local()
        self.name = "feature/webhook"
        self.assertEqual(h.branch(), self.name)
        self.aws.assert_not_called()

    def test_bridge_and_links(self):
        marker = self.local.directory / "development-s3.enabled"
        marker.symlink_to("missing")
        with self.assertRaises(h.Guard):
            h.main("serve")
        marker.unlink()
        self.local.file.symlink_to("missing")
        with self.assertRaises(h.Guard):
            h.main("serve")
        self.aws.assert_not_called()

    def test_atomic_session_and_failure(self):
        self.assertEqual(self.local.refresh(), 13300)
        self.assertEqual(self.local.file.stat().st_mode & 0o777, 0o600)
        original = self.local.file.read_bytes()
        self.assertIn(h.ROLE, self.aws.call_args.args)
        self.assertIn("3600", self.aws.call_args.args)
        self.response["AssumedRoleUser"]["Arn"] = "other"
        self.assertEqual(self.local.refresh(), 10300)
        self.assertEqual(original, self.local.file.read_bytes())
        self.assertNotIn("private-value", self.output.getvalue())

    def test_expired_login(self):
        self.identity.side_effect = h.Guard("private-value")
        self.assertEqual(self.local.refresh(), 10300)
        self.assertFalse(self.local.file.exists())
        self.aws.assert_not_called()
        self.assertNotIn("private-value", self.output.getvalue())

    def test_worktree_stop(self):
        self.local.refresh()
        self.aws.reset_mock()
        with self.local.acquire():
            with self.assertRaises(h.Guard):
                h.main("stop")
            h.main("renew")
            self.assertTrue(self.local.request.exists())
            h.main("check")
        h.main("stop")
        self.assertFalse(self.local.request.exists())
        self.assertFalse(self.local.file.exists())
        self.aws.assert_not_called()

    @patch.object(h.os, "killpg")
    @patch.object(h.subprocess, "Popen")
    def test_sleep_renew_and_exit(self, popen, kill):
        child = popen.return_value
        child.poll.side_effect = [None, None, None, 0]
        def wait(timeout):
            if timeout == 5:
                self.clock.return_value += 2000
                self.response["Credentials"]["Expiration"] = datetime.datetime.fromtimestamp(
                    self.clock.return_value + 3600, datetime.timezone.utc).isoformat()
                raise subprocess.TimeoutExpired("synthetic", timeout)
        child.wait.side_effect = wait
        with patch.dict(os.environ, AWS_PROFILE="forbidden"):
            h.main("serve")
        env = popen.call_args.kwargs["env"]
        self.assertNotIn("AWS_PROFILE", env)
        self.assertEqual(env["HAUSIN_LOCAL_PHOTO_PREVIEWS"], "1")
        self.assertEqual(self.aws.call_count, 2)
        self.assertFalse(self.local.file.exists())
        kill.assert_called_once_with(child.pid, h.signal.SIGTERM)


if __name__ == "__main__":
    unittest.main()
