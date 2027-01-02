# Dashboard notifications — backend foundation

Release #137 deployed backend intake, the Admin dashboard bell and new-arrival
banners at `ff826fc` on 2026-12-04 (America/Cancun). The separate full history table is deferred. Existing calculated alerts, legacy notification paths,
Telegram and completion-delivery integrations are unchanged.

## Production activation — release #137

The owner verified server revision `ff826fc`, a clean checkout, active Nginx and
252 executed/available migrations with none pending or unavailable. Migration
`Version20261204000100` is applied. Rollback code is `5696896`; retain both additive
notification tables and recipient history. Coordinate the notification Power
Automate caller separately if rolling back to code without this endpoint.

Read-only account verification identified Pedro, enabled Admin user ID 1.
The owner authorized adding `DASHBOARD_NOTIFICATION_ADMIN_USER_ID=1` to the ignored
production `.env.local`, with a private backup before editing. A targeted Symfony
Dotenv check returned recipient 1, container validation passed, and the checkout
remained clean. No credentials are recorded here and no account/password change
was required for production activation.

Production intake was confirmed by notification ID 1, type `review_received`,
normal priority, assigned to Admin 1. Context and action link were intact; it was
active and already read, with an auto-archive deadline of 2027-01-03. The handover
reported no missing recipient state or duplicate event keys. This is not evidence
of a separate production duplicate-retry test. The owner subsequently confirmed
the notification UI checks passed after checks were requested for bell/link,
archive/restore and a new-arrival banner. Existing read records do not replay a
banner or increase the unread badge on reload.

Server/application smoke tests passed. No mobile publishing or production cron
change was required. Existing ratings and Telegram flows remain separate.
Release review used synthetic local tests only: 227 backend tests passed with
11 guarded skips; all 247 frontend tests passed. Disposable MySQL migration/JWT
checks passed with 62 assertions. Container, PHP syntax and whitespace checks
passed; the production build compiled with warnings.

## Production release #139 — verified

Deployed `7bf9d96` on 2026-12-04 (America/Cancun). The owner verified the exact
revision, a clean checkout, active Nginx, and 252 executed/available migrations,
none pending or unavailable. This release adds no migrations. Rollback code is
`ff826fc`; coordinate the published-review flow before rollback because that code
rejects review_published. Preserve inputs for replay and retained notification
history. No mobile publishing was required or performed.

After deployment, the owner confirmed published-review intake creation and UI
checks passed, then separately confirmed identical-payload retry returned a
duplicate with the same ID. Response bodies and notification IDs were not supplied
to this release chat. Synthetic-fixture archival was requested if applicable but
not separately confirmed. No additional production data cleanup is authorized by
this record.

Release verification: 231 backend tests passed, 11 skipped, 1,883 assertions;
disposable MySQL/JWT checks passed (75 assertions). The full frontend run passed
257/258 tests; the isolated Service Jobs rerun passed 7/9. Scheduling failed on
current main too (8/9 passed); the allocation test failed only in the feature
rerun, with Service Jobs code/tests unchanged. These failures remain a validation
limitation. Container, PHP syntax and whitespace checks passed; the production
build compiled with warnings. Release review invoked no live integrations.

## Storage and recipient

- `notification`: immutable normalized input, display title/message, priority,
  action link/label, email receipt and portal receipt timestamps (UTC).
- `notification_user_state`: composite key `(notification_id, user_id)`, nullable
  `read_at` and `archived_at`, plus `auto_archive_at`. Read and archive are independent.
- Unique event key: `(source, notification_type, external_id)`, case-sensitive.
- No generic API Platform resources, resolution state, or business-record writes.

Configure `DASHBOARD_NOTIFICATION_ADMIN_USER_ID` with the intended enabled Admin
user ID. Default `0` fails new intake with 503 rather than guessing a recipient.
An integration account cannot be the recipient, even with an accidental Admin role.
No accounts are created or modified. Recipient is server-selected, never supplied
by Power Automate or the browser. Notification and recipient creation are atomic.
A retry never reassigns the event when this configuration changes.

## Intake

`POST /api/notifications/import`, JSON and `Authorization: Bearer <JWT>`.
Uses the existing `/api/login_check` authentication. Admin or the existing dedicated
`ROLE_POWER_AUTOMATE` account may import. Its exact route/path/POST allowlist gains
this endpoint; rating import remains allowed. Integration credentials cannot access
notification lists or state, even with an accidental Admin role.

Existing `review_received` adapter, using synthetic sample values:

```json
{
  "source": "airbnb",
  "notification_type": "review_received",
  "external_id": "9900000000000000001",
  "guest_name": "Synthetic Guest",
  "unit_name": "Synthetic_Unit",
  "booking_dates": "15–27 Nov",
  "action_url": "https://www.airbnb.com/hosting/reviews/9900000000000000001/edit",
  "received_at": "2026-11-29T06:38:35+00:00"
}
```

All fields are required; unknown fields are rejected. IDs are digits-only strings
(maximum 64 characters). Guest/unit names allow 255 characters; booking dates are
display text, maximum 100. Source/type must match the selected adapter. Timestamp requires
seconds and a timezone, normalized to UTC. This `received_at` is **email receipt**;
the backend records a separate **portal receipt** when saving the new event.
URL must be the HTTPS `www.airbnb.com/hosting/reviews/<external_id>/edit` link with
no credentials, port, query or fragment. No URL is fetched by the backend.
Body limit is 16 KiB; strings are trimmed and control characters rejected.

The adapter generates `Guest wrote a review`, the guest message, `Write review`
action label and `normal` priority. Future types add explicit validation/display
adapters without introducing separate lifecycle tables. Clients do not supply
HTML, icons, recipient IDs or lifecycle timestamps.

| HTTP | Result |
| --- | --- |
| 201 | `created`, `persisted: true`, internal `id` |
| 200 | `duplicate`, `persisted: false`, existing `id` |
| 400 / 413 / 415 | Invalid JSON/object, oversized body, or non-JSON content type |
| 401 / 403 | Missing/invalid/restricted authentication, or insufficient role |
| 409 | Same identity with different normalized data; no overwrite |
| 422 | Validation errors; no writes |
| 503 | New event's recipient is unconfigured, missing, disabled or not an eligible Admin |

Identical normalized payloads are duplicates regardless of JSON field order or
equivalent timestamp offsets. Changed content conflicts. The unique index protects
concurrent intake; after rollback, the loser checks the committed record and returns
duplicate/conflict (or asks for a retry if no record is visible). Existing event
content, personal state, original receipt time and deadline remain unchanged.

## Admin API

All responses are `private, no-store`. Lists and state require Admin authorization
and use the authenticated user ID. No recipient/owner parameter is accepted.

- `GET /api/notifications?view=active&page=1&limit=25`.
  `view` is `active` or `archived`, page is 1–999999, limit 1–100.
  Returns `items`, `total` and `high_count` for that view, page/limit and `unread_count` across all
  active notifications. `high_count` includes read and unread High items across all pages,
  including older reviews displayed as High. Also returns recipient-scoped `latest_id`, the highest assigned
  notification ID including read/archived records, or 0 for an empty recipient.
  This arrival snapshot is captured before fetching rows; later inserts are picked
  up on the next fetch. Ordered by portal receipt descending, then internal ID
  descending. Page-based results may shift when new events arrive.
  Items include immutable payload, display/action fields and UTC ISO timestamps
  `email_received_at`, `received_at`, `read_at`, `archived_at`, `auto_archive_at`.
- `POST /api/notifications/state`:
  `{"action":"read","ids":[1,2]}`. Actions: `read`, `unread`, `archive`, `restore`.
  1–200 positive integer IDs; duplicates within the batch are harmless.
  Complete validation/ownership checks precede action writes. Any unavailable ID
  returns 404 without partially applying the batch. Owner spoofing is rejected.
  A successful action returns `{"status":"updated"}`; fetch to refresh counts.

Listing never marks items read. The bell submits only IDs visibly displayed
when opening/scrolling the bell. Read clears unread state without archiving;
unread clears `read_at`; archive preserves read state. First read/archive times
are preserved across retries. No action opens or resolves business records.

## Automatic archive

Initial deadline is **portal receipt + 30 days, including unread notifications**.
At or after the deadline, state is archived and excluded from active unread counts.
Content, original links and read state remain in the archived list.
Restoring an archived notification clears its archive timestamp and sets a fresh
30-day deadline from restore time. Repeated restore while active is a no-op.
Marking unread does not extend the deadline.

Expiry is materialized for the authenticated recipient during list/state requests,
and can also be processed globally with `php bin/console app:notifications:archive`.
This idempotent command only updates recipient archive timestamps. No production
cron is added or changed. Without a scheduler, elapsed deadlines become visible
on the next API request; it does not require the browser to remain open.

## Migration and validation

Focused migration `Version20261204000100` creates only these two tables and indexes.
No existing tables or historical rows are changed. User deletion cascades personal
state; notification content remains. Notification deletion is restricted while
recipient state exists. Application rollback retains both tables; down deliberately
refuses destructive history removal. Do not use schema synchronization.

Apply the reviewed migration before enabling intake or serving notification APIs;
then configure the intended recipient. Production requires separate authorization,
backup/SQL review and the procedure in `DEPLOYMENT.md`. The initial stage did not apply a shared local or production migration or change
accounts/flows. The separately authorized local activation is recorded below. Keep the existing intake and Telegram flows operational.

Fast synthetic checks:

```bash
vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \
  tests/Service/NotificationFoundationTest.php \
  tests/Controller/NotificationControllerTest.php \
  tests/Entity/NotificationMappingTest.php tests/Security/UserCheckerTest.php
```

Real migration/JWT checks use `tests/Controller/NotificationMysqlTest.php` with
`NOTIFICATION_DISPOSABLE_MYSQL_PORT` set to a separate, empty, disposable MySQL
8.0.43 database named `owners2_dev` on loopback. The test refuses ports 3306–3308
and non-empty databases. It overrides the test kernel connection to that explicit
port, uses only synthetic users/events, and never touches the shared snapshot.
Destroy that disposable container after testing. No live Power Automate, Airbnb,
Telegram, mailbox, calendar, email or S3 calls are needed.

Stage 1 verification (2026-12-04): backend suite completed with 226 passing tests,
11 guarded skips and 1,696 assertions. The separately opted-in disposable MySQL
migration/JWT lifecycle test passed with 62 assertions. Symfony container lint,
Doctrine mapping validation (without schema synchronization), PHP syntax and
whitespace checks passed. The disposable test container was removed. Shared local
and production databases were not migrated or used for these tests.


## Authorized local activation — 2026-12-04

The owner authorized the local migration and tunnel setup. The exact additive
migration was dry-run reviewed and applied only to `127.0.0.1:3308/owners2_dev`:
252 executed, none pending or unavailable. Local ignored configuration assigns
Admin user ID 1 (the sole eligible enabled Admin). The existing restricted
Power Automate account was retained with its password unchanged.

A temporary Cloudflare tunnel forwards through a loopback gateway that exposes
only POST login and POST notification import, requires a private
`X-Notification-Test-Key`, limits login to the integration email, bounds body
size/login attempts, and suppresses backend development exception pages. No
history/state API or other application route is exposed. Gateway/tunnel runtime
files are outside Git. URLs and the temporary header key are in the private
supporting file `HausIn_Portal/Local_Testing/dashnot/tunnel-access.json`; no password
is copied there. The tunnel URL is temporary and valid only while its process runs.

Local and public-tunnel smoke checks passed for endpoint isolation, test-key
protection, invalid-password login forwarding, Bearer authentication, creation,
duplicate retry and conflict rejection. A locally issued token for the existing
integration account was used privately for intake checks; no password was reset.
Synthetic event IDs `9900000000000000401` and `9900000000000000402` created local
notification IDs 1 and 2. They remain unread/active for Admin 1 with original
content and portal-receipt +30-day deadlines. No business records were changed.
The owner subsequently confirmed successful flow creation and identical-retry
deduplication for notification ID 3; see local credential reset below. No production action was performed.


### Local credential reset — 2026-12-04

After the previously supplied password failed direct and tunnel login, the owner
explicitly authorized a local-only reset. Only the password hash for local
`powerautomate@myhausin.com` (user 9) was changed; enabled state and restricted
roles were retained. New credentials were saved privately outside Git, and both
direct `/api/login_check` and the existing public tunnel returned HTTP 200 with
a restricted JWT. No production credential or account was accessed or changed.
The owner will manually update the Power Automate test flow; no browser flow edit
was performed. Other local flows using this account need the new local password.


## Stage 2 — Admin bell

The opt-in Admin dashboard bell consumes the recipient-scoped list/state APIs.
It supports Active/Archived, icons by type, retained HTTPS links, archive/restore,
server-paged scrolling and an unread-active badge. Only genuinely visible rows
are submitted for automatic reading; archive and action-link access do not resolve
business work. The bell does not change intake, Telegram or existing alert paths.
See `docs/ui/IMPLEMENTATION_STATUS.md` for layout, refresh and keyboard behavior.

Local browser checks with eight new synthetic notifications confirmed that only
the first six visible rows were read initially, two remained unread until scroll,
and archive/restore retained the original action link. All ten explicitly synthetic
local fixtures (including the earlier tunnel checks) were archived after verification,
retaining history. The owner’s flow notification ID 3 remains active. No real Airbnb
link was followed, no live flow was invoked for stage 2, and no production action
was performed. Stage 2 introduces no further schema migration.


Stage 2 validation (2026-12-04): all 14 focused notification/header tests passed.
The full frontend run passed 234/235 tests across 43/44 suites; one unchanged
Service Jobs scheduling test exceeded its 5-second timeout. All nine Service Jobs
tests passed on an isolated rerun with unchanged timeouts. The final optimized
production build passed with existing lint/Browserslist/bundle-size warnings.
Targeted implementation ESLint and whitespace checks passed. Browser checks
verified the six-row scroll/read boundary, retained archive links, restore,
keyboard focus return, and exactly one live bell despite the existing nested
shells. No commit, push, PR or deployment was performed.


## New-arrival banner

The existing list API now supplies `latest_id` for new-event detection; it remains
Admin-only and recipient-scoped. No intake or schema change is required. New
unread active arrivals detected after the first successful snapshot are shown in
a local three-second banner queue. X dismissal and automatic expiry send no state
writes; hover/focus pauses the remaining display time. Detection polls every 10
seconds while visible and refreshes on focus. This is polling, not push delivery.
The first snapshot and restored/read-state changes do not replay old events.


Banner validation (2026-12-04): all 244 frontend tests passed across 46 suites.
Backend checks passed with 227 passing tests, 11 guarded skips and 1,702 assertions.
Final production build passed with existing lint/Browserslist/bundle-size warnings;
targeted new-source/test ESLint, PHP syntax and whitespace checks passed. Local
browser checks covered top-right placement, dismiss and unchanged unread badge;
SQL verified unread/active state before test-fixture archival. No migration,
production operation, commit, push or PR was performed for the banner change.


## Priority terminology

The agreed levels are normal (default), high and critical. Current intake assigns
normal in Symfony; Power Automate cannot supply priority. Per-type defaults,
dynamic rules and a future Settings UI are deferred. Priority is already persisted
independently of recipient state; future delivery-channel policy remains separate.
The bell/banner presentation reserves high and critical treatments without adding
rules or changing existing Telegram delivery.


## Published Airbnb reviews — local `feature/guestreview`

`POST /api/notifications/import` also accepts `airbnb / review_published`. This is
an informational dashboard notification for **every integer rating from 1 to 5**.
Ratings of 1–3 have high priority. Ratings of 4–5 have normal priority. It requires no business action or
resolution; “View review” is an optional user action to open the supplied external
link, not a completion signal. Existing read/archive/restore, banner and 30-day
portal-receipt archival behavior are reused unchanged. No Telegram is sent.

For published reviews, `guest_name` and `unit_id` are optional. Both stay-date keys must be present and may be null.

```json
{
  "source": "airbnb",
  "notification_type": "review_published",
  "external_id": "9900000000000000701",
  "rating": 4,
  "unit_id": null,
  "unit_name": "Synthetic_Review_Unit",
  "guest_name": "Synthetic Review Guest",
  "action_url": "https://www.airbnb.com/progress/reviews/details/9900000000000000701",
  "review_date": "2026-11-29",
  "check_in": null,
  "check_out": null,
  "received_at": "2026-11-29T06:38:35+00:00"
}
```

- `external_id`: digits-only string, maximum 64 characters; never a JSON number.
- `rating`: JSON integer 1–5, including both endpoints. No filtering by score.
- `unit_id` is optional. A supplied value must be null or a positive JSON integer up to 2147483647. The notification retains it as metadata. Symfony resolves the rating’s unit by name.
- `unit_name` is required. Both names allow up to 255 characters. An omitted, null or blank `guest_name` becomes null. The message uses “A guest” in that case.
- `review_date`: required valid exact `YYYY-MM-DD` publication date.
- `check_in`, `check_out`: each is a valid exact `YYYY-MM-DD` date or JSON null.
  If either date is unavailable or cannot be reliably extracted, send null for
  that field. Both-null and partially known stays are accepted. When both are
  present, checkout must follow check-in. Empty/unknown/malformed date strings
  are rejected rather than guessed. No year is inferred.
- `received_at`: original email receipt timestamp with seconds and a timezone,
  normalized to UTC. Portal receipt is recorded separately for expiry.
- `action_url`: HTTPS `www.airbnb.com/progress/reviews/details/<external_id>`,
  maximum 2048 characters. ID must match; credentials, ports, queries and fragments
  are rejected. The backend never follows the link.
- Unknown fields (including priority, recipients and resolution) are rejected.
  The older `booking_dates` text belongs only to the existing `review_received` type.

All supplied fields are preserved in notification JSON `payload` after the same
string trimming/timestamp normalization used by the existing adapter. Dates and
`unit_id` remain available even when not displayed. Null and partially supplied
stay metadata are preserved; the UI omits the entire Stay line unless both dates
are available. Unit-name resolution is intentionally not performed. Identical normalized retries
return 200/duplicate and the same notification ID without changing personal state;
changed content returns 409/conflict. Identity remains source + type + external ID,
so a received and a published notification may use the same external ID independently.
Creation is 201; malformed/unauthorized/invalid input uses the existing HTTP contract.

The bell displays “New Airbnb Review”, read-only five-star rating, unit, guest
message, stay range, publication date and View review. The temporary banner uses
the same rating, unit and message in compact form. Calendar dates do not shift
with browser timezone. Existing `review_received` presentation remains unchanged.

### Permanent ratings on feature/conflicts

The notification request is unchanged. The backend saves a published rating in
the same transaction as its notification and recipient state. It uses the
Airbnb external ID as a string, the publication date as the rating date and the
action URL as the review link. The unique unit name resolves the optional unit
reference. Unmatched names are retained with a null reference. Missing stay dates
remain null. Unpublished `review_received` events never create ratings.

An identical retry can insert a missing historical rating without resetting
inbox state. The response fields `id` and `persisted` describe the notification.
An existing rating is never overwritten. If its submitted fields differ, the
notification response adds `rating_conflict: true` for investigation. A changed
retry of an existing notification still returns 409 without writing either record.

Apply `Version20261218000200` for unknown stay dates and `Version20261218000300` for unknown guest names before enabling these writes. The latter refuses rollback while unnamed reviews exist. The rollback refuses to require dates while any are
missing. Reverting application code can leave the relaxed columns in place.

For local history, preview with `php bin/console app:reviews:backfill-published`.
After checking the target and counts, `php bin/console app:reviews:backfill-published --apply-to=owners2_dev`
inserts missing ratings only. Invalid or conflicting inputs roll back the batch.
Run the preview again to confirm zero missing, invalid and conflicting rows.
It includes archived notifications and never sends or creates notifications.
Production migration and backfill require separate authorization. Follow the
[production backfill procedure](../../DEPLOYMENT.md#airbnb-ratings-backfill-before-the-first-ratings-only-release) before enabling the new reports. Notifications supply alerts and backfill input. Only permanent ratings appear in reports.


Published-review validation (2026-12-04): all 255 frontend tests passed across
47 suites. Backend suite passed with 230 passing tests, 11 guarded skips and
1,773 assertions. The separate empty disposable MySQL JWT/import/list test passed
with 73 assertions, then its container was removed. The optimized production build
passed with existing warnings; container lint, targeted ESLint, PHP syntax and
whitespace checks passed. An isolated browser preview of the actual MUI review
component was visually inspected with synthetic metadata. Automated integration
covers the bell link and read-only rating presentation; no live Power Automate or
Airbnb interaction was used. No shared local business data, production data,
credentials, migrations or integrations were changed. No commit, push or deploy.

## Airbnb money sent — production release #145

Deployed `eae8401` on 2026-12-05 (America/Cancun). The owner verified a clean
checkout, active Nginx, and 252 executed/available migrations with none pending
or unavailable. No migrations or mobile publishing. Rollback point is `ac2f3c1`;
coordinate the Money Sent caller before rollback because old code rejects this
notification type. Preserve original inputs for replay and notification history.

The owner confirmed successful production intake, an identical-payload retry
returning duplicate with the same ID, and correct display in both the bell and
homepage card. Response bodies and notification ID were not supplied to this
release chat. Changed-amount 409 behavior was verified in automated tests, not
separately confirmed in production. Synthetic-fixture archival was not reported.

Release checks: 234 backend tests passed, 11 skipped; all 295 frontend tests
passed across 53 suites. Disposable MySQL/JWT checks passed with 88 assertions.
Container, PHP syntax and whitespace checks passed; production build compiled
with warnings. Review used synthetic data only and invoked no live integrations.


Reuses authenticated `POST /api/notifications/import` (same Admin/restricted Power
Automate access). Dashboard-only informational event, normal priority assigned in
Symfony. No Telegram, completion/resolution workflow, financial records, reservation
financial changes or Unit lookup. No migration is needed.

```json
{
  "source": "airbnb",
  "notification_type": "money_sent",
  "external_id": "CLA-SYNTHETIC01",
  "guest_name": "Synthetic Guest",
  "unit_name": "Synthetic_Unit",
  "listing_name": "Synthetic listing | Beach",
  "booking_dates": "9–15 Feb 2027",
  "amount": 4815.5,
  "action_url": "https://www.airbnb.com/resolutions/CLA-SYNTHETIC01",
  "received_at": "2026-11-07T00:46:00+00:00"
}
```

All keys above are required. `booking_dates` may be JSON null; otherwise it is a
nonempty display string of at most 100 characters, not parsed into reservation
dates. Names/listing name are nonempty strings of at most 255 characters. Resolution
IDs are `CLA-` followed by uppercase letters/digits, at most 64 characters total.
The HTTPS action URL must be exactly `www.airbnb.com/resolutions/<external_id>`,
without credentials, port, query or fragment. `received_at` follows the existing
seconds/timezone ISO contract and normalizes to UTC.

`amount` is a positive finite JSON number with at most two decimal places, no
more than 90071992547409 (safe numeric range); numeric strings are rejected.
Integral amounts normalize to integers so `4815` and `4815.0` have the same meaning
on retry. Currency is implicitly MXN; do not send a currency or priority field.
All supplied normalized metadata is retained in the existing notification JSON,
including `listing_name`, amount and null stays. Display uses existing `formatMoney`
(`4815.5` → `4.815,50 MXN`), not a financial ledger entry.

Identity is `(source, notification_type, external_id)`. The owner explicitly chose
the resolution ID for now: creation 201, identical normalized retry 200 with the same
ID, changed metadata 409 without overwriting content or personal state, invalid
payload 422. Multiple payments within one resolution are therefore not separate
events; a changed amount conflicts. Read/unread, 30-day automatic archive from portal
receipt and archive/restore remain standard. "View details" is an external link,
not an action that resolves, completes or records payment.

Before release: commit/push/PR into main and deployment require separate owner
instruction. After deployment, an owner-authorized flow test should verify 201,
200 retry, changed-amount 409, nullable stays and dashboard display. Do not test
against production or trigger live Power Automate/Telegram as part of local checks.

Money-sent verification (2026-12-05): backend suite 234 passed, 11 guarded skips,
1,944 assertions. Focused frontend: 48 passed across bell/banner/details/shared
host/arrival suites. Disposable MySQL/JWT import/list test: 1 passed, 88 assertions;
the empty test container was removed. This dev-kernel test runs with
`APP_ENV=dev NOTIFICATION_DISPOSABLE_MYSQL_PORT=<isolated-port> vendor/bin/phpunit
--no-configuration --bootstrap tests/bootstrap.php --do-not-cache-result
tests/Controller/NotificationMysqlTest.php`; the normal suite forces APP_ENV=test
and leaves this opt-in check skipped. PHP syntax, container lint, changed-source
ESLint, whitespace checks and optimized frontend build passed (existing warnings).
No shared snapshot writes, fixtures, live integrations or production operations.

Integration with homepage release #143: Money Sent rows are rendered by shared
NotificationList for both the bell and homepage card. The released single
controller/poller and attachment-retry safeguards are preserved.

Combined-main validation: all 295 frontend tests passed across 53 suites,
including both Money Sent surfaces, shared archive/polling state and the existing
HK attachment retry cases. Backend: 234 passed, 11 skipped, 1,944 assertions.

## Airbnb reservation change requests

Send `reservation_change_requested` to the existing import endpoint with the
Airbnb alteration ID as a digits-only `external_id` and an HTTPS action URL of
`https://www.airbnb.com/reservation/alteration/<external_id>`. Include the guest,
unit and listing names and the timezone-qualified `received_at` timestamp.
Both `has_date_change` and `has_guest_change` are required JSON booleans, with
at least one true. Include `original_dates` and `requested_dates` for dates,
and `original_guests` and `requested_guests` for guest counts. Each pair is
required and must contain non-empty descriptions of at most 255 characters
when enabled, or two explicit nulls when disabled.

The existing source/type/ID identity yields HTTP 201 for creation, 200 for an
identical retry, or 409 for different metadata under the same key. Symfony
sets high priority. The notification links to Airbnb for manual handling, and
the Admin can then archive it. Telegram delivery stays in the existing Power
Automate action. The import stores notification metadata without changing
reservations and requires no schema migration.


## Reservation change requests — production release #149

Deployed `8762dad` on 2026-12-05 (America/Cancun), rollback point `eb0f49d`.
The owner verified a clean/synchronized checkout, active Nginx and 252
executed/available migrations with none pending or unavailable, then confirmed
application smoke tests passed. No migrations or mobile publishing.

The owner confirmed successful reservation-change intake, identical-payload
retry returning duplicate with the same ID, High priority, applicable date/guest
comparisons and the correct Airbnb Review link. Response bodies and notification
ID were not supplied to this chat. Changed-metadata 409 behavior is covered by
automated tests, not separately reported as a production test. Fixture archival
and any separate Telegram test were not reported.

Backend checks: 238 passed, 11 skipped, 1,979 assertions. Full frontend: 296 passed,
one Service Jobs scheduling timeout at five seconds. Isolated Service Jobs: 7
passed, scheduling timeout at five seconds and allocation timeout at fifteen
seconds. Its source/tests are unchanged. New notification tests, PHP syntax and
whitespace checks passed; production build compiled with warnings. The automated
test limitation remains recorded despite successful owner smoke checks.

Rollback requires coordinating the new caller because previous code rejects
reservation_change_requested; retain inputs for replay and notification history.
No schema rollback is needed. The intake does not change reservations or finance.

## Stripe payment alerts

The production destination for this feature is `POST https://dashboard.myhausin.com/api/webhooks/stripe`.
Configure a Stripe snapshot event destination for the account's `payment_intent.succeeded` events.
Set its endpoint signing secret in `STRIPE_WEBHOOK_SECRET` for the matching environment.
The existing `DASHBOARD_NOTIFICATION_ADMIN_USER_ID` selects the recipient. The endpoint returns
503 for signed payment intake if either required setting is unavailable.

The alert shows the first Checkout product name and description, amount paid, and the actual
net and settlement currency from the charge's balance transaction. Additional items are
indicated by “+ more”. A payment without a Checkout product uses the Stripe payment title and
available payment description. Net is pending until Stripe supplies it. A zero net is valid.

Set `STRIPE_READ_ONLY_API_KEY` for optional enrichment, with Checkout Sessions and Balance read
permissions. Successful webhook deliveries and Admin inbox requests trigger at most one due lookup
after the response. Without traffic, pending work resumes on the next eligible request. Temporary
failures retry with increasing delays up to one hour. Workers also pick up existing payment alerts
in the matching Stripe mode, including archived alerts. They update the existing notification JSON
under a short lease, preserving recipient state and notification ID. No additional webhook event,
database migration, or scheduled job is required. Missing credentials leave ordinary alerts working.

## Front desk booking alerts (feature/shortcuts)

The internal Doctrine listener creates a High `owners2 / front_desk_booking` event
for the configured dashboard Admin. The external import endpoint does not accept
this type. The existing unique key uses the booking ID as external ID. A new
reservation, first hold confirmation or completion of an Airbnb “Missing email”
placeholder can trigger the event. Owner stays (case-insensitive), blocks,
unconfirmed holds, cancellations and incomplete calendar placeholders are excluded.
Eligibility uses the booking unit ID in `FrontDeskBookingListener::UNIT_IDS` with no name fallback. Verify the 13 local ID mappings in the target environment before release.

The payload contains a creation-time snapshot of unit_id, unit_name, guest_name, guests,
check_in and check_out (calendar dates). Receipt time is the internal event time.
No historical backfill, edit refresh, cancellation withdrawal or WhatsApp delivery
is performed. The listener uses the existing booking transaction and logs failures
without guest details. There is no automatic retry for a missing recipient.

### Xifra reception mail

On 2026-12-31 UTC the owner confirmed receipt of one controlled plain-text
test using production Graph authentication. Automatic delivery remained off
and the activation timestamp unset. This test did not verify reception delivery
or the proposed branded template. See the [register](../../PROJECT_STATUS.md#pending-production-activations).

Manual Copy is the fallback. For initial provisioning use XIFRA_SEND_ENABLED=0.
On subsequent deployments preserve the approved live flag and original cutoff. Verify the
dashboard admin recipient and provision XIFRA_CERTIFICATE_DIR outside the web root
(private.pem restricted to the service user and certificate.pem for HausIn - Email
Notifications). Verify the mailbox scope and separately authorize a controlled
test before enabling. The automatic sender always targets reception, so never
enable it for a smoke test. Only with separate owner approval after testing, set XIFRA_ACTIVATED_AT to the actual
cutover instant in UTC (YYYY-MM-DDTHH:MM:SSZ) and XIFRA_SEND_ENABLED=1, then
reload the production configuration. Never backdate this timestamp. To pause,
set the flag to 0 and reload. Use a fresh cutoff on reactivation.

Only newly inserted notification events for Xifra units with a source time
strictly after cutover and no later than now qualify. Legacy Airbnb uses explicit
receivedDate (must represent original receipt), structured Airbnb and private
creation use explicit booking dates, and a newly confirmed hold uses confirmedAt.
Date-only values use Cancun midnight. Missing evidence, same-day ambiguous dates,
and hydration of existing calendar placeholders stay manual. No historical scan.
The post-commit sender checks the live booking against the notification and
claims it once. Graph sends from notifications@myhausin.com with replies to
admin@myhausin.com and saves a Sent Items copy. HTTP 202 means accepted for
processing. Check Sent Items and bounce messages before manually handling an
uncertain result. No automatic retry or production resend command.

#### Xifra message format

The subject is `Nueva Reserva - Xifra 4C` for unit 53, `Nueva Reserva - Xifra 5A`
for 46 and `Nueva Reserva - Xifra 5C` for 54. Internal unit names never supply
the subject. Both transports use the same escaped Twig template and the official
horizontal logo from `website/public/logo.png`. The backend release must include
that file. It travels as an inline PNG with a matching CID, without remote image
requests. The signature includes a clickable +52 984 165 3140.

Mailpit receives multipart text and HTML. The Graph JSON message uses HTML with
an inline attachment. Delivery history stores the submitted subject and the five
plain reservation fields only in `deliveries[].body`, with no HTML or logo bytes.
Existing history is unchanged. The heading, department, first and last guest names,
pax and Spanish dates can be checked locally using synthetic data and mocked Graph
responses with `php vendor/bin/phpunit tests/Service/XifraMailTest.php tests/Service/XifraGraphTest.php`.
This format change does not enable automatic sending.

#### Local verification

In dev, new front desk events for IDs 53 (4C), 46 (5A) and 54 (5C) queue a
Nueva Reserva email for local Mailpit. The verified local admin ID 1 is the dev
fallback if the notification recipient setting is zero. The listener queues only
newly inserted events. At HTTP or console termination, it checks the committed
booking again before sending to 127.0.0.1:1025. No backfill, alteration or
cancellation emails. Development never uses the Graph sender.

Successful delivery leaves a normal-priority confirmation in the active inbox with
the subject, plain reservation summary and timestamp for each successful submission. The existing read and archive
state survives a resend. Xifra mail and booking rows use first and last names,
while the manual Spanish copy action for other properties retains the full name. Missing guest details and SMTP failures leave High alerts.
Inspect Mailpit before retrying an uncertain send. A process interrupted before
termination can leave a New Booking alert. An interrupted Sending claim requires
manual review and is never automatically retried.

Use `php bin/console app:dev:xifra-mail BOOKING_ID` for status, append
`--retry` after resolving a failure or `--resend` to send a fresh copy of
a previous success using the current booking details. All actions stay in Mailpit.
The synthetic SQLite integration test uses `XIFRA_MAILPIT_TEST=1 php vendor/bin/phpunit tests/Service/XifraMailTest.php`
only after verifying the loopback Mailpit instance has no forwarding.

## Cancun Gas and Totalplay local pilot

In dev-only file mode the command reads an HTML email using Python 3's standard MIME parser.
File mode never contacts Outlook or the supplier. Put a private mapping file in the ignored
`var/private/cancun-gas.json`, mapping contract numbers to local unit IDs for display only. Synthetic example:

```json
{"forwarder":"test@example.org","contracts":{"10000000001":10,"10000000002":11},"totalplay":{"0000000001":1}}
```

```sh
php bin/console app:dev:cancun-gas /path/to/forwarded.eml
DASHBOARD_NOTIFICATION_ADMIN_USER_ID=1 php bin/console app:dev:cancun-gas /path/to/forwarded.eml --apply
```

Preview is the default. Use the verified local Admin ID for writes to 127.0.0.1:3308/owners2_dev.
A single unambiguous contract and matching numeric IDs on both supplier paths are required.
The receipt requires HTTPS. Only the exact supplier payment path accepts the original HTTP or HTTPS scheme. HTTP provides no transport protection.
An event is unique by contract and receipt ID. Replaying it leaves recipient state alone.
The command uses the outer Date as the offline receipt timestamp. The notification contains
the contract and receipt URLs, never the email body. Keep samples, IDs and URLs out of Git and logs.

Sender and embedded text checks classify mail but cannot authenticate a forwarded message.
The pilot never opens supplier links, posts an expense, sends mail or initiates payment.
No public import route or production schedule is enabled.

### Administration folder verification

With explicit authorization for live metadata access, run `php scripts/verify_administration.php`.
It uses only the development email automation certificate under
`~/.config/hausin/email-automation/`, authenticates the dedicated app, and resolves
Accounting then Utilities under the fixed Administration mailbox. The check requests
only folder IDs. It does not fetch messages, change Outlook, import data or schedule polling.
Exchange application mail permissions apply to the mailbox as a whole. Verify the single-mailbox
scope with Test-ServicePrincipalAuthorization and check Entra separately for additive grants.
Keep private keys and tokens outside the repository, logs and OneDrive.

### Administration receipt polling (development only)

Only with explicit mailbox authorization, use the same private mapping and certificate:
```sh
APP_ENV=dev APP_DEBUG=0 php bin/console app:dev:cancun-gas --no-debug --utilities
APP_ENV=dev APP_DEBUG=0 DASHBOARD_NOTIFICATION_ADMIN_USER_ID=1 php bin/console app:dev:cancun-gas --no-debug --utilities --apply
```

The first command previews eligible messages without advancing a checkpoint. The second imports
for the verified local Admin using [message delta](https://learn.microsoft.com/en-us/graph/delta-query-messages).
Both environments use the mailbox received time, starting 28 December 2026 at 00:00
America/Cancun (05:00 UTC), inclusive. The boundary covers Cancun Gas, both Totalplay
formats, CFE, GigNet and Software invoices. Moving old mail into either folder does not change its received time.
Offline dev file tests remain separate. No previous notifications are removed.
The first apply scans eligible headers in Accounting/Utilities and Accounting/Software. Later applies request changes since the last
successful run. Only candidate messages need a body fetch. Removals leave notifications intact.
A locked run saves each private Graph URL independently to `var/private/utilities-delta-{dev,prod}.json` or `var/private/software-delta-{dev,prod}.json` after
the final page, successful imports and any requested read acknowledgements. Never share or log this file. Errors leave the previous
checkpoint in place for idempotent retry. Expired tokens, folder changes and mapping changes
(including enabled unit references) trigger a fresh scan. After a local database replacement,
move both checkpoints aside while paused and verify the unit and recipient IDs before resuming.
Eligible bills absent from the replacement can be reimported. Dev never changes Outlook.
Keep the production checkpoint directory private, writable and persistent across releases. Changing acknowledgement mode starts a fresh eligible scan.

The optional `totalplay` map uses ten-digit string keys including leading zeros. The same
six-hour job and command retain their original Cancun Gas names. Only statements from
`avisos@campaign.totalplay.com.mx` with subject `Estado De Cuenta Totalplay` are supported.
Both providers create High alerts for valid unmapped contracts with a null unit ID and the contract number.
Replaying after configuration resolves the existing row by its stable provider key, preserving read and archive state. The parser keeps the cutoff for deduplication. It requires the early payment
price, one valid discount deadline following “Ahorra pagando antes del” and a single HTTPS statement link on click.campaign.totalplay.com.mx. It never opens the link.

For this macOS feature worktree, `python3 scripts/install_cancun_gas_dev.py --admin-id 1`
creates a private per-user launch agent for both folders every six hours (21,600 seconds), with no immediate run.
It runs only on feature/utilitiesemails, while logged in and awake with local MySQL available.
The installer refuses to overwrite an existing plist. Check the last exit code with
`launchctl print gui/$(id -u)/com.myhausin.dev.cancun-gas`. A nonzero result requires review.
After local service definition changes, clear the no-debug dev cache before retrying.

Pause before local database replacement or worktree cleanup:
```sh
job="$HOME/Library/LaunchAgents/com.myhausin.dev.cancun-gas.plist"
launchctl bootout "gui/$(id -u)" "$job"
```
Move the plist outside LaunchAgents to prevent loading on next login if retiring this worktree.
To resume with the existing plist, use `launchctl bootstrap "gui/$(id -u)" "$job"`.

### Production utility preview

**2026-12-28 · #224 — initial configuration.** Verified the enabled Admin
recipient, private mappings and six referenced active units. EC2 authenticated
to the Administration mailbox and resolved Accounting/Utilities. Removed the
misplaced Email Notifications certificate registration from Email Automation
and verified EC2 authentication again. Keep the development and production
certificates separate. The EC2 certificate expires on 2027-12-28.

The initial preview returned zero eligible messages across all four providers.
Live parsing and acknowledgement were verified later for CFE and AWS.

On 2026-12-31 UTC the production mapping review excluded four CFE references.
Three belonged to inactive units (Macondo_304, NickPrice_302A and Solemn_203).
The fourth was the erroneous duplicate for 5aLia_13. Its correct reference
remained included. The resulting map had 14 included references, all active,
seven excluded and zero ambiguous. Keep full service numbers outside Git.
The repeat read-only preview found zero eligible emails across all four
providers, including the secondary Totalplay format. No import, read-status
change, checkpoint or schedule resulted. See the [register](../../PROJECT_STATUS.md#pending-production-activations).

Run from the deployed application root as the intended job user, with its private
mapping, Graph certificate and dashboard admin recipient already configured.

```sh
APP_ENV=prod APP_DEBUG=0 php bin/console app:utilities:sync --utilities --no-debug --no-interaction
```

With neither write flag, this is a full read-only simulation of production import
and acknowledgement. It uses the same delta filters and message detail reads as
an initial production run, including both Totalplay senders and read status.
The inclusive boundary is 2026-12-28 05:00 UTC (midnight in Cancun). Preview
always starts there, regardless of saved progress. It never reads or writes a
checkpoint, imports notifications, sends mail or changes Outlook. It does require
live mailbox read access. Development previews simulate the same decisions
against the guarded development database.

The combined command prints one JSON summary per folder. Check both results. A failure returns a nonzero exit code but the other folder can still finish and advance independently. This synthetic Utilities example shows the same
fields formatted for readability.

```json
{
  "preview": true,
  "folder": "Utilities",
  "providers": {
    "cancun_gas": {"emails":2,"rejected":0,"secondary":0,"new":1,"duplicate":1,"resolved":0,"unknown":0,"blocked":0,"mark_processed":2,"mark_only":0,"remain_unread":0,"already_read":0},
    "cfe": {"emails":2,"rejected":1,"secondary":0,"new":2,"duplicate":0,"resolved":0,"unknown":1,"blocked":0,"mark_processed":0,"mark_only":0,"remain_unread":2,"already_read":0},
    "gignet": {"emails":1,"rejected":0,"secondary":0,"new":0,"duplicate":1,"resolved":0,"unknown":0,"blocked":0,"mark_processed":0,"mark_only":0,"remain_unread":0,"already_read":1},
    "totalplay": {"emails":3,"rejected":0,"secondary":2,"new":0,"duplicate":0,"resolved":1,"unknown":0,"blocked":0,"mark_processed":1,"mark_only":1,"remain_unread":0,"already_read":1}
  },
  "total": {"emails":8,"rejected":1,"secondary":2,"new":3,"duplicate":2,"resolved":1,"unknown":1,"blocked":0,"mark_processed":3,"mark_only":1,"remain_unread":2,"already_read":2}
}
```

- `emails` counts matching messages. `secondary` counts the acknowledgement-only
  Totalplay format, including those already read. `rejected` counts messages the
  provider parser could not validate. They produce no notifications.
- Notification decisions are `new` (insert), `duplicate` (existing or repeated
  earlier in this scan), `resolved` (update a previously unknown unit in place),
  or `blocked` (invalid recipient, mapped unit or conflicting invoice). `unknown` overlaps these counts
  and flags notification rows needing manual mapping. A CFE email can produce
  multiple decisions. Excluded services contribute none.
- Four mutually exclusive email outcomes sum to `emails`. `mark_processed` covers
  unread messages with successfully mapped events, including duplicate replays.
  `mark_only` covers unread messages with no notification events, including
  secondary Totalplay and CFE with only excluded rows. `remain_unread` includes
  rejected or partially unmapped mail. `already_read` requires no Outlook change
  even if the email produces a new notification.
- Rejections and blocked imports return failure. A rejection prevents checkpoint
  advancement but other eligible messages can still be acknowledged. A blocked
  import aborts that folder before any acknowledgements, so preview reports all unread
  mail as remaining unread. In this case notification counts describe candidates
  across the full scan, even beyond the first blocker. A failed Graph or database
  query can stop preview without a complete summary. Never treat missing output
  as zero. Changes between runs and remote write failures cannot be predicted.

Recommended activation sequence, subject to separate production approval at each write step

1. Verify the mailbox scope, recipient, mappings, activation boundary and private
   checkpoint directory. Pause overlapping processing before cutover.
2. Run the preview above. Investigate rejections, blockers and unknowns, correct
   mappings and repeat. Review both mark counts before permitting Outlook changes.
3. Append `--apply` alone for import without mailbox writes. This writes
   notifications and a checkpoint. Verify the dashboard and preview again.
   Imported events should now be duplicates.
4. Only after approval append **both** `--apply --mark-read`. The change of
   mode starts a fresh eligible scan. Verify mailbox results and checkpoint
   success before enabling the separately managed recurring job.

### Production utility acknowledgement

Activated 2027-01-02 on EC2 at revision `2dc922f`. The systemd service
`hausin-utilities.service` runs as ubuntu from `/home/ubuntu/owners2_main` with
`APP_ENV=prod APP_DEBUG=0` and private file permissions. It runs
`/usr/bin/php bin/console app:utilities:sync --utilities --apply --mark-read --no-debug --no-interaction`.
The persistent `hausin-utilities.timer` runs at 02:37, 08:37, 14:37 and 20:37 UTC.
Utilities includes Cancun Gas, both Totalplay formats, CFE and GigNet. Software
includes AWS alone. Microsoft and ChatGPT remain off. The first service run
acknowledged two emails and identified four duplicates. Both delta files were verified.

Check `TZ=UTC systemctl list-timers --all hausin-utilities.timer` and
`sudo journalctl -u hausin-utilities.service -n 30` privately. Verify both folder
summaries and check for rejected messages, failed acknowledgements and blocked imports.
With approval, pause future runs using `sudo systemctl disable --now hausin-utilities.timer`.
Let any running service finish. Preserve both checkpoints and notifications. Pausing
does not reverse read flags. Diagnose failures with the read-only preview above
before resuming with `sudo systemctl enable --now hausin-utilities.timer` after approval.
A persistent timer may catch up immediately.

The command is now named `app:utilities:sync`. The dev launch agent retains its old alias.
Before reactivation verify the private mapping file, recipient,
certificate and mailbox-scoped Exchange Application Mail.ReadWrite access. This permission applies
to the entire Administration mailbox. Keep development read-only and review additive grants.
Use `--utilities --no-debug` for preview. Only production with both `--apply --mark-read`
can PATCH isRead to true. With those flags the Utilities query also includes the secondary
Totalplay sender informacion@totalplay.com.mx with subject Estado de Cuenta TOTALPLAY.
This format is acknowledged without an import. Mapped bills are acknowledged after successful
import or replay, including retry after a failed PATCH. This only includes messages received on or after activation, even during a cursor reset. Unknown and rejected bills receive no PATCH.
During import, omitting --mark-read disables mailbox writes and the secondary sender query. Preview always includes the secondary format.

### CFE invoices

The Utilities check also accepts Aviso de Factura from cfecontigo@cfe.mx. Each service row
creates one High alert keyed by service, series and folio. The PDF column must resolve to
the CFE invoice endpoint with the same RPU and ta=1. The parser unwraps the known tracking
link locally and never requests the document. XML is ignored.
CFE references come from units with cfe enabled, ignoring whitespace. Set the private
`cfe` object in the same settings file to override ambiguous references or skip retired
services, e.g. `{"000000000001":11,"000000000002":false}`. Transfer these exceptions
before enabling production. Absent or ambiguous references produce Unknown alerts.
A mixed message is eligible for production acknowledgement only after all included rows
are mapped and successfully imported or deduplicated. Malformed rows reject the message.

### GigNet invoices

For mail addressed to the registration alias, route subjects containing `Factura GigNet -`
to Utilities before the Registrations rule. The private `gignet` object maps the subject
reference (for example `12345RF`) to a unit ID. Both query modes accept no_reply@gignetmexico.com.
Use the account and CXC invoice number for replay protection. Extract Monto a pagar,
Fecha límite de pago and only the Link de pago anchor. The importer validates the
provider's HTTPS tracking host and path without following the redirect.

### Software expense preview and import

The same six-hour `app:utilities:sync --utilities` job includes Accounting/Software.
The default is AWS only. To override individual providers without a deployment, add this
top-level field to the existing private `var/private/cancun-gas.json` in the target environment,
preserving the other settings.

```json
{"software_providers":{"aws":true,"microsoft":false,"chatgpt":false}}
```

Missing switches inherit the defaults above. Use JSON booleans. Invalid switches stop the
Software check. The combined preview and import and the standalone dev command honor
the same settings. Disabled providers produce no notifications or Outlook updates.
With all three off, Software is skipped. A changed enabled list starts a fresh Software
scan from the December 28, 2026 boundary, including invoices received while disabled.
Existing imports are deduplicated. Utilities progress is independent.
Before enabling a provider, pause polling, review a real invoice and run the read-only
preview with the proposed switches. Verify `enabled_providers` and acknowledgement
counts before resuming. Leave Microsoft and ChatGPT off pending invoice validation.

After deployment review both folder previews before authorizing imports or acknowledgements.
Production with `--apply --mark-read --no-debug` marks unread invoices read after creation or
a verified duplicate. Unsupported subjects, incomplete ChatGPT invoices and conflicts are
left untouched. Already-read invoices still qualify for import. Failed acknowledgements
retain the previous folder checkpoint for retry. No additional schedule is needed.
Software notifications have normal priority. Outlook acknowledgement is independent
of saving the expense or archiving the dashboard notification.

For a separate development-only check use the command below.

With explicit mailbox authorization, use the Administration certificate to read Accounting → Software.
The command uses the same receipt boundary as Utilities (December 28, 2026 at midnight in Cancún).
It scans eligible mail on demand, uses no Utilities checkpoint and never changes Outlook.

```sh
APP_ENV=dev APP_DEBUG=0 DASHBOARD_NOTIFICATION_ADMIN_USER_ID=1 php bin/console app:dev:software-expenses --no-debug
```

Add `--apply` to create normal-priority notifications in local owners2_dev.
Microsoft invoices use invoice number and ChatGPT invoices with attachments use Internet Message ID.
Identifiers are hashed.

#### AWS billing identity and replay

AWS statements use a SHA-256 hash of `AWS:bill:<account>:YYYY-MM`. The month comes from
the AWS console Bills link. Account numbers and original URLs are excluded from the event.
The email receipt date determines eligibility only. Identical links and equivalent month
formats are accepted. Missing, malformed or conflicting periods are rejected for manual
review. No notification or Outlook acknowledgement is generated for those messages.
A change to the normalized invoice summary, including amount or currency, blocks the
import for that identity. An identical resend counts as a duplicate and is eligible for
production acknowledgement. Rejections or conflicts prevent Software checkpoint advancement.

Older development builds hashed the account and UTC receipt month. Both commands check
older AWS rows, including archived ones, using their original receipt month and the incoming
account. A single match for the same billing period is compared against the old payload
without rewriting it. An old row without a period for that account, multiple matches or
coexisting old and new keys for one statement require manual review. Run the read-only
preview before activation. No migration, automatic historical cleanup or checkpoint reset
is needed. Confirm any suspected historical duplicates separately before changing data.

The desktop notification opens an editable Software expense with the AWS billing month end and MXN total when available. A separate icon opens that month in the AWS console. Saving an AWS Software expense from the notification also stores the statement link as a transaction document in the same database operation. The server builds the URL from the validated original billing month. No file is uploaded. Existing transactions are unchanged. A successful save archives just the originating software notification. Cancelling or failing to save leaves it active. If archiving fails, retry Archive only. No PDFs are
downloaded or parsed. The standalone development command never advances either checkpoint.
