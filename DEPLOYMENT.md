# Production deployment procedure

This is the single authoritative procedure for deploying to production. Read it before any deployment work. Other instruction files link here and do not duplicate the commands.

Production is read-only unless the user explicitly authorizes a precisely described action. Merging into `main` is not a deployment.

## Choose the release targets

Use one `main` branch. Compare the proposed SHA with the **last deployed SHA for each target**, including deferred changes from earlier PRs. Record each target as authorized, deferred or unaffected. A branch name alone cannot establish release scope.

| Change | Server / desktop (§§1–2) | Mobile (§3) | Public website (§3a) |
| --- | --- | --- | --- |
| Dashboard-only React change | Deploy | Skip | Skip |
| Mobile or shared React change affecting mobile | Build on EC2 through the server procedure | Publish when approved | Skip |
| Static Astro pages and assets only | Skip | Skip | Publish only to the approved destination |
| Symfony, dependencies, configuration or migrations | Deploy after review | Only for affected client changes | Only for affected site changes |
| Documentation only | Skip | Skip | Skip |

Combine rows for mixed releases. Check compatibility with every client that will remain live. If an API change would break an older client, stop and arrange a compatible rollout before deploying. Website-only publication can skip EC2 when its backend requirements are already satisfied or the preview uses simulation.

## Completion rule

**Merged** means integrated into main. **Deployed** means installed on the relevant production target. **Activated** means enabled for intended use. **Operationally verified** means the intended production behavior has been observed. Record each stage independently for each affected capability.

`deploy.sh` completes only the server step. It publishes neither the mobile app nor the Astro website. Each authorized target needs its own verification and rollback point. When the owner defers mobile or website publishing, record the outstanding changes and keep the previous version live. A pending mobile rollout requires S3 publication, completed invalidation and device checks before it can be marked complete.

## Verified environment

These values were verified during the 2026-11-02 release (`9a39e7a`). Re-check the target before every future production action; do not assume they are unchanged.

| Item | Value |
| --- | --- |
| Production checkout | `/home/ubuntu/owners2_main` |
| Mobile domain | `app.myhausin.com` |
| Mobile S3 bucket | `app-myhausin-com-147997122630` (region `us-east-1`, versioning enabled) |
| CloudFront distribution | `ERCAJOUGBHL37` (origins include the S3 frontend and the `dashboard.owners2.com` backend) |
| EC2 role | `owners2-ec2-s3-role`: can upload to S3, but is denied `cloudfront:CreateInvalidation` |

### Dashboard domains (verified 2026-11-28)

`dashboard.myhausin.com` and `dashboard.owners2.com` both serve the existing production application. The new hostname has a separate Nginx site and certificate. This infrastructure change did not deploy application code or migrate external callers. See [the domain activation record](docs/operations/dashboard-domain-migration.md) for verification, outstanding dependencies, and the authorized-change rollback procedure. Re-check live configuration before future changes.

## 1. Pre-deployment checks (production server)

Review [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations) against the target diff. Identify dependencies, conflicts, new activation requirements, current settings to preserve and rollback options. Keep deferred capabilities in their approved state.

1. Run `git status --short --branch`. If the checkout is dirty, stop; inventory and review the changes before pulling or deploying.
2. Record the current production commit with `git rev-parse --short HEAD`. This is the rollback point.
3. Confirm a current database backup, the exact target commit on `main`, and whether the release contains migrations (review the migration SQL).
4. Create a patch and a direct archive of any modified or untracked files before using a stash. Never discard, reset, overwrite, or reapply a production stash without reviewing it.
5. If a manual backup used `umask 077`, run it in a subshell or restore `umask 022` before deploying; otherwise new files can become unreadable by PHP-FPM or Nginx.
6. Review the entire server diff, including website-related Symfony changes. Compare the production migration ledger with the target migration files. The current checkout alone cannot report migrations introduced by the target. Verify a fresh backup before schema changes and obtain explicit authorization for the exact SHA and pending migrations.
7. Immediately before deployment verify `git ls-remote --exit-code origin refs/heads/main` matches the approved full SHA. The script pulls the current branch tip. Stop and reassess if it moved.

### First server release containing website support (PR #214)

Even with website publishing deferred, the server receives the public POST route and both migrations. Check the production database name, existing tables and migration ledger before proceeding. For unapplied versions expect the corresponding tables to be absent. Stop on partial or conflicting state.

| Migration in execution order | Expected additions |
| --- | --- |
| `Version20261227000100` | `communications_checkpoint` with initial row ID 1 and revision 0, plus `communications_inbox` |
| `Version20261227000200` | `website_inquiry`, `website_mail` linked to inquiries, and `website_throttle` |

Both migrations preserve existing business tables and have irreversible down paths. Review and test them on an isolated snapshot before production. After deployment verify both ledger entries, all five tables, the checkpoint and the mail foreign key. Confirm Symfony registers POST `/api/public/website/inquiries`. Route registration alone does not authorize a submission.

**Preserve the approved production configuration.** New environments default to closed intake and disabled delivery. Production now serves the [connected preview](docs/website-inquiries.md#connected-preview) with public intake, worker-only Graph delivery and disabled Inbox import. Verify effective settings and timer health without displaying secrets. Stop on unexpected differences. Routine server releases must leave these settings intact. Do not submit forms, run delivery, schedule another worker, publish a site or change DNS without separate approval.

### Airbnb ratings backfill before the first ratings-only release

Month Summary, Bookings → Reviews and Consolidated Results read only `reviews_airbnb_rating`. The deployment script does not backfill it. Before deploying these readers, arrange an explicitly authorized migration and backfill using the reviewed target revision in a separate, non-serving release directory with the approved production configuration. Keep the existing release serving traffic. If the command or migrations are unavailable, stage the importer and command first. Do not switch reporting until coverage is verified.

1. Confirm the target server and database, backup, rollback point, migration SQL and authorization for the production writes. Verify the ratings table and apply the reviewed migrations for nullable stay dates (`Version20261218000200`) and guest names (`Version20261218000300`) in order. Check migration status.
2. From the staged release, preview all published notifications, including archived ones. Check the printed database name against the independently verified target. Record counts. Stop on any invalid payload, conflict or nonzero exit. Investigate discrepancies without overwriting existing reviews.

   ```bash
   php bin/console app:reviews:backfill-published --env=prod --no-debug
   ```

3. If rows are missing, set `VERIFIED_DB_NAME` to the authorized database name and run the following commands. The apply step inserts missing IDs only. It rolls back the batch on invalid or conflicting records. Repeat the preview even if no inserts were needed.

   ```bash
   php bin/console app:reviews:backfill-published --env=prod --no-debug --apply-to="${VERIFIED_DB_NAME:?Confirm the target database first}"
   php bin/console app:reviews:backfill-published --env=prod --no-debug
   ```

4. Require a successful preview with zero `missing`, `invalid` and `conflicts` before switching readers. Existing ratings from direct imports can make the table larger than the notification count. Repeat the preview after the new notification writer is live and old requests finish. Reconcile late arrivals with the same approved procedure before sign-off.
5. Compare a sample month's count and average on Reviews with Month Summary by publication month and Consolidated Results by checkout month (publication date if checkout is absent). On failure, stop the rollout or follow section 5 if already live. Preserve backfilled rows and nullable columns when reverting code. Do not tighten nullability while missing values exist.

## 2. Server deployment

```bash
umask 022
bash deploy.sh
git rev-parse --short HEAD    # must equal the target commit
git status --short --branch   # must be clean
```

Use `bash deploy.sh`, not `./deploy.sh` (the file is not executable on the server; do not `chmod +x` it). The script pulls `main`, installs dependencies, runs migrations, builds the frontend, publishes it into Symfony's `public/` directory, and restarts Nginx. It stops at the first failure; if it fails partway, do not re-run it blindly.

## 3. Mobile frontend publishing (only when approved)

The mobile app is served from S3 behind CloudFront, not from the server's `public/` directory. Run these from the production checkout after step 2, with the new `frontend/build/` in place. Each production-writing step requires explicit authorization.

If publishing was deferred, verify the build SHA, version and asset references again. A later server deployment may have replaced `frontend/build/`. Review all accumulated mobile changes and obtain approval for that exact build before uploading.

1. Preview the supporting-file upload and review it:

   ```bash
   aws s3 sync frontend/build/ s3://app-myhausin-com-147997122630/ --exclude "index.html" --dryrun
   ```

2. Upload the supporting files:

   ```bash
   aws s3 sync frontend/build/ s3://app-myhausin-com-147997122630/ --exclude "index.html"
   ```

3. Only after step 2 succeeds, publish the entry page:

   ```bash
   aws s3 cp frontend/build/index.html s3://app-myhausin-com-147997122630/index.html --content-type "text/html" --cache-control "no-cache"
   ```

   Do not add `--delete`; existing assets must be retained.

4. Invalidate CloudFront:

   ```bash
   aws cloudfront create-invalidation --distribution-id ERCAJOUGBHL37 --paths "/*" --query 'Invalidation.{Id:Id,Status:Status}' --output table
   ```

   The EC2 role is denied this action. In the last release it was run from AWS CloudShell using the console identity. Do not assume the EC2 role can invalidate, and do not change IAM permissions without separate authorization.

5. Check completion using the ID returned by step 4:

   ```bash
   aws cloudfront get-invalidation --distribution-id ERCAJOUGBHL37 --id <INVALIDATION_ID> --query 'Invalidation.Status' --output text
   ```

   Wait for `Completed`.

### Mobile build identification and update checks

The existing EC2 `npm run build` command runs `frontend/scripts/build.js` inside the Git checkout. It prints the full SHA and a version such as `2026.001`. Use a full Git checkout. Verify `git rev-parse --is-shallow-repository` returns `false` before deployment. A shallow checkout cannot reliably calculate the number and the build will stop.

The year is the commit year in Cancún. The number counts that year's first-parent commits through the built revision, padded to at least three digits. For production, build from `main` as usual. Documentation and server-only commits count too, so mobile releases may skip numbers. Feature branches can share an ordinal before merging. Record the label and full SHA for troubleshooting. Rebuilding a commit preserves its label. A separate millisecond build timestamp determines update order. Keep the build host clock accurate. No counter, additional upload, environment variable or manual version edit is needed.

Use the same build directory for the server and mobile publication. The **last** upload, `index.html`, contains the build time in milliseconds, version, commit and hashed asset references. Uploading the supporting files alone cannot trigger an update. Keep the existing no-cache metadata, invalidation and old assets. After invalidation compare the `hausin-version` and `hausin-commit` meta tags in the published index with the build output.

On the first rollout an already running older app has no update checker. A fresh document load after publication and invalidation installs the new behavior. A suspended old session may need to be fully closed and reopened once. On the following release verify both an authenticated cold launch and a background return on an existing Home Screen installation. Confirm the version changes once, the route and login survive, and an open draft remains intact until saved or discarded. Check the Admin home and Cleaner Mi agenda.

Automatic refresh accepts newer timestamps only. For a rollback, rebuilding the approved prior version with the versioning code gives it a fresh timestamp. Restoring older archived HTML or a revision without this code requires a fresh page load for already open sessions. Follow the existing rollback and authorization rules.

### Mobile V2 clean URLs

The mobile host serves the React entry document for `/`, `/calendar`,
`/cleanings`, `/units` and `/login`. React replaces existing `/m/v2` bookmarks
with the matching clean path, and `/m/login` with `/login`. Retired `/m/*`
bookmarks enter the role-based home. Desktop hosts keep their prefixed mobile
routes. The HausIn manifest keeps ID `/m/v2` and scope `/`; its mobile launch
URL is `/`. Dashboard-host installations retain their prefixed launch URL.

1. Before publishing, have the release owner capture the current distribution
   config, cache behaviors, associated edge functions/versions, origin settings
   and S3 index version. A previous release observed an HTTP redirect from
   `/` to `/m/v2`. Its source and the current deep-link handling are unverified.
   The review-only template in `infrastructure/` does not describe the live
   distribution. Trace the root response without following redirects.
2. If necessary, remove the root redirect at its verified source first. It
   would loop with a client that replaces `/m/v2` with `/`. On the S3 frontend
   behavior, serve `index.html` internally for GET/HEAD on the five exact
   routes above (also allow their trailing slashes). Preserve existing legacy
   mobile document routes, public share routes and other edge logic. If the
   existing behavior already serves these documents directly, reuse it. Exclude
   `/api`, `/api/*`, manifests, icons, static assets and missing assets from SPA
   rewriting. Avoid distribution-wide 403/404 substitutions.
3. Wait for the edge change to propagate and invalidate affected cached
   redirects/documents. Verify each clean and legacy entry returns the app
   document directly, a protected API returns its normal unauthenticated
   response, and a missing static asset returns an error. Then follow the
   server deployment and S3 steps above, publishing support files before
   `index.html`. Invalidate `/*` and wait for completion.
4. On a phone, test direct entry, login return, navigation, refresh, sharing
   and Back with Admin and Cleaner accounts. Check the old shortcut and a new
   installation. Launch the existing installation without removing it. Verify
   its final URL, session behavior and that it picks up the new bundle. Check
   desktop `/units` and `/m/v2/units` separately.
5. For rollback, restore the previous server build, S3 assets, manifest and
   index first. Invalidate and verify that the previous app is served. Only
   then restore any changed edge configuration or root redirect from step 1,
   invalidate affected paths again and recheck the prior mobile launch and API.

## 3a. Astro website publishing (separate authorization)

The production site [www.myhausin.com](https://www.myhausin.com/) maps to branch `preview` of `hausin-website-preview` (`d16mi1r492iouw`, us-east-1), verified 2026-12-31. Treat every upload there as public. Use an independently verified isolated destination for simulation or preview. Skip publication without website approval. DNS, access, mail, Inbox and live form tests require separate authorization.

### Production website via AWS CLI

Use [website_release.py](scripts/website_release.py) from the repository root. **Only an explicit owner request to publish the production website for the selected revision authorizes `publish`.** A merge, dashboard deployment, mobile approval, smoke confirmation, CLI login or successful preflight grants no publication permission. Never invoke publication from hooks, CI, timers or `deploy.sh`. There is no connected repository. Amplify reports the branch auto-build flag as true, so stop and review before connecting any repository.

Use AWS CLI v2 with the dedicated local profile `hausin-website`, account `147997122630`, region `us-east-1`. The helper uses `aws` on PATH or the installed CLI binary below. It does not use the photo profile, EC2 role or default AWS profile. A profile name does not restrict IAM privileges. Use an authorized website operator with STS identity access and Amplify GetApp, GetBranch, GetDomainAssociation, ListJobs and GetJob. Only publishing requires CreateDeployment and StartDeployment. No direct S3 grants, mobile permissions or AWS configuration changes are needed.

1. Run the read-only check. If the session has expired, use the [AWS CLI browser login](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html) and retry. Never log signed upload URLs or run AWS debug tracing.

   ```bash
   python3 scripts/website_release.py preflight
   # Only if authentication is needed
   AWS_BIN=$(command -v aws || printf '%s' "$HOME/.local/hausin-previews/aws-cli/aws")
   "$AWS_BIN" login --profile hausin-website --region us-east-1
   python3 scripts/website_release.py preflight
   ```

2. Fetch main, review the changes since the last website release, check server compatibility and record the prior job, rules and access settings. Select the previous production ZIP from the release record. Set `SHA` to the exact reviewed commit and `ROLLBACK` to that ZIP's absolute path. Keep both ZIPs outside Git. The commands below make no AWS writes.

   ```bash
   git fetch origin main
   ARCHIVES="$HOME/Library/CloudStorage/OneDrive-Owners2/4.CODEX/HausIn_Portal"
   ZIP="$ARCHIVES/HausIn-Amplify-Production-${SHA:?set reviewed SHA}.zip"
   python3 scripts/website_release.py verify "${ROLLBACK:?set previous ZIP}"
   python3 scripts/website_release.py prepare "$SHA" "$ZIP"
   ```

   The script requires a commit reachable from fetched `origin/main`. It extracts only committed `website/` files into a temporary directory, uses the website Node pin and lockfile, and runs `PUBLIC_FORM_DEMO=false HAUSIN_INDEX_SITE=true npm run build`. It checks the sitemap, robots, indexing, custom error page and inquiry endpoint and packages the contents of `dist/` without overwriting an existing file. Review the output and record the full SHA and ZIP SHA-256. Stop on any failed check. Set `DIGEST` to the reviewed **new** ZIP checksum.

3. **Only after explicit production website approval**, run this command in a terminal. The release operator may enter the printed confirmation phrase on the owner's behalf only for the approved SHA. Never pipe or prefill confirmation.

   ```bash
   python3 scripts/website_release.py publish "$SHA" "$ZIP" --digest "${DIGEST:?set SHA-256}" --rollback "$ROLLBACK"
   ```

   Before creating a job, the helper checks the checksum and reproducible rebuild, verifies the production mapping, inquiry rewrite, final 404 and successful job, compares the rollback files with live responses and rechecks the job after confirmation. It calls Amplify CreateDeployment once, uploads the ZIP by signed HTTPS PUT, starts that job and polls GetJob. Record the job ID immediately. It changes no routing, DNS, access or mobile settings.

4. Confirm success, record the artifact, checksum, job ID and rollback point, and perform §4 checks. The helper compares every file byte for byte and verifies missing Spanish and English URLs return HTTP 404 with `404.html`. It submits no forms. To repeat verification after CDN propagation, use `python3 scripts/website_release.py verify "$ZIP"` alone.

5. On an ambiguous upload, start, timeout or verification failure, **do not republish automatically**. Inspect the recorded job in Amplify or run the following read-only check with the same CLI binary. If no job ID was returned, inspect the branch job list. Confirm the live version before deciding on recovery. A failed latest job blocks normal CLI publication. For an explicitly approved rollback, use Amplify's manual upload of the retained verified ZIP under §5, preserving the exact inquiry rewrite and compatible 404 fallback. Never infer rollback authority from publication approval.

   ```bash
   AWS_BIN=$(command -v aws || printf '%s' "$HOME/.local/hausin-previews/aws-cli/aws")
   "$AWS_BIN" --profile hausin-website --region us-east-1 amplify get-job --app-id d16mi1r492iouw --branch-name preview --job-id "${JOB_ID:?set job ID}" --query job.summary.status --output text
   ```

### Isolated previews

Use an independently verified destination and access controls. From a clean checkout in `website/`, use the Node pin, `npm ci` and `PUBLIC_FORM_DEMO=true HAUSIN_INDEX_SITE=false npm run build` for simulation. For separately approved connected tests use `PUBLIC_FORM_DEMO=false HAUSIN_INDEX_SITE=false npm run build` and the [inquiry checklist](docs/website-inquiries.md#connected-preview). Real submissions trigger email. Keep preview artifacts separate from the production CLI, Symfony public directory and mobile bucket.

## 4. Verification

Check which parts are enabled and which remain deferred. Separate configuration and controlled test results from evidence of real operation. Record uncertainty explicitly and verify that unrelated integrations retained their prior state.

- **Server:** verify exact SHA, clean checkout, production Doctrine status including zero unexpected pending or unavailable versions, active Nginx, desktop login and affected workflows. Check compatibility with existing mobile and website clients when shared APIs change.
- **Mobile:** verify the approved published build and completed invalidation. Smoke-test login, navigation, refresh and affected API workflows at `https://app.myhausin.com` in Safari and the installed Home Screen app.
- **Website:** check direct navigation and refresh at `/`, `/en/`, `/aviso-de-privacidad/` and `/en/privacy/`, images, language links, forms and mobile layout. Verify preview pages contain `noindex` and simulation makes no submission. For connected tests use the approved checklist. Verify robots, sitemap and canonical URLs for the selected mode. Check both city pages in each language and verify missing URLs return the custom page with status 404.

Historical observation from a previous mobile release — Safari showed the new version while the existing Home Screen app kept the old one; deleting and reinstalling the shortcut resolved it. The cause was unconfirmed. Do not describe service-worker caching as confirmed, and do not make reinstalling the shortcut the normal update procedure.

## 5. Rollback

With explicit rollback authorization, restore only affected targets and check compatibility before reverting shared code.

- **Server:** restore the recorded pre-release revision and compatible dependencies, refresh Symfony caches, rebuild and publish the matching React assets, restart Nginx and repeat server checks. Do not use a script that pulls the latest main to restore an older revision. Review database recovery separately. For #214 stop affected workers under authorization and preserve the tables, messages, jobs and checkpoint. Never automatically reverse the migrations or restore a dump over newer business data.
- **Mobile:** if published, restore the prior approved mobile release using S3 versioning or a reviewed rebuild as described in §3. Invalidate CloudFront and repeat device verification.
- **Website:** restore the previous artifact and only the changed routing and access settings. For a return to simulation, preserve the pre-existing API rewrite. Restoring static files alone leaves production intake and delivery active. Follow the [separate pause procedure](docs/website-inquiries.md#rollback). When reverting to a build without `404.html`, restore its prior fallback before uploading. Leave DNS unchanged for artifact rollbacks. Preserve queued messages and review delivery state before resuming workers.

## 6. After the release

Record the verified SHA, rollback point, checks and any deferred work for each target in `PROJECT_STATUS.md`. Include migration and backup evidence, mobile build and invalidation ID, website artifact, destination and activation state where applicable. Keep secrets and personal data out of release records. Update `FEATURE_INVENTORY.md` for kept, retired or redesigned features. Follow the post-release procedures in `AGENTS.md` for documentation, local main synchronization and qualifying local database refreshes.

Update [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations) after deployment and meaningful standalone progress. Keep one row per outstanding deployed capability, identifying active and inactive parts, evidence, next action and review date. Preserve unrelated entries. Exclude future work, ordinary bugs and retired functionality. Use the following statuses.

- 🔵 Awaiting decision — scope or business intent is undecided.
- 🟡 Awaiting verification — evidence or a test is missing.
- 🟠 Ready to activate — prerequisites verified, awaiting explicit approval.
- 🔴 Blocked — document the specific obstacle and how to resolve it.
- 🟣 Activated (monitoring) — enabled, awaiting confirmation of real operation.

On successful operational verification record the date, scope, deployed revision and sanitized evidence in release history and remove the row. Retain the heading and write “No pending production activations.” when empty. At the end of every successful deployment or standalone activation review, the release chat reports each outstanding feature, status and next action, or explicitly reports none.

## Standalone activation

For a later activation without a code change, use the deployed revision and the relevant feature runbook. No redeployment is required.

1. Verify the deployed capability, current configuration, dependencies and live state. Identify the precise scope, success criteria, side effects, prior settings and rollback plan. Stop on unexpected drift.
2. Obtain approval for any configuration changes and controlled tests within their stated scope. Keep automatic behavior disabled during preparation. Record evidence and any gaps.
3. Require separate explicit owner authorization to enable the specified scope. Apply only approved changes and record the actual cutover time and boundary. Never infer permission from a test, register status or deployment.
4. Verify real production outcomes, duplicate protection and failure handling as applicable. While awaiting real activity keep the row under monitoring. On failure report impact, seek authorization for any pause or rollback outside existing approval, preserve evidence and verify recovery before retrying.
5. Update and report the register per §6 even if activation is deferred. Follow the documentation and synchronization rules in AGENTS.md. A read-only review stays read-only when the owner restricts writes.
