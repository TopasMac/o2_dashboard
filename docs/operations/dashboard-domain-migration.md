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

## API subdomain handoff — 2026-11-29

Work was reviewed on `feature/hausinAPI`. Apart from this handoff, no application code, tests, entities, migrations, or production configuration were changed in this chat. No live imports, authenticated production tests, commits, pushes, PRs, or deployments were performed.

### Infrastructure and flow status

| Item | Evidence and status |
| --- | --- |
| Intended integration hostname | `api.myhausin.com`, serving the existing Symfony application initially |
| Route 53 | The AWS console showed the public `myhausin.com` zone and `dashboard.myhausin.com` A record pointing to `13.58.201.248`, TTL 300. No API record existed at inspection |
| API DNS setup | The owner took over AWS editing and was given instructions to create `api` as an A record targeting `13.58.201.248`, TTL 300, simple routing, alias off. Creation and public DNS resolution were not independently verified afterward |
| Nginx and HTTPS | No API virtual host, certificate issuance, or Nginx reload was performed here. Inspect current server state before configuring; do not assume the API hostname is ready |
| Power Automate | The owner reports new flows intended for later imports through the API hostname. Their payloads, activation state, destinations, and execution results were not verified. Existing production flows must keep working during migration |

Both dashboard domains must remain operational. The API hostname is intended to reach the same production database; adding a hostname does not create a test environment. Keep new import flows from sending production requests until the relevant endpoints and safeguards are implemented, deployed with separate authorization, and verified.

### Existing Airbnb import review

- `POST /api/login_check` accepts `email` and `password` and issues a Lexik JWT. Disabled accounts are rejected. Signing keys are configured through environment variables. No credentials were accessed during this review.
- `POST /api/airbnb-import` requires a fully authenticated user but has no import-specific role restriction. The routes and JWT configuration have no hostname binding, so adopting the API hostname does not require duplicate controllers. Browser CORS allowlists still contain Owners2 origins; assess browser consumers separately from server-to-server Power Automate calls.
- `AirbnbImportController` extracts confirmation code, listing name, guest count, and date text; `guestName` and optional `receivedDate` come from the request. `AirbnbEmailPayoutCorrector` parses MXN financials and corrects payout.
- Persisting an `AirbnbEmailImport` triggers `AirbnbEmailImportListener`, which calls `BookingProcessingService` to scan all stored imports. Matching uses `Unit.listingName`; date years are inferred from the booking date. Ordinary booking duplicates are skipped by confirmation code, while qualifying iCalendar placeholders are hydrated. Import confirmation codes also have a unique database constraint.
- The write path can create bookings, update placeholders and import unit references, recalculate financials, refresh month slices, and synchronize housekeeping. Unknown properties and incomplete dates are not consistently rejected before import-row persistence. No direct mail, notification, queue, or external API invocation was found in the traced path.
- Credential-free GET/HEAD checks of the POST-only login/import routes returned HTTP 500 on both dashboard domains. This does not establish authenticated endpoint health; the global API exception listener converts exceptions to 500. The supplied `www.dashboard.myhausin.com` hostname failed DNS resolution from the review environment; only the non-www dashboard hostname is documented as activated.

### Proposed work, awaiting implementation approval

1. Add characterization tests before extracting shared parsing, date interpretation, property lookup, and duplicate/placeholder classification. Preserve the normal import request/response contract and downstream behavior when `dryRun` is omitted or false.
2. Add a preview branch only for JSON boolean `dryRun: true`. Reuse production parsing and applicable validation through shared services, using read-only queries and result objects. Never invoke the batch processor, mutate managed entities, persist, flush, write SQL, refresh slices, synchronize housekeeping, send mail, dispatch jobs/events, or call external integrations in preview.
3. Return parsing status, partial extracted details, property identification, validation checks, duplicate import/booking and placeholder status, expected action, warnings/errors, and `persisted: false`. The exact response and HTTP-status contract remain proposed, not implemented or approved.
4. Test omitted/false dry-run compatibility, successful previews, malformed/incomplete content, unknown properties, duplicates, iCalendar placeholders, authentication rejection, and absence of writes and operational side effects. Use synthetic or sanitized local inputs; local dependencies were absent at review. No automated tests were run during inspection.
5. Recommend a dedicated restricted integration account and role as a separate security change. A lower existing role alone does not limit access to the import endpoint. Do not change production authentication without approval.

For the next feature chat, start from current `origin/main` using the repository's feature-start procedure and an owner-provided branch name. Obtain sanitized payload examples for the new Power Automate flows, define entities and relationships, then implement focused migrations and operation-specific import routes with preview safeguards. New business operations can have separate routes under the same API hostname; each flow does not require a separate DNS record. No new entities or endpoint names have been approved yet. Any eventual PR targets `main` for squash merge; production deployment remains separately authorized.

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

### Shared alert state — service release complete, conflict extension local

PR #122 released per-user database read/dismiss state for service alerts while
preserving payment-based resolution. `feature/conflictAlertResolution` adds
booking-conflict snapshots and explicit import of matching legacy browser
dismissals, using the same table without a new migration. This extension is local
and unreleased. Recover old-browser dismissals while the old domain is available.
The dropdown and review triggers remain future releases. See [the contract and rollout checks](../api/alert-user-state.md).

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
