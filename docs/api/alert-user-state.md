# Per-user alert interaction state

## Scope

Service-payment alerts use `alert_user_state`. Read and dismissed timestamps
belong to the authenticated user and a domain-independent occurrence key. Both
dashboard domains and dashboard-alert API consumers, including Mobile V2, respect
that user's dismissals. Conflict, unpaid-reservation and review paths are unchanged.

Payment calculations remain the authority for resolution. A qualifying payment
removes its missing-payment condition for everyone on the next fetch. Interaction
actions never change financial data or bookings. No resolved history or inbox is
introduced. Reading alone does not dismiss; dismissal does not imply read.

## Identity and recurrence

- Missing: `service-payment:missing:<service>:<unitId>:<YYYY-MM>`, with service
  `cfe`, `hoa`, `internet` or `water`. Due-soon and overdue are one occurrence.
- Mismatch: `service-payment:mismatch:<service>:<unitId>:<YYYY-MM>:<fingerprint>`,
  with service `hoa` or `internet`. Fingerprint is the first 16 hex characters of
  SHA256 of `expected:paid`, each formatted to two decimal places. Changed amounts
  are a new occurrence.
- New periods, units and services are distinct. An identical missing-payment
  condition returning in the same period retains its dismissal, for example
  after deleting a payment. Reopening generations require later source events.

## API

`GET /api/alert-states` and `POST /api/alert-states` require an authenticated Manager
or Admin, matching dashboard alerts. Integration accounts remain restricted by the
existing user checker. These rows have no generic API Platform resource.

POST accepts only `action` (`read` or `dismiss`) and `keys` (1–200 supported keys):

```json
{"action":"dismiss","keys":["service-payment:missing:internet:42:2026-11"]}
```

Unknown fields, including client-supplied owners, are rejected. The complete batch
is validated before writing. The authenticated user owns all writes and reads.
Historical valid keys are allowed for browser imports. Retries preserve the first
interaction times. Future alert families must add explicit key/validation rules.

Responses contain `userId` and `states`, an object keyed by occurrence key. Each
value contains nullable `readAt` and `dismissedAt` UTC timestamps, formatted
`YYYY-MM-DD HH:mm:ss`. Responses are private and non-cacheable. Dashboard alerts
include `occurrenceKey` and `readAt`, excluding the current user's dismissed service
occurrences. Other alert families are not filtered by this table.

Desktop state refreshes on mount, focus/visibility and same-page updates. There is
no push delivery: other devices see saved state on their next fetch. The hook
exposes read support; the future dropdown is not connected yet.

## Recovering browser dismissals

Legacy `dashboard:dismissedAlerts` storage was shared by accounts in a browser
origin. Ownership cannot be established retrospectively. After deployment:

1. Open the old domain in the original browser/profile.
2. Check that the logged-in account is the intended owner.
3. Choose **Importar descartes de este navegador** and confirm only if those
   dismissals belong to that account. Shared-browser users can decline.
4. Reload the new domain with the same account and verify the imported state.

Import never runs automatically. Missing-payment IDs normalize across escalation
and billing periods. Mismatch IDs import only when an active server alert supplies
its current fingerprint: old IDs stored no amount, so confirmation applies to the
current discrepancy. Unrecognized, conflict and unpaid-booking IDs are excluded.
Source browser storage is retained. Imports batch at 200 keys and can be retried
after partial failure. Failed saves leave alerts visible with an error and retry.
The new origin cannot access old-origin storage: recover before releasing the domain.

## Migration and rollout

`Version20261130000000` creates only `alert_user_state`, with composite primary key
`(user_id, occurrence_key)` and a cascading foreign key to `user.id`. Legacy tables
are preserved and not automatically imported; their historical schemas differ.
Do not use schema synchronization.

Apply migration before serving new code. Production rollout requires separate
explicit authorization, backup, SQL review and rollback checks in `DEPLOYMENT.md`.
Roll back code while retaining the additive table; the down migration intentionally
refuses destructive history removal. Old code resumes browser dismissal behavior;
a later redeployment reuses saved state.

Tests use synthetic SQLite data and an empty disposable MySQL 8.0.43 container for
the actual migration, idempotency and FK cleanup. The opt-in test uses
`ALERT_STATE_DISPOSABLE_MYSQL_PORT`, rejects shared port 3308 and requires an empty
`owners2_dev`. Never target a snapshot or production.

Manual release checks: user A dismisses on the old domain and sees it hidden on the
new domain after reload; user B still sees it; read alone does not hide; payment
removes its alert; confirmed import and failed-save recovery work. Check Mobile V2
after its next fetch. Conflict migration, dropdown and review triggers are later releases.

## Local verification — 2026-11-30

- Full backend run: 110 tests, 607 assertions, 4 guarded integration tests skipped
  (106 passed). The separately opted-in disposable MySQL migration and controller
  check passed all 4 tests with 44 assertions.
- Full frontend run: 129 tests passed. After adding two integrated UI cases, the
  focused hook/card run passed all 12 tests. Existing React test console warnings
  remain in unrelated suites.
- Symfony container lint, both route registrations and Doctrine mapping checks
  passed. Targeted ESLint has no errors and retains six pre-existing hook warnings.
- Optimized frontend production build passed with existing lint, Browserslist and
  bundle-size warnings. No dependency upgrades were made.
- Shared local snapshot and production are unchanged. Authenticated browser smoke
  checks on both real domains remain pending deployment authorization.
