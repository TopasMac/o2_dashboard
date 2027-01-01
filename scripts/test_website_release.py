"""Offline release guard and Amplify lifecycle tests. No AWS sessions or uploads."""
import hashlib
import unittest
from types import SimpleNamespace
from unittest.mock import patch, Mock, call

import website_release as release


class WebsiteReleaseTests(unittest.TestCase):
    def setUp(self):
        for name in ("aws", "request"):
            context = patch.object(release, name)
            setattr(self, name, context.start())
            self.addCleanup(context.stop)
        self.app = dict(appId=release.APP, name="hausin-website-preview",
                        productionBranch=dict(branchName="preview"), customRules=[
                            dict(source=release.API, target="https://dashboard.myhausin.com" + release.API,
                                 status="200"),
                            dict(source="/<*>", target="/404.html", status="404-200")])
        self.domain = dict(domainName="myhausin.com", domainStatus="AVAILABLE", subDomains=[
            dict(verified=True, subDomainSetting=dict(prefix="www", branchName="preview"))])
        self.job = dict(jobId="5", status="SUCCEED")
        self.results = {
            "get-caller-identity": dict(Account="147997122630", Arn="operator"),
            "get-app": dict(app=self.app),
            "get-branch": dict(branch=dict(stage="PRODUCTION", branchName="preview")),
            "get-domain-association": dict(domainAssociation=self.domain),
            "list-jobs": dict(jobSummaries=[self.job]),
            "create-deployment": dict(jobId="6", zipUploadUrl="https://example.s3.amazonaws.com/test"),
            "start-deployment": dict(jobSummary=dict(jobId="6")),
            "get-job": dict(job=dict(summary=dict(jobId="6", status="SUCCEED"))),
        }
        self.aws.side_effect = lambda service, op, *args: self.results[op]
        self.request.return_value = True

    def operations(self):
        return [c.args[1] for c in self.aws.call_args_list]

    def test_read_only(self):
        self.assertEqual(release.preflight(), "5")
        self.assertEqual(self.operations(), ["get-caller-identity", "get-app", "get-branch",
                                             "get-domain-association", "list-jobs"])

    def test_wrong_account_role_repository_mapping_rules_or_running_job(self):
        for obj, key, val in [(self.results["get-caller-identity"], "Account", "other"),
                              (self.results["get-caller-identity"], "Arn", "hausin-photo-preview"),
                              (self.app, "repository", "connected"),
                              (self.domain["subDomains"][0], "verified", False),
                              (self.domain["subDomains"][0]["subDomainSetting"], "branchName", "other"),
                              (self.app["customRules"][0], "status", "301"),
                              (self.app["customRules"][-1], "target", "/index.html"),
                              (self.job, "status", "RUNNING")]:
            with self.subTest(key=key), patch.dict(obj, {key: val}), self.assertRaises(release.ReleaseError):
                release.preflight()
        self.assertNotIn("create-deployment", self.operations())

    def test_publication_guards(self):
        args = SimpleNamespace(sha="a"*40, zip=Mock(), rollback=Mock(),
                               digest=hashlib.sha256(b"new").hexdigest())
        args.zip.read_bytes.return_value = b"new"
        args.rollback.read_bytes.return_value = b"old"
        with patch.object(release, "revision", return_value=args.sha), \
                patch.object(release, "build", return_value=b"new") as build, \
                patch.object(release, "inspect", side_effect=lambda b: {"index.html": b, "404.html": b}), \
                patch.object(release.sys.stdin, "isatty", return_value=True) as tty, \
                patch("builtins.input", return_value="yes") as confirm:
            with self.assertRaisesRegex(release.ReleaseError, "not confirmed"):
                release.publish(args)
            confirm.return_value = "publish www.myhausin.com " + args.sha
            tty.return_value = False
            with self.assertRaisesRegex(release.ReleaseError, "not confirmed"):
                release.publish(args)
            tty.return_value = True
            build.return_value = b"different"
            with self.assertRaisesRegex(release.ReleaseError, "rebuild"):
                release.publish(args)
            build.return_value = b"new"
            self.request.return_value = False
            with self.assertRaisesRegex(release.ReleaseError, "Live mismatches"):
                release.publish(args)
            self.request.return_value = True
            with patch.object(release, "preflight", side_effect=["5", "6"]), \
                    self.assertRaisesRegex(release.ReleaseError, "changed"):
                release.publish(args)
            self.assertNotIn("create-deployment", self.operations())
            release.publish(args)
            self.assertEqual(self.operations()[-3:], ["create-deployment", "start-deployment", "get-job"])
            self.assertEqual(self.operations().count("create-deployment"), 1)
            self.assertCountEqual(self.request.call_args_list[-4:], [
                call(release.SITE + "/404.html", 200, b"new"),
                call(release.SITE + "/", 200, b"new"),
                call(release.SITE + "/hausin-release-check-missing/", 404, b"new"),
                call(release.SITE + "/en/hausin-release-check-missing/", 404, b"new")])

    def test_upload_failure_stops_before_start(self):
        self.request.return_value = False
        with self.assertRaises(release.ReleaseError):
            release.deploy(b"zip")
        self.assertEqual(self.operations(), ["create-deployment"])
        self.assertEqual(self.request.call_args.args[0].method, "PUT")
        self.assertEqual(self.request.call_args.args[0].data, b"zip")

    def test_bad_destination(self):
        self.results["create-deployment"]["zipUploadUrl"] = "https://amazonaws.com.example.org/"
        with self.assertRaises(release.ReleaseError):
            release.deploy(b"zip")
        self.request.assert_not_called()

    def test_failed_job_never_restarts(self):
        self.results["get-job"]["job"]["summary"]["status"] = "FAILED"
        with self.assertRaises(release.ReleaseError):
            release.deploy(b"zip")
        self.assertEqual(self.operations(), ["create-deployment", "start-deployment", "get-job"])


if __name__ == "__main__":
    unittest.main()
