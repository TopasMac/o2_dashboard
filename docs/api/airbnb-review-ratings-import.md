# Airbnb received-rating import

Deployed to production on 2026-11-29 (America/Cancun) at `b0c1fa8` through PRs #119/#120. API TLS, restricted login, preview, production creation and duplicate handling were verified from owner-supplied results. The owner confirmed the production review flow is On. See [the execution record](../operations/review-ratings-release-plan.md).

The current Power Automate action sends published ratings to
`POST /api/notifications/import`. On `feature/conflicts`, that endpoint also
writes the permanent rating. See the [notification contract](dashboard-notifications.md#permanent-ratings-on-featureconflicts).
The direct import below retains its existing required stay-date fields.

## Request

`POST /api/airbnb-review-ratings/import`

Use `Content-Type: application/json` and `Authorization: Bearer <JWT>`.
The existing `/api/login_check` issues JWTs. The import accepts `ROLE_ADMIN` or
`ROLE_POWER_AUTOMATE`. No role hierarchy or existing controller permission is
changed. The dedicated account is `powerautomate@myhausin.com` and receives only
`ROLE_POWER_AUTOMATE` (plus the automatic base `ROLE_USER`).

`UserChecker` restricts this role to POST login, POST notification import and POST review-rating import,
checking both the exact route and path before controllers execute. Authentication
with this account on other protected API routes is rejected with HTTP 401, even
if an Admin role is accidentally added. Existing normal users retain their
previous access. Anonymous/public routes remain public; this is a restriction on
authenticated integration privileges, not a redesign of public access.

The local and production accounts were provisioned separately with different generated passwords. The production account passed restricted-access checks. Credentials remain private outside Git.

```json
{
  "airbnb_review_id": "1605931977857118089",
  "rating": 2,
  "unit_name": "Synthetic_Rating_Unit",
  "link": "https://www.airbnb.com/progress/reviews/details/1605931977857118089",
  "date": "2026-11-29",
  "guest_name": "Synthetic Guest",
  "check_in": "2026-01-21",
  "check_out": "2026-01-24",
  "dryRun": true
}
```

All business fields except `guest_name` are required. An omitted, null or blank guest name is stored as null. `dryRun` is optional and must be a JSON boolean;
only `true` enables preview. Omitted or `false` saves a valid new rating.
The Airbnb ID must be a digits-only string (maximum 64 characters), never a JSON
number. Rating must be an integer 1–5. Names have a maximum of 255 characters.
`link` must be an HTTPS URL up to 2048 characters. Dates must be valid exact
`YYYY-MM-DD` strings. `date` is the review publication date; check-out must follow
check-in. Strings other than dates are trimmed.

## Matching and retries

- Both import paths resolve the confirmed spelling `Amira_C211A` to `Amira_A211C` for lookup only and preserve the submitted name.
- Match against `Unit.unitName`, using the database's existing string comparison
  rules; no listing-name fallback, fuzzy matching, or new Unit creation.
- Unknown names are accepted: retain the submitted `unit_name`, store `unit_id`
  as NULL, and include a warning. No automatic later matching is performed.
- Identical retries return the existing record ID without writes. Comparison uses
  the submitted business fields, independent of any later unit-link changes.
- A repeated Airbnb ID with different data returns a conflict and does not
  overwrite the existing rating.
- The database unique index protects concurrent imports. A simultaneous insert
  losing that race receives 409; retry the same payload to resolve its status.
- New imports write only the rating entity. They do not create bookings, modify
  review queue actions, send email, write S3 objects, or call Airbnb.

## Responses

| HTTP | Meaning |
| --- | --- |
| 200 | Preview (`status: preview`) or identical retry (`status: duplicate`) |
| 201 | New rating created (`status: created`, `persisted: true`) |
| 400 | Malformed JSON or a JSON value other than an object |
| 401 | Missing/invalid authentication, disabled account, or integration credentials used outside approved routes |
| 403 | Authenticated user lacks Admin or Power Automate role |
| 409 | Existing review ID has different data, or concurrent duplicate; no overwrite |
| 415 | Request is not JSON |
| 422 | Field validation failed; `errors` contains field messages |

Preview and creation responses include `review`, `unit_id`, `warnings`, `dryRun`,
and `persisted`; creation also includes the internal `id`. Duplicate responses
include the existing `id`. `persisted` means this request saved a new row, so it
is false for previews, duplicates, and validation failures. The Airbnb ID remains
a string in response JSON.

Preview performs only validation and read queries: no persist, flush, updates,
events, or external calls. Existing managed records are never modified.

## Schema and local verification

- `Version20261129000000` creates the ratings table.
- `Version20261129000100` makes its Unit relationship nullable. Its rollback
  refuses to restore NOT NULL while unmatched records exist; resolve links first.
- These two original migrations are applied locally and in production, which was verified at 244 executed migrations and 0 new. Do not edit the already-applied first migration to make the
  Unit relationship nullable.
- `Version20261218000300` allows null guest names and refuses reversal while any are missing.
- Local integration coverage uses synthetic users, units, and ratings in one
  rolled-back transaction. It verifies real JWT authentication/authorization,
  malformed input, preview row counts, matched/unmatched saves, and retries.
- Run unit/mapping tests with:

  ```bash
  vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php tests/Service tests/Controller tests/Entity tests/Security tests/Command
  ```

- Opt in to the local database test only with verified dev configuration and
  ignored local JWT keys:

  ```bash
  RUN_REVIEW_RATING_LOCAL_TEST=1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php tests/Controller/AirbnbReviewRatingImportTest.php
  ```

The integration test refuses non-dev environments, other database targets,
non-Mailpit mail settings, or active AWS credentials. It never uses real mailbox,
calendar, Power Automate, Airbnb, or production callbacks. The new local entity
and route do not make localhost reachable from Power Automate: an explicitly
configured temporary HTTPS tunnel or separately authorized deployment is still
needed. No tunnel or Power Automate flow was configured in this task.

## Account provisioning

Run only against the intended, verified environment. This command creates a new
account, never resets or promotes an existing account, and sends no email:

```bash
php bin/console app:provision-power-automate-user --credentials-file=/absolute/private/path/powerautomate-credentials.json
```

The destination must be a new file in an existing directory outside the
repository. Its permissions are 0600. The generated password is hashed in the
database; plaintext is written only to this private JSON file, never to console
output. The command restores the prior umask. Keep credentials outside Git and
use Secure Inputs/Outputs in Power Automate. Local credentials must not be reused
in production. Disabling the account causes its existing tokens to be rejected
on subsequent authenticated requests; a password change alone does not revoke
already-issued tokens.

For the current local tunnel, use the updated private
`/private/tmp/owners2-rating-tunnel/credentials.json`; it contains the new account
and the unchanged gateway test key. The hostname remains temporary. Only the
local gateway needs `X-Review-Test-Key`; the application endpoint does not.
Production uses `https://api.myhausin.com/api/login_check` and
`https://api.myhausin.com/api/airbnb-review-ratings/import`. Production login and import checks are recorded separately from the earlier local tunnel tests.
