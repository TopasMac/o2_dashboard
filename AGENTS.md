# Codex working rules

These rules apply to every Codex task in this repository. Read `PROJECT_STATUS.md`, `LOCAL_DEVELOPMENT.md`, and the relevant section of `FEATURE_INVENTORY.md` before making material changes.

## Project objective

Improve and simplify the existing Owners2 platform incrementally. Preserve working operational behavior, historical data, and external integrations while removing obsolete features only after their usage has been verified.

Do not propose a ground-up rewrite as the default approach. Prefer small, testable changes in the current application.

## Workspace roles

- This Git repository is the source of truth for application code and versioned project documentation.
- `/Users/topas/Library/CloudStorage/OneDrive-Owners2/4.CODEX/HausIn_Portal` is secondary storage for plans, reports, screenshots, exports, and other supporting material that should not live in Git.
- Never place source code required to build or deploy the application only in OneDrive.

## Safety boundaries

- Treat production as read-only unless the user explicitly authorizes a precisely described production action.
- Never deploy, push, merge, change production cron jobs, run production migrations, send real email, or mutate production data without explicit authorization for that action.
- Never point local `DATABASE_URL` at production. Use the local `owners2_dev` database.
- Never commit secrets, `.env`, `.env.local`, JWT keys, database dumps, customer exports, or production credentials.
- Keep local mail routed to Mailpit.
- Preserve the development safeguards that disable UnitMedia S3 mutation listeners. Other S3-writing paths must be assessed before they are exercised.
- Do not run `doctrine:schema:update --force`.
- Before any destructive database operation, require an explicit target, a current backup, a reviewed migration, and a rollback plan.
- Local refresh exception: the documented `scripts/refresh_local_database.py` procedure may replace disposable Docker `owners2_dev` from an explicitly selected trusted SQL backup after typed confirmation, without backing up existing testing data or requiring a migration. Recovery is reimporting the selected backup. This exception does not authorize production operations or other destructive database changes.
- Do not edit production cron schedules until the current commands, logs, external caller, and replay path have been verified.

## Property photos

Manage real property photos exclusively in production under the existing production approval rules. This policy applies to Start (including website work), Finish, Cleanup, local startup and every database refresh, including post-release refreshes.

- Keep the development S3 bridge disabled. Never copy credentials or activation markers. The only standing exception is the [dashboard preview workflow](LOCAL_DEVELOPMENT.md#dashboard-photo-previews) below. It allows the installed helper to reuse the dedicated operator login and renew temporary read-only thumbnail and preview sessions during dashboard development. No originals, bucket listing, writes, synchronization or other AWS identities.
- Never launch interactive authentication automatically. For an explicit “Renew photo previews” request use the documented recovery steps. Never print tokens, private session contents or signed URLs. Finish, tests, database import and Cleanup must not initiate preview access.
- Preserve the selected dump's photo metadata. Missing local images or a different media generation are expected and do not block routine startup or unrelated work. Never automatically reconcile generations, mirror files, rewrite metadata or enable storage to make photos appear.
- Preserve existing pilot files and markers. If a worktree already has development S3 enabled, follow [local photo safeguards](LOCAL_DEVELOPMENT.md#property-photo-safeguards) before starting it. Use synthetic photos in isolated local tests without AWS access.
- Any other exception requires separate, explicit owner authorization for the specific action. A feature request, shortcut, refresh or older pilot procedure alone grants no exception. The approved SQL backup workflow remains unchanged.

## Protected behavior

Treat these areas as high risk and add or extend tests before changing them:

- Airbnb email ingestion, parsing, deduplication, and booking creation
- Airbnb iCalendar synchronization and reconciliation
- Booking dates, night calculations, status transitions, holds, and month slices
- Housekeeping side effects and financial calculations
- Authentication, authorization, public report links, email, and S3 storage
- Database migrations and entity relationship mappings

Use synthetic or saved sanitized inputs for local integration tests. Local testing must not invoke Power Automate, Airbnb, real mailboxes, live calendars, or production callbacks unless the user explicitly requests and authorizes that test.

## Working method

1. Start from an up-to-date `main` branch and use a short-lived, purpose-specific branch.
2. Inspect the relevant frontend, backend, database, scheduled-job, and external-integration paths before editing.
3. Keep changes focused. Do not mix cleanup, schema repair, and feature behavior in one change.
4. Preserve unrelated user changes and call out unexpected repository state before proceeding.
5. Add proportionate automated tests, then run focused checks followed by broader checks when warranted.
6. Report what changed, what was verified, known limitations, and any manual checks still needed.
7. Do not commit, push, open or merge a pull request, or deploy unless the user explicitly asks for that step.

### Disposable Docker resources for tests

When a feature chat creates local Docker containers or volumes solely for a test or migration rehearsal, it must clean them up as soon as testing ends, including on failure. This standing authorization covers only resources that chat created for that run. Honor explicit requests to retain them.

1. Record the Docker context, exact container IDs and new volume names (including anonymous volumes) at creation. Use unique run labels where possible. Arrange cleanup in a `finally` block or exit trap before running tests.
2. Recheck the context, ownership and mounts. Stop and remove only the recorded disposable containers. Before deleting each recorded volume, confirm no remaining container, including stopped containers, references it. Preserve pre-existing resources, bind mounts, images, shared services such as MySQL and Mailpit, and `owners2_mysql_dev_data`. Never use broad pruning or infer ownership from names alone.
3. Verify removal and report any leftovers. If interrupted, revisit recorded leftovers during `Finish` or `Cleanup` under the same safeguards. If ownership or exclusive use is uncertain, leave the resource intact and report it.

## Document and communication design standards

Before creating or modifying PDFs, reports, emails or other owner or guest communications, read [HausIn document standards](docs/documents/README.md) and the applicable feature notes linked there. Apply the approved standards within the requested scope. Reuse opt-in components where compatible, check every supported language and verify rendered output with synthetic data. Record approved changes and implementation status. The deferred designs are references for explicitly scoped future work, not instructions to migrate other consumers.

## UI design standards

Before changing UI, read `docs/ui/IMPLEMENTATION_STATUS.md` and the relevant standards linked from `docs/ui/README.md`. Unit Transactions (`frontend/src/pages/Owners2UnitTransactions.jsx`) is the deployed reference for desktop table pages.

Reuse the approved `theme.hausin` tokens, `TableToolbar`, opt-in `PageScaffold`/`TableLite` behavior, and pagination components for comparable pages. Migrate pages incrementally in focused PRs from current `main`, preserving each page's operational behavior and verifying shared consumers. Existing pages adopt the new presentation when explicitly included in the task.

Table-page patterns are approved. General form layouts and other patterns still require design and approval before being treated as project standards. Record new decisions and converted pages in the UI documentation so future chats can continue the rollout.

## Starting local servers

For a website branch as defined under **Feature chat shortcuts**, use the website startup below for local starts and restarts unless the owner specifies a different target. Otherwise, when the user asks to start local, start the local server, or run the app, start both the React frontend and Symfony backend using the commands in `LOCAL_DEVELOPMENT.md`. A request specifying port 3000 still includes the backend unless the user explicitly requests only one component.

- Run both servers from this worktree, using the Node version pinned in `.nvmrc` and the existing local environment configuration.
- Serve the frontend at `http://localhost:3000` and the backend at `http://127.0.0.1:8001`. Set `HOST=localhost`, `PORT=3000` and `O2_API_TARGET=http://127.0.0.1:8001` for the frontend. Keep both servers on loopback.
- Check both ports and identify the owning processes and their working directories before starting. Reuse a healthy server belonging to this worktree. If another worktree or application owns a required port, report the conflict and ask how to proceed. Do not stop that process or silently choose another port.
- Check the required dependencies and local MySQL/Mailpit services using `LOCAL_DEVELOPMENT.md`. Preserve existing environment files, JWT keys, and database contents. Report any missing configuration needed to start safely without exposing secrets.
- Keep both servers running in persistent sessions. Verify that each responds and that the frontend can reach the backend through its API proxy before reporting success.
- For every linked dashboard feature start or restart, default to the installed `"$HOME/.local/bin/hausin-preview" serve` as the backend after the usual safety checks. Follow [dashboard photo previews](LOCAL_DEVELOPMENT.md#dashboard-photo-previews). Verify with `"$HOME/.local/bin/hausin-preview" check`. Report unavailable previews separately and keep the dashboard usable. Never run an unreviewed worktree script with AWS access. Do not silently reuse a plain backend as a preview backend.
- Preview mode is loopback only. Check for conflicting LAN listeners and skip the iPhone proxy. For explicit iPhone testing or an explicit opt-out, use the ordinary backend without previews. Never mix modes. For ordinary full dashboard starts or restarts, also start or reuse the iPhone proxy below unless the user opts out. If the user explicitly requests only the frontend or only the backend, start and verify that component alone.
- Report the desktop and backend URLs, preview status, the iPhone URL when applicable, which services were verified, and any blockers. If the proxy is unavailable, keep the local servers running and report the iPhone issue separately.

### iPhone development proxy

The iPhone proxy uses Mobile V2 at `http://topass-imac.local:3000/` in development. The existing `/m/v2` bookmark redirects there. Keep `localhost` available for desktop testing. Use the Mac's current Wi-Fi IPv4 address for the listener so the bookmark survives changes to the Mac's address. The approved iPhone source IP is `192.168.100.17` on the owner's trusted Wi-Fi. An IP filter cannot verify device identity. If the network or phone address changes, confirm the new details with the owner before changing access. Never widen access to the subnet or bind to all interfaces.

1. Verify `scutil --get LocalHostName` matches `Topass-iMac` case-insensitively. Identify the Wi-Fi interface with `networksetup -listallhardwareports` and get its address with `ipconfig getifaddr <interface>`. Check the Wi-Fi listener separately from loopback on port 3000. Reuse only a verified equivalent proxy from this worktree. Apply the port conflict rules above.
2. From `frontend/` with the pinned Node version, set `WIFI_IP` to the verified Wi-Fi IPv4 address and run the following in a persistent session. Stop this proxy when stopping local. Keep Symfony, MySQL and Mailpit private. Use local test credentials over this HTTP connection.

```sh
node <<'NODE'
const ip = process.env.WIFI_IP;
const phone = '192.168.100.17';
const host = 'topass-imac.local:3000';
if (!require('net').isIPv4(ip) || !ip.startsWith('192.168.100.') || ip === phone) {
  throw new Error('Check Wi-Fi and iPhone addresses before starting the proxy');
}
const allowed = req => req.socket.remoteAddress === phone &&
  req.headers.host?.toLowerCase() === host &&
  (!req.headers.origin || req.headers.origin.toLowerCase() === 'http://' + host);
const proxy = require('http-proxy').createProxyServer({
  target: 'http://127.0.0.1:3000', changeOrigin: true
});
proxy.on('error', (_err, _req, res) => res.destroy());
const server = require('http').createServer((req, res) => {
  if (!allowed(req)) return res.writeHead(403).end();
  proxy.web(req, res);
});
server.on('upgrade', (req, socket, head) => {
  if (!allowed(req) || req.url !== '/ws') return socket.destroy();
  req.headers.origin = 'http://127.0.0.1:3000';
  proxy.ws(req, socket, head);
});
server.listen(3000, ip, () => console.log('iPhone proxy listening on', ip));
NODE
```

3. Verify the listener address and confirm the Mac receives HTTP 403 from the Wi-Fi listener with `curl --noproxy '*' --resolve "topass-imac.local:3000:$WIFI_IP" -sS -o /dev/null -w '%{http_code}' http://topass-imac.local:3000/m/v2`. Verify the mobile route on loopback separately. Only report physical iPhone connectivity as verified after a successful device check.

## Refreshing the local database

Before any local replacement, also check website ports 4322 and 8002 and other writers across worktrees. Defer if either application is running or database use is uncertain.

For requests such as “Refresh the local database using [filename] in incoming, then restart local”, follow **Requests handled by future Codex chats** in `LOCAL_DEVELOPMENT.md`. That workflow defines the local-only authorization, environment checks, import, migration review, and server restart.

## Feature chat shortcuts

Recognize these direct owner requests case-insensitively, preserving branch spelling. Examples, quoted instructions and discussion do not trigger actions. Each shortcut explicitly authorizes only its listed actions for this invocation. Never chain shortcuts automatically. None authorizes a PR, merge, deployment, production action, shared database change or remote branch deletion.

Keep the shared database read-only during setup, including ordinary server starts and restarts. After setup, an explicit request to implement or test a feature grants the separate [local development permission](#routine-local-database-changes-during-feature-development) below, even when the owner supplied the task alongside Start. A branch name alone is not a feature request.

### Website feature scope

Use `feature/webXXX` for the public HausIn website, e.g. `feature/webHomepage` and `feature/webAvailability`. Recognize the `feature/web` prefix followed by an uppercase letter, digit or hyphen, plus the original exact `feature/webpage` branch. Preserve spelling. This avoids treating `feature/webhook` as website work. Other branches retain the dashboard/mobile startup. The name selects the default servers only. Review the actual diff for testing and release scope.

### Start feature/<name>

Read [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations) from the refreshed main revision. Flag dependencies or conflicts once the scope is known. Keep setup-only requests limited to setup. Never activate anything during Start.

Also accept `Start /feature/<name>`. Use the supplied name once under `feature/`. For bare `Start`, ask for the name. Keep requests like “start local” under Starting local servers.

1. Report the path, branch and worktree role using `pwd`, `git worktree list` and `git branch --show-current`. Run `git fetch origin --prune`. Stop on fetch failure, a nonempty `git status --short` or `git log origin/main..HEAD`, or detached HEAD outside a linked worktree. Never reset or repurpose main, an existing feature or another worktree.
2. Validate the full branch with `git check-ref-format --branch`. Stop if it already exists locally or remotely. From a clean detached linked worktree, run `git switch -c feature/<name> --no-track origin/main`. For a fresh app-created temporary branch in a linked worktree, fast-forward to `origin/main` and use the app rename tool, never raw `git branch -m`. If a separate worktree is needed, create and attach one from `origin/main` following the host instructions. Verify and report the branch, clean tree and exact HEAD equality with `origin/main` before setup.
3. Follow LOCAL_DEVELOPMENT.md for initial setup only. Fill missing ignored development configuration from a verified local checkout without showing secrets or overwriting existing files. Before Symfony commands verify effective dev settings, `127.0.0.1:3308/owners2_dev`, Mailpit and the S3 safeguards. Stop on unsafe or unknown settings. Install missing backend dependencies per the guide. For dashboard/mobile install missing frontend dependencies using the root Node pin and frontend lockfile. For website work use the separate setup below and skip React setup. Preserve JWT keys and generate a local pair only when both files are absent. Check Docker and reuse the shared MySQL and Mailpit services. Do not create replacement databases, refresh data, seed or migrate. Report schema issues separately.
4. For website branches follow **Website startup** below. Otherwise follow **Starting local servers** above, including port ownership, default read-only previews, applicable proxy rules and connectivity checks. Report URLs, verification and blockers. Wait for feature instructions unless already supplied.

### Website startup

1. Check for the committed website foundation in this checkout, including `website/.nvmrc`, package manifest, npm lockfile, Astro config and the dev and backend scripts. If missing or inconsistent with the commands below, stop and report the gap. Do not copy another feature's code, scaffold a replacement or fall back to dashboard services.
2. Check all listeners on 4322 and 8002. Verify process identity, command, working directory and loopback binding. Reuse only healthy matching development servers from this worktree. A static preview is not a dev server. On conflicts report and ask how to proceed. Never stop other work or substitute ports.
3. Apply the same Symfony, local database, Mailpit, JWT and S3 safeguards as Start step 3. From `website/` load nvm, run `nvm use` (install the pinned version if missing) and `npm ci` if dependencies are absent. Preserve lockfiles. In separate persistent sessions from that directory with the website Node pin run `npm run backend` (Symfony at `http://127.0.0.1:8002`) and `npm run dev` (Astro at `http://127.0.0.1:4322/`). Do not start React, port 8001 or the iPhone proxy.
4. Verify actual listeners, homepage HTTP success and Symfony response. Check the inquiry proxy using a read-only GET to `/api/public/website/inquiries` directly and through Astro. Compare the expected route response (e.g. 405 for POST-only) and rule out an HTML fallback. Never submit an inquiry or trigger mail during startup. Report both URLs, proxy result, schema gaps and any partial startup.

### Finish

Also accept `Finish feature`. This authorizes review, tests, commit and normal push of the current feature branch only.

Include any separate activation requirements, dependencies, verification and rollback in the PR description and release handoff. Keep undeployed work out of the register. Finish and Cleanup never change activation state.

1. Verify the intended repository and current `feature/` branch. Fetch and prune origin. Inspect status, staged, unstaged and untracked files, commits ahead of main and the complete feature diff against `origin/main`. Check for conflicts, unrelated edits, secrets and regressions. Preserve unrelated work. Stop before committing or pushing if scope is uncertain, checks fail, or blocking findings remain. Report any main drift without silently merging or rebasing.
2. Run appropriate focused tests and broader checks as warranted under Working method, including relevant builds. Choose checks from the complete diff regardless of branch name. For website changes use the website Node pin in `website/`, run available relevant tests and `npm run build`, and check affected routes and responsive layouts for UI changes. For dashboard/mobile changes run affected React tests and the frontend production build with the root Node pin. For Symfony or shared API changes test the backend and each affected consumer, including both builds when both are affected. For documentation-only changes validate the documentation. Exclude generated output, caches and private configuration. Report failures, retries, skipped checks and limitations. If unrelated changes are already staged, stop without changing the index. Stage only reviewed feature files, inspect the staged diff and run `git diff --cached --check`. Commit with a descriptive message if needed. Never create an empty commit.
3. Push only to the same branch on origin, setting upstream if needed. Never force-push. Verify the remote SHA matches HEAD and report status. Provide a copy-ready PR title and Markdown description for main covering changes, tests, risks, migrations and remaining manual checks. State separately whether server/dashboard deployment, mobile publishing and website publishing are needed. Flag unfinished shared backend changes that could ship with the next server deployment. Stop here. Do not open or modify a PR.

### Cleanup

Also accept `Cleanup feature`. Once you verify that the feature PR merged into `main`, clean up only the current linked worktree. Production deployment and smoke tests are not prerequisites. Preserve its directory for chat archival. Never run `git worktree remove` from the active chat, change the main checkout or branch, stop shared Docker services, commit or push.

1. Report `pwd`, `git worktree list` and `git branch --show-current`. Capture the current branch and HEAD SHA. Stop unless this is a linked worktree with an attached branch other than `main` and empty `git status --short`.
2. Run `git fetch origin --prune`. Verify a merged PR in this repository from the exact captured branch into `main`, with PR head equal to the captured SHA and merge commit reachable from `origin/main`. Stop if unverified or if the branch, HEAD or clean status changed. A matching branch name alone is insufficient.
3. Inspect 3000 (React and Wi-Fi proxy), 8001 (dashboard Symfony), 4322 (Astro dev or preview) and 8002 (website Symfony) regardless of branch. Verify each process command, PID and working directory under this worktree, including PHP workers. Recheck ownership before stopping only this worktree's verified local servers and proxy gracefully by PID. Never kill by port. Leave unrelated or uncertain processes running. Recheck all four ports and report remaining listeners.
4. For a supervised dashboard backend, first stop only the verified worktree supervisor gracefully (SIGTERM) during step 3 and verify PHP workers exited. Before detaching, confirm the worktree preview session is gone. For a leftover helper session in an eligible dashboard worktree, use `"$HOME/.local/bin/hausin-preview" stop` here only after the server is stopped. Stop on uncertainty. Never log out the shared operator or remove other files. Recheck the captured branch, HEAD and clean status. Stop if any changed. Run `git switch --detach origin/main`. Verify the captured local branch still points at the reviewed SHA and is not checked out elsewhere. Only then delete it with `git branch -D -- "<captured-branch>"` to handle squash merges.
5. Check the exact remote ref with `git ls-remote --exit-code origin "refs/heads/<captured-branch>"`. Exit 2 means absent. Report any lookup failure as unknown. If present, report it and leave it alone pending separate owner approval.
6. Confirm detached HEAD equals `origin/main`, `git status --short` is empty and the local branch is gone. Report SHA, cleanliness, local and remote branch status, all four ports and the retained directory.

## Database changes

- Add a focused Doctrine migration for every intended schema change.
- Review generated SQL; never assume merging code automatically creates a production table.
- Test migrations against a disposable local database or approved local snapshot.
- The historical migration chain is known to be unreliable from an empty database. Do not repair or rewrite historical migrations as part of unrelated work.
- Never use schema synchronization as a production deployment mechanism.
- Preserve historical tables and columns until application references, scheduled writers, reports, and actual data activity have been checked.

### Routine local database changes during feature development

During requested implementation and testing, proceed without asking again for routine changes needed by that feature in the shared Docker database. This includes adding a new Doctrine entity and applying its focused migration locally.

- Verify the effective connection and live database identity for the process doing the work. Require `owners2-mysql-dev` at `127.0.0.1:3308/owners2_dev`, local mail through Mailpit and the existing storage and external integration safeguards. Check for conflicting work across worktrees. Leave other servers and sessions alone.
- Allow backward-compatible additions such as new tables, nullable columns and ordinary indexes. Review the SQL, check the migration ledger and test the migration on a disposable database or approved snapshot first. Apply only the reviewed feature versions in dependency order. Never sweep in unrelated pending migrations or rerun a version already applied by another checkout.
- Allow scoped inserts of required reference data and creation, editing and cleanup of identifiable synthetic records created for this feature. Prefer transaction rollback for tests. Preserve existing business records, other features' test data and local accounts.
- If the target or ownership is uncertain, work conflicts, or the change requires destructive or incompatible schema changes, bulk data changes, backfills or edits to existing business data, use a disposable database or obtain separate approval before changing the shared database. Existing destructive-operation safeguards still apply. Refresh, reset, reseeding, production access and storage permissions remain outside this grant.
- Verify and report what changed, including migration versions, checks and any persistent local data. Flag compatibility issues for other worktrees. Finish and Cleanup never automatically apply or reverse shared migrations.

## Release process

The intended promotion path is:

```text
feature/fix branch -> pull request into main (squash merge) -> local verification
-> explicit manual production deployment
```

`main` is the only long-lived branch. Protect it on GitHub (require a pull request).

Merging into `main` is not itself a deployment. The current deployment script pulls `main`, installs dependencies, runs migrations, builds the frontend, and restarts Nginx. Review the change set, migration SQL, backup status, and rollback plan before invoking it.

**Read `DEPLOYMENT.md` before any deployment work.** It is the single authoritative procedure, including the separate mobile S3 publishing and CloudFront invalidation that `deploy.sh` does not perform. The `deploy.sh` completion message covers the server deployment only.

Review [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations) against the release diff and identify new activation requirements. Follow the activation procedure in DEPLOYMENT.md. Configuration, testing, activation and operational verification are separate steps. Require explicit owner approval for activation.

Before every production deployment:

1. Run `git status --short --branch` and record the current production commit.
2. If the checkout is dirty, stop. Inventory and review the changes before pulling or deploying.
3. Create a patch and a direct archive of all modified and untracked files before using a stash.
4. Reconcile any intended production-only behavior into a tested Git branch and merge it normally.
5. Confirm a current database backup, the exact target commit, and a rollback plan.
6. Obtain explicit deployment authorization, then run smoke checks and retain the safety stash until verification is complete.

If a manual backup uses `umask 077`, run it in a subshell or restore `umask 022` before deployment. Leaving the restrictive umask active can make newly checked-out application files unreadable by PHP-FPM or Nginx.

Never discard, reset, overwrite, or reapply a production stash without reviewing its relationship to the deployed revision.

### Standing authorization for post-release local database refresh

Once per successful Owners2 release, automatically follow these steps **only if** a production migration ran or a historical data adjustment was applied (including staged migrations and separate backfills for that release). Verify actual execution, including completion of any planned adjustments. A migration file, a dry run or an ordinary code-only release does not trigger a refresh. Wait for the owner's smoke-test confirmation and the same production checks required for release documentation below. Respect any owner opt-out.

1. The owner authorizes the release chat to run `bash /home/ubuntu/backup_db.sh` on the verified Owners2 EC2 host in a subshell with `umask 077`. This is an additional post-release backup. Keep the pre-deployment backup. Identify the exact new `s3://owners2-db-backups/owners2_dashboard_*.sql` object from this run's upload output. Verify freshness, nonzero size and successful completion. Never substitute the latest listing or overwrite an existing backup.
2. Download only that object privately to the OneDrive `Database_Refresh/incoming/` directory specified in LOCAL_DEVELOPMENT.md. Verify byte count and SHA-256 against the S3 object contents before using the file. Keep dumps, credentials and customer data out of Git, chat and logs.
3. Follow the local refresh safeguards in LOCAL_DEVELOPMENT.md. Use a checkout with the deployed application code and migrations (documentation-only differences are fine) and verified development settings. Preserve configuration, credentials, JWT keys and shared Docker services. Coordinate across worktrees and check ports 3000, 8001, 4322 and 8002, other writers and MySQL sessions immediately before replacement. If any local servers are running, another feature is using the database, or safe access is uncertain, **defer and notify the owner**. Never stop other work or silently retry later.
4. This standing instruction explicitly selects the verified file from step 2 and authorizes discarding disposable local testing data without another approval or local backup. Run `python3 scripts/refresh_local_database.py "<exact backup path>" --check` first. Only after validation and the idle checks pass, run the same command without `--check` and enter `replace owners2_dev` for `owners2-mysql-dev` at `127.0.0.1:3308/owners2_dev` only. Stop on any failed check. Never retry a failed destructive import automatically.
5. Verify the local target, Doctrine migration status against the release, and relevant schema or backfill results with read-only checks. Report discrepancies. Do not run local migrations, fixtures, repairs or server restarts automatically. Report the backup filename, verification and refresh outcome or reason for deferral or failure. Continue the release documentation workflow independently.

This authority covers only the specified production backup, download and local refresh. It grants no production database changes or deployment permissions.

### Standing authorization for release documentation

Once the owner confirms production smoke tests passed and the release chat verifies the deployed SHA, clean checkout, migration status, Nginx status, and any required mobile publishing, the release chat may complete the release record without another approval. From the linked release worktree, create `docs/record-release-<sha>`, commit and push the documentation recording the verified release, open a PR into `main`, verify its scope and required checks, squash-merge, and delete its remote branch. Fetch and verify the merge, detach at `origin/main`, and delete the local docs branch. Stop before merging for unrelated changes, conflicts, or failing required checks. This standing authorization covers only release records. Feature merges, deployments, mobile publishing, and changes to these rules require separate authorization.

Maintain the register with every verified deployment and after meaningful standalone progress, including configuration, tests, activation or suspension. Preserve unrelated entries. Record completion in release history and remove a row only after operational verification. Report outstanding items per DEPLOYMENT.md.

For verified standalone progress the release chat may follow the same documentation-only workflow above using `docs/record-activation-<topic>-<date>`. Verify the affected production scope and evidence in place of a new deployment and its smoke checks. Apply the same PR checks, squash merge, branch cleanup and safe local main synchronization. Respect any owner review hold. This covers factual records only. It grants no authority for production actions, workflow changes, feature merges or database refreshes.

### Standing authorization to synchronize local main after release documentation

The same synchronization rules cover completed standalone activation records under the preceding documentation procedure.

After verifying the release documentation merge and cleaning up its branches, the release chat must automatically synchronize the primary local checkout without another approval when safe. This applies only to the release documentation workflow, never to feature `Cleanup`.

1. Fetch `origin/main` and verify it contains the documentation merge. Identify the primary checkout from `git worktree list --porcelain`. Run the remaining checks and update in that checkout using `git -C "<primary>"`.
2. Require the current branch to be `main`, no Git operation in progress, empty `git status --porcelain --untracked-files=all`, and a successful `git merge-base --is-ancestor HEAD origin/main`. If already equal, report it as current.
3. If behind, run `git merge --ff-only --no-overwrite-ignore origin/main`. Verify the checkout is still on `main`, clean and at the same SHA as `origin/main`. Report the result and SHA separately from the release worktree and production revision.
4. If any check or update fails, stop synchronization and report the reason. Never switch the primary checkout's branch, stash, reset, rebase, force an update or discard files to make it work. Leave the verified release in place.

## Communication

- Lead with the outcome and explain technical decisions in plain language.
- Ask only when a missing decision materially affects behavior or safety; otherwise inspect and proceed within scope.
- Never describe an uncertain production fact as confirmed. Record assumptions and how they can be verified.
- Keep `PROJECT_STATUS.md` concise and update it when architecture, risks, priorities, or the release process materially changes.
- Update `FEATURE_INVENTORY.md` when a feature is confirmed as kept, retired, or materially redesigned.
