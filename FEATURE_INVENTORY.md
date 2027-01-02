# Owners2 feature inventory

This document is the starting point for simplifying Owners2 without breaking operational integrations or losing historical data. It is an evidence-based inventory, not authorization to delete code or tables.

Snapshot basis:

- Source branch: `develop` after the local-development setup merge
- Database evidence: local clone of the production database, copied 2026-09-01
- Runtime evidence: frontend routes and navigation, Symfony controllers and commands, production cron previously audited on 2026-08-31

## Classification

- **Protect**: operationally critical or connected to an external system. Add tests before changing.
- **Keep**: clearly used and supported by current data or navigation.
- **Review**: implemented and possibly used, but the owner must confirm the workflow.
- **Removal candidate**: strong evidence of duplication, a placeholder, or no current use. Remove only through the retirement process below.
- **Operational issue**: not necessarily obsolete, but currently inconsistent or unsafe.

## Critical integrations

### Administration billing emails — Keep

[Utilities and Software](docs/api/dashboard-notifications.md#software-expense-preview-and-import)
share one six-hour check with independent Graph checkpoints. Software invoices generate normal-priority notifications. AWS is enabled by default.
Microsoft and ChatGPT have independent switches and remain off pending invoice validation. Development leaves Outlook unchanged.
The initial production import ran on 2027-01-02 (#263). Outlook acknowledgement and six-hour polling were activated separately that day for Utilities and AWS.

### HausIn public inquiries and communications — Live on www.myhausin.com

The Spanish and English proposal and message forms on Amplify use the production
Symfony endpoint and durable queue from `d120ec3`. Valid visitor addresses are
unrestricted. The scheduled worker sends staff and visitor mail through Microsoft
Graph. Since `c5def69`, bilingual visitor confirmations omit names, comments and
building names. Proposal summaries include only approved location, bedroom and
status values. Staff notifications and stored inquiries retain the full submission.
The live bilingual site includes Tulum and Playa del Carmen pages and a custom 404.
Since `b77bfe8`, [Brokers in Spanish](https://www.myhausin.com/brokers/) and
[Brokers in English](https://www.myhausin.com/en/brokers/) use the same endpoint
and queue. The broker form requires a WhatsApp number and records the selected
interest (partnership or referral terms). Staff receive the inquiry details.
Visitor confirmations use fixed bilingual copy in the selected language.
The [dashboard inquiry alerts](docs/website-inquiries.md#dashboard-inquiry-notifications)
are live for new submissions from all three forms after the mail jobs commit (#268, `7dc33ff`).
Production explicitly enables the default-off flag. Admin 1 receives High alerts on desktop and mobile. Staff mail skips the extra Sent Items copy and visitor confirmations retain theirs.
For pending inquiry and email verification and Inbox synchronization see [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations). See [website inquiries](docs/website-inquiries.md) and
[Inbox operations](docs/communications-inbox.md).

### Airbnb booking email ingestion — Protect

Observed application flow:

```text
external sender
  -> authenticated POST /api/airbnb-import
  -> airbnb_email_import
  -> AirbnbEmailImportListener
  -> BookingProcessingService
  -> all_bookings
  -> booking_month_slice and downstream booking logic
```

Key evidence:

- `airbnb_email_import` contains 1,000 records.
- `all_bookings` contains 1,242 records.
- The repository does not contain a Gmail/IMAP mailbox reader. An external system must be posting parsed email content to `/api/airbnb-import` or importing `.eml` files.
- `/api/airbnb-import` is protected by the general JWT API firewall; the upstream sender therefore depends on an authentication arrangement outside this repository.
- In this branch `AirbnbEmailImportListener` processes only the inserted row. The HTTP fallback, listener and batch use the same calendar eligibility checks as structured imports. Legacy enrichment requires an existing event link.
- `app:process-airbnb-imports` provides a recovery/reprocessing command.
- `app:import-airbnb-email <file>` supports manual `.eml` imports.

Do not change this pipeline until we have:

1. Identified the external sender and how it authenticates.
2. Saved representative confirmation, alteration, and cancellation emails.
3. Added parser, deduplication, date-boundary, and downstream side-effect tests.
4. Documented how failures are detected and replayed.

### Structured Airbnb reservations — Deployed in #199

[POST /api/airbnb-reservations/import](docs/api/airbnb-reservations-import.md) resolves unit.airbnb_id, validates MXN components, includes signed weekly and monthly discounts in withholding, and creates or enriches one booking. It shares booking calculations and downstream listeners with legacy intake. Preview is read-only. The production endpoint and 37 listing mappings are in place. The owner confirmed automatic production imports on 2026-12-30. Release #201 calculates effective nightly rates from adjusted room totals, rejects negative totals, skips completed duplicates before legacy parsing and serializes both writers by confirmation code. Structured, legacy and batch enrichment share calendar eligibility checks. Migration `Version20261219000500` adds nullable structured inputs and withholding details to `airbnb_email_import` without backfilling legacy rows.

### Manual Airbnb reservations — Server release #203

The dashboard requires a unique confirmation code, saves sanitized notes and adds “Check meter” to arrival and departure instructions for stays longer than 15 nights. Symfony selects the read-only Airbnb commission by unit payment type and check-in date on creation. Private commission remains editable.

Manual Airbnb creation and changes to dates, payout or cleaning fee estimate the nightly rate as `max(0, payout - cleaning fee) / nights / 0.84`, rounded to cents for ordinary paid stays. Unrelated edits preserve imported rates. Existing reservations were not recalculated in bulk.

### Airbnb iCal synchronization — Protect

Observed application flow:

```text
unit.airbnb_ical
  -> app:sync-ical
  -> Airbnb HTTP feeds
  -> ical_events
  -> app:reconcile-bookings
  -> booking links, conflicts, alerts, and placeholders
  -> booking calendar and iCal review UI
```

The unit private_ical_enabled switch controls both calendar directions. Review active units with configured Airbnb feeds and a disabled switch before release. No flags are automatically changed. Pausing calendar sync leaves email ingestion, listing identity, saved feeds and historical data intact. The scheduled command records successful imports by unit and feed digest in server-local var/metrics/ical-units without storing the feed URL.

Inactive units and units with sync disabled are excluded from iCal imports, reconciliation, placeholder creation and dashboard iCal conflicts. Private calendar exports reject inactive units even with a valid token. Stored bookings, events, flags and URLs are retained. Onboarding follows the existing rules. After reactivation, stored alerts may appear before reconciliation refreshes them. Private export still requires its enabled flag and a valid token.

The application also exports private reservations as an iCalendar feed for Airbnb to consume.

Key evidence:

- `ical_events` contains 1,000 records.
- Production runs iCal synchronization every 15 minutes and reconciliation daily.
- The reconciliation service can create placeholder bookings when iCal contains a reservation missing from email ingestion.
- Airbnb uses exclusive `DTEND`; Owners2 booking checkout is also a departure date, so the last occupied night is the previous date.

Required protection:

- Parser fixtures using saved Airbnb ICS responses
- Tests for checkout-day reuse, blocks, cancellations, missing events, and duplicate reservation codes
- Dry-run reconciliation verification before changing matching rules
- Metrics and alerting for failed or stale synchronization

### Booking lifecycle and housekeeping effects — Protect

Bookings feed month slices, calendar availability, financial reports, status updates, holds, housekeeping cleanings, and reconciliations.

Reservation status changes from Upcoming to Ongoing at 15:00 on the stored check-in date and from Ongoing to Past at 11:00 on the stored checkout date, using the shared America/Cancun business clock for all cities. These cutoffs apply when status is recalculated. The check-in/out schedule and housekeeping continue to use the stored calendar dates.

Current exact local snapshot counts:

| Data | Rows |
| --- | ---: |
| Bookings | 1,242 |
| Booking month slices | 1,380 |
| Housekeeping cleanings | 868 |
| Housekeeping transactions | 1,262 |
| Housekeeping reconciliation | 201 |

Critical commands include:

- `app:update-booking-status`
- `app:holds:auto-cancel`
- `app:refresh-month-slices`
- `app:recalculate-bookings`
- `app:update-booking-calculations`
- housekeeping backfill commands

Booking form date safeguards: new/edit booking checkout calendars start one day after check-in. Typed invalid or non-increasing dates show a field error and prevent saving. Private-reservation creation and ordinary booking date updates also reject invalid ranges with HTTP 422 before writes or downstream side effects. Existing records and separate Owners2 Hold/Block rules are unchanged.

Since #182, checkout synchronization omits reservation notes to preserve independent cleaning instructions. Cleaner check-activity responses hide guest names, general notes, check-in notes and checkout notes. Notas Limpieza uses hk_cleanings.assign_notes (API cleaning_notes). Legacy exact reservation-note copies and the known iCal placeholder are suppressed for cleaners without changing historical rows. Checklist reports remain separate.

Housekeeping completion policy:

- Booking lifecycle synchronization may create or update the checkout cleaning, but a new cleaning remains `pending`.
- Changing a reservation to `Past` must not mark its cleaning `done`.
- Only an authenticated Cleaner acting as themselves, or an Admin/Manager, may explicitly complete a cleaning.
- Explicit completion records `done_at` and, when an employee identity is available, `done_by` before running the existing reconciliation/transaction logic.
- Booking cancellation synchronization remains in place. Selecting Cancelled in the shared booking edit form defaults Payout and Cleaning Fee to zero. Payout can be overridden; Cleaning Fee is locked at zero. Save asks “Confirm Cancellation?”; Confirm saves through the existing handler and closes the editor on success, while Cancel dismisses the prompt and retains the edits. Opening an already cancelled booking preserves any saved payout override.
- Reservation screens display 0.00 · Waived while the linked checkout or owner cleaning is Cancelled. The original reservation fee remains stored. Extra cleanings do not waive it.
- Manual cleaning cancellation retains the row in HK Reconciliation and HK Cleanings, with Cancelled last in the status filters. Reconciliation asks for confirmation before cancelling. Cancellation and deletion of all linked HK transactions are atomic; cancelled rows are excluded from financial totals and billed cleaning charges. Costs, notes, and reconciliation history are retained. The linked reservation cleaning-fee deduction is waived in generated owner reports (page and PDF); prorated owner payout deductions are credited back without changing stored reservation fees or month slices. Commission and actual reservation payouts remain unchanged. Booking sync preserves manually cancelled rows. Reopening to Pending clears the manual report status and contributes nothing until completed/reported again. Previously reconciled pending rows remain visible, including Tulum.
- Overdue cleanings remain pending and should be highlighted by the client rather than silently completed.
- Cleaning statuses are unified through a single display-status service (`HKCleaningDisplayStatus`) shared by the cleanings view, check-in/out view, and reconciliation (#56).
- Reconciliation shows a red loss warning when total cost exceeds Charged and an amber Paid warning when Paid exceeds the unit’s normal rate. Both warnings can apply. Tulum compares labour, Playa compares the combined standard service. The normal rate effective on the first of the checkout month (including a missing rate) freezes with Charged.
- Playa and Tulum reconciliation freeze Charged on first Done or Reported. Reopening, changing fees or editing costs retains the first amount, including zero. Cleaning Results uses the same amount. Existing Done or Reported cleanings take the charge displayed at migration time.
- Playa reconciliation uses Paid for the combined labour and laundry amount. Existing separate laundry costs remain visible in MXN and count toward total cost. Tulum records Paid and Laundry separately in MXN. Pending and Done cleanings auto-report on cost entry when Paid is filled in Playa, or both Paid and Laundry are filled in Tulum. A zero is an entered amount. Manual statuses and edits to reported work use the row save action. The Notes field supports inline editing. Navigation and filter changes prompt before discarding drafts.
- Eligible cost entries autosave on blur. Other row edits use Actions → Save changes.
- Marking a Playa del Carmen cleaning `reported` in HK reconciliation completes it (`done`, with `done_at`) unless it is already done or cancelled, so reported cleanings reach the unit month report's gastos. Existing `reported` + `pending` rows need a separate, backed-up data fix.

The local production-derived snapshot contains 40 post-2026-06-01 `done` cleanings with neither `done_at` nor an employee and no submitted checklist. These are strong candidates for historical automatic completion, but any correction must be a separate backed-up, reviewed data operation because older manual bulk actions may be indistinguishable.

These operations must become covered by repeatable tests before booking entities, statuses, or date rules are refactored.

### Completion notifications — production active

Cleanings and Service Jobs record each authenticated completion in a delivery
ledger. Admin completions are suppressed. Recompletion after reopening records
a new event with the same task ID. Retries keep the event ID and payload.
Cleaner attribution uses the authenticated user's linked Employee. Power
Automate and Telegram were tested locally. Release #135 deployed the server code
and ledger migration at `5696896` on 2026-12-03 (America/Cancun). Owner smoke
tests passed. Production delivery is enabled, with a five-minute retry cron as
www-data in America/Mexico_City server time. Cleaning 1114 delivered on attempt 1
without [TEST]; the owner verified Admin suppression. Scheduled invocation is
verified, while Service Job notification delivery and failure-retry/recompletion
remain unverified in production. See [the delivery contract](docs/api/completion-notifications.md).

### Documents, S3, reports, and email — Protect external writes

### Condo overview

The desktop Condos directory links to active units by name, groups contact cards under the main contact and summarizes shared photo coverage and Airbnb guide updates. The admin-only condo table summary reads existing metadata in batches. HOA and access details remain in Overview.

Since #232, Condo Brief exports and Airbnb progress use the requested condominium and its linked units even when a unit has the same numeric ID as the condominium.

Overview exports a [Condo Brief](docs/PHOTO_PACKAGE.md) with public location context, manual notes, amenities, current photos and archive thumbnails. The ZIP contains the offline HTML guide. Condo Content edits allocated area descriptions and shared guest access and location copy. Saved Other things to note flows to associated units with the shared About HausIn template. Reviewed imports can update, move, archive or restore existing condo photos by ID. The local photo skill reviews neighborhood text and photo allocation separately. Condo Overview accepts one reviewed ZIP with automatic batching, previews approved archive decisions and stores accepted neighborhood output for the Unit Brief.

Desktop admins select a condo row for a profile with Google Maps, HOA details, active units, contacts and amenities. Existing MySQL condo and contact drawers remain available. The local SQLite amenity settings supply shared area options to condo galleries and linked unit tours. The Pictures tab groups the private source gallery by shared area, Other and Archived and supports local condo briefs and reviewed English ZIP imports matched to enabled amenities. The condo Airbnb guide reads saved shared media and English text, with optional reviewed updates for matching images. Unit Details combines private and shared recommendations into a separate Airbnb guide with an ordered export. The optional shared location is keyed by condo ID in local SQLite and can be entered manually or reviewed from a Maps link.

### Unit overview

The desktop Units table keeps the quick access drawer, edit and overview shortcuts. Admins can filter by connection, checklist or guide progress, services and alerts. The admin table summary reads existing gallery and checklist metadata in batches. The dashboard uses one Internal thumbnail per unit, falling back to its clean private Airbnb cover, first active private picture or a placeholder. Room and listing covers remain independent. Only configured private rooms count toward unit photo alerts. Shared areas are checked on Condos. Condo entry codes are optional.

Select a unit row for a read-only summary and calendar link. Local admins edit through Configuration. The top four dialogs load their own fields and submit only changes to development-only admin endpoints. Saving updates the existing unit in owners2_dev. The overview response is limited to display fields. The original form endpoint remains unchanged.

### Property permissions (local release candidate)

Unit and condo management, contacts, legacy media and private property details require ROLE_ADMIN. Employee-level staff keep operational unit lookups. Managers and admins also receive transaction fields from the generic unit API. Clients have no access through these management or staff lookup endpoints. Mobile V2's dedicated access endpoint keeps its existing scope.

Admin drawers use separate display and edit projections. Access codes and Wi-Fi details remain visible to admins. The Airbnb password accepts replacements only. A blank edit keeps the stored value. The private calendar export link loads on Copy. Property responses use private, no-store caching. Existing credential storage and public calendar delivery are unchanged.

Release the dashboard and API together and reload open tabs. Legacy full-form saves return 409 to protect omitted fields. Verify the manager workflow and housekeeping rate editing before rollout. The generic unit PATCH now requires admin access.

### Unit management changes (local)

The admin drawer submits changes only. The card and drawer share validation and relation handling. Unit.condo owns the existing condo_id column. The condoId response is derived from that association. Selecting a condo also sets the city. Invalid client or condo references reject the whole edit.

Moving to Inactive records a missing end date and disables private iCal. Activation preserves the calendar setting unless explicitly changed. An existing end date blocks reopening pending a separate management-term workflow. Creation of a new active unit retains the existing calendar default. Changing payment type to CLIENT routes Airbnb payments to Client. Saving an unchanged payment type preserves the existing route.

The regression test in tests/Controller/UnitLifecycleTest.php creates synthetic tables in memory and clears Doctrine between writes and reads. The same checks passed on a disposable local MySQL 8.0.43 schema. Production data and legacy historical terms still require preflight review.

### Private property photo library (Admin, active in production)

The [pilot transfer and existing-property backfill](docs/property-release.md) are explicit maintenance operations. A local rehearsal verifies the package and backfill while preserving legacy rows.

[Media recovery](docs/property-media-recovery.md) records pending uploads and deletion progress. Queue reporting is read-only. File verification and retries require explicit targets. No scheduled worker is installed.

The [MySQL dashboard integration](docs/private-photo-storage.md) uses request-local MySQL tables for editing and private S3 for image bytes. Tests use a disposable schema and private disk.

The [MySQL configuration bridge](docs/property-configuration.md) is enabled for the local pilot. MySQL owns saved layouts, beds, amenities and pins. SQLite retains a revision-checked projection for the gallery and legacy readers. The separate production storage service uses MySQL directly and restricts S3 to the production role and prefix. Production management routes are enabled for administrators. Website and client photo delivery remain disabled.

Local administrators can save layouts and sleeping arrangements independently in Unit Details → Configuration. The opted-in pilot projects MySQL rooms and bed quantities into SQLite. The development media bridge stores photo metadata in MySQL and verified private variants in development S3. See [storage and recovery](docs/private-photo-storage.md). It reuses stable room IDs for picture assignments. The first saved configuration becomes the local source for unit type, full bathrooms, capacity and assigned beds. The legacy drawer then links to Configuration. New units and units without saved layouts retain legacy entry. Condo parking rules take precedence. A development-only projection supplies Doctrine readers, the Units filter, calendar responses, Portfolio Performance and dashboard unit type options. It keeps original MySQL values intact. Direct database consumers still see the original columns. Do not deploy this local bridge as a migration.

Unit Details → Pictures opens Photo Tour for administrators. Saved rooms, Unassigned and Other support direct uploads, bulk moves, room covers and independent ordering. All Photos retains the channel and shared condo controls. Elevator, Security and Front desk are amenities with optional photo tags. Their photos appear in Other and export to Airbnb Additional photos. Condo Overview shows pending photo tasks for each active unit and opens its Airbnb Listing Guide. Every non-archived condo photo is inherited automatically, including Unassigned as Additional photos. Archiving and restoring change membership across linked units. Reviewed replacements inherit positions. Each unit tracks Airbnb uploads and removals independently. Unit Details supports an optional per-unit common area code in Access & Connectivity. Studio layouts use Sleeping Area. Open shared galleries in Condo Details → Pictures. The standalone Property Photos and Unit Media pages have been removed from navigation and routing. Legacy files and APIs remain intact. Units reference shared condo originals and keep separate Internal, Airbnb and HausIn arrangements. Archived sits outside All Photos and supports moving photos back to rooms. Confirmed single and bulk deletes remove all variants. Shared originals, metadata, area assignments and archive state are managed from condo galleries only. Private selections, order and covers stay independent. Mixed batches cannot change or delete sources. Shared writes check a gallery revision including linked units and channel usage. Refresh stale galleries and repeat import previews after conflicts. Condo archive preserves listing references and deletion removes them across units. Import from ChatGPT accepts [unit photo packages](docs/PHOTO_PACKAGE.md) with final images, source filenames and English captions and alt text. Only the enhanced file is stored at full resolution for new imports. Unit room descriptions and shared condo area descriptions use English independently of photos. Pictures → Airbnb Photos exports clean photos by room under Unit and Condo. Download All in Photo Tour and All Photos adds the remaining active photos and the unit archive. Archived condo photos stay in Condo Details. Export selected retains its text guide and individual copy buttons. When saving a new order, archived selections follow active photos so their saved positions stay unique. Import review preselects unique room matches separately for photos and descriptions and allows manual overrides. `/api/admin/property-photos` uses a local registry and private image variants, independent of the existing public UnitMedia pipeline. Airbnb and HausIn are descriptive labels only. See LOCAL_DEVELOPMENT.md for storage, scope and verification. No production bucket, migration or publication is enabled.

### Xifra reception email format

The [branded reservation email](docs/api/dashboard-notifications.md#xifra-message-format)
uses the apartment number in the subject for 4C, 5A and 5C. Mailpit and Graph
share the HTML layout and embedded HausIn logo. Dashboard history records the
subject and plain reservation summary. Delivery requires separate activation.

### Existing files and delivery

- `unit_document` contains 1,476 records.
- `unit_document_attachment` contains 1,374 records.
- Unit media and document services can write to or delete from S3.
- Report services generate PDFs, signed links, payment requests, and email.
- Local development disables the two UnitMedia S3 mutation listeners and sends mail to Mailpit, but document upload services can still instantiate S3 clients when their endpoints are intentionally called.

Before simplifying these areas, identify every bucket/key convention, signed-link consumer, and outgoing email workflow.

## Feature domains

| Domain | Initial classification | Evidence and recommendation |
| --- | --- | --- |
| Reports → Portfolio Performance | Deployed in #205 | Desktop admins only. Read-only booking history, standardized and historical earnings, comparable utility benchmarks and actual unit expenses. See [UI status](docs/ui/IMPLEMENTATION_STATUS.md). |
| Shared alert interaction state | Keep; conflict extension in development | Service-alert database read/dismiss state shipped in PR #122. `feature/conflictAlertResolution` extends the existing per-user table/API to booking-conflict snapshots, with confirmed import of matching legacy browser dismissals and changed-evidence recurrence. Existing reconciliation and X eligibility remain unchanged; unpaid reservations remain on their existing path. No new migration. Conflict extension is local and unreleased; dropdown and review triggers remain future work. See [contract](docs/api/alert-user-state.md). |
| Desktop dashboard homepage | Keep — deployed in #194 and #196 | The compact desktop summary shows Reservations / Guests, Reviews, Occupancy and Commissions. The desktop Agenda groups same-day turnovers under Cambios before standalone CheckIn and CheckOut for each city. The Payments card excludes expected-versus-paid differences from rows and counts. My Day gives Agenda and My Tasks full-height columns alongside stacked Payments and Notifications. Header shortcuts open Conflicts and Reviews. Release #143 (`ac2f3c1`, 2026-12-05 America/Cancun) adds three Quick Actions (welcome/date removed after owner review to recover vertical space), and a single-month seven-KPI summary. Existing transaction, booking, Block/Hold forms and the Service Job dialog are reused. Admin-only Service Jobs remain restricted. Month/city selection is independent of Actividad; successful creation refreshes cards without resetting its day. Existing monthly server values/calculations and API contracts are unchanged. Active Units and unsupported city totals show placeholders; net result remains company-wide. Occupancy Watch is removed only from this homepage, with its component/endpoints retained. Alertas actions and Actividad operations remain. Admins also have a Notificaciones card sharing the persistent bell controller, rows, read/archive state and polling; three columns at extra-large widths, with notifications below the operational pair on narrower desktops. No schema/mobile/global-navigation changes. See `docs/ui/homepage-redesign.md`. Owner approved and confirmed production smoke tests passed. HK attachment retries retain the acknowledged transaction ID and successful uploads within the mounted form session. |
| Utility email notifications | Deployed in #224 | Admin alerts for Cancun Gas, CFE, GigNet and Totalplay. Desktop and mobile presentation shipped. See [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations). |
| Front desk booking shortcut | Deployed in #224, branded Xifra mail in #235 | High New Booking alerts for 13 specified units exclude Owner stays. Admin copies a Spanish WhatsApp draft from the card or bell. Xifra uses Mailpit in dev. Automatic sending requires a separate activation timestamp for new bookings. See [Pending Production Activations](PROJECT_STATUS.md#pending-production-activations). Uses existing notification storage. See [the contract](docs/api/dashboard-notifications.md#front-desk-booking-alerts-featureshortcuts). |
| Persistent dashboard notifications | Keep — production active | Release #137 (`ff826fc`, 2026-12-04 America/Cancun) adds shared event content and per-user read/archive state, restricted Power Automate intake (initially Airbnb `review_received`), event deduplication, Admin recipient-scoped APIs and 30-day auto-archive from portal receipt, including unread items. Restore starts a fresh deadline. Migration `Version20261204000100` passed disposable MySQL tests and is applied in production (252 executed, none pending or unavailable). Production recipient is enabled Admin 1 (Pedro). Intake and owner notification UI checks passed. Restricted temporary tunnel checks passed with synthetic events. The Admin dashboard bell now has type icons, Active/Archived views, approximately six visible rows, scrolling/paged loading, visible-row automatic reading and archive/restore. Badge counts unread active items. New arrivals also show a three-second top-right banner with type icon, hover pause and X dismissal; banners leave notifications unread. Detection polls every 10 seconds, with a silent initial baseline. The full history table remains deferred. Existing calculated alerts, legacy paths and Telegram delivery are unchanged. Release #139 (`7bf9d96`, deployed 2026-12-04 America/Cancun) adds informational `review_published` for all 1–5 ratings, full JSON metadata retention (including null/partial stays and nullable unit ID), stars/stay/publication-date presentation and View review. Incomplete stays are hidden; no unit-name lookup is performed. Owner confirmed production creation, same-ID duplicate retry and UI checks. No permanent review records, reporting, Telegram or schema changes. See [backend contract](docs/api/dashboard-notifications.md). |
| Stripe payment alerts | Keep | Successful payments create deduplicated Admin notifications. On `feature/netpay`, read-only enrichment adds Checkout product details and the charge net to the same notification payload; pending amounts update in place. See [notification contract](docs/api/dashboard-notifications.md#stripe-payment-alerts). |
| Dashboard domains | Keep during transition | `dashboard.myhausin.com` and `dashboard.owners2.com` serve the same production application/database as of 2026-11-28. Infrastructure activation is complete; flow migration and old-domain retirement are pending. See [activation record, dependencies, and rollback](docs/operations/dashboard-domain-migration.md). |
| Authentication and roles | Keep | Admin, manager, employee, supervisor, and client roles protect desktop and mobile routes. Deployed in #211, [persistent sessions](docs/operations/device-sessions.md) cover one enrolled Admin browser and the Admin/Cleaner app with 72-hour inactivity expiry. Admins can revoke devices from HR. |
| Clients, condos, and units | Keep | Core property master data: 30 clients, 25 condos, and 52 units. Used across nearly every operational domain. |
| Bookings table and calendar | Protect | Central system of record with 1,242 rows and multiple downstream consumers. The basic desktop table adopts the Unit Transactions toolbar/table styling and 25-row pagination, with Check-in month, Status, Unit, Guest, and Clear Filters above the table. The month selects check-in bounds; the current month additionally includes ongoing stays from earlier months, while historical selections stay strict. Clearing restores the backend default window. Row order is Ongoing, Upcoming, Past, Cancelled, Expired. Holds/Blocks join Ongoing/Upcoming by stay dates using Cancun arrival/departure cutoffs; finished soft rows join Past. Active groups use earliest check-in first and terminal groups use newest checkout first. Active Holds display Hold in amber and Blocks display Block in grey, derived from guest type; status filters match these labels. The toolbar Status dropdown always offers Ongoing, Upcoming, Block / Hold, Past / Expired, Cancelled in that order, with matching status text colors. Expired/Cancelled are retained, and finished Blocks display Past without changing stored statuses. Header filters and the New Block action are removed from the basic view; New Booking, focus links, payment actions, and booking drawers remain. The refresh-shaped full-view toggle is removed from the basic toolbar. Full-view presentation is retained. |
| Airbnb email ingestion | Protect | External entry point and 1,000 historical import rows. Upstream sender is not contained in this repository. |
| Airbnb iCal sync and reconciliation | Protect | Frequent production job, 1,000 events, booking fallback and conflict detection. |
| Airbnb guest reviews | Keep | Desktop Admins can work the review queue under Alertas → Reseñas Airbnb. The Manager dashboard also has the queue. Reviews are submitted manually in Airbnb, and Owners2 records completed, skipped, and timed-out outcomes for reporting. |
| Bookings → Reviews | Local feature | Admin-only `GET /api/airbnb-reviews` reads only permanent ratings from `reviews_airbnb_rating`. Desktop `/bookings-reviews` filters by unit and publication period. Booking month uses checkout, falling back to publication date for missing checkouts. No email import, inbox changes or external calls. |
| Airbnb received ratings | Keep | The [direct import](docs/api/airbnb-review-ratings-import.md) was released on 2026-11-29. Since release #189, the [published notification import](docs/api/dashboard-notifications.md#permanent-ratings-on-featureconflicts) also saves permanent ratings by unique Airbnb review ID with optional stay dates and name-based unit matching. Both rating import paths accept missing guest names and resolve the confirmed Amira spelling while preserving submitted names. Month Summary uses publication month. Consolidated Results uses checkout month for the average and count, falling back to publication month when checkout is missing. All reports use only `reviews_airbnb_rating`. The [production backfill](DEPLOYMENT.md#airbnb-ratings-backfill-before-the-first-ratings-only-release) added 15 missing ratings on 2026-12-18. |
| Holds and soft reservations | Protect | Affects availability and automatic expiry. Test before consolidation. |
| Housekeeping cleanings and reconciliation | Keep | High-volume operational data and automatic booking side effects. Local `feature/tulumHK` shows check-in-only activity in the mobile Limpiezas view for both Tulum and Playa, including arrival counts. Arrival-only cards have no cleaning status and do not count as cleanings. City access restrictions remain in place. Local employee/unit exclusions hide Rosario’s unit-51 cleaning activity and deny cleaning updates, independently of explicit Service Job assignments. Not deployed. |
| Service Jobs | Keep | Release #207 deployed Shuttle summaries and WhatsApp copying in desktop Service Jobs and Agenda. On the shuttleassign branch, new Shuttle allocations retain Paid, Charged and files on the Service Job. A nonzero margin posts to the unit city’s Owners2 ledger. Break-even records still count as allocated. Historical HK allocations are preserved. The desktop table uses the HausIn toolbar and table styling, top Month/Unit/Status filters, Clear Filters, and 25-row pagination; jobs remain newest scheduled date first. Column filters are removed; deep links and operational actions are retained. For Limpieza Extra (category 8), Cleaning Type stores Initial, Mid-stay, Redo, Refresh, Other, Sofa cleaning, or Deep cleaning in Description; legacy descriptions remain editable and known descriptions are translated in Spanish client reports. Admin-only scheduling under Housekeeping. The Admin dashboard shows scheduled jobs alongside extra cleanings in Actividad → Servicios for the selected day. Activity Schedule also shows scheduled jobs by date and city for Admins. Jobs use a curated selection of transaction categories (Blancos Extra, Limpieza Extra, Mantenimiento, Otros ID 15, Servicios Externos; new-job choices alphabetical with Otros last locally) and can be assigned to providers from the existing directory. New assignments require a unit first and filter providers to its city or Both; the backend validates coverage. Unit changes clear incompatible choices, while unrelated edits preserve existing assignments. Local `feature/tulumHK` adds an optional unique Employee link to existing providers; Rosario and Jovita are linked in local `owners2_dev`. A guarded data migration carries their two links and Rosario’s unit-51 cleaning exclusion with the release, without copying local job records; production is unchanged. External providers remain unlinked. Linked providers display an Employee badge linking to their focused HR row. Mobile Mi agenda now shows assigned Service Jobs separately from city-scoped cleanings. Enabled Cleaners can save separate worker notes and complete only their own jobs; Admins can complete or reopen. Completion records the authenticated user and UTC time, displayed in Cancun. Historical unknown completions remain null. No financial allocation is triggered. Desktop Notes cells show assignment instructions above provider notes (dash until Done, italic “sin notas” when Done without notes). Provider cells show provider name above Cancun completion time and the actual actor, using “Admin” for administrators; unknown historical completion times remain a dash. Handyman access, shared-field inheritance, and the employee toggle remain future work. Local only; not deployed. Admins can explicitly allocate completed jobs to multiple Labour and Equipment transactions. Local billing supports Client, Owners2, Guest and Housekeepers for job defaults and editable allocation targets. Non-Shuttle allocations billed to Owners2 use the HK city centre and pair with an Owners2 city Gasto for the full positive Charged amount. Standalone HK transactions billed to Owners2 follow the same rule. The O2 category is Servicios Externos and the description combines the HK category and optional description with a middle dot. Edits and deletes synchronize the pair. Each line defaults to the job setting without rewriting it when overridden; historical lines are not backfilled. Each Client-billed line appears in the owner report for its transaction month. |
| Housekeeping laundry | Review | Laundry Records is disabled in desktop navigation and routing. Historical records, rates, and the API remain available. Confirm usage before permanent retirement. |
| Employees | Keep | Employee records and access remain in use. |
| Employee Tasks and preventive maintenance | Retirement in progress | Since release #187, unit saves no longer create schedules. Removed the local scheduler and `app:unit-maintenance:run` after the 2026-12-17 read-only check at production revision `646beae` found no cron or timer entry and no matching runs in retained logs. Removed the legacy desktop route, dashboard task card and old mobile task screens. The API, task and schedule records, allocations and documents remain intact. |
| My Tasks | Steps 1–4 deployed in #196 (2026-12-19) | [Private admin API](docs/api/my-tasks.md) with title, description, notes, unit or company, due date, priority, status and MT codes. Management → My Tasks supports quick completion, undo, editing and filters. Desktop Quick Actions includes New Task. Release #196 adds Waiting, Not started and Action date labels, a latest-note preview and four dashboard filters (Overdue, Today, Ongoing and Backlog). Waiting requires Version20261219000100. Version20261219000200 adds private activity history, searchable notes and status duration tracking. Version20261219000300 retains private revisions for inline note edits and confirmed removal. The shared editor groups progress updates with contextual follow-up dates and shows the first recorded start in Activity. Only notes and status changes appear. Version20261219000400 adds completion-driven daily, weekly, monthly and yearly tasks with single-occurrence rescheduling, skip, stop and protected undo. Release #187 introduced My Day with monthly Payments, date-linked Agenda and private tasks. See the desktop dashboard entry for the deployed layout. Release #209 added latest-note timestamps on the desktop dashboard and refreshes visible desktop task lists every 30 seconds. Since mobile v2026.212, Admin Inicio shows personal tasks with creation, editing and completion. Ver todas opens /tasks for dated open tasks with Todas, Vencidas, Hoy and Ongoing filters. Reminders and task uploads are pending. |
| Employee cash and financial ledgers | Keep | 204 cash rows and 92 financial-ledger rows, with approval and allocation workflows. |
| Unit Transactions desktop UI | Keep | Release #106 establishes the HausIn table-page reference with toolbar filters, category substring searching, and fixed 25-row pagination. View Comments navigation was intentionally removed with owner approval; the report-comments page and historical data remain. |
| Unit ledger and balances | Keep, then consolidate | `unit_balance_ledger` has 588 rows and `unit_transactions` has 677 exact rows. The separate `unit_balance` table is empty and may be a derived/cache design; investigate before removal. |
| O2 and HK transactions | Keep | Active financial data and report dependencies. |
| Service payments | Keep | Month Payments lists active units with expected service payments. The HOA Report Preview and PDF include only active units without a recorded HOA payment for the selected month. Users can exclude individual unpaid units from the report for the current period. Local `feature/paymentShortcut` adds a pay icon to desktop dashboard service alerts, opening a fixed-unit/category/service payment form (category ID 1; Water maps to Aguakan), editable Cancun-today date, amount, comments, and optional attachment through existing APIs. Save closes and reloads alerts; reconciliation still uses the payment date's month. Attachment retries reuse the created transaction. No new schema or reconciliation changes; unreleased. |
| Accounting/Santander import | Review | 106 Santander entries plus accountant imports and entries. Confirm current bank-import workflow. |
| Airbnb payout reconciliation | Keep pending workflow review | 80 payouts and 212 payout items. Older payout tables also contain data, indicating parallel generations that must be reconciled rather than dropped blindly. |
| Monthly owner reports | Keep | Month slices, report cycles, PDF generation, email, payment workflows, and historical financial output. Consolidate duplicate controllers only after contract tests. |
| Occupancy watch/report | Review | Notes and alert state contain data; action log is empty. Confirm which dashboard and report views are used. |
| Unit documents | Keep | High-volume active storage and report dependencies. |
| Unit media | Review | 3 exact media records plus S3 rename/delete logic. Confirm whether this separate feature is still needed alongside unit documents. |
| Unit onboarding inventory | Review | Exact data exists: 1 session, 12 items, and 16 photos, with desktop and mobile workflows. |
| Unit purchase lists/catalog | Review | 24 catalog entries, 1 list, and 10 lines. Confirm whether onboarding purchases remain part of operations. |
| Service providers | Keep | Admins can list, add, edit and deactivate providers. The directory can include inactive records, and the table shows the account holder, bank, and masked last four digits of the saved Card or CLABE. Saving one type through the bank details form clears the other. |
| Contracts | Review | Three draft records and public preview routes. Confirm whether contracts are generated from Owners2 today. |
| Public share links | Review | No current share-token rows, but frontend and backend public exchange routes exist. Confirm whether report sharing is planned or obsolete. |
| Social posts/calendar | Removal candidate | Visible admin navigation and full API/entity implementation, but both social tables contain zero rows. Strong candidate if marketing is managed elsewhere. |
| Management → Onboarding | Live (#260, #261, #267, `7dc33ff`) | Estimates support saved Standard quantity adjustments and exclusions. Admins enter selling prices manually in Settings → Unit Amenities → Costs. Admins can prepare an essentials list at `/onboarding` before unit registration. Migration `Version20270101000400` adds the standalone `onboarding_assessment` table. The admin API stores the reference, layout and sleeping arrangements with revision checks. Generation uses current active essential rules. Simulation generates an English or Spanish owner PDF by room with essential minimums and optional quantities. It excludes HausIn supplies. Migration `Version20270101000500` adds the nullable PDF language that distinguishes saved simulations from onboarding assessments. Migration `Version20270101000600` adds optional client name, email, phone and the last simulation save time. Both PDF actions require complete contact details, layout and sleeping arrangements. Preview PDF makes no writes. Generate PDF saves the simulation and downloads the guide. New PDFs show the client name and exclude email and phone. See the [onboarding PDF designs](docs/documents/onboarding.md). Migration `Version20270101000700` stores one private PDF and its revision on the simulation. Linked simulations share a row with separate Equipment Guide and Onboarding Cost PDF columns for preview and download. Complete edits replace the file and incomplete edits retain the previous version with a warning. Admins can permanently delete a saved simulation and its PDF after confirmation. The delete endpoint checks the revision and rejects regular onboarding records. Migration `Version20270101001300` adds independent Onboarding Cost simulations with optional photography fees in MXN centavos. Copy a layout from another assessment or registered unit. Cost PDFs use current Standard supply selling prices, sheet sets by bed size and two towel sets per guest. Photography can be pending, zero or included in the total. Migration `Version20270101001400` links one cost report per source assessment or guide by ID. The row action creates or reopens that report. A plus in either PDF column resumes a draft or creates the missing report. The second simulation references the first via `cost_source_id` in either creation order. Deleting a source guide clears the link and preserves the estimate. Migration `Version20270101001500` adds nullable JSON for On request item IDs, quantities and estimate-specific prices when a current reference is unavailable. English and Spanish estimates include inline set contents, quantity rules and a separate subtotal for selected items only. Estimates apply shared alternative minimums once and credit whole-set contents across requirements. Multiple applicable Standard choices or unresolved set overlaps block quoting until corrected. Physical counts and unit creation are outside this workflow. |
| Settings → Unit Amenities | Live (#256, #260, #267, `7dc33ff`) | Costs support optional product brands and independent current and fallback prices for individual items and whole sets. Administrators manage bilingual items, categories, alternative groups and minimum quantities at `/settings/unit-amenities`. `Version20270101000800` assigns Standard supply to 14 linen and towel items and On request to other items. `Version20270101000900` adds admin cost history and optional onboarding pillow sizes by room. `Version20270101001000` adds mixed set contents and cost allocations. `Version20270101001100` stores exact package selling prices. `Version20270101001200` adds an optional second purchasing reference independent of the active price. Costs supports individual items, multipacks and sets sold whole or by component. Settings drops Preview and retains the unit layout API and calculations for future inventory inspections. Migrations `Version20270101000100` through `Version20270101000300` create the catalog and load the frozen [initial values](migrations/data/Version20270101000300.json). An identical catalog needs no writes. Partial or conflicting data stops the import for review. Preserve both tables on code rollback. Future edits belong in Settings. HausIn supplies essential dish soap, hand soap, body wash and shampoo dispensers. Track consumables including salt, pepper, toilet paper and soaps in the future housekeeping checklist. |
| Unit Amenities and Onboarding Cost | In development (`feature/costsitem`) | The two alternative groups and five set choices use fixed catalog IDs. Existing group records remain intact. New purchases start without a supplier, URL or price. `Version20270102000100` adds an optional brand. `Version20270102000200` stores Standard quantity overrides per simulation, with zero omitting the line from the PDF. `Version20270102000300` separates Current and Second option prices by selling unit. Sheets remain set-only. Standard bath and hand towels require a Current whole Towels set for PDF preview, generation and replacement. |
| Private reservation staging | Review/consolidate | One row, two similarly named sync commands, booking-controller creation, and the newer direct booking flow. Determine the canonical private-booking path. |
| Mobile application | Keep pending role review | Deployed in #157: on `app.myhausin.com`, Mobile V2 uses `/`, `/calendar`, `/cleanings`, `/units` and shared `/login`. Old mobile bookmarks and the installed manifest ID remain supported. Desktop domains retain prefixed mobile routes. Mobile V2 has a fixed-viewport Admin home with an interactive summary, five-day daily-activity summaries for Playa and Tulum, and service-payment alerts ordered by urgency for overdue items and the next seven days. Daily activity includes same-unit turnover grouping, booking notes, and independent cleaning services. The application also includes an admin reservations calendar and a daily cleanings page with city filtering, cleaning status, assignment visibility, and unit/condo access details (including a Google Maps link icon). A Unidades page lists Active and Onboarding units with a search box, an access card, and a structured copy-for-WhatsApp action; Admins see all units and Cleaners only their city. The footer places the HausIn home logo in the center. The controlled Cleaner pilot is deployed: Cleaners can open Mi agenda and Units with the corresponding session permissions, their city scope is enforced by the backend, and self-only completion remains protected. Mobile V2 is intentionally a clean restart: pre-V2 Client, Supervisor/non-Cleaner employee, task, cash, unit-detail, and inventory workflows are unsupported until rebuilt, and old `/m/*` bookmarks enter the Mobile V2 access gate. Manager access remains disabled pending separate implementation and testing. |

## High-confidence code cleanup candidates

These can be investigated before deleting any business data:

1. Remove the non-functional Settings navigation item and placeholder route if no settings screen is planned.
2. Restrict or remove the `/dev/icons` route from production; its navigation is dev-only, but the route itself is always registered for authenticated users.
3. Review the duplicate booking aliases `/bookings-basic` and `/see-bookings-basic`; retain one temporary redirect only if bookmarks depend on it.
4. Consolidate navigation ownership. `navConfig.js` drives `AppShell`, while `Sidebar.jsx` contains a second manually maintained navigation system and appears disconnected from the current top-level `Layout`.
5. Remove nested layout duplication where pages wrap `PageScaffold` in `AppShell` even though `PageScaffold` already renders `AppShell`.
6. Identify disabled `__legacy__` report routes and old report controller generations, then remove them after endpoint contract tests.
7. Replace duplicated private-reservation synchronization commands with one canonical workflow after confirming production usage.

## Data retirement candidates requiring verification

Do not drop these solely because they look unused:

- `unit_balance_ledger_backup_unit28_20260721` — explicit one-off backup table with 10 rows; export and document before removal.
- `v_test_segments` — test-named production view; confirm no report references it.
- Empty social tables — remove only with the corresponding UI/API feature decision.
- `unit_balance` — empty, but may be intended as a summary/cache table.
- Old and new Airbnb payout tables — both generations contain records.
- `private_reservation` — low volume but still referenced by controllers, services, and commands.
- `share_token` — empty but supports public link exchange.

## Operational issues discovered

### Production cron/source mismatch

The production crontab previously observed invokes:

- `app:process-parsed-airbnb-email`
- `app:relink-parsed-emails`

Neither command name exists in the current repository. Current source provides:

- `app:process-airbnb-imports`
- `app:relink-bookings`

This must be verified read-only in production command output and logs before changing the crontab. The current email insert listener may be doing all successful processing synchronously while the cron commands fail unnoticed.

### Duplicate booking-status schedule

Production runs `app:update-booking-status` at both 01:00 and 02:15. The command also synchronizes housekeeping state, so duplicate scheduling is not automatically harmless even if most updates are idempotent. Retain one schedule only after log and side-effect verification.

### Migration and schema drift

- Migration metadata says all 234 migrations are applied.
- The historical migration chain cannot build a clean database from zero.
- The production-derived schema differs substantially from current ORM mappings.
- `doctrine:schema:update --force` would propose unrelated destructive changes, including removing tables that contain data.

Schema repair must be a dedicated project with backups and focused migrations, never a side effect of feature cleanup.

### Missing automated test suite

PHPUnit is configured but currently discovers no tests on `develop`. The frontend build succeeds with a large warning backlog. Critical integration tests are the prerequisite for aggressive simplification.

### Public report endpoints

Several report preview, PDF, file, and email-related routes are configured as public. Review each public route for its intended consumer, token validation, and data exposure before restructuring reports.

## Safe retirement process

For each feature selected for removal:

1. Confirm with the owner that the workflow is no longer used.
2. Identify frontend routes, navigation, API endpoints, commands, listeners, services, entities, tables, reports, and external callers.
3. Add tests around any shared behavior that remains.
4. Remove or hide the user entry points first.
5. Stop scheduled jobs and writes for that feature.
6. Observe production logs and data activity for an agreed period.
7. Export or archive historical data.
8. Remove backend code in a focused pull request.
9. Remove database structures in a separate reviewed migration with a fresh backup and rollback plan.

## Recommended cleanup order

1. **Verify production-critical operations**: email sender, cron command mismatch, iCal freshness, duplicate status schedule, backups and deployment.
2. **Build the safety net**: tests for email ingestion, iCal, booking overlap/dates, status transitions, holds, and housekeeping side effects.
3. **Remove obvious UI scaffolding**: Settings placeholder, dev route exposure, redundant route aliases, and duplicated layout wrappers.
4. **Owner feature decisions**: marketing, laundry, contracts, occupancy, inventory/purchases, share links, and mobile role usage.
5. **Consolidate duplicate generations**: navigation/layout, private reservations, reports, payout reconciliation, and transaction models.
6. **Retire data last**: archive and remove confirmed obsolete tables only after code and scheduled writers are gone.

## Owner decisions needed

For the next review, answer **keep**, **remove**, or **unsure** for each:

- Social Posts and Social Calendar
- Settings placeholder
- Housekeeping Laundry
- Unit onboarding Inventory
- Unit Purchase Lists and Catalog
- Contracts
- Public Share Links
- Occupancy Watch/Report
- Airbnb Payout Reconciliation
- Santander/Accounting Import
- Mobile employee/client workflows
- Private Reservation staging/sync

Until those decisions are recorded, all classifications above remain recommendations.


O2 Results → Housekeepers → Cleaning Results: Playa uses reconciliation source records instead of requiring generated transactions. Through November 2026, reported non-cancelled checkout rows contribute to Limpiezas (7), other cleaning types to Limpiezas Extra (8), and separate Blancos Extra (13) transactions require a reported non-cancelled cleaning. From December 2026, checkout rows remain reported-only; categories 8 and 13 come from Done, unit-assigned Playa Service Jobs scheduled from December 1, using all linked allocation balances in the transaction month. A job counts once per category/month even with multiple lines. Cancelled/pending jobs and unallocated work contribute no balance. Job category determines the summary bucket, so labour/equipment allocation costs stay with the job. Workflow warnings use scheduled month: Done checkout cleanings not Reported, Pending checkout cleanings, Done jobs without allocations, and Pending jobs. Service Jobs are not copied into HK reconciliation. Historical extra-cleaning rows remain untouched. No schema/data migration is required. Tulum and other report cards retain their existing rules.

Cleaning Results shows collapsed expandable “Cleanings to review” and “Services to review” totals for Playa and Tulum, including zero. Subcounts separate Pending from Done-but-unreported cleanings / Done-but-unallocated services. Services are categories 8/13 in the scheduled month. Tulum review counts use source records without changing its financial summary.

Cleaning Results review subcounts open an in-page drawer for both cities. Users can explicitly complete work, report reviewed cleaning costs, or allocate Done services with the existing endpoints and shared allocation form. Saves refresh counts and balances. Service Job access remains Admin-only; the new read-only cleaning review route requires Manager/Admin and includes Pending Tulum rows without changing the reconciliation page.

Cleanings to review now opens a combined compact inline reconciliation drawer for Pending and Not reported records, with per-row costs, notes, status and Save. Saved Reported rows leave the list while other unsaved row edits are retained. Service review behavior is unchanged.

The cleaning review drawer preserves stored notes but no longer edits them. Entering Paid or Laundry (including zero) selects Reported in the unsaved draft; Save remains explicit. Unsaved row changes are guarded on close and refresh with Keep editing / Discard changes.

Both review totals now directly open their combined drawer without a dropdown. Services shows Pending and Done-but-unallocated work together, reusing completion and allocation actions. The manual Refresh link is removed; saves automatically update review lists and Results totals.

Service review scope: Pending and Done-but-unallocated Service Jobs of every category are included for both cities and every scheduled month, including November 2026. This workflow count/list is independent of the December cleaning-finance cutover; financial cleaning balances still restrict Service Jobs to categories 8/13.

Services review uses the Service Jobs status/allocation pattern, description metadata and dd-mm-yyyy dates, without a financial-summary column. Jobs allocated during review remain visible in the open drawer, with Allocated status, Add, and editable Labour/Equipment icons for additional lines; counters still count only outstanding work.

Tulum Cleaning Results now adopts Playa’s three category balances/counts and review links, backed by the shared CleaningResultsService. Reconciliation-derived balances subtract cleaning and laundry costs from Charged; December onward extra-service balances use Done allocated Service Jobs. The former Tulum category-7/8/14 transaction aggregate, HR deduction row and transaction-only attention message are replaced in this card.

HK reconciliation now includes Pending Tulum cleanings without requiring an existing snapshot. This is a read-side visibility change; no rows are automatically completed, reported, or written.

Client/owner stay cleanings count under normal Limpiezas in Cleaning Results, and continue as checkout activity in the Housekeepers app and desktop Actividad Hoy. Their separate cleaning row supplies its own charge while the owner checkout placeholder is skipped; stored booking fees/types remain unchanged. The category breakdown now uses the same Reported, reservation-aware reconciliation charges and cleaning-plus-laundry costs; its All row substitutes these for raw cleaning transactions to avoid omissions/double counting.

HK Transactions form options include the internal Housekeepers unit, Active units and Inactive units with at least one HK transaction in any month. In New Transaction, selecting Housekeepers locks the allocation target and maps General, Playa and Tulum to HK_General, HK_Playa and HK_Tulum respectively. Switching to Housekeepers clears automatic client markup and preserves manually entered charges, including zero.

The historical Unit/City table filter still lists only Active units and Inactive units with transactions. Alor and other statuses are excluded from unit choices while their transaction records remain untouched and city filtering remains available.

HK monthly-results headline totals are now built from canonical cleaning totals plus non-cleaning transactions, matching By Type / Category instead of the old transaction-only aggregate. Raw cleaning/laundry lines and cleaning-job equipment allocations are not counted a second time; HR remains separately deducted once.

HK monthly-results now supplies Playa/Tulum by-city financial totals for the Month result menu, using the same calculation as All and respecting allocation city. HR is deducted once in the existing city result presentation.

Client Airbnb commission (#185) — For new or recalculated reservations, check-in from November 1, 2026 selects `client_1126` (15.488%, zero tax). Earlier arrivals use `client_0825` (18.5%). An issued report or qualifying ledger entry for any occupied month protects the stored rate for the whole stay. Desktop and owner PDF percentages display up to two decimals without changing calculation precision.

Expired Hold policy: unconfirmed Holds whose expiry deadline is reached are marked Expired and have payout, cleaning fee, tax amount, net payout, commission base/value, client income, O2 total and room fee set to zero. Status refresh (including app:update-booking-status), calculator/aggregator recalculation, and app:holds:auto-cancel use the same policy; expiry metadata is retained. Expired Holds cannot contribute booking-month slices, including legacy Private-source Holds. Unexpired, confirmed, cancelled and non-Hold reservations are unaffected. No cron changes or historical data operation is bundled with this change.

The Hold expiry command supports --month=YYYY-MM to scope processing to stays overlapping that month (checkout exclusive), including a dry-run preview. A local November 2026 run found no eligible pending expiry: the two already-Expired Holds were already zero; Cancelled Holds were left unchanged.

Owners2 monthly results flags Cancelled/Canceled reservations with nonzero monetary amounts when their stay overlaps the selected month or they have a slice in it. The read-only warning includes expandable unit/reference, dates and nonzero amounts; retained cancellation fees are described as potentially valid. Records and commission/income calculations are not changed by this warning.

Actividad hoy checkout cards now show an explicit cleaning-status badge (Pendiente, Completada, Cancelada). Only the badge opens the cleaning form; the card body no longer opens the former checkout-notes editor. The form edits checkout notes and cleaning instructions separately, displays housekeeper checklist notes read-only, and changes status through the existing authorized cleaning API. Cancellation requires confirmation. Missing linked cleanings show a disabled Sin limpieza badge. Successful saves refresh activity; partial booking saves are retained for retry without repeating them. The badge uses existing APIs; the completion audit migration is described below. No historical backfill. Deployed in release #133 at `7176558` on 2026-12-03 (America/Cancun).


Checkout completion defaults (release #133): normal checkout/owner cleanings assume Rosario for Playa del Carmen except unit 51, Admin for Playa unit 51 (Mayakoba_102C, no Employee record), and Jovita for Tulum. Other cleaning types retain their employee-selection behavior; Service Jobs are unchanged. The authenticated user who marks completion is stored separately from the assumed performer. Defaults run only for new explicit completions, including checklist, reconciliation and manager bulk actions; booking synchronization does not create completion attribution. Repeated completion preserves recorded attribution; completing reopened work records the new actor and current default performer. No historical backfill.

Migration Version20261203000100 adds nullable done_by_user_id (User foreign key, delete restricted) and completion_recorded_at (UTC). The separate timestamp preserves legacy done_at storage conventions. The activity API returns the actual actor only when recorded, and supplies the performer separately. The completed-cleaning form shows Limpieza realizada por and Registrada como completada, with the Service Jobs Cancun date/time and Admin display rules. Historical employee attribution is displayed as performer only, not inferred as the user who clicked Complete. Unknowns remain dashes. The additive migration passed on isolated MySQL with synthetic data and was applied in production in release #133; the owner verified 250 executed migrations, none pending or unavailable.

Release #141 (`7b7b813`, production verified 2026-12-05 America/Cancun) refines the dashboard notification presentation: compact
teal header, active-only bell (archived records/APIs retained), guest-specific
received-review title and shared review-draft clipboard action, compact published
review rows, 40px footer and two-row arrival banners. No schema or intake change.

Release #141 enables Admin notifications throughout protected
desktop routes through one persistent Layout host. Header slots relocate only
the bell control; polling and banners survive navigation. Headerless desktop
pages get a fixed bell. Non-Admin/public/mobile sessions do not gain polling.

Owner confirmed release #141 smoke tests passed after server verification: clean
checkout, active Nginx and 252 migrations with none pending or unavailable. No
mobile publishing was required or performed.

Release #145 (`eae8401`, deployed 2026-12-05 America/Cancun) adds dashboard-only Airbnb money_sent events using
existing notification intake/storage and Admin UI. Resolution ID deduplicates;
changed payloads conflict. Metadata retains listing, guest, internal unit, MXN
amount and nullable stay. No financial records, reservation writes, Telegram or
schema changes. Existing review notification types are retained unchanged.

Money Sent integration with homepage release #143 uses shared NotificationList
for both bell and homepage card, preserving the single controller/poller and
HK attachment-retry implementation from main.

Owner confirmed production Money Sent intake, identical-payload duplicate retry
with the same ID, and correct display in both the bell and homepage card.


Release #147 (`eb0f49d`, deployed and verified 2026-12-05 America/Cancun) refines
notification reading and presentation. The homepage card offers All/Unread and
marks a row read on selection; Unread retains the selected row until selection
moves. The bell shows unread items and retains displayed rows while marking them
read. Money Sent headings show amount and first name, with unit/shortened stay
context and View links. Notification-row stay years are omitted. Owner smoke
tests passed. No schema, intake, Telegram or mobile publishing changes.

Release #149 (`8762dad`, deployed 2026-12-05 America/Cancun) adds high priority Airbnb reservation change request
notifications with date and guest-count comparisons. Admins handle the request in
Airbnb and archive the notification manually. Power Automate owns Telegram delivery.

Owner confirmed reservation-change production intake, same-ID duplicate retry,
High priority, applicable date/guest comparisons and the correct Airbnb Review
link. No reservations or financial records are modified by this intake.

### Mobile build and automatic refresh — deployed in #183 (v2026.184)

Home Screen sessions check the published entry page at successful sign-in, authenticated launch, foreground return, persisted page restoration and reconnect. The running JavaScript supplies the version shown on Admin home and Cleaner Mi agenda. Only a newer index with changed entry assets triggers replacement. The check bypasses the browser cache and retries an ordinary CloudFront hit once. The mobile host accepts a CloudFront miss, revalidated response or second cache hit. A cached index must have a valid build timestamp strictly newer than the running bundle and changed entry assets. Unavailable or inconclusive checks leave the session usable.

Visible forms, dialogs, edited controls and pending app API writes defer replacement. After the editor closes or the submission ends, the app rechecks the current destination and published index. The same tab restores the relative destination including query and fragment before routing. A restored launch skips its first check and the tab limits automatic replacements to one per minute. See [mobile build identification](DEPLOYMENT.md#mobile-build-identification-and-update-checks).

### Mobile administrator homepage — local redesign

The mobile Admin Agenda groups turnovers, arrivals, departures, and independent services by operational date and city. It reuses existing booking, cleaning and Service Job updates, reservation/hold creation, service alerts and notification counts. Since #182, Pagos opens a read-only Admin page at /payments (/m/v2/payments locally). It lists the same undismissed service payments as the counter, overdue first and then due within seven days. Notificaciones opens the active Admin inbox at /notifications (/m/v2/notifications on localhost). Visible desktop and mobile inboxes synchronize reads and archives for the same account on the 10-second poll. Inicio polls its unread badge independently of the agenda. Its count shows unread items. Opening the list does not mark items read.

The homepage also provides an inline, city-independent Unidades lookup. The existing mobile units endpoint applies the same role, city and unit visibility rules to selector options and individual records. Admins retain the standalone Unidades route. In Mi agenda, cleaners tap the unit name in Cambios and Otras salidas to open unit details. These cards omit reservation source icons and the Salida label. Servicios opens unit details from the unit name and shows the category beside it, with the status aligned right.

Mobile Admin Mi agenda presents scheduled work in Cambios, Otras limpiezas and Servicios. Cleaning progress counts each cleaning ID once, including manual and unmatched cleanings. The view supports operational edits and unit-access lookup for Admins. Cleaners share the layout with cleanings scoped to their city and Service Jobs scoped to their personal assignment, including assigned jobs in another city.

Cleaner Mi agenda shows the departure side of turnovers and checkout cleanings for the cleaner’s city. Arrival and in-stay work reaches the cleaner through individually assigned Service Jobs. The unit name opens unit access. Since #182, the recorded completer can revise notes on Done work while access remains valid. Reported cleanings and allocated services are locked for workers and display Cerrado. Both booking calendar feeds present confirmed holds as private reservations even after their former hold deadline.

Financial Results (desktop, Phase 1) retains the existing O2 Results route. HausIn combines monthly booking-slice commissions, O2 income and expense postings, and Owners2 salary and advance ledger entries. Shuttle postings retain their signed ledger treatment. For cancelled reservations with nonzero payout, monthly commissions enter Financial Results only after a manager checks the reservation. This decision is shared across users and months. Commission rankings, software checks, cancelled-booking review and source transaction editors remain available. The Housekeepers tab now exposes the source records behind its totals, including reported reconciliation rows, monthly HK postings and salary/advance ledger rows. Payroll has no billed-party field and appears under Unspecified. From December 2026, the existing cleaning and Service Job cutover continues to apply. Pending warnings use the scheduled date in America/Cancun. Shuttle Service Job warnings appear under HausIn and other Service Job warnings under Housekeepers, independent of billed party. The desktop Consolidated view opens first and uses both companies’ financial totals, shared check-in arrivals, property gross earnings and calendar occupancy. Annual charts cover net results, active units, occupancy and commercial channel performance (reservation mix, gross earnings and commissions). The ADR revenue basis and inbound Airbnb review metrics are pending. The standalone HK report retains its existing behavior.

### Airbnb listing preparation

Release #226 (`d4d730a`) deployed the shared backend and desktop property workflows. Release #229 (`e400cfc`) replaced the suggested photo guide with the admin listing editor and applied `Version20261231000100`. Release #230 (`a996ba7`) preserves empty JSON objects. If drafts fail to load, administrators can retry and continue using unrelated property controls. Production drafts use revision-checked database storage. Development keeps browser drafts. Both skills support incremental updates and full reassessment by existing ID. Elevator, Security and Front desk are condo amenities and their photos appear under Other (Additional photos). All 28 active units had enabled iCal feeds at preflight.

In the listing editor, Setup & Checklist opens first with one ZIP importer for listing text, photos and cover branding. Photos pins a unit-specific cover independently of saved photo order. Airbnb photos reuse the current English room description except Exterior and Other. Those photos have individual captions. Every photo uses its own alt text as the visual description.

Export Airbnb Photos puts the cover and next four photos in 00 - First 5. When branding is enabled, assign the cover to Additional photos and upload the separate clean copy from its original room or area folder. Remaining files keep their global numbers under numbered unit or shared Airbnb room folders. The guide, ZIP and Photo Tour share the same room order within each group. Unlisted rooms follow Hot tub and precede Additional photos. The progress bar sums tab totals, counting a photo once when Uploaded and Description are checked. The export contains only photos. Setup & Checklist → Open guide opens a private admin tab with current saved listing fields, house rules, arrival information (including access codes and Wi-Fi credentials) and photo checklists with embedded thumbnails. The Unit Brief remains separate. The Airbnb Listing Guide shares task checks per unit across administrators. Opening the guide can seed an empty record from matching browser progress. Listing info in the eight-item checklist follows the guide total. Offline photo exports remain browser-only. The guide tracks Interaction with guests separately and retains previous field IDs. Both copy workflows preserve the internal During the stay headings and copy only the custom link slug. Studio Sleeping Area uses slot 04 in the photo tour, guide and ZIP. Pool and Rooftop pool share position 13 with distinct upload folders and guide descriptions. The brief exposes only the presence of a common area code so the skill can confirm its purpose.

[Full property backups](docs/PHOTO_PACKAGE.md#full-property-backups) cover one unit or condo listing workspace, including archived photo originals. Live since #250 (`f5735f8`). Admins preview and confirm same-property restores. The preview counts archiving and reactivation separately. Backups without a saved layout preserve current suggestions or a subsequently saved layout. Shared photos belong to the condo. See [production limits and key recovery](docs/operations/nginx/property-photos/README.md).

The dashboard previews all batches of a reviewed unit or condo ZIP together and requests one confirmation. Reviewed unit ZIPs apply room allocations, Airbnb labels and archive decisions for new photos. Unchecked photos remain active without a listing label. Photo-only updates compare new and existing images by room. A fresh Unit Brief binds existing photo decisions to the gallery revision. An administrator confirms changes before import. The guide lists missing uploads, missing descriptions and previously uploaded images to remove manually. Export pending photos skips completed uploads. Existing listing text and cover artwork stay unchanged.


The Unit Brief includes the saved unit name and apartment number alongside the numeric ID for photo packaging and custom link suggestions. It contains active unit previews and all assigned shared previews in condo order. The offline review allows swaps and replacements in the first five. The final photo ZIP saves the unit cover and sequence, followed by remaining private rooms and inherited shared images. The listing skill returns a review guide and English listing ZIP.
Importing text leaves the gallery untouched. Browser-local drafts retain
the imported and edited versions separately. No Airbnb API or publishing.
Explicit condo Other photos are shared as Additional photos. Unassigned and
Archived condo photos stay private. Migration 20261229000100 extends condo
area choices and allows Patio in unit layouts without a data backfill.
