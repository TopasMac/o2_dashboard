#!/usr/bin/env python3
"""Manual HausIn production website releases. Only publish can create an AWS job."""
import argparse
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROFILE = "hausin-website"
APP = "d16mi1r492iouw"
BRANCH = "preview"
SITE = "https://www.myhausin.com"
API = "/api/public/website/inquiries"
CLI = shutil.which("aws") or str(Path.home() / ".local/hausin-previews/aws-cli/aws")


class ReleaseError(Exception):
    """Only operator-safe messages may be printed."""


def require(ok, message):
    if not ok:
        raise ReleaseError(message)


def aws(service, operation, *args):
    # Don't inherit another project's credentials, custom endpoints or debug settings.
    env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "TMPDIR") if k in os.environ}
    env.update(AWS_MAX_ATTEMPTS="1", AWS_EC2_METADATA_DISABLED="true",
               AWS_IGNORE_CONFIGURED_ENDPOINT_URLS="true", AWS_CLI_AUTO_PROMPT="off")
    cmd = [CLI, "--no-cli-pager", "--output", "json", "--region", "us-east-1",
           "--profile", PROFILE, service, operation, *args]
    result = subprocess.run(cmd, env=env, capture_output=True, timeout=90)
    # AWS output can contain signed URLs. Never relay raw responses or errors.
    require(result.returncode == 0, f"{operation} failed. Check website login, permissions and job status.")
    return json.loads(result.stdout)


def amplify(operation, *args):
    return aws("amplify", operation, "--app-id", APP, *args)


def branch(operation, *args):
    return amplify(operation, "--branch-name", BRANCH, *args)


def preflight():
    identity = aws("sts", "get-caller-identity")
    require(identity["Account"] == "147997122630" and "preview" not in identity["Arn"].lower(),
            "Wrong AWS account or preview credentials.")
    app = amplify("get-app")["app"]
    require(app["appId"] == APP and app["name"] == "hausin-website-preview"
            and not app.get("repository") and app["productionBranch"]["branchName"] == BRANCH,
            "Manual production app changed.")
    rules = app["customRules"]
    require([r for r in rules if r["source"] == API] == [
        dict(source=API, target="https://dashboard.myhausin.com" + API, status="200")]
        and rules[-1] == dict(source="/<*>", target="/404.html", status="404-200")
        and not any("*" in r["source"] for r in rules[:-1]), "Review Amplify rewrites.")
    info = branch("get-branch")["branch"]
    domain = amplify("get-domain-association", "--domain-name", "myhausin.com")["domainAssociation"]
    require(info["stage"] == "PRODUCTION" and info["branchName"] == BRANCH
            and domain["domainName"] == "myhausin.com" and domain["domainStatus"] == "AVAILABLE"
            and any(d["verified"] and d["subDomainSetting"] == dict(prefix="www", branchName=BRANCH)
                    for d in domain["subDomains"]), "Production branch or domain mismatch.")
    job = branch("list-jobs", "--max-results", "1", "--no-paginate")["jobSummaries"][0]
    print(f"{SITE} -> {APP}/{BRANCH}, latest job {job['jobId']} {job['status']}")
    require(job["status"] == "SUCCEED", "Inspect the outstanding or failed job before publishing.")
    return job["jobId"]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def revision(ref):
    require(re.fullmatch("[0-9a-f]{7,40}", ref), "Specify the reviewed Git SHA.")
    sha = git("rev-parse", "--verify", ref + "^{commit}").decode().strip()
    git("merge-base", "--is-ancestor", sha, "origin/main")
    return sha


def build(sha):
    with tempfile.TemporaryDirectory(prefix="hausin-web-") as temp:
        archive = git("archive", "--format=zip", sha, "website")
        with zipfile.ZipFile(io.BytesIO(archive)) as source:
            source.extractall(temp)
        folder = Path(temp) / "website"
        require(not list(folder.glob(".env*")), "Unexpected website environment file.")
        pin = (folder / ".nvmrc").read_text().strip().lstrip("v")
        require(re.fullmatch(r"\d+\.\d+\.\d+", pin), "Invalid Node pin.")
        node_bin = Path(os.environ.get("NVM_DIR", Path.home() / ".nvm")) / "versions/node" / ("v" + pin) / "bin"
        # Keep AWS login configuration and the working checkout out of the build.
        env = dict(HOME=temp, PATH=str(node_bin) + os.pathsep + os.environ["PATH"],
                   ASTRO_TELEMETRY_DISABLED="1", PUBLIC_FORM_DEMO="false", HAUSIN_INDEX_SITE="true",
                   npm_config_cache=str(Path.home() / ".npm"))
        require(subprocess.check_output(["node", "-v"], env=env, cwd=folder).decode().strip() == "v" + pin,
                "Install the website Node pin.")
        for args in (["ci", "--no-audit", "--no-fund"], ["run", "build"]):
            subprocess.run(["npm", *args], cwd=folder, env=env, check=True)
        dist = folder / "dist"
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as package:
            for path in sorted(dist.rglob("*")):
                require(not path.is_symlink(), "Unexpected symlink in build.")
                if path.is_file():
                    entry = zipfile.ZipInfo(path.relative_to(dist).as_posix())
                    package.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        return out.getvalue()


def inspect(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        require(len(names) == len(set(names)) and all(
            re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_./-]*\.(html|css|js|txt|xml|svg|png|jpg|webp|woff2|ico)", n)
            and "/." not in n and ".." not in n for n in names), "Unexpected archive contents.")
        files = {n: z.read(n) for n in names}
    pages = {n for n in files if n.endswith("index.html")}
    require({"index.html", "en/index.html"} <= pages and b"noindex" in files["404.html"]
            and all(b"noindex" not in files[n] for n in pages), "Check indexing.")
    expected = {SITE + "/" + n[:-10] for n in pages}
    actual = {e.text for e in ET.fromstring(files["sitemap.xml"]).iterfind(".//{*}loc")}
    require(expected == actual and (SITE + "/sitemap.xml").encode() in files["robots.txt"],
            "Sitemap or robots mismatch.")
    require(any(API.encode() in content for content in files.values()), "Missing inquiry endpoint.")
    print(len(files), "files, SHA-256", hashlib.sha256(data).hexdigest())
    return files


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(req, status, expected=None):
    try:
        opener = urllib.request.build_opener(NoRedirect())
        try:
            response = opener.open(req, timeout=45)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return response.code == status and (expected is None or response.read() == expected)
    except (OSError, ValueError):
        return False


def verify(files):
    checks = [("/" + (n[:-10] if n.endswith("index.html") else n), 200, data)
              for n, data in files.items()]
    checks += [(prefix + "hausin-release-check-missing/", 404, files["404.html"])
               for prefix in ("/", "/en/")]
    with ThreadPoolExecutor(5) as pool:
        results = pool.map(lambda c: request(SITE + c[0], c[1], c[2]), checks)
        failed = [c[0] for c, ok in zip(checks, results) if not ok]
    require(not failed, "Live mismatches: " + ", ".join(failed))
    print("Live files and both 404 checks match.")


def wait(job):
    for _ in range(60):
        summary = branch("get-job", "--job-id", job)["job"]["summary"]
        require(summary["jobId"] == job, "Unexpected deployment job.")
        status = summary["status"]
        if status == "SUCCEED":
            return
        require(status in ("CREATED", "PENDING", "PROVISIONING", "RUNNING"), "Job status " + status)
        time.sleep(10)
    raise ReleaseError("Job still pending. Check status before any further action.")


def deploy(data):
    result = branch("create-deployment")
    job = result["jobId"]
    print("Amplify job", job, flush=True)
    url = result["zipUploadUrl"]
    parts = urllib.parse.urlsplit(url)
    require(parts.scheme == "https" and (parts.hostname or "").endswith(".amazonaws.com")
            and not parts.username and parts.port in (443, None), "Unexpected upload destination.")
    put = urllib.request.Request(url, data=data, method="PUT", headers={"Content-Type": "application/zip"})
    require(request(put, 200), "ZIP upload failed or ambiguous. Inspect the job.")
    started = branch("start-deployment", "--job-id", job)
    require(started["jobSummary"]["jobId"] == job, "Unexpected started job.")
    wait(job)


def publish(args):
    sha = revision(args.sha)
    data = args.zip.read_bytes()
    require(hashlib.sha256(data).hexdigest() == args.digest, "Incorrect release checksum.")
    files = inspect(data)
    require(data == build(sha), "Archive differs from clean rebuild. Prepare again and review.")
    previous = args.rollback.read_bytes()
    require(previous != data, "Identical rollback and release.")
    before = preflight()
    baseline = inspect(previous)
    require(baseline != files, "Already live.")
    verify(baseline)
    phrase = "publish www.myhausin.com " + sha
    print("Only after explicit owner approval, type:", phrase)
    require(sys.stdin.isatty() and input() == phrase, "Publication not confirmed.")
    require(preflight() == before, "Production changed during review.")
    deploy(data)
    verify(files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("preflight")
    for name in ("prepare", "publish", "verify"):
        cmd = commands.add_parser(name)
        if name != "verify":
            cmd.add_argument("sha")
        cmd.add_argument("zip", type=Path)
        if name == "publish":
            cmd.add_argument("--digest", required=True)
            cmd.add_argument("--rollback", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "preflight":
        preflight()
    elif args.action == "verify":
        verify(inspect(args.zip.read_bytes()))
    elif args.action == "prepare":
        sha = revision(args.sha)
        print("Preparing", sha, flush=True)
        data = build(sha)
        inspect(data)
        with args.zip.open("xb") as output:
            output.write(data)
    else:
        publish(args)


if __name__ == "__main__":
    try:
        main()
    except (ReleaseError, ValueError, KeyError, IndexError, OSError, EOFError, subprocess.SubprocessError,
            zipfile.BadZipFile, ET.ParseError) as exc:
        print(str(exc) if isinstance(exc, ReleaseError) else type(exc).__name__, file=sys.stderr)
        sys.exit("Stopped. If publication was attempted, inspect Amplify before retrying.")
