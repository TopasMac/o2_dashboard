# Mi agenda and Service Jobs — release contract

Deployed through PR #127 at `5b84dca` on 2026-12-03 (America/Cancun).

## Verified production rollout — 2026-12-03 (America/Cancun)

The owner executed production commands and supplied the results. Release #127 is deployed at `5b84dca`, with a clean tree, Nginx active, and 249 executed/available migrations with none new or unavailable. All four migrations applied through `Version20261202000300`.

Production identity checks and post-deploy queries confirmed Rosario provider 3 → employee 8, Jovita provider 4 → employee 4, and employee 8 → excluded cleaning unit 51 (Mayakoba_102C). Local jobs and financial records were not imported.

The pre-deploy backup was `s3://owners2-db-backups/owners2_dashboard_2026-12-02-23-20.sql`, 3,633,076 bytes, uploaded December 2 at 23:20 America/Mexico_City server time (December 3 at 00:20 America/Cancun). Restore integrity was not tested.

Server rollback point is `c2f72bc`. The additive schema/configuration is retained on code rollback. The custom UTC type remains necessary for schema introspection. Previous mobile index.html version is `AuU5L4RMJraulRjDoCClptF1hutAFoHV`. Supporting assets were uploaded before index.html, and existing assets retained. CloudFront invalidation `ICKATNK7J1B0DYS3XPTUF45H7T` returned Completed. The owner confirmed desktop and mobile smoke tests passed.

Independent release checks passed with 155 backend tests, 8 guarded skips, and 1,016 assertions. All 183 frontend tests passed using standard timeouts. The four-migration package passed in disposable MySQL with 17 assertions. Build, PHP syntax and whitespace checks passed, with existing build warnings.

## Worker schedule

The existing `/m/v2/cleanings` URL is labeled Mi agenda. It displays arrivals, departures and cleanings under the existing city restrictions, including check-in-only entries. Each assigned Service Job has its own card under Servicios. Service counts remain separate from cleaning counts. The key opens unit details; the status badge opens Actualizar servicio.

The drawer shows original Admin instructions, separate editable worker notes, and Marcar como completado. Selecting completion then Guardar records completion. Closing with changes prompts before discarding them. On Done work, only the recorded completer with current access can revise worker notes. An allocation locks worker edits and displays Cerrado. Admins alone may reopen it, clearing the current completion metadata while retaining notes. No event-history table is introduced. The notes label is fixed above the box; the completion button matches the existing cleaning control.

## Access and API

`GET /api/mobile/service-jobs?date=YYYY-MM-DD` returns non-cancelled jobs for that day. Enabled, active Cleaner employees receive only assignments to their linked active provider, independent of their cleaning-city scope. An unlinked Cleaner receives an empty job list. Client, Manager, non-Cleaner and disabled profiles are denied. Admins may read all jobs with an optional city filter. Handyman mobile access remains future work.

Responses include authorized job/unit access details, category, description, instructions, worker notes, status and completion metadata. Financial allocations and provider banking details are excluded. Existing `/api/service-jobs` endpoints remain Admin-only.

`PATCH /api/mobile/service-jobs/{id}` accepts only `workerNotes` (text up to 10000 characters), `complete` (boolean), and `reopen` (Admin-only boolean). The server locks the job and checks current assignment/status before saving. Cancelled work rejects updates. Identical completion retries preserve original attribution. This operation creates no financial transaction or allocation.

Desktop Admin completion uses the same actor/time fields. Done → Cancelled clears both completion fields; worker notes remain stored. Historical Done rows are never given invented actors or dates.

## Rosario's unit-51 cleaning exception

An Employee-owned collection backed by `employee_cleaning_unit_exclusion` excludes specified units for Cleaner accounts. The rule filters booking arrival/departure and standalone-cleaning activity, and applies before direct HK cleaning list counting/pagination. Checklist reads/drafts/submissions and cleaning create, completion, edit and deletion paths enforce it. Admins bypass the exclusion; other employees are unaffected.

The requested rule is Rosario → unit 51 (Mayakoba_102C). It affects cleaning work, not the unit directory or explicit Service Job assignments. A unit-51 Service Job assigned to Rosario remains visible, provides unit access details and can be completed.

## Schema and configuration migrations

| Migration | Change |
| --- | --- |
| Version20261202000000 | Optional unique Service Provider → Employee link |
| Version20261202000100 | Nullable `service_job.done_by_user_id`, `done_at`, `worker_notes` |
| Version20261202000200 | Employee/unit cleaning-exclusion table with foreign keys |
| Version20261202000300 | Guarded Rosario/Jovita links and Rosario/unit-51 exception only |

`done_at` uses the narrowly scoped Doctrine `service_job_utc_datetime` type, writing and hydrating UTC independently of the application's default timezone. API timestamps carry `Z`; displays use America/Cancun. Completion labels resolve from the actual User/Employee, with a server-supplied Admin flag. Other date mappings are unchanged.

The configuration migration verifies unique identities before queuing writes, is idempotent, and resolves employee/provider IDs in the target database. It never transfers local Service Jobs, test work, accounts, credentials or financial records. See [provider links and rollout guards](service-provider-employee-links.md).

## Desktop presentation and billing

Notes cells show assignment instructions above worker notes: a dash until Done, then saved notes or italic “sin notas”. Provider cells show provider name above Cancun completion time and actor, e.g. `03-12-2026, 14:20 (Jovita)` or `(Admin)`. Unknown timestamps remain a dash. Both secondary lines match Description metadata at 12px.

Categories are Limpieza Extra, Mantenimiento, Servicios Externos, then Otros (ID 15). Bill To / Charge to choices are alphabetical: Client, Guest, Housekeepers, Owners2. Each allocation defaults to the job's Bill To; saved lines retain their own target and may be overridden without changing the job default. Zero amounts are allowed.

Non-Shuttle allocations use the unit’s HK cost centre. For Owners2 in Playa or Tulum, the same save posts a linked Gasto for the full positive Charged amount to Owners2_Playa or Owners2_Tulum. Editing updates the pair. Changing payer, setting Charged to zero or deleting the allocation removes the expense. Earlier allocations adopt the rule on edit. Owner reports include Client allocations only.

Assigned Provider is disabled until a unit is selected. New/changed Playa assignments permit active Playa/Both providers; Tulum permits active Tulum/Both. Unit changes clear incompatible selections and retain compatible ones. Provider remains optional. Unrelated edits preserve existing legacy provider/unit pairs rather than silently rewriting them.

Management menus use Clients, Units, Condos, HR, Service Providers, Unit Media. Tasks is removed from menus only; its route and data remain.

## Verification

Automated coverage includes city/unit exclusions, assignment isolation, rejected direct cleaning access, notes/instruction separation, completion/retry/reopening/cancellation, timestamp conversion, allocation targets/cost centres/zero amounts, provider city selection, category ordering, badges and focused HR navigation.

Isolated MySQL tests exercised the full four-migration package with different employee/provider IDs, repeated configuration application, identity/link conflicts, and pre-schema dry-run support. Existing Service Job rows were verified byte-for-byte unchanged.

Local kernel/API checks used synthetic fixtures within rolled-back transactions. They verified worker/Admin isolation, preserved original instructions, UTC persistence after ORM reload, Done → Cancelled attribution clearing, unit-51 cleaning denial with successful assigned-job access, all billing/coverage combinations and Client-only owner-report inclusion. Fixture cleanup and original job/cleaning/financial counts were checked. No real email, external calendar, Power Automate, production callback or S3 upload was exercised.

Final checks before commit: backend suite 163 tests, 1016 assertions, 8 guarded database tests skipped (155 passed); isolated four-migration configuration test passed with 17 assertions. The full frontend run passed 182 of 183 tests with one intermittent allocation-dialog test failure; rerunning all 8 Service Jobs tests alone passed. The full frontend run used a 15-second Jest test timeout. Production build passed with existing warnings. Container lint, Doctrine mapping validation (schema synchronization skipped), whitespace checks and a secret/export file audit passed. Physical iPhone interactions were reviewed by the owner during this chat; final release smoke tests remain required.

## Release and rollback

Follow [DEPLOYMENT.md](../../DEPLOYMENT.md). Review identities and migration SQL against the target, confirm backup/rollback and obtain explicit deployment authorization. Normal deployment applies all four migrations, including the three configuration changes; it does not import the local database. Frontend changes require separate mobile S3 publishing and CloudFront invalidation. No deployment, merge or mobile publishing is authorized by a commit/push request.

Migrations retain additive schema, notes, attribution and exclusions on code rollback. Destructive down operations are refused. Removing data requires a separate reviewed operation. Older code does not show the new feature; schema introspection requires the custom UTC type while that column remains.
