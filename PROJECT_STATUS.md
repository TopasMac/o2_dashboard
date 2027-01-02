# Owners2 project status

Last updated: 2027-01-02

## Objective

Simplify and improve the existing Owners2 property-management platform through incremental, tested changes. Keep operational integrations and historical data intact while confirming which older features can be retired.

## Pending Production Activations

This is the sole register for deployed functionality awaiting a decision, enablement or operational proof. Review dates use Cancún time and reflect the latest evidence reviewed, including owner reports. See [activation procedure](DEPLOYMENT.md#standalone-activation).

| Feature | Deployment reference | Status | Remaining requirements | Next action | Last reviewed |
| --- | --- | --- | --- | --- | --- |
| [Property backup and large transfers](docs/PHOTO_PACKAGE.md#recovery-requirements) | #250 `f5735f8` | 🟡 Awaiting verification | Enabled. The off-host key decrypted a synthetic production ZIP locally. Request boundary checks passed. | Obtain approval for a large synthetic upload and end-to-end restore in isolation. Verify assignments, photo counts and resource use before closing. | 2027-01-01 |
| [Website inquiry notifications and email delivery](docs/website-inquiries.md#dashboard-inquiry-notifications) | #251 `b77bfe8`, Amplify job 6 · #268 `7dc33ff` | 🟣 Activated (monitoring) | Admin 1 alerts enabled for new Management, Broker and General inquiries. End-to-end submission and email delivery remain unverified. | Observe genuine submissions or obtain separate approval for live tests. Complete the [inquiry verification checklist](#website-inquiry-verification), including both broker interests and languages. | 2027-01-02 |
| [Utilities and Software email automation](docs/api/dashboard-notifications.md#production-utility-preview) | #224, #263 `2dc922f` | 🟣 Activated (monitoring) | Owner verified CFE and AWS. Both messages acknowledged, four duplicates confirmed, six-hour timer active. Microsoft and ChatGPT remain disabled. | Check first scheduled delta run, confirm no overlapping external flows and verify the next genuine arrivals. | 2027-01-02 |
| [Xifra booking emails](docs/api/dashboard-notifications.md#xifra-reception-mail) | #224, #235 `3bd2a8a` | 🟣 Activated (monitoring) | Branded test received. Automatic sending enabled for 4C, 5A and 5C. No eligible live event observed at review. | Check the first genuine event, dashboard outcome, Sent Items and any bounce. Confirm one delivery before closing. | 2026-12-30 |
| [Communications Inbox sync](docs/website-inquiries.md) | #214 in `d120ec3` | 🔵 Awaiting decision | Storage deployed. Outbound delivery works independently. Inbound sync off. | Decide whether to enable inbound sync and define mailbox scope. | 2026-12-30 |

## Architecture

- **Airbnb listing editor** shipped in #229 with migration `Version20261231000100` and received the #230 loading fix. Production stores shared drafts and cover overlays separately from media and guide progress. Development retains browser drafts. Rollback refuses to drop populated draft storage.

- **[Local read-only previews](docs/local-photo-previews.md)** default to temporary, automatically renewed sessions for linked dashboard features on the operator Mac. Interactive MFA remains manual. Website, LAN/iPhone testing and the development S3 bridge are excluded.

- **Local configuration and property photos** use SQLite by default. The opted-in pilot bridges configuration and media to local MySQL and stores media in private development S3. No public delivery is configured. Check LOCAL_DEVELOPMENT.md before refreshing or moving a worktree.

- **Backend:** PHP 8.2+, Symfony 7.3, API Platform, Doctrine ORM/DBAL, MySQL, JWT authentication.
- **Frontend:** React 19, React Admin 5, Material UI 7, Axios, Create React App/react-scripts 5.
- **Public website** — [www.myhausin.com](https://www.myhausin.com/) serves the bilingual Astro site through Amplify. The branch named `preview` is live. Forms use production intake and outbound email.
- **Storage and integrations:** MySQL, AWS S3, email delivery, Airbnb email imports, Airbnb iCalendar feeds, PDF/report generation.
- **Local infrastructure:** MySQL 8.0.43 and Mailpit run through `compose.dev.yaml`; PHP and Node run on the Mac.
- **Repositories and documents:** this Git repository contains build/deploy source; supporting material may be stored in the OneDrive `HausIn_Portal` folder.

See `FEATURE_INVENTORY.md` for the evidence-based feature map and cleanup candidates.

## Property management

[Photo request limits](docs/operations/nginx/property-photos/README.md) are active on both desktop domains for photo POSTs only. Nginx uses a host and method filter and internal routes to preserve other limits. Single uploads allow 20 MiB. Imports and restore chunks allow 130 MiB per request. Backup creation retains the 100 MiB request limit. All share the two-request cap. Full concurrent load testing remains outstanding. The [independent AWS backup plan](docs/operations/property-photo-backup.md) is deferred. Originals are kept in OneDrive. S3 expires noncurrent versions after 30 days. Database dumps contain metadata only.

**Local pilot caution.** Production property migrations end in 00400 through 00600. The existing pilot ledger still uses IDs that overlap main. Preserve the website history and the local pilot. See the [production readiness review](docs/property-readiness.md) before integration.

The [existing-data transfer](docs/property-release.md) passed an isolated local rehearsal. The production-only CLI defaults to preview and binds each apply to a reviewed target and plan. The transfer package and review files are private and ignored. Production counts, credentials and approval remain separate.

The unit and condo management changes restrict full access to administrators. Admin-only management is confirmed. Ended management terms cannot be reopened until a history-preserving workflow is defined. The local shared gallery protects condo originals from unit edits and checks revisions before writes. Saved layouts supply development-only unit reads. Historical MySQL values are preserved. The [Phase 3B configuration bridge](docs/property-configuration.md) is active for the local pilot after an isolated rehearsal and local migration. Other worktrees remain opt-in. The [private photo pilot](docs/private-photo-storage.md) uses local MySQL metadata and development S3. The active production adapter uses MySQL and assumes a restricted media role from the verified EC2 session. The [IAM changes](docs/operations/property-media-iam/README.md) were applied and verified with a synthetic file on 2026-12-27. The administrator dashboard now supports that path with both release switches enabled. The [recovery journal](docs/property-media-recovery.md) passed an offline MySQL rehearsal. Matched backup rehearsal and recovery worker scheduling remain pending.

## Critical operational flows

### Airbnb email ingestion

```text
external sender (believed to be Power Automate)
-> authenticated POST /api/airbnb-import
-> airbnb_email_import
-> listener and booking processing services
-> all_bookings
-> month slices and downstream booking workflows
```

The external sender and its authentication are not implemented in this repository. Test changes locally with synthetic or sanitized imports before production rollout.

The [structured reservation endpoint](docs/api/airbnb-reservations-import.md) was deployed in #199. Release #201 rejects negative adjusted room totals, coordinates writers by confirmation code and applies shared calendar safeguards to legacy fallback and batch enrichment. The owner tested Power Automate preview before #201. The owner confirmed automatic imports are working in production on 2026-12-30. Migration `Version20261219000500` adds nullable structured inputs and withholding details to `airbnb_email_import` without backfilling legacy rows.

### Airbnb calendar synchronization

```text
unit Airbnb iCal URLs
-> app:sync-ical
-> ical_events
-> app:reconcile-bookings
-> booking links, placeholders, conflicts, and calendar UI
```

The application also exposes private-reservation iCalendar output for Airbnb. Date boundaries and duplicate behavior are business-critical.

### Booking lifecycle and housekeeping

Bookings feed calendar availability, month slices, reports, holds, housekeeping cleanings, financial calculations, and reconciliation.

Booking synchronization may create or update a checkout cleaning, but it must not mark that cleaning `done`. New and overdue cleanings remain `pending` until an authenticated Cleaner acting as themselves, or an Admin/Manager, explicitly completes them. Cancellation synchronization remains active.

Release #133 adds an Actividad hoy status/notes form and separate authenticated completion-user/UTC audit fields (migration `Version20261203000100`, applied in production). New normal checkout/owner completions assume Rosario in Playa except unit 51 (Admin), and Jovita in Tulum. Historical audit data and Service Jobs are unchanged; deployed at `7176558` on 2026-12-03 (America/Cancun).

## Completed foundation and safety work

- Added reproducible local development with isolated MySQL and Mailpit.
- Added environment templates, Node pinning, and reproducible frontend installation settings.
- Added guarded development fixtures and disabled UnitMedia S3 mutation listeners in development.
- Corrected invalid Doctrine relationships for `User`/`Employee` and `Unit`/`UnitMedia`.
- Restored an approved production-derived snapshot into local `owners2_dev`.
- Documented the feature inventory, cleanup risks, and staged retirement process.
- Made Airbnb processing and booking calculation/month-slice behavior safer across environments.
- Added booking-night, overlap, status-transition, and housekeeping-completion tests.
- Prevented automatic cleaning completion from booking status changes, edits, or backfills.
- Preserved production booking safeguards for calendar conflicts, back-to-back stays, status refresh, incomplete dates, and Cancun timezone handling.

## Mobile Service Jobs — production active

Release #127 links existing Service Providers to Employees and adds assignment-scoped Service Jobs to Mi agenda alongside city-scoped cleaning work. Completion records the authenticated actor and UTC timestamp, displayed in America/Cancun, with separate worker notes and Admin-only reopening. All four migrations were applied. Production links were verified as Rosario provider 3 → employee 8 and Jovita provider 4 → employee 4. Employee 8 has the unit-51 cleaning exclusion, while explicit Service Job assignments remain accessible. No local jobs or financial records were copied. Handyman access and employee/provider shared-field inheritance remain future work. See [the release contract and rollback notes](docs/operations/mobile-service-job-agenda.md).

## Dashboard domain transition

Release #139 (`7bf9d96`) extends notification intake with informational Airbnb
`review_published` events for all 1–5 ratings. It preserves supplied metadata and
adds rating/stay/publication-date presentation with a View review link. Stay dates
and unit ID may be null; incomplete stays are hidden and no unit lookup is done. No new
schema, permanent review records, analysis, owner reports or Telegram changes.
Production release #139 and owner intake/duplicate/UI verification are complete.

Release #137 added the backend foundation for persistent Admin dashboard
notifications from Power Automate: shared event content, private recipient state,
deduplicated review-received intake, and 30-day auto-archive including unread items.
The deployed Admin dashboard bell has type icons, visible-row reading,
Active/Archived views and archive/restore. New arrivals show a three-second banner
with hover pause/dismiss, leaving inbox read state unchanged (10-second polling).
The full history table remains deferred.
Migration `Version20261204000100` is applied in production, with enabled Admin
recipient ID 1. Restricted temporary tunnel checks used synthetic local events;
production review_received intake and UI were verified after #137. See
[the contract](docs/api/dashboard-notifications.md).

Service-alert read/dismiss state and confirmed legacy browser recovery shipped
in PR #122. `feature/conflictAlertResolution` extends the existing per-user table
to booking-conflict snapshots and confirmed browser recovery, deployed in PR #124 on 2026-11-30 (America/Cancun), with no schema changes. Service/conflict alerts remain outside the new notification bell. See [the contract and rollout checks](docs/api/alert-user-state.md).

On 2026-11-28, `dashboard.myhausin.com` was enabled alongside `dashboard.owners2.com` on the existing production application and database. Both domains passed TLS, page/static-asset, and unauthenticated API checks; mobile redirect availability also passed. No application deployment, database change, or Power Automate migration was performed. Authenticated workflow checks remain pending. Keep the old domain operational until flows, calendar references, mobile backend configuration, and existing links have been assessed and migrated. See [the activation record and rollback procedure](docs/operations/dashboard-domain-migration.md).

## Airbnb received-rating import — production active

PRs #119 and #120 deployed the ratings entity, import endpoint, preview and duplicate handling, optional Unit matching, and restricted Power Automate authentication on 2026-11-29 (America/Cancun). Both migrations are applied in production. The API hostname is active with valid TLS. The restricted production account passed login, preview, and access-denial checks. One real review was created and its identical retry returned the same ID without saving again. The owner confirmed the sole review-import flow is On and targets production with dryRun false. General application smoke tests passed. See [the import contract](docs/api/airbnb-review-ratings-import.md) and [activation record and rollback](docs/operations/review-ratings-release-plan.md).

Since #189, the [published review notification](docs/api/dashboard-notifications.md#permanent-ratings-on-featureconflicts) also saves permanent ratings. All review reports read from `reviews_airbnb_rating`.

## Current production release

- **2027-01-02 · Dashboard and mobile v2027.017** — Deployed `7dc33ff` (#267 and #268) from server rollback point `2dc922f`. Both dashboard domains and mobile served build `1798882682338`. Clean checkout, active Nginx and PHP-FPM, desktop and mobile smoke tests confirmed by the owner. No website publication.
- **Database** — Applied `Version20270102000100`, `Version20270102000200` and `Version20270102000300`. Verified nullable brand and Standard adjustments columns and both unique price indexes by unit of purchase. Doctrine 297/297 with zero pending or unavailable. Preserve new data on rollback. Verified pre-release `owners2_dashboard_2027-01-02-03-35.sql` (4,624,281 bytes) and post-release `owners2_dashboard_2027-01-02-03-46.sql` (4,624,617 bytes). Local copy matched S3 by size and SHA-256. Local replacement deferred because another feature server was running.
- **Mobile** — Retained prior assets and published the no-cache entry page last. CloudFront invalidation `IART6NRFOGV59J9RQ307GVLKPF` completed. Nine routes, manifest, JS and CSS matched the build. Signed-out inquiry access returned 401. Rollback to v2026.226 (`94bb409`) using prior index version `.ciRb3_teHg55bw75232yFcBDGq4s6X0` and invalidate again under approval.
- **Inquiries** — Activated at 09:45:31 UTC after mobile publication. PHP-FPM confirmed the flag changed from 0 to 1 and the recipient was enabled Admin 1. No historical alerts were created. The website delivery timer remained active. Inbox sync stayed off. Follow the [rollback procedure](docs/website-inquiries.md#production-activation-and-rollback) to pause new alerts independently of mail delivery.

### Website inquiry verification

No live test submissions or emails were initiated during activation. For Management, Broker and General inquiries, verify one stored submission, one High alert per new UUID for Admin 1, correct language and details, unread until explicitly opened, retry after a failed read and manual archive. Check desktop and mobile. Verify required WhatsApp and both broker interests (partnership and referral terms) in Spanish and English.

Confirm both mail jobs succeed without duplicates or queue failures. Verify staff Inbox delivery with visitor Reply-To and no extra staff Sent Items copy, plus visitor receipt in the selected language with contact mailbox Reply-To and a retained Sent Items copy. Check mailbox evidence separately from Graph acceptance. Record only sanitized results. If alert creation fails after commit, follow up through staff mail since no automatic replay occurs.

### Earlier dashboard releases

- **2027-01-02 · Dashboard v2027.012** — Deployed `2dc922f` (#263) from rollback point `4063651`. Both dashboard domains served the new build and returned 401 JSON for signed-out session requests. Clean checkout, Nginx active and owner smoke tests passed. Build warnings remain, including one critical npm finding.
- **Database** — Verified backup `owners2_dashboard_2027-01-02-01-57.sql` (4,620,455 bytes). No migrations or historical adjustments. Doctrine remained at 294/294.
- **Controlled import** — Two eligible messages produced three high-priority CFE notifications and one normal-priority AWS notification for Admin 1. Verified all three active unit mappings and the December billing period. Both folder checkpoints were initialized. The repeat preview found four duplicates, zero new or blocked events and no checkpoint changes. Both messages remained unread. No expense was posted.
- **Scope** — Server and dashboard only. No mobile or website publishing. The initial import left Outlook and scheduling unchanged.
- **Follow-up activation** — On 2027-01-02 at 08:38:17 UTC the approved acknowledgement run started. It marked one CFE email and one AWS email read, creating no new notifications. Both checkpoints verified. At 08:38 UTC the six-hour timer was enabled with its first scheduled run due at 14:37 UTC. The eligibility boundary remains 2026-12-28 05:00 UTC. No Power Automate changes.

- **2027-01-02 · Dashboard v2027.010** — Deployed `4063651` from `b2ccd7d` on EC2. #260 adds Onboarding and amenity procurement and pricing. #261 updates newly rendered English and Spanish Equipment Guide and Onboarding Cost PDFs. The owner confirmed smoke tests passed.
- **Verification** — Clean checkout, Nginx active, live login HTML matched the build and `/onboarding` returned 200. Signed-out onboarding and amenity cost API requests returned 401 JSON. Build warnings remain. npm reported 75 vulnerabilities including one critical.
- **Database** — All 12 migrations from `Version20270101000400` through `Version20270101001500` applied. Doctrine reported 294/294 with none pending or unavailable. All 14 expected Standard items were active. Of 155 On request items, 154 were active. The assessment, price and price component tables were empty. Pricing is live and requires no technical activation. The owner will enter selling prices manually in Settings → Unit Amenities → Costs after `feature/costsitem` is deployed.
- **Recovery** — Verified `owners2_dashboard_2027-01-02-01-50.sql` before deployment (4,612,232 bytes) and `owners2_dashboard_2027-01-02-01-57.sql` afterward (4,620,455 bytes). The downloaded post-release file matched S3 by size and SHA-256. Deferred the shared Docker refresh while Utilities development servers were running. Preserve new data during code rollback. Versions `20270101000800` and `20270101000900` are irreversible.
- **Scope** — Server and dashboard only. No mobile or website publishing. Monthly report and email redesigns remain deferred.

- **2027-01-01 · Dashboard v2027.005** — Deployed `b2ccd7d` (#256) to EC2 from `f5735f8`. Settings → Unit Amenities is live for administrators. The owner confirmed smoke tests passed.
- **Verification** — Clean checkout, Nginx and PHP-FPM active. Both desktop domains served the deployed HTML and JavaScript. Signed-out catalog and layout requests returned HTTP 401. Build warnings remain. npm reported 75 findings including one critical.
- **Database** — Applied `Version20270101000100`, `Version20270101000200` and `Version20270101000300`. Doctrine reported 282/282 with no unavailable versions. All 201 rows matched the reviewed snapshot, including 30 categories, 168 active items, one archived item and two alternative groups. The layout reader returned 3 configured, 25 suggested and 24 missing layouts. On code rollback preserve both catalog tables and subsequent edits.
- **Backups** — Verified `owners2_dashboard_2027-01-01-18-57.sql` before deployment (4,571,687 bytes) and `owners2_dashboard_2027-01-01-19-03.sql` afterward (4,611,313 bytes). Verified the downloaded size and SHA-256, refreshed idle Docker `owners2_dev` and confirmed the same migration ledger totals and exact catalog contents.
- **Scope** — No separate activation, mobile or website publishing. No change to pending activations.

- **2027-01-01 · Dashboard v2027.001** — EC2 deployed `f5735f8` (#250) from rollback point `b77bfe8`. Admins can import a single reviewed ZIP in batches, export updated listing photos and create or preview encrypted unit and condo backups. The owner confirmed dashboard smoke tests passed.
- **Verification** — Both desktop domains served the expected revision. The published index matched the build, Git was clean, Nginx and PHP-FPM were active and Doctrine remained at 279/279 through `Version20261231000100` with no pending or unavailable migrations. Rechecked `owners2_dashboard_2026-12-31-02-30.sql` (4,415,997 bytes). The build completed with warnings and npm reported 75 findings including one critical.
- **Encryption** — Configured a persistent production `APP_SECRET` in the protected Symfony override. PHP-FPM signed and verified a synthetic Unit Inventory report link and round-tripped a synthetic image through the deployed encrypted archive service. Both backup and restore POST routes were registered. The owner confirmed that the private Bitwarden copy matched production after sync and readback. The owner then used the saved key locally to decrypt a synthetic ZIP generated on EC2. The metadata and image matched exactly. This check did not apply a property restore. Preserve the key across rollbacks and host changes. See [recovery and request limits](docs/operations/nginx/property-photos/README.md).
- **Uploads** — Extended the desktop photo POST rules to backup and restore. Both hosts accepted restore headers for 128 MiB plus framing and rejected requests one byte over 130 MiB. Actual large transfers and real property restoration remain unverified.
- **Scope** — No migrations, backfill, local database refresh, mobile or website publishing. The public website remains at `b77bfe8` (Amplify job 6).

- **2026-12-31 · Dashboard v2026.251 and public website** — Deployed `b77bfe8` (#251) to EC2, then published the bilingual Brokers pages and updated navigation, owner content, privacy notices and metadata. The owner confirmed dashboard and website smoke tests passed.
- **Server** — Rollback point `d5855b1`. The live login returned HTTP 200 with the expected version and commit. The checkout was clean, Nginx and PHP-FPM were active and Doctrine had 279/279 migrations through `Version20261231000100`, none pending or unavailable. Verified backup metadata for `owners2_dashboard_2026-12-31-02-30.sql` (4,415,997 bytes). The build completed with warnings. npm reported 75 findings including one critical.
- **Website** — Amplify app `d16mi1r492iouw`, production branch `preview`, job 6 succeeded. All 45 files on [www.myhausin.com](https://www.myhausin.com/) matched `HausIn-Amplify-Production-b77bfe824bba220e80b252059fc98f2037be0326.zip` (SHA-256 `618b514c75da17f78e743ce07b1dc78ab14eddb5572f65e81742c98a6eaec787`). Verified 10 canonical pages, 222 internal links, both Brokers routes, sitemap, indexing directives and both custom 404 checks.
- **Website rollback** — The previous live site (job 5) matched all 41 files in `HausIn-Amplify-Production-8159c03.zip` (SHA-256 `7fc6a6d150397347722647d2d6e033ecb4a2405ba866f2f3347f07dc7dbb4e9b`). If reverting both targets, restore the prior website before removing broker support from the backend. Preserve stored inquiries and queued mail.
- **Scope** — No migration, backfill, local database refresh, mobile publishing or DNS changes. The existing production intake and outbound delivery remain enabled. Broker submissions and delivery are pending separate verification in the register above.

- **2026-12-31 · Dashboard v2026.249** — EC2 deployed `d5855b1` (#248) from rollback point `154f41b`. HK Transactions again supports internal Housekeepers expenses. The owner confirmed smoke tests passed.
- **Verification** — The live login page returned HTTP 200 with the expected version and commit. The published index matched the build. The checkout was clean, Nginx and PHP-FPM were active and Doctrine remained at 279/279 through `Version20261231000100` with no pending or unavailable migrations. The EC2 backup log recorded the upload of `owners2_dashboard_2026-12-31-02-30.sql`. The build completed with warnings and npm reported 75 findings, including one critical.
- **Scope** — No migration, backfill, local database refresh, activation changes, S3 access, mobile publishing or website publishing.

- **2026-12-31 · Dashboard v2026.247** — EC2 deployed `154f41b` (#245) from rollback point `8159c03`. The Units and Condos tables now show thumbnails, Airbnb progress and property alerts. The owner confirmed smoke tests passed.
- **Verification** — Live HTML, JavaScript and CSS matched the build. Both admin table summaries and the session endpoint returned HTTP 401 JSON for anonymous requests. The checkout was clean, Nginx and PHP-FPM were active, and the website delivery worker last succeeded. Doctrine remained at 279/279 through `Version20261231000100` with zero pending or unavailable migrations. S3 metadata confirmed `owners2_dashboard_2026-12-31-02-30.sql` (4,415,997 bytes, 08:30 UTC).
- **Scope** — No migrations, backfill, local database refresh, activation changes, mobile or website publishing. The website remains at `8159c03`. The build completed with warnings and npm reported 75 findings, including one critical.

- **2026-12-31 · Dashboard v2026.244 and public website** — Released `8159c03` (#243). EC2 rollback point `a1f5020`. Owner confirmed dashboard smoke tests. The checkout was clean, Nginx and PHP-FPM active, and Doctrine at 279/279 with no pending or unavailable migrations. Backup metadata verified for `owners2_dashboard_2026-12-30-04-24.sql` (4,243,787 bytes). No migration, backfill, local refresh or mobile publishing. Dashboard build warnings included 75 npm findings, one critical.
- **Website verification** — Confirmed the existing production mapping before publishing to Amplify branch `preview`. All 41 files at www matched `HausIn-Amplify-Production-8159c03.zip` (SHA-256 `7fc6a6d150397347722647d2d6e033ecb4a2405ba866f2f3347f07dc7dbb4e9b`). Eight indexable pages include Tulum and Playa del Carmen in both languages. Verified apex and language redirects and HTTP 404 with the custom page in both URL namespaces. No DNS change.
- **Inquiries** — Production forms and delivery remain enabled. The worker timer was active. Both confirmation templates rendered offline. GET on the POST-only endpoint returned the same method error (HTTP 500) through www and directly. No live submission or test mail.
- **Website rollback** — Restore the previous fallback target `/index.html` before republishing `HausIn-Amplify-Production-20261227.zip` (SHA-256 `3d8456e148f82d780a8c620ae743df1cad5cec5a3af6ea65ddcb29aafee87f17`). Its homepage matched the pre-release site.

- **2026-12-31 · Dashboard v2026.242** — EC2 deployed `a1f5020` (#241) from rollback point `c67e258`. The Airbnb Listing Guide now tracks guest interaction separately from common area access, preserves progress across gallery changes and updates clipboard behavior and photo export folders. Earlier photo changes without evidence of prior completion may still need manual review.
- **Verification** — The owner confirmed smoke tests passed. Live HTML, JavaScript and CSS matched the build. The anonymous session endpoint returned HTTP 401 JSON. Production was clean with active Nginx and PHP-FPM. Doctrine remained at 279/279 through `Version20261231000100`, with zero pending or unavailable versions. Preflight verified S3 metadata for `owners2_dashboard_2026-12-30-04-24.sql` (4,243,787 bytes, 10:24 UTC).
- **Scope** — No migrations, backfill, local database refresh, mobile or website publishing, or activation changes. The build completed with warnings. npm reported 75 findings, including one critical.

- **2026-12-31 · Dashboard v2026.240** — EC2 deployed `c67e258` from rollback point `3bd2a8a`. Includes property details improvements (#237) and saved unit identity in Unit Brief exports (#239). Preview credential renewal (#238) is local only.
- **Verification** — The owner confirmed smoke tests passed. Live dashboard HTML, JavaScript and CSS matched the build. The anonymous session endpoint returned HTTP 401 JSON. Production was clean with active Nginx and PHP-FPM. Doctrine remained at 279/279 through `Version20261231000100`, with no unavailable versions. S3 metadata confirmed `owners2_dashboard_2026-12-30-04-24.sql` (4,243,787 bytes, 10:24 UTC).
- **Scope** — No migrations, backfill, local database refresh, mobile publishing, website publishing or activation changes. The build completed with warnings. npm reported 75 findings, including one critical.

- **2026-12-30 · #235** — Both dashboard domains served v2026.236 (`3bd2a8a`, rollback `c6041c0`). Clean checkout, active Nginx, 279/279 migrations unchanged. Latest preflight backup listed on Dec 30 at 04:24 UTC. Build warnings included 75 npm findings, one critical. No mobile or website publishing.
- **Xifra activation** — Graph accepted one synthetic branded test (HTTP 202) and the owner confirmed receipt and appearance. Automatic sending started at `2026-12-31T02:56:58Z` (Dec 30, 21:56:58 Cancún). Graph authentication and Admin 1 verified. The live PHP-FPM listener accepted all three units in memory and rejected a control unit, existing events, unknown origins, future times and times at or before cutover. No historical scan or replay. To pause, disable sending per the [runbook](docs/api/dashboard-notifications.md#xifra-reception-mail) under owner authorization before reverting code.

- **2026-12-30 · #232** — Server and desktop v2026.233 (`c6041c0`) deployed from `a996ba7`. Both Condo Brief and Airbnb progress routes resolved 5aLia as condo 3. The owner confirmed smoke tests passed and the downloaded ZIP contained all seven shared photos. Production was clean, Nginx active and Doctrine unchanged at 279/279. No backfill, local database refresh, mobile publishing or website publishing. The build completed with warnings. npm reported 75 findings including one critical.

### Listing editor rollout and hotfix

- **2026-12-30 · #230** — Server and desktop v2026.231 (`a996ba7`) fixed the listing load failure found during #229 smoke testing. The deployed controller returned HTTP 200 with `{}` for empty unit and condo drafts. Unauthenticated access returned 401. The dashboard served the expected commit, the checkout was clean, Nginx and the website delivery timer were active, and the owner confirmed smoke tests. No further migration or backfill. Reverting to `e400cfc` would restore the empty-draft bug.
- **2026-12-30 · #229** — Server and desktop v2026.230 (`e400cfc`) enabled the Airbnb listing editor. Migration `20261231000100` created `airbnb_listing_draft` (279/279). Preserve populated drafts on rollback. The previous desktop revision was `d4d730a`. The pre-release backup was `owners2_dashboard_2026-12-30-04-18.sql`. The post-migration backup `owners2_dashboard_2026-12-30-04-24.sql` matched S3 by size and SHA-256 and was imported into Docker `owners2_dev` before #230. Local verification found 279 migrations and zero drafts.
- Neither release published mobile or the website. Both desktop builds completed with warnings. npm reported 75 findings including one critical.

### Earlier server release

- **2026-12-30 · #226** — Server and desktop v2026.228 deployed at `d4d730a` from `94bb409`. The dashboard served the expected commit, Git was clean, Nginx was active and the owner confirmed smoke tests. The photo API returned 401 without authentication. Website delivery timer active, last run successful. No mobile or website publishing. The build completed with warnings and npm reported 75 findings including one critical.
- Doctrine applied `20261229000100`, `20261229000200`, `20261229000300` and `20261230000100` (278/278). Verified expanded checks and listing guide foreign key. Counts held at 28 layouts, 250 condo areas, 83 photo assets, 249 variants and 20 channel selections. Before reverting to `94bb409`, review any new configuration values and saved guide progress against the rollback guards.
- Verified pre-release backup `owners2_dashboard_2026-12-30-02-58.sql` and post-release backup `owners2_dashboard_2026-12-30-03-05.sql`. The downloaded post-release copy matched S3 by size and SHA-256. Local refresh deferred because development servers were active.

### Previous server and mobile release

- **2026-12-28 · #224** — Server and dashboard `94bb409` deployed from `c5def69`. Both login pages matched the build, unauthenticated session checks returned 401, Nginx was active and the checkout was clean. The website delivery timer remained active and its last run succeeded. No website publishing. npm reported 74 findings including one critical.
- Doctrine remained at 274/274. No migration, backfill or local refresh. Latest verified backup at preflight was `owners2_dashboard_2026-12-27-19-16.sql`. Server rollback point is `c5def69`.
- **Mobile v2026.226** — Published build `1798443482103` from `94bb409` to app.myhausin.com, supporting files first and no-cache index last. CloudFront invalidation `I5IEPQU96RV4LFY601ZL57ACQM` completed. Verified five clean routes, legacy /m/v2, manifest, JS, CSS and unauthenticated session rejection. Owner confirmed desktop and mobile smoke tests. Mobile rollback point is v2026.212 (`6489c5a`). Follow [rollback instructions](DEPLOYMENT.md#5-rollback) for either target.
- **Utilities at deployment.** Production Graph authentication and folder access succeeded. The first [read-only preview](docs/api/dashboard-notifications.md#production-utility-preview) found zero eligible emails. See [the register](#pending-production-activations) for later reviews. No import, Outlook acknowledgement, checkpoint or production polling schedule. Power Automate flows unchanged.
- **Xifra at deployment.** Automatic sending was disabled and manual Copy remained available. Utility activation does not authorize Xifra delivery.

- **2026-12-28 · #223** — Deployed server and dashboard `c5def69` from `9a670f2`. Clean checkout, active Nginx, both login pages matched the build and unauthenticated session checks returned HTTP 401. The delivery timer was active and its last run succeeded. All four visitor variants rendered as the worker user without submitted free text. The owner confirmed smoke tests. npm reported 74 findings including one critical.
- Doctrine remained at 274/274. No migration, backfill or local refresh. Latest verified backup at preflight was `owners2_dashboard_2026-12-27-19-16.sql`. For rollback restore `9a670f2` and preserve the queue and delivery credentials.
- No mobile or website publication. Before deployment all 27 Amplify files matched the indexing-enabled website build. The preview allowed indexing at review time.

- **2026-12-27 · #221** — Server and desktop deployed at `9a670f2` from `b94988f`. Both dashboard login pages matched the build, session checks returned 401 without credentials, Nginx was active and the checkout was clean. Owner smoke tests passed. Build warnings remain, including 74 npm findings (one critical). Mobile and website publishing were skipped.
- Doctrine reached 274/274 with `Version20261228000100`. Verified nullable `unit.common_area_code` (VARCHAR 255). For code rollback return to `b94988f` and preserve the column, saved codes and private media.
- Verified S3 backups `owners2_dashboard_2026-12-27-18-52.sql` before deployment and `owners2_dashboard_2026-12-27-19-16.sql` after smoke tests. The downloaded post-release copy matched S3 by size and SHA-256.

- **2026-12-27 · #218** — Deployed desktop and server `b94988f` from `d120ec3`. Both dashboard hosts verified, checkout clean, Nginx active, 273/273 migrations. No mobile or website publishing. Preserve the three additive migrations, private media and populated tables on code rollback.
- Activated Admin property management with the production database guard, private role and desktop build switch. Imported unit 1 and condo 3, verified all 60 files for 20 photos, then added 27 suggested layouts and 24 unanswered condo profiles. Original unit and condo rows matched the baseline. Repeat preview complete, recovery queues empty, owner smoke tests passed. 23 suggestions need manual completion.
- Verified S3 dumps `owners2_dashboard_2026-12-27-02-36.sql` before deployment and `owners2_dashboard_2026-12-27-03-04.sql` after backfill. The downloaded latter copy matched SHA-256. Local refresh deferred while development servers were active.

- **Production checkout:** `/home/ubuntu/owners2_main`
- **Connected website preview and email delivery** — On 2026-12-27 the owner published the separate Amplify build from `d120ec3`. Both forms saved inquiries. Microsoft Graph accepted all four messages on the first attempt and the owner confirmed receipt in both mailboxes. Inbox synchronization remains disabled. See the [release record and rollback](docs/website-inquiries.md#connected-preview). No Wix, DNS or mobile changes.
- **Server release including #214** — On 2026-12-27 EC2 deployed `d120ec3` on clean main. Both dashboard domains served the expected SHA and returned HTTP 200 on health checks. Nginx and PHP-FPM were active. The owner confirmed desktop smoke tests. React compiled with warnings. npm reported 74 findings including one critical.
- Doctrine reached 270/270 after `Version20261227000100` and `Version20261227000200`. Verified all five tables, initial checkpoint, mail foreign key and POST route. The initial server deployment left intake closed and omitted Graph activation, mobile and website publishing and Wix changes. Mobile remains on #211. For server rollback use `6489c5a` and preserve both migrations’ tables.
- Verified S3 backups `owners2_dashboard_2026-12-27-00-28.sql` before deployment and `owners2_dashboard_2026-12-27-00-35.sql` afterward. The local post-release copy matched S3 by size and SHA-256. Docker refresh deferred because dashboard and website servers were running.
- **Server and mobile release #211** — On 2026-12-23 (America/Cancun), EC2 deployed `6489c5a` on clean main. Both desktop domains served the build. Nginx and PHP-FPM were active. Migration `Version20261223000100` created both session tables before activation. Doctrine reported an implicit-commit deprecation. All four indexes and 268/268 migrations were verified. The frontend compiled with warnings.
- Mobile **v2026.212** combined #207, #209 and #211. Supporting files preceded the no-cache index. CloudFront invalidation `I2TI5VH71FBPO8YSO9VGZC47NP` completed. Live routes and assets matched EC2. The owner confirmed desktop enrollment, mobile smoke tests, iPhone login persistence after reopening and the device listing in User Management.
- Rollback points are server `23a9288` and mobile `e010973` (v2026.184). Retain both new tables and account for outstanding tokens as described in the [session runbook](docs/operations/device-sessions.md). The post-release backup was verified against S3. Local refresh was deferred because feature servers were running.
- **Earlier release #209** — On 2026-12-23 (America/Cancun), EC2 deployed `23a9288` on clean main. Rollback point `9d7a57c`. Both desktop domains served the expected build and returned HTTP 401 for signed-out My Tasks API requests. Nginx was active and the owner confirmed desktop smoke tests passed.
- The frontend compiled with warnings. Doctrine remained at 267/267. No migration, historical adjustment or local database refresh. Mobile publication was deferred until #211 for both #207 (shared Shuttle editor) and #209 (Admin Inicio, Mis Tareas and Agenda).
- **Earlier release #207** — On 2026-12-22 (America/Cancun), EC2 deployed Shuttle summaries and WhatsApp copying at `9d7a57c` on clean main. Rollback point `37247d6`. Both desktop domains served the expected build and returned HTTP 401 for signed-out Agenda API requests. Nginx was active and the owner confirmed smoke tests passed.
- The frontend compiled with warnings. Doctrine remained at 267/267. No migration, historical adjustment or local database refresh. Mobile publication was deferred to the next feature release. The shared editor shipped on mobile with #211.
- **Earlier release #205** — On 2026-12-21 (America/Cancun), EC2 deployed Portfolio Performance at `37247d6` on clean main. Rollback point `f26655a`. Both dashboard domains served the expected build and returned HTTP 401 for signed-out report API requests. Nginx was active and the owner confirmed smoke tests passed.
- The frontend compiled with warnings. Doctrine remained at 267/267. No migration, historical data changes, local database refresh or mobile publication.
- **Earlier release #203** — On 2026-12-20 (America/Cancun), EC2 deployed `f26655a` on clean main. Rollback point `760a6d6`. Both dashboard domains served the expected build, Nginx was active, Symfony registered manual Airbnb creation and commission lookup, and the owner confirmed smoke tests passed.
- Doctrine remained at 267/267. No migration, historical recalculation or local database refresh. Mobile publication was deferred by request. The shared form changes will ship with the next mobile build.
- **2026-12-30 · Airbnb import verification (#199 and #201)** — The owner confirmed automatic structured reservations are importing correctly in production after removing `dryRun` and setting the legacy flow delay to 15 minutes.
- **Earlier release #201** — On 2026-12-20 (America/Cancun), EC2 deployed `760a6d6` on clean main. Nginx was active, the dashboard served the expected build, both Airbnb POST routes matched and the owner confirmed smoke tests passed. Rollback point `780a0d5`. Keep the structured flow in preview if reverting.
- Doctrine remained at 267/267. No migration, backfill, local database refresh or mobile publication. The staging table held 1,152 distinct confirmation codes across 1,152 rows, with zero structured imports. Power Automate was unchanged during deployment.
- **Earlier release #199** — On 2026-12-19, EC2 deployed `780a0d5` on clean main. Nginx was active, Dashboard returned HTTP 200, Symfony matched the POST route and the owner confirmed smoke tests passed. Mobile stayed on v2026.184.
- Doctrine reported 267/267 migrations. All 16 new columns were nullable and the original fields of 1,149 staging rows matched. The listing ID backfill preserved four IDs and added 33. All 37 calendar mappings were unique. The other 15 units had no calendar URL.
- Verified S3 backups `owners2_dashboard_2026-12-19-02-09.sql` before deployment and `owners2_dashboard_2026-12-19-02-14.sql` after backfill. The latter matched the download by size and SHA-256. The local Docker refresh verified 267 migrations, 1,149 staging rows and 37 unique IDs. For rollback, restore application revision `c8e8b2d` and retain the added columns and mappings.
- **Earlier releases #194 and #196** — On 2026-12-19, EC2 deployed the desktop dashboard and My Tasks updates at `c8e8b2d`. The checkout matched `origin/main` and was clean. Nginx was active, Dashboard and My Tasks returned HTTP 200, the anonymous tasks API returned 401 and the owner confirmed smoke tests passed. Mobile stayed on v2026.184.
- Doctrine applied `Version20261219000100` through `Version20261219000400` (266/266, none unavailable). All four original tasks retained their prior field values. Before reverting to `3d23356`, pause task changes and review Waiting tasks, active series, reserved occurrences and pending completions per [My Tasks](docs/api/my-tasks.md). Retain the schema and history.
- Verified pre-release backup `owners2_dashboard_2026-12-19-00-31.sql` (3,886,541 bytes). After smoke tests, verified `owners2_dashboard_2026-12-19-00-36.sql` (3,889,875 bytes) by size and SHA-256 and refreshed idle local `owners2_dev`. All 266 migrations and task counts matched production.
- **Earlier release #189** — On 2026-12-18, EC2 deployed `3d23356` for dashboard conflicts, inactive-unit iCal filtering and Airbnb review reporting. The checkout matched `origin/main` and was clean. Nginx was active, the dashboard and Reviews returned HTTP 200, and the anonymous Reviews API request returned 401. The owner confirmed smoke tests passed. Mobile stayed on v2026.184.
- The S3 backup `owners2_dashboard_2026-12-18-03-11.sql` passed timestamp and size checks (3,869,316 bytes). Before switching reports, the staged release applied `Version20261218000200` and `Version20261218000300` for optional stay dates and guest names. Doctrine reported 262 of 262 migrations executed, none unavailable.
- The [backfill](DEPLOYMENT.md#airbnb-ratings-backfill-before-the-first-ratings-only-release) added 15 ratings and preserved the original row (16 unique IDs total). The post-deployment preview matched all 15 published notifications with zero missing, invalid or conflicting records.
- To roll back #189, rebuild and publish `64fedbb` following DEPLOYMENT.md. Preserve the ratings and nullable columns.
- **Earlier release #187** — On 2026-12-18, EC2 deployed My Tasks and the desktop dashboard redesign at `64fedbb`. The checkout was clean and matched `origin/main`. Nginx was active, the dashboard returned HTTP 200 and the owner confirmed smoke tests passed. Mobile stayed on v2026.184.
- Doctrine applied `Version20261218000100` and reported 260 of 260 migrations executed with none unavailable. All three foreign keys on `my_task` were present. The pre-deployment S3 backup `owners2_dashboard_2026-12-18-01-21.sql` passed timestamp and size checks (3,866,279 bytes).
- To roll back #187, rebuild and publish `646beae` following DEPLOYMENT.md. Keep `my_task` and its history. The migration deliberately blocks reversal.
- **Previous server release #185** — On 2026-12-17, EC2 ran `646beae` on a clean main synchronized with origin. Nginx was active and the owner confirmed desktop smoke tests passed. Server rollback point `e010973`. No mobile publication.
- Doctrine reported 259 executed and available, none pending or unavailable, through `Version20261217000100`. The pre-deployment S3 backup `owners2_dashboard_2026-12-17-00-53.sql` was verified by timestamp and size (3,850,953 bytes).
- Production showed both Client rates, 18.5% and 15.488%, with zero tax. The migration only added configuration. Retrospective changes to unreported stays require separate review and authorization.
- Mobile **v2026.184** combined payments, notifications and worker note changes (#182) with automatic refresh and version display (#183). S3 received supporting files first and `index.html` last with `no-cache`. CloudFront invalidation `IARN65DRVS646DXJLTE8H0AUMV` completed.
- At release #183, the public root, index, cleanings, payments and notifications returned the EC2 version, commit and build timestamp `1797407569928`. Both `main.a8766e16.js` and `main.26787b80.css` returned HTTP 200. The owner confirmed iPhone smoke tests passed.
- **Next mobile release** — verify automatic upgrade from this version on an existing Home Screen installation, including session and route preservation and deferral while editing a draft.
- **Earlier rollback points** — EC2 was at `fa72052` before #183 and `1f95bc2` before #182. Previous mobile build `21a338a` used S3 index version `Wf_APfPyuhus.Id3WwI_yQIKfXI7IzWp`. Follow DEPLOYMENT.md and reload manually when reverting to a pre-versioned build.
- **Earlier verification (#180)** — All 13 configured front desk unit IDs matched active production units. Live notification creation awaits a qualifying reservation.
- **Release verification (#176):** The five-migration rehearsal matched historical Charged and normal-rate values on all 833 eligible cleanings. In production, category 21 was the sole qualifying Servicios Externos category.
- **Stripe configuration:** The owner verified that a live alert’s paid and net amounts matched Stripe after release #173. The owner created the live destination. PHP-FPM accepted a correctly signed ignored event and rejected an invalid signature. The recipient is enabled Admin 1. PHP-FPM can read the restricted API key. The deployment account has read-only access to the protected production override.
- **Deferred findings (#166):** A failed unit-calendar save can reset draft edits. Historical Owners2 blocks stored by reason can count toward dashboard arrivals and occupancy. The December 2026 production check found zero such arrivals.
- **Accepted issue (#162):** In Admin Agenda, Salidas counts departures but lists cleaning records. A standalone checkout without a cleaning can be absent from the list, and a manual cleaning can appear on a day with zero departures. The owner accepted this for release.
- **Safety recovery:** production WIP was archived and retained in stash `pre-deploy-production-wip-2026-09-16`; do not reapply it without review because its intended behavior is now reconciled in Git.

Release #155 adds Shuttle to Service Jobs. Production category 23 was verified as Shuttle. Jobs may be unassigned. New Shuttle assignments require an active Shuttle provider serving the unit city or Both. Backend: 250 passed, 11 skipped. Frontend: 299 passed. The production build compiled with warnings.

Release #153 updates Axios, React Router and development tools. The reported npm audit fell from 93 findings to 85 (5 critical to 1). The remaining critical finding involves websocket-driver through SockJS in the development server. Backend checks passed (238 passed, 11 skipped). All 298 frontend tests passed and the production build compiled with warnings.

Release #151 updates desktop dashboard cards, cancellation review, monthly software-expense warnings, and provider occupation choices. Release checks passed with 238 backend tests passed and 11 skipped, all 298 frontend tests passed, and a successful production build with warnings.

Release #149 adds high-priority Airbnb reservation_change_requested notifications through the existing authenticated intake. It validates date/guest change flags and applicable metadata, preserves existing duplicate/conflict semantics and links to Airbnb for manual handling. Only notification metadata is stored; reservations and financial records are not changed. No migrations, dependencies, configuration changes or mobile publishing. Backend: 238 passed, 11 skipped, 1,979 assertions. Full frontend: 296 passed, one five-second Service Jobs scheduling timeout. Isolated Service Jobs rerun: 7 passed, scheduling exceeded five seconds and allocation exceeded fifteen seconds. Service Jobs source/tests are unchanged. New notification tests, PHP syntax and whitespace checks passed; production build compiled with warnings. Owner confirmed production smoke tests, intake, same-ID duplicate retry, High priority, applicable change comparisons and correct Review link. Automated-test limitations remain recorded.

Mobile V2 in production supports administrators and enabled Cleaner employees. Cleaning work retains city scope and employee-specific unit exclusions. Service Jobs use explicit active provider/employee assignment independently of cleaning-city scope. Cleaner completion remains self-only. Manager and Handyman mobile access remain disabled.

Mobile V2 remains a clean restart. Installed-app and old `/m/*` entry points enter Mobile V2, while pre-V2 Client, task, cash, unit-detail, and inventory workflows remain unsupported until they are rebuilt.

## Verification baseline

- Backend service suite: 28 tests, 85 assertions passed for the current release.
- Focused Mobile V2, login-routing, alerts, formatters, and branding frontend suite: 51 tests passed.
- Symfony service-container validation passed in development and production modes.
- Optimized frontend production build passed.
- The legacy frontend `App.test.js` cannot resolve `react-router-dom` in the current Jest setup; this is a known test-harness issue.
- The frontend dependency tree still reports deprecated packages and security advisories; do not run forced production upgrades.

## Local development

Use `LOCAL_DEVELOPMENT.md` as the authoritative setup guide.

- React: `http://localhost:3000`
- Symfony: `http://127.0.0.1:8001`
- MySQL: `127.0.0.1:3308`, database `owners2_dev`
- Mailpit: `http://127.0.0.1:8025`

Use the approved local snapshot. Never connect local code to production. Load local fixtures with `--append` when retaining snapshot data.

Expired, unconfirmed Holds are normalized to `Expired` with zero monetary amounts by booking status refresh, recalculation and the existing expiry command. Monthly slices exclude expired Holds. Expiry timestamps remain available for audit; no production schedule changes or historical backfill were performed.

## Known risks

- [Device sessions](docs/operations/device-sessions.md) are live. Production remote logout and the full 72-hour idle interval remain unverified.

- Owner-reported frontend dependency audit during #131 deployment: 75 vulnerabilities (10 low, 16 moderate, 44 high, 5 critical). Advisory details and runtime/build reachability remain unreviewed. Dedicated dependency-security work is planned.

- The 234 historical migrations cannot reliably build a clean database from zero.
- The production-derived schema is not fully synchronized with current Doctrine mappings; schema-update SQL may include unrelated destructive changes.
- Production cron commands previously observed do not all match current command names, and booking-status updates appear scheduled twice.
- The external Airbnb email sender's identity, authentication, monitoring, and replay behavior still require confirmation.
- Email-import, iCal, reconciliation, and several financial/report paths still need stronger automated coverage.
- S3 document endpoints and report/email workflows can perform external writes even when UnitMedia listeners are disabled locally.
- Some public report endpoints require a dedicated access-control review.
- Several feature generations and data models overlap; low usage or an empty table is not evidence that removal is safe.

## Completion integration — production active

Release #135 deployed Entra-authenticated completion delivery at `5696896`
(migration `Version20261203000200`, applied in production). Each completion has
its own event ID, retries keep that ID, and Admin completions are suppressed.
Production delivery is enabled using `/etc/owners2/completion-notifications.env`
(root:www-data, mode 0640). The retry job in
`/etc/cron.d/owners2-completion-notifications` runs every five minutes as www-data
in America/Mexico_City server time; journal evidence confirms scheduled invocation.
Cleaning 1114 delivered on attempt 1 without [TEST]. The owner verified Admin
suppression by completing a cleaning and receiving no message. Service Job
notification delivery and failure-retry/recompletion remain unverified in
production. No synthetic production records require cleanup. See
`docs/api/completion-notifications.md`.

## Notification refinement — production release #141

Release #141 (`7b7b813`) compacts notification rows/banners and the teal panel
header, adds the shared guest-review draft copy action, and enables notifications
throughout Admin desktop routes using one persistent host. Navigation preserves
polling and arrival state. No backend/schema or external integration changes.
Production deployment and owner smoke checks were verified on 2026-12-05
(America/Cancun).

## Current priorities

1. Verify production-critical operations read-only: Airbnb email sender, cron command names/logs, iCal freshness, and duplicate booking-status schedules.
2. Expand tests around Airbnb imports, iCal parsing/reconciliation, holds, and financial/housekeeping side effects.
3. Repair the frontend Jest/router test harness without forced dependency upgrades.
4. Begin low-risk UI cleanup and record owner decisions for features classified **Review** or **Removal candidate**.
5. Consolidate duplicate implementations only after remaining behavior has contract tests.
6. Retire tables and historical data last, with exports, focused migrations, backups, and rollback plans.

## Release process

```text
short-lived branch
-> pull request into main (squash merge)
-> local/staging verification
-> explicit manual production deployment
```

Merging into `main` does not deploy automatically. Before deployment, inspect the production working tree. If it is dirty, stop, archive the changes, reconcile intended behavior into Git, and only then clean the checkout. Confirm the backup, exact target commit, migration plan, rollback plan, and explicit authorization before running `bash deploy.sh`.

Before each pull request into `main`, update `FEATURE_INVENTORY.md` for any feature that was kept, retired, or materially redesigned, and update the production commit in this file after the deployment is verified.

After deployment, verify the Git revision, Nginx state, migration status, login, Bookings, and Housekeeping/Cleanings. Retain safety artifacts until the release is confirmed stable.

## Decisions still needed

The owner should mark each as **keep**, **remove**, or **unsure** before cleanup:

- Social Posts and Social Calendar
- Settings placeholder
- Housekeeping Laundry
- Unit onboarding inventory
- Unit Purchase Lists and Catalog
- Contracts
- Public Share Links
- Occupancy Watch/Report
- Airbnb Payout Reconciliation
- Santander/Accounting Import
- Mobile employee/client workflows
- Private Reservation staging/sync

## Money-sent notifications — production release #145

Release #145 (`eae8401`) adds informational, normal-priority Airbnb money_sent intake
and shared homepage/bell/banner presentation. Resolution IDs identify events; retries
use existing 200/409 semantics. Metadata, including nullable stays and MXN amount,
is retained without creating financial records or linking reservations. No
schema, Telegram or existing review behavior change. Owner confirmed production
intake, identical-payload same-ID duplicate retry and both notification surfaces
on 2026-12-05 (America/Cancun). Release review itself invoked no live integrations.

Money Sent integration incorporates origin/main 3a22557 (homepage release #143
and release documentation). MoneySentDetails is used by NotificationList for both
notification surfaces; the released controller/poller and HK attachment-retry
implementation are unchanged. Combined verification: 295 frontend tests passed
across 53 suites; 234 backend tests passed with 11 guarded skips.
