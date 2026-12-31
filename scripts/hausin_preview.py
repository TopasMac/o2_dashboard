#!/usr/bin/python3 -I
"""Mac dashboard backend and temporary read-only preview sessions."""
import configparser
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time

ROOT = Path.home() / ".local/hausin-previews"
COMMON = Path.home() / "VSCODE/owners2_dashboard_dev/owners2_dashboard/.git"
PROFILE = "hausin-preview"
USER = "arn:aws:iam::147997122630:user/hausin-photo-preview"
ROLE = "arn:aws:iam::147997122630:role/HausInPropertyMedia-preview"
SESSION = "arn:aws:sts::147997122630:assumed-role/HausInPropertyMedia-preview/hausin-preview"
PHP = ["php", "-d", "memory_limit=512M", "-d", "display_errors=0",
       "-S", "127.0.0.1:8001", "-t", "public", "public/router.php"]


class Guard(Exception):
    """Only fixed diagnostic strings, never CLI output."""


def require(ok, message):
    if not ok:
        raise Guard(message)


def private(path, directory=False):
    info = path.lstat()
    kind = stat.S_ISDIR(info.st_mode) if directory else (
        stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    require(kind and info.st_uid == os.getuid() and path.resolve() == path
            and stat.S_IMODE(info.st_mode) == (0o700 if directory else 0o600),
            "Unsafe preview path or permissions.")


def aws(*args, interactive=False):
    private(ROOT, True)
    private(ROOT / "config")
    private(ROOT / "login-cache", True)
    env = dict(HOME=str(ROOT), PATH="/usr/bin:/bin:/usr/sbin:/sbin",
               AWS_CONFIG_FILE=str(ROOT / "config"), AWS_SHARED_CREDENTIALS_FILE="/dev/null",
               AWS_LOGIN_CACHE_DIRECTORY=str(ROOT / "login-cache"), AWS_REGION="us-east-2",
               AWS_EC2_METADATA_DISABLED="true", AWS_IGNORE_CONFIGURED_ENDPOINT_URLS="true",
               AWS_PAGER="", AWS_CLI_AUTO_PROMPT="off", AWS_MAX_ATTEMPTS="1")
    result = subprocess.run(
        [str(ROOT / "aws-cli/aws"), "--profile", PROFILE, "--region", "us-east-2", *args],
        env=env, cwd=ROOT, capture_output=not interactive,
        stdin=None if interactive else subprocess.DEVNULL, timeout=None if interactive else 15)
    require(result.returncode == 0, "Dedicated AWS request failed.")
    if not interactive and result.stdout:
        return json.loads(result.stdout)


def identity():
    private(ROOT, True)
    private(ROOT / "config")
    config = configparser.RawConfigParser()
    config.read(ROOT / "config")
    profile = dict(config["profile " + PROFILE])
    require(profile == {"login_session": USER, "region": "us-east-2"},
            "Unexpected preview profile.")
    require(aws("sts", "get-caller-identity", "--output", "json")["Arn"] == USER,
            "Wrong preview identity.")


def login():
    private(ROOT, True)
    private(ROOT / "config")
    private(ROOT / "login-cache", True)
    print("Sign in only as hausin-photo-preview in account 147997122630 with MFA.", flush=True)
    pinned = f"[profile {PROFILE}]\nregion = us-east-2\nlogin_session = {USER}\n"
    def pin():
        with tempfile.NamedTemporaryFile(mode="w", dir=ROOT, delete=False) as tmp:
            tmp.write(pinned)
        os.replace(tmp.name, ROOT / "config")
    pin()
    try:
        aws("login", interactive=True)
        identity()
    except BaseException:
        try:
            aws("logout")
        finally:
            pin()
        raise
    print("Dedicated operator verified. Run renew in the active dashboard worktree.")


def issue():
    identity()
    response = aws("sts", "assume-role", "--role-arn", ROLE, "--role-session-name", PROFILE,
                   "--duration-seconds", "3600", "--output", "json")
    require(response["AssumedRoleUser"]["Arn"] == SESSION, "Unexpected preview role.")
    values = response["Credentials"]
    expires = datetime.datetime.fromisoformat(values["Expiration"].replace("Z", "+00:00"))
    require(expires.tzinfo and 300 < expires.timestamp() - time.time() <= 3610
            and all(values[key] for key in ("AccessKeyId", "SecretAccessKey", "SessionToken")),
            "Invalid preview session.")
    return response, expires.timestamp()


def git(*args):
    return subprocess.check_output(
        ["/usr/bin/git", "-c", "core.fsmonitor=false", *args], stderr=subprocess.DEVNULL,
        env={"HOME": str(Path.home()), "PATH": "/usr/bin:/bin"}, timeout=5).decode().strip()


def branch():
    require(Path(git("rev-parse", "--show-toplevel")).resolve() == Path.cwd()
            and Path(git("rev-parse", "--git-common-dir")).resolve() == COMMON.resolve()
            and Path(git("rev-parse", "--absolute-git-dir")).parent == COMMON / "worktrees",
            "Use a linked Owners2 worktree root.")
    name = git("branch", "--show-current")
    require(name.startswith("feature/") and name != "feature/webpage"
            and not re.match(r"feature/web[A-Z0-9-]", name), "Dashboard feature required.")
    return name


class Local:
    def __init__(self):
        self.name = branch()
        self.directory = Path.cwd() / "var/private/property-photos"
        self.file = self.directory / "preview-session.json"
        self.request = self.directory / ".preview-renew"
        self.lock = self.directory / ".preview-lock"

    def verify(self, create=False):
        require(branch() == self.name, "Dashboard branch changed.")
        var = self.directory.parent.parent
        if create:
            var.mkdir(mode=0o700, exist_ok=True)
        info = var.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid(), "Unsafe var directory.")
        # Symfony setup sometimes creates a world-writable var. Protect the private subtree.
        require(not os.path.lexists(self.directory / "development-s3.enabled"),
                "Development S3 marker present. Stop.")
        if create and info.st_mode & 0o022:
            var.chmod(stat.S_IMODE(info.st_mode) & ~0o022)
        require(not var.stat().st_mode & 0o022, "Writable var parent.")
        for folder in (self.directory.parent, self.directory):
            if create:
                folder.mkdir(mode=0o700, exist_ok=True)
            private(folder, True)
        for path in (self.file, self.request, self.lock):
            if os.path.lexists(path):
                private(path)
            git("check-ignore", "-q", str(path))

    def acquire(self):
        handle = os.fdopen(os.open(self.lock, os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW, 0o600), "w")
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            handle.close()
            return None
        return handle

    def clear(self):
        for path in (self.file, self.request):
            if os.path.lexists(path):
                private(path)
                path.unlink()

    def refresh(self):
        try:
            response, expires = issue()
        except (Guard, OSError, subprocess.SubprocessError, configparser.Error,
                ValueError, KeyError, TypeError, AttributeError):
            print("Previews unavailable or renewal delayed. Check login or network. "
                  "Retrying silently in five minutes.", flush=True)
            return time.time() + 300
        self.verify()
        with tempfile.NamedTemporaryFile(mode="w", dir=self.directory, delete=False) as tmp:
            try:
                json.dump(response, tmp)
                tmp.flush()
                os.fsync(tmp.fileno())
                private(Path(tmp.name))
                os.replace(tmp.name, self.file)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
        print("Preview session valid until", datetime.datetime.fromtimestamp(
            expires, datetime.timezone.utc).isoformat(), flush=True)
        return expires - 300

    def serve(self):
        handle = self.acquire()
        require(handle is not None, "Preview backend already supervised.")
        with handle:
            self.clear()
            env = {k: v for k, v in os.environ.items() if not k.startswith("AWS_")}
            env.update(APP_ENV="dev", HAUSIN_LOCAL_PHOTO_PREVIEWS="1",
                       PHP_CLI_SERVER_WORKERS="4", AWS_EC2_METADATA_DISABLED="true")
            process = subprocess.Popen(PHP, env=env, start_new_session=True)
            try:
                due = 0
                while process.poll() is None:
                    if time.time() >= due or self.request.exists():
                        self.verify()
                        self.request.unlink(missing_ok=True)
                        due = self.refresh()
                    try:
                        process.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        if git("branch", "--show-current") != self.name or os.path.lexists(
                                self.directory / "development-s3.enabled"):
                            raise Guard("Branch or storage mode changed.")
                return process.returncode
            finally:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                finally:
                    self.clear()
                process.wait(timeout=10)


def interrupt(*_):
    raise KeyboardInterrupt


def main(cmd):
    os.umask(0o077)
    if cmd == "login":
        login()
        return
    if cmd == "identity":
        identity()
        print("Dedicated cached identity verified.")
        return
    require(cmd in ("serve", "renew", "check", "stop"),
            "Usage: hausin-preview serve | check | renew | stop | login | identity")
    local = Local()
    if cmd == "stop" and not os.path.lexists(local.directory):
        return
    local.verify(create=cmd == "serve")
    if cmd == "serve":
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(sig, interrupt)
        return local.serve()
    handle = local.acquire()
    if handle is None:
        require(cmd != "stop", "Stop the verified worktree backend first.")
        if cmd == "renew":
            local.request.touch(mode=0o600)
            print("Renewal requested. Verify with check.")
        else:
            require(local.file.exists(), "Backend active. No preview session yet.")
            data = json.loads(local.file.read_text())
            exp = datetime.datetime.fromisoformat(data["Credentials"]["Expiration"].replace("Z", "+00:00"))
            require(data["AssumedRoleUser"]["Arn"] == SESSION and exp.timestamp() > time.time() + 90,
                    "Backend active. Preview session unavailable.")
            print("Supervisor active. Local role session expires", exp.isoformat())
        return
    with handle:
        require(cmd == "stop", "No active preview backend.")
        local.clear()
        print("Worktree session cleared. Operator login preserved.")


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) == 2 else ""))
    except KeyboardInterrupt:
        sys.exit(130)
    except Guard as exc:
        sys.exit(str(exc))
    except Exception as exc:
        sys.exit("Preview helper stopped safely. " + type(exc).__name__)
