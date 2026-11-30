# Owners2 project status

Last updated: 2026-11-30

## Objective

Simplify and improve the existing Owners2 property-management platform through incremental, tested changes. Keep operational integrations and historical data intact while confirming which older features can be retired.

## Architecture

- **Backend:** PHP 8.2+, Symfony 7.3, API Platform, Doctrine ORM/DBAL, MySQL, JWT authentication.
- **Frontend:** React 19, React Admin 5, Material UI 7, Axios, Create React App/react-scripts 5.
- **Storage and integrations:** MySQL, AWS S3, email delivery, Airbnb email imports, Airbnb iCalendar feeds, PDF/report generation.
- **Local infrastructure:** MySQL 8.0.43 and Mailpit run through `compose.dev.yaml`; PHP and Node run on the Mac.
- **Repositories and documents:** this Git repository contains build/deploy source; supporting material may be stored in the OneDrive `HausIn_Portal` folder.

See `FEATURE_INVENTORY.md` for the evidence-based feature map and cleanup candidates.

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

## Dashboard domain transition

`feature/domainChange` implements service-alert read/dismiss state per user in the
database, with confirmed legacy browser recovery. An isolated MySQL migration
check passed; production rollout is pending. Conflict dismissal migration and the
notification dropdown remain future work. See [the contract and rollout checks](docs/api/alert-user-state.md).

On 2026-11-28, `dashboard.myhausin.com` was enabled alongside `dashboard.owners2.com` on the existing production application and database. Both domains passed TLS, page/static-asset, and unauthenticated API checks; mobile redirect availability also passed. No application deployment, database change, or Power Automate migration was performed. Authenticated workflow checks remain pending. Keep the old domain operational until flows, calendar references, mobile backend configuration, and existing links have been assessed and migrated. See [the activation record and rollback procedure](docs/operations/dashboard-domain-migration.md).

## Airbnb received-rating import — production active

PRs #119 and #120 deployed the ratings entity, import endpoint, preview and duplicate handling, optional Unit matching, and restricted Power Automate authentication on 2026-11-29 (America/Cancun). Both migrations are applied in production. The API hostname is active with valid TLS. The restricted production account passed login, preview, and access-denial checks. One real review was created and its identical retry returned the same ID without saving again. The owner confirmed the sole review-import flow is On and targets production with dryRun false. General application smoke tests passed. See [the import contract](docs/api/airbnb-review-ratings-import.md) and [activation record and rollback](docs/operations/review-ratings-release-plan.md).

## Current production release

- **Production checkout:** `/home/ubuntu/owners2_main`
- **Production server checkout last verified:** `b0c1fa8` — `Set explicit requireTld option for Airbnb review URLs (#120)`, including `Add Airbnb rating imports and restricted Power Automate access (#119)` (deployed 2026-11-29, America/Cancun. Rollback point `bb4b1c1`. Two migrations applied. Mobile publishing not required and not performed. See `DEPLOYMENT.md`.)
- **GitHub `main`:** `b0c1fa8` — `Set explicit requireTld option for Airbnb review URLs (#120)` (release target. Subsequent release-record commits are documentation only.)
- **Mobile frontend:** served through S3/CloudFront at `app.myhausin.com`; Admin and the controlled Cleaner pilot are deployed, with Mobile V2 as the only active mobile application.
- **Production server state after the latest deployment:** clean and synchronized with `origin/main`.
- **Nginx:** active
- **Doctrine migrations:** 244 executed, 244 available, 0 new, 0 executed unavailable. Latest `Version20261129000100` (verified after #119/#120).
- **Smoke tests:** owner confirmed general application smoke tests passed after #119/#120. API health returned 200, unauthenticated import 401, and root/phpMyAdmin 404. Restricted login and preview passed, unrelated authenticated routes returned 401, and real creation/duplicate checks passed.
- **Database backup:** automated backup `s3://owners2-db-backups/owners2_dashboard_2026-11-29-02-30.sql` (3,607,114 bytes) was listed before deployment. November 29 at 02:30 America/Mexico_City server time, 03:30 America/Cancun. Restore integrity was not tested.
- **Rollback point:** `bb4b1c1` — `Improve booking cancellations and basic table workflows (#115)`. Retain the additive ratings table on code rollback. Disable the provisioned integration account and stop its active flow before reverting restriction code, as described in the release plan.
- **Safety recovery:** production WIP was archived and retained in stash `pre-deploy-production-wip-2026-09-16`; do not reapply it without review because its intended behavior is now reconciled in Git.

PRs #119/#120 add review-rating imports and restricted integration authentication. Migrations `Version20261129000000` and `Version20261129000100` create the isolated ratings table and allow unmatched units. Backend checks passed with 101 tests passing, 3 skipped, and 540 assertions after the URL constraint fix. Frontend checks had 123 passing tests and one Service Jobs timeout, with all 5 Service Jobs tests passing alone. The production build compiled with warnings. Migration SQL was reviewed here, but execution was verified from owner-supplied production output. No dependency changes were introduced.

Mobile V2 in production supports administrators and the controlled Cleaner pilot. Verified Cleaner profiles receive only the cleanings page, are limited server-side to their assigned city (or both cities for `General`), and retain self-only completion authority. Manager access is not enabled.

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

## Known risks

- The 234 historical migrations cannot reliably build a clean database from zero.
- The production-derived schema is not fully synchronized with current Doctrine mappings; schema-update SQL may include unrelated destructive changes.
- Production cron commands previously observed do not all match current command names, and booking-status updates appear scheduled twice.
- The external Airbnb email sender's identity, authentication, monitoring, and replay behavior still require confirmation.
- Email-import, iCal, reconciliation, and several financial/report paths still need stronger automated coverage.
- S3 document endpoints and report/email workflows can perform external writes even when UnitMedia listeners are disabled locally.
- Some public report endpoints require a dedicated access-control review.
- Several feature generations and data models overlap; low usage or an empty table is not evidence that removal is safe.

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
