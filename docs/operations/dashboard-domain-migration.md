# Dashboard domain migration

## Status and scope

On 2026-11-28 (America/Cancun), the user explicitly authorized backing up Nginx, adding the new dashboard site, issuing its certificate, and reloading Nginx. Infrastructure activation is complete. Migration of external callers and retirement of the old domain remain pending.

Both `dashboard.myhausin.com` and `dashboard.owners2.com` serve the same application at `/home/ubuntu/owners2_main/public` and use the same production database. Writes through either hostname affect the same records. The new hostname is not a test environment. Browsers may require a separate login on each hostname.

No application deployment, Git pull, database operation, Power Automate change, CloudFront change, or authenticated functional test was performed during activation. Production remained at `bb4b1c1cd853c6519ff4ea01e153460595629f1e` with a clean working tree. Its cached `origin/main` was one commit ahead; the server was not fetched or updated.

## Completed infrastructure changes

| Item | Recorded state |
| --- | --- |
| DNS | Both dashboard A records resolve to `13.58.201.248` |
| New site | `/etc/nginx/sites-available/hausin_dashboard`, linked from `/etc/nginx/sites-enabled/hausin_dashboard` |
| Application routing | Copied from the active dashboard site, retaining API, calendar export, SPA, static assets, HSTS, and protected phpMyAdmin handling |
| New certificate | Separate Certbot certificate at `/etc/letsencrypt/live/dashboard.myhausin.com/`; expires 2027-02-27 |
| Renewal | Nginx authenticator/installer configured; `certbot.timer` active. Renewal dry-run was not performed |
| New logs | `/var/log/nginx/hausin_dashboard_access.log` and `/var/log/nginx/hausin_dashboard_error.log` |
| Backup | Root-only archive `/root/domainMigration-nginx-48zee36U/nginx-before.tar.gz` on the production server |

An HTTP-only bootstrap site was installed and validated before certificate issuance with `certbot certonly --nginx --cert-name dashboard.myhausin.com -d dashboard.myhausin.com --non-interactive`. The reviewed HTTPS configuration was then installed, tested, and activated with a Nginx reload. Pre-existing Nginx files matched the backup after both certificate issuance and final activation. The old certificate was unchanged (expiry 2027-01-27).

## Verification results

- Both dashboard hostnames passed normal TLS hostname/certificate validation.
- Both returned `200` for `/`; page bodies and one sampled JavaScript asset had identical SHA256 hashes.
- Both returned `401` for unauthenticated `GET /api/bookings`.
- HTTP redirected to HTTPS on the same hostname, with no cross-domain redirect.
- `app.myhausin.com` redirected to `/m/v2`, which returned `200`; its unauthenticated bookings API returned `401`.
- Nginx validation passed and the service remained active. Existing protocol-options warnings were observed; they were not repaired in this change.
- The new site's error log was empty at the end of verification.

These checks establish transport, routing, static-content parity, and authentication rejection. They do not prove authenticated workflows, scheduled jobs, or Power Automate execution. Manual login and normal-workflow smoke checks still need to be recorded.

## Rollback procedure

These commands are for a separately authorized production rollback. First confirm the live configuration still matches this record, preserve any subsequent changes, and confirm that removing the new hostname will not interrupt migrated callers.

1. Remove only the new enabled-site symlink:

   ```bash
   sudo unlink /etc/nginx/sites-enabled/hausin_dashboard
   ```

2. Validate the remaining configuration, then reload only if validation passes:

   ```bash
   sudo nginx -t
   sudo systemctl reload nginx
   ```

3. Verify the old dashboard's certificate, page, static assets, API authentication rejection, and mobile availability again.
4. Retain the disabled new-site configuration and certificate for investigation. Removing the site does not revert DNS or delete the certificate. An unmatched hostname can reach a default virtual host, so this is a rollback of the added site, not a guaranteed shutdown page.

The original Nginx files were unchanged at activation. If later investigation requires recovery from the archive, compare it to live files and restore only reviewed changes. Do not blindly restore the entire Nginx directory or delete certificates.

## Outstanding dependencies and retirement gates

| Dependency | Evidence and required follow-up |
| --- | --- |
| Power Automate | User reports flows using the old domain. Inventory endpoints, authentication, retries, triggers, and side effects; migrate one flow at a time. Do not run duplicate live triggers against the shared database. No flow execution was tested here |
| Private-block calendar feed | `src/Service/ICal/IcalSyncService.php` builds an old-domain `/ical/export/unit/<id>.ics` URL with a private token. Verify production execution, then update and test locally with sanitized inputs before an authorized rollout |
| Mobile backend origin | `DEPLOYMENT.md` records CloudFront distribution `ERCAJOUGBHL37` using the old dashboard backend origin. Live CloudFront configuration was not inspected or changed during activation; verify and migrate before retirement |
| Email signature image | `src/Controller/Reports/EmailController.php` uses an image URL on the old dashboard domain. Update future messages and assess previously delivered messages |
| Public share links | `src/Service/ShareLinkService.php` uses `APP_PUBLIC_BASEURL`, falling back to relative links. Verify the production setting without publishing secrets; assess previously issued links |
| Contract preview policy | `src/Controller/ContractsController.php` explicitly lists the old dashboard in `frame-ancestors` alongside `self`. Assess cross-origin consumers before changing the policy |
| CORS and API consumers | `config/packages/nelmio_cors.yaml` and `src/EventSubscriber/CorsSanitizerSubscriber.php` contain explicit origin lists. Inventory actual browser consumers; do not broaden lists without focused tests |
| Payout reconciliation | `frontend/src/pages/AirbnbPayoutsRecon.jsx` contains hardcoded `dev.dashboard.owners2.com` booking URLs. Assess separately; the user says the dev hostname is no longer used |
| Metadata and historical links | `frontend/public/index.html` references the old dashboard in `og:url`. Inventory bookmarks, previously sent report/share links, and external calendar subscriptions. Some report URLs already derive their host from the incoming request |

The user confirmed `dev.dashboard.owners2.com` and `m.dev.dashboard.owners2.com` are no longer used. Their Nginx sites and DNS records were retained. `m.dashboard.owners2.com` is configured and was observed redirecting `/` to `/m/`; actual usage remains unverified. `www.dashboard.owners2.com` resolves to the server but failed TLS hostname validation. Alias cleanup is separate work requiring usage verification.

Keep the old domain and valid certificate operational until remaining dependencies have been migrated, authenticated workflows have passed, and a reviewed observation period shows old-host traffic can be retired. Public availability checks alone are not evidence that old-domain consumers have stopped.
