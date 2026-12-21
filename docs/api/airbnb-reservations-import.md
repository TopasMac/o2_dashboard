# Structured Airbnb reservation import

Local implementation. Deployment and Power Automate cutover are separate steps.

Use `POST /api/airbnb-reservations/import` with JSON and a Bearer JWT from
`POST /api/login_check`. Admin and the restricted Power Automate account can
import. The integration account still cannot call the legacy email route.

## Preview first

Send the existing BookingData object with a JSON boolean `dryRun` set to true.
For example, the Power Automate HTTP body expression can be
`setProperty(outputs('BookingData'), 'dryRun', true)`.
The alias `dry_run` is accepted. Send only one flag in the body. Query parameters
and unknown fields are rejected. **Omitting the flag or setting it to false enables writes.**

```json
{
  "dryRun": true,
  "source": "Airbnb",
  "currency": "MXN",
  "booking_date": "2030-12-01",
  "confirmation_code": "HM00000000",
  "listing_id": "9007199254740993123",
  "listing_name": "Example studio",
  "guest_name": "Example guest",
  "guests": 2,
  "adults": 1,
  "children": 1,
  "check_in": "2030-12-30",
  "check_out": "2031-01-03",
  "room_fee": 1000,
  "cleaning_fee": 100,
  "host_taxes": 160,
  "host_service_fee": -170,
  "nightly_rate_adjustment": 0,
  "weekly_discount": -100,
  "monthly_discount": 0,
  "payout": 990
}
```

Only MXN is supported. The current flow omits currency, which implies MXN.
Verify currency upstream before enabling writes. Send signed numeric components
with at most two decimals and zero for absent adjustments. Payout must equal the
sum of all seven components to the cent. Withhold 2.5% and 8% separately, rounded
half up, on room total plus cleaning, adjustment and both signed discounts.
The response and stored booking use the corrected payout and the effective average
nightly room fee. Add the signed nightly adjustment and weekly and monthly
discounts to the gross room total, divide by nights and round half up to cents.
Cleaning fees contribute to withholding, never to room charges. Preview and
write reject a negative adjusted room total (HTTP 422) before dividing by nights.
A fully discounted room can have a zero rate if the original room charge,
withholding base and corrected payout remain positive and the amounts reconcile.
The example yields 885 MXN payout and 225 MXN per night for four nights.

Use a digit string for listing_id. Unit creation and editing derive airbnb_id from
supported Airbnb calendar URLs. Preview a missing-ID backfill with
`php bin/console app:backfill-airbnb-ids`. The separately authorized write uses
`--apply` and includes inactive units. Review conflicts and unsupported URLs first.
Imports require a unique mapping and exclude Inactive units. Listing titles can change.

## Outcomes

| HTTP | Status | Meaning |
|---|---|---|
| 200 | preview | Read-only decision. Check action, unit_name, nights, room_fee and payout. |
| 201 | created | New booking saved. |
| 200 | updated_ical | Linked placeholder enriched in place. |
| 200 | duplicate | Same stored reservation fields. No changes. |
| 400 / 415 | invalid | Bad JSON, query parameters or content type. |
| 401 / 403 | | Check JWT and account permissions. |
| 409 | conflict | Review conflicting booking, staging row, mapping or calendar event. |
| 422 | invalid | Correct input or missing/inactive mapping. |
| 500 | error | Investigate and preview again before retrying. |

Preview does not execute writes or downstream listeners. It cannot guarantee that
a later write will succeed. Retry the original input after a timeout. The duplicate
comparison uses unit, booking code, dates, guest name, guest total and normalized
money fields. Retries never replace the original staging breakdown.

## Structured staging data

Apply Doctrine migration `Version20261219000500` before using the new code.
Rollback means reverting the application while retaining the nullable columns.
There is no historical backfill. Legacy email imports keep all new fields NULL.
Recovery preserves the original legacy row. Preview and duplicate requests do not write.

New structured staging rows record `import_method=structured_api`, UTC `imported_at`,
`listing_id`, `adults`, `children` and `currency` (MXN). The ten new DECIMAL(12,2)
amounts preserve `room_fee_total`, `host_taxes`, `nightly_rate_adjustment`,
`weekly_discount`, `monthly_discount`, `host_service_fee`, `airbnb_payout`,
`withholding_base`, `income_tax_withheld` and `vat_withheld`. The existing
`cleaning_fee`, nightly `room_fee` and corrected `payout` retain their meanings.
The operational booking schema is unchanged.
Conflicting existing bookings are never automatically corrected.

## Operational boundaries

Deploy the fallback guard before enabling both writers. During mailbox transition,
run the structured flow immediately and delay the legacy flow 15 minutes from its
own trigger. The delay gives priority but does not guarantee delivery order.
Both endpoints take the same MySQL lock per confirmation code. A completed
booking makes the legacy endpoint return HTTP 200 with `success: true`,
`status: duplicate` and `code` before parsing amounts or writing anything.
Ambiguous bookings, detached placeholders and staging-only imports require
review (409). The fallback validates the linked placeholder before staging.
The legacy listing name must resolve to one eligible unit and the inferred dates
must match the booking and event. Only the structured endpoint can replace
a missing event link. Keep 409 responses on the failure notification path.
The listener processes only the inserted row. Explicit batch reprocessing
checks the same calendar rules per row and skips unsafe enrichment.
A rejected structured request may leave no record, so the fallback can still
attempt legacy parsing. Monitor both flows. Never replay the entire mailbox.

Writes claim the staging code with DBAL and process a single reservation in the
same transaction, bypassing the legacy Doctrine staging listener. Structured dates
are ISO strings. Retry through this endpoint, since the legacy batch command uses
day/month text. A MySQL confirmation-code lock coordinates writes with iCal
placeholder creation. Calendar enrichment requires matching unit, code and dates
and preserves the booking ID and event link. Existing booking listeners still run.

Preview and write apply the same safeguards to linked events, replacement events
and legacy recovery. Only unpaid, zero-payout `ical-create` placeholders named
`Missing email` qualify. Booking status must be `Upcoming`, `Ongoing` or
`needs_details` and sync status must be `matched` or `missing_booking`.

Exactly one event must match the unit and confirmation code. It must be a
non-cancelled reservation with the exact stay dates and no block flag.
A linked event must belong only to this booking. If synchronization cleared
the link, the replacement must be unclaimed. Preview reports
`replacement_event_id` without linking. Unsafe matches return HTTP 409 without
changing the booking, calendar links, staging, cleanings or monthly slices.

By default, a pre-existing staging row blocks the
write with HTTP 409 even when the replacement matches. Review that row separately.

## Recover one failed legacy email

For an individually reviewed reservation, add both `"recoverLegacy": true` and
`"dryRun": true` to the original structured payload. Recovery defaults to false.
Expect `action: recovered_legacy` and check the booking ID, event, unit and amounts.
Do not add this option to the routine flow. Only after review, sending the same
request with `dryRun` false enriches that placeholder and retains the staging row
unchanged. Recovery cannot create a new booking. A completed import returns
`duplicate` for an equivalent retry or HTTP 409 for different booking data.

The placeholder must be unpaid and upcoming, ongoing or awaiting details, with
matched or missing_booking sync status and one unshared, matching calendar event.
The original Airbnb email must have no unit ID, one failed date (N/A or a star
rating) and one matching day/month. Code, booking date, guest, count, listing,
cleaning fee and corrected payout must agree. The staged nightly amount must match
the gross or adjusted room total divided by nights, rounded to cents. Other cases
require manual review.

## Local verification

Use synthetic data only. The opt-in integration test checks the dev environment,
Mailpit, disabled storage credentials and loopback owners2_dev, then rolls back.

```sh
vendor/bin/phpunit
APP_ENV=dev RUN_RESERVATION_LOCAL_TEST=1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php tests/Controller/AirbnbReservationImportTest.php
```
