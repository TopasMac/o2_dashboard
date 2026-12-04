# Published-review notification release plan

Prepared for `feature/guestreview`, 2026-12-04 (America/Cancun). Local changes only;
no commit, push, PR, production deployment or production notification test is
performed by this plan.

## Release scope

- Extend the existing authenticated `POST /api/notifications/import` with
  `airbnb / review_published` for all ratings 1–5, always normal priority.
- Retain all agreed metadata in existing notification JSON. `unit_id`, `check_in`
  and `check_out` accept null; one known stay endpoint is retained independently.
  No unit-name resolution, permanent review entity or business-data write.
- Informational bell/banner presentation with rating, unit, guest and View review.
  Incomplete stays have no Stay line. Existing read/archive behavior is unchanged.
- Existing `/api/airbnb-review-ratings/import`, published rating records, other
  Airbnb imports and Telegram/completion delivery are unchanged.
- No schema migration, dependency change, credential change or cron change.
  Prerequisite: release #137's `Version20261204000100` notification tables and the
  existing configured production Admin recipient remain in place.

## Promotion and deployment

### Final local verification

Nullable-stay revision: 37 focused notification/header frontend tests passed.
Backend suite: 231 passed, 11 guarded skips, 1,883 assertions. The separate
disposable MySQL JWT/import/list test passed with 75 assertions. Container lint,
targeted ESLint and whitespace checks passed. The full frontend run passed
256/258 tests; two unchanged ServiceJobs tests failed, including a scheduling
timeout that also failed when run alone. Those failures remain a release-review
limitation; no ServiceJobs code or tests were changed for this feature.
The final optimized frontend build passed with existing lint, Browserslist and
bundle-size warnings.

1. Review the focused diff and recorded checks. On explicit instruction, commit
   and push the feature, then open a PR into `main` and squash merge after review.
2. Follow `DEPLOYMENT.md`: inspect the production checkout, stop if dirty, record
   the production commit as rollback point, confirm a current backup and the exact
   merged `main` target. Review any unrelated pending migrations before deployment;
   this feature itself introduces none. No production writes are authorized here.
3. Obtain separate deployment authorization. Use the documented server deployment
   procedure to deploy the exact approved commit, build desktop assets and verify
   clean checkout, target revision, Nginx and container configuration. This feature
   is desktop-only. Review mobile/S3 publishing requirements in `DEPLOYMENT.md`
   explicitly when approving the release; do not perform or claim mobile publishing
   automatically.
4. Keep the existing production login/account password and
   `DASHBOARD_NOTIFICATION_ADMIN_USER_ID`. Verify existing notification intake and
   review_received still operate. No local credentials or tunnel key belong in
   production configuration.
5. After deployment verification, configure the intended published-review flow to
   send the documented payload to
   `https://api.myhausin.com/api/notifications/import` with the existing production
   Bearer JWT. There is no `dryRun` field on this endpoint. Do not automatically
   change or enable any flow as part of this release.

## Owner-run production smoke test after deployment

The owner intends to test directly in production after deployment. Use an explicit
synthetic external ID and preserve the exact request for its duplicate retry.
Complete example and validation rules: `docs/api/dashboard-notifications.md`.

- Send a published review with rating 4, `unit_id: null`, `check_in: null`,
  `check_out: null`: expect 201/created. Notification retains all fields, has normal
  priority, and creates no separate review/rating record.
- Retry the identical payload: expect 200/duplicate with the same internal ID.
  Changed supplied metadata for that identity must return 409 without overwriting.
- Check dashboard banner and bell, read-only stars, correct review publication
  date, no Stay line, and View review URL. Banner dismissal must leave it unread;
  the existing bell visible-row rule then marks it read when actually displayed.
- With a distinct synthetic ID, verify a low rating still creates a normal
  informational notification. With another ID, verify a complete stay displays
  correctly. Partial stays should be accepted, retained and hidden from the UI.
- Verify existing review_received intake/UI and existing rating/Telegram flows
  retain their prior behavior. Do not invoke a live Telegram flow as a test unless
  specifically authorized. Archive synthetic notification fixtures when finished;
  do not delete retained history or touch real business records.

## Rollback

Before deployment, retain the actual previous production commit and normal release
safety artifacts. If rollback is required, coordinate the new flow first: old code
will reject `review_published`, so pause/repoint that caller only with authorization
and retain original emails/payloads for replay. Restore the approved previous code
using `DEPLOYMENT.md`, rebuild/re-publish affected assets as applicable, and repeat
smoke checks. Do not remove notification tables or payload history. No schema
rollback or data backfill is required; existing metadata remains intact. Preserve
existing rating import and Telegram configuration throughout.
