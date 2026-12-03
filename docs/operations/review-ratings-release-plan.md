# Review-rating import production release plan

Prepared 2026-11-29 (America/Cancun). The execution record below documents subsequently authorized steps.
Follow `DEPLOYMENT.md`; this plan adds the feature-specific checks.

## Verified execution — 2026-11-29 (America/Cancun)

All production commands were run by the owner, who supplied the following results.

- Application deployed at `b0c1fa8` (#119 and #120), clean tree, Nginx active. Both migrations applied, with 244 executed, 244 available, 0 new, and 0 unavailable. General application smoke tests passed. Rollback commit is `bb4b1c1`.
- Database backup listed before deployment — `s3://owners2-db-backups/owners2_dashboard_2026-11-29-02-30.sql`, 3,607,114 bytes. Restore integrity was not tested.
- API DNS resolved to `13.58.201.248`. A new `hausin_api` Nginx site was installed using the versioned bootstrap and HTTPS configurations. Nginx backup — `/root/hausin-api-nginx-7RIrR71b/nginx-before.tar.gz`, archive listing verified.
- Certificate issuance succeeded for `api.myhausin.com`, expiring 2027-02-28. Certbot reported automatic renewal configured. Renewal dry-run was not performed.
- API health returned 200, unauthenticated import 401, root and phpMyAdmin 404. Both dashboard roots returned 200. Nginx remained active, the API error log was empty, and protocol-options warnings remained.
- The dedicated production account was created through the provisioning command. Credentials are stored privately outside Git. No password or JWT is included in this record.
- Production login returned 200. Preview returned 200 with persisted false. Authenticated requests to bookings, units, and service-jobs returned 401.
- The owner ran an actual review through Power Automate. Preview matched unit 51 without warnings. Creation returned status created, persisted true, and internal ID 1. The identical retry returned duplicate, persisted false, and ID 1. Guest details and the review payload are omitted here.
- The owner confirmed there is one review-import flow, it targets production, and it is On with dryRun false. Production endpoints do not require the local-only gateway key. No duplicate flow requires disabling.
- Mobile publishing was not required. Other existing integrations remain outside this cutover.

The following sections retain the original plan and preflight observations for context. The execution record above supersedes their pre-deployment status statements.

## Read-only preflight observations

- Clean production `main` at `bb4b1c1cd853c6519ff4ea01e153460595629f1e`.
  Production's cached tracking ref is one commit ahead; no server fetch/pull performed.
- Freshly fetched local `origin/main`: `a01a1096b48625a88feee7102381a92c6fb0a608`.
  Feature work is uncommitted. Final release SHA will be the reviewed squash merge.
- Production database verified as `owners2_dashboard`, MySQL 8.0.46, Unit ID signed INT.
  Latest executed migration: `Version20261113000100`.
- Ratings table absent; `powerautomate@myhausin.com` absent. No production writes performed.
- Backup object listed: `s3://owners2-db-backups/owners2_dashboard_2026-11-29-02-30.sql`,
  3,607,114 bytes. Restore integrity was not tested. Reconfirm freshness before deployment.
- `api.myhausin.com` resolves to `13.58.201.248` but fails TLS hostname validation.
  No API virtual host or matching certificate exists. Existing dashboard sites are retained.
- Nginx configuration validates with pre-existing protocol-options warnings.

## Publish and application deployment

1. Review changes and tests, then obtain explicit commit/push/PR authorization.
   PR base is `main`, squash merge. No source is deployed directly from this worktree.
2. Confirm merged SHA and the exact change set from the rollback commit. Re-check clean
   production status, migration SQL, backup object, and database name before authorization.
3. Obtain explicit deployment authorization for the merged SHA and both new migrations
   against `owners2_dashboard`. Execute the standard `DEPLOYMENT.md` procedure.
4. Verify only the expected migrations were pending and applied in order:
   `Version20261129000000` creates the isolated table with unique ID, foreign key and CHECKs;
   `Version20261129000100` makes `unit_id` optional. No application table data is migrated.
   Do not seed local test reviews or user credentials in either migration.
5. This release changes no frontend source. Mobile S3 publication/CloudFront invalidation
   is not required for this backend-only feature; reconsider if the final merged diff changes.

## API hostname activation (separate production action)

Prepared configurations: `nginx/hausin_api.bootstrap.conf` and `nginx/hausin_api.conf`.
They use the verified public root and PHP 8.3 FPM socket. No existing site is edited.
The API site exposes `/api/` through existing Symfony routing; other paths return 404.

After explicit authorization:

1. Back up the full Nginx configuration outside the checkout, preserving file modes.
   Record the archive path and inventory the existing enabled sites.
2. Install the HTTP bootstrap as `/etc/nginx/sites-available/hausin_api` with a new
   matching enabled symlink. Run `nginx -t`, then reload only on success.
3. Issue a separate certificate using the existing Certbot Nginx workflow:
   `sudo certbot certonly --nginx --cert-name api.myhausin.com -d api.myhausin.com --non-interactive`.
   If account/registration input is missing, stop and resolve it; do not change existing certs.
4. Install the prepared final HTTPS configuration, validate Nginx and reload.
5. Verify normal TLS, `GET /api/health`, unauthenticated POST import rejection, and 404
   for the API host root and `/phpmyadmin/`. Recheck both dashboard hosts. Review new logs.
   Backups and staging files are kept outside the application Git checkout.

## Integration provisioning and cutover (separate production action)

1. Verify the deployed restrictions and exact database target before creating the account.
2. With explicit account-creation authorization, run the provisioning command in prod,
   writing a new 0600 credentials file outside the checkout. It assigns only
   `ROLE_POWER_AUTOMATE` to `powerautomate@myhausin.com`. Never copy the local password.
3. Transfer credentials privately for the owner to enter into Power Automate with Secure
   Inputs/Outputs. Do not print passwords or JWTs into chat or shell command arguments.
4. Login at `https://api.myhausin.com/api/login_check`. Confirm dry-run preview and
   rejection of this token on unrelated authenticated API routes. Do not change old flows.
5. Owner authorizes one production review import, then repeats the same request to verify
   duplicate behavior. Existing reservation association remains out of scope.
6. Switch only the review flow to production URLs/credentials. Remove the local gateway's
   `X-Review-Test-Key`. Disable any duplicate test trigger. Retire the temporary local tunnel
   and local-only account separately when testing is finished.

## Rollback

- Record `bb4b1c1cd853c6519ff4ea01e153460595629f1e` as the observed rollback point;
  recheck immediately before deployment. Restore code per `DEPLOYMENT.md`.
- Disable the dedicated integration account before reverting the restriction code.
  Old code does not implement the integration scope and otherwise treats it as a normal
  authenticated user. Stop the new flow as part of rollback. Never weaken permissions to
  keep the new flow running against old code.
- Retain the additive ratings table and imported data when rolling back code. Do not
  automatically execute either migration's `down()`. The first drops the table; the second
  refuses NOT NULL if any unmatched ratings exist. Any data-destructive rollback requires
  its own backup/export, reviewed operation and authorization.
- To disable the new API host, remove only its enabled symlink, validate Nginx, and reload.
  Existing dashboard hosts remain intact. Retain the certificate and configuration backup.
  Without this vhost the hostname can reach a default site, so removal is not a guaranteed
  endpoint shutdown; disabling the integration account and flow is the primary stop control.

## Final evidence

Record deployed SHA, clean status, database migration level, API TLS/health, restricted
login/import/denial results, owner-confirmed production persistence and duplicate test,
and backup/rollback paths. Update `PROJECT_STATUS.md` only after observed deployment.
