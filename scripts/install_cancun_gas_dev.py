"""Install one explicitly authorized, worktree-bound macOS development poller."""
import argparse
import os
import plistlib
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LABEL = "com.myhausin.dev.cancun-gas"
BRANCH = "feature/utilitiesemails"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--admin-id", type=int, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    php = shutil.which("php")
    branch = subprocess.check_output(["git", "branch", "--show-current"], cwd=ROOT, text=True).strip()
    if not php or args.admin_id < 1 or branch != BRANCH or not (ROOT / "var/private/cancun-gas.json").is_file():
        parser.error("Check the dev branch, PHP, local contract configuration and admin ID.")
    target = Path.home() / "Library/LaunchAgents" / (LABEL + ".plist")
    domain = f"gui/{os.getuid()}"
    if subprocess.run(["launchctl", "print", f"{domain}/{LABEL}"], capture_output=True).returncode == 0:
        parser.error("A Cancun Gas development job is already loaded.")
    # Stop before loading application code when the linked checkout switches branches.
    guard = ('[ "$(/usr/bin/git branch --show-current)" = "$1" ] || exit 0; '
             'shift; exec "$@"')
    job = {
        "Label": LABEL, "WorkingDirectory": str(ROOT),
        "StartInterval": 21600, "RunAtLoad": False,
        "ProgramArguments": ["/bin/sh", "-c", guard, LABEL, BRANCH, php, "bin/console",
                             "app:dev:cancun-gas", "--utilities", "--no-debug", "--apply", "--no-interaction"],
        "EnvironmentVariables": {
            "APP_ENV": "dev", "APP_DEBUG": "0", "DASHBOARD_NOTIFICATION_ADMIN_USER_ID": str(args.admin_id),
            "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", "HOME": str(Path.home()),
        },
    }
    with target.open("xb") as stream:
        plistlib.dump(job, stream)
    subprocess.run(["plutil", "-lint", str(target)], check=True)
    subprocess.run(["launchctl", "bootstrap", domain, str(target)], check=True)


if __name__ == "__main__":
    main()
