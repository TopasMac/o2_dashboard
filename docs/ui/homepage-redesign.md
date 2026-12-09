# Desktop homepage redesign

Released as PR #143 at `ac2f3c1` on 2026-12-05 (America/Cancun). Owner visually
approved and confirmed production smoke tests passed.

## Production release record

The owner verified revision `ac2f3c1`, clean/synchronized checkout, active Nginx,
and 252 executed/available migrations with none pending or unavailable. Rollback
point is `7b7b813`. No migrations, dependency changes, backend changes, production
configuration changes or mobile publishing were required.

Pre-deploy S3 listing included automated backup
`owners2_dashboard_2026-12-04-02-30.sql` (3,714,572 bytes), dated December 4 at
02:30 America/Mexico_City server time / 03:30 America/Cancun. No additional manual
backup was required for this release; restore integrity was not tested.

Owner smoke tests passed after checks were requested for homepage layout,
month/city selection, Quick Action forms, Activity controls and shared notification
card/bell. A live save or production attachment-failure/retry test was not
separately reported. Regression tests used synthetic requests and mocked uploads.
Final release review: 289 frontend tests passed with one unchanged Unit Transactions
pagination timeout. That test passed alone in 1.9 seconds with its original timeout.
All six real-form retry cases and nine Service Jobs tests passed in the full run.
The backend is unchanged; the prior 231 passed / 11 skipped remains applicable.
Production build compiled with warnings; whitespace checks passed. The full-suite
timeout remains a recorded validation limitation.

## Layout and behavior

The homepage uses the existing AppShell once, with a scrollable grey content area.
Its existing logo/header/rail and persistent notification host are unchanged.
Content order (updated after owner review): three Quick Actions; selected-month summary; Alertas and Actividad in equal desktop
columns. The operational columns stack below the large desktop breakpoint, action
cards stack below the medium breakpoint, and KPIs wrap from seven to four/two.
Alertas retains its 420px internally scrolling body. Actividad has a compatible
minimum height and grows for expanded content. Its day/window, navigation, editing
and completion dialogs are independent of summary selections.

Occupancy Watch is no longer rendered here. Its component and APIs remain intact.
The old homepage's duplicate unused summary/booking-fetch effects are removed;
existing cards retain ownership of their data.

## Forms and refresh

`DashboardQuickActions` owns the two selection dialogs and a homepage dialog
wrapper. It reuses `NewO2TransactionForm`, `UnitTransactionNewFormRHF`,
`HKTransactionNewFormRHF`, `BookingNewFormRHF` and `BlockCalFormRHF` with their
existing submission/validation logic. HK options and persistence use the same
form-options and transaction endpoints as its table page. Its opt-in submission
error callback retains the form on failure. No new API contracts are introduced.

Service Jobs exposes its existing create dialog using `createOnly`, `onClose` and
`onSaved`; the table page remains the default consumer. The homepage entry fetches
only existing options/provider endpoints, preserves unit/provider coverage and
category/cleaning-type rules, and is enabled only for the existing Admin capability.
The backend remains authoritative for every write.

Success increments a refresh key for Month Summary, Alertas and Actividad. The
activity card is not remounted, preserving its selected day and disclosure state.
Closing/cancelling alone does not refresh or submit. Review queue behavior remains
owned by the existing Alertas component. No new alert categories or destinations.

These wrappers are homepage-specific and do not establish general form standards.
Existing form presentation may differ from the reference image because the forms
were explicitly reused. The image's simplified activity controls are expanded to
preserve the actual operational controls. No fictitious View all alerts link.

## Existing metric source

All figures come from the matching `label: YYYY-MM` entry in
`GET /api/month-summary?yearMonth=YYYY-MM`. Historical periods absent from the API
(for example January–August 2025) display placeholders. No client aggregation,
new SQL, status classification, financial logic or API changes.

| KPI | All | Playa / Tulum |
| --- | --- | --- |
| Active Units | Placeholder | Placeholder |
| Reservations | `reservations` | Placeholder |
| Completed / Ongoing / Upcoming popover | Existing `status.past` / `status.ongoing` / `status.upcoming` | Placeholder |
| Guests | `guests` | Placeholder |
| Occupancy | `occupancy.overall`, existing percentage formatting | `occupancy.playa` / `occupancy.tulum` |
| Ingreso Bruto | `grossEarnings`, existing currency presentation | Placeholder |
| Commissions | `commissions` | `commissionsPlaya` / `commissionsTulum` |
| Resultado Neto | `netResult`, labelled Company-wide | Same company-wide value |

Missing/invalid/loading values are `—`; an actual server zero stays zero. Failed
requests show a retry action and no stale figures. Pending responses for earlier
months are ignored. The existing YearMonthPicker supports typed/jump selection
and year-crossing arrows. Its optional `allowClear=false` is used here; default
clear behavior for other pages remains. Navigation buttons gain accessible labels
and keyboard access. City selection persists across month navigation.

The owner requested removal of the welcome/greeting/date section to recover
vertical space for Alertas and Actividad. The global application header remains.

## Validation and limits

See the completion report for final automated results. Browser smoke checks use
the local app only, opening all six forms and cancelling without saving records.
Synthetic mocked API tests cover submission callbacks/failure retention; no live
mail, S3 upload, Power Automate, Airbnb or calendar callbacks are exercised.

The existing Service Jobs scheduling test timed out on both the changed component
and a temporary copy of `origin/main` in this worktree, with its original timeout.
The temporary baseline files were removed. This is retained as a test limitation,
not evidence that a production operational failure exists.

## Changed files

- `frontend/src/pages/Dashboard.jsx`: homepage composition and refresh ownership; welcome/date removed after owner review.
- `frontend/src/components/cards/DashboardQuickActions.jsx`: new shortcut/selection/form host.
- `frontend/src/components/cards/MonthSummaryCard.jsx`: one-month KPI presentation and existing-data adapter.
- `frontend/src/components/cards/DashboardAlertCenterCard.jsx`: opt-in width/tokens and refresh key.
- `frontend/src/components/cards/ActivityCard.jsx`: opt-in minimum height and refresh key.
- `frontend/src/pages/ServiceJobs.jsx`: reuse of the original create dialog from the homepage.
- `frontend/src/components/forms/HKTransactionNewFormRHF.jsx`: optional submit-error callback; other consumers retain the original submit handler.
- `frontend/src/components/layout/components/YearMonthPicker.jsx`: optional clear control and accessible navigation.
- New tests: `Dashboard.test.jsx`, `ServiceJobs.homepage.test.jsx`, `DashboardQuickActions.test.jsx`, `MonthSummaryCard.test.jsx` alongside their source files.
- `FEATURE_INVENTORY.md`, `docs/ui/IMPLEMENTATION_STATUS.md`, and this implementation record.

## Recorded local verification

- Browser widths: approximately 715px, 1280px and 1600px. At 1280px the seven KPIs and both operational columns fit; at narrower widths cards wrap/stack.
- All six creation forms opened and were cancelled without a write. Month navigation crossed December 2026 / January 2027 while Tulum remained selected and Actividad retained its independently selected day.
- City selection showed placeholders for unsupported values while net result stayed company-wide. The popover displayed existing Ongoing/Upcoming counts, and a placeholder for an absent Past field.
- After cache isolation/restart, frontend returned 200; backend and proxied unauthenticated API returned expected 401. The summary successfully reloaded through its Retry action.
- The final affected homepage/alerts run passed 25 tests in seven suites. Existing HK billing/date-validation checks also passed. Full frontend run: 281 passed, one Service Jobs allocation test failed finding the expected Equipment button (50/51 suites passed). Earlier runs had intermittent Service Jobs scheduling/allocation timeouts; scheduling timeout also reproduced using the original main component. Do not treat the full suite as green.
- Targeted ESLint had zero errors; nine pre-existing warnings remained in the reused HK form and month picker. Whitespace validation passed. Optimized production build passed with existing warnings.
- No backend/schema changes or local business-record writes. No live attachment uploads, external integrations or production checks. Owner visual review and optional controlled form-save smoke checks remain before promotion.

Isolated follow-up after preserving the original HK submit-handler reference for
non-homepage callers: HK billing + Service Jobs had 17 passed and the known
five-second scheduling timeout; allocation passed. A separate unchanged-main
allocation run also passed. These changing results are recorded as intermittent
suite limitations, with no timeout increases or unrelated test rewrites.


## Compact top row — owner review refinement

Quick Actions and Month Summary now share a desktop row at the large breakpoint.
The actions occupy a 250px column with three compact stacked shortcuts; the
summary takes the remaining width with shorter KPI tiles. Below this breakpoint,
the sections stack and retain responsive action/KPI wrapping. This brings Alertas
and Actividad higher so expanded activity has more visible space. Long expanded
lists still use the existing page scroll. No data or operational behavior changes.

Compact-row validation: browser inspection at 1600×900 and 1280×900 confirmed
that the complete Actividad card with the existing single CheckIn expanded was
visible without page scrolling. At 1280px its date controls wrap to their own row.
Quick Actions, summary data, and alert scrolling remain available. Focused
homepage/summary/shortcut tests passed (12 tests across three suites).


## Homepage Notificaciones card — local review

Admin desktops now show Alertas, Actividad and Notificaciones in three columns
at the extra-large breakpoint (1536px). Actividad receives slightly more width.
At 1200–1535px, Alertas and Actividad remain side by side and notifications span
the next row; smaller layouts stack. This keeps the operational cards readable.

`DashboardNotificationsCard` registers a portal target with the existing persistent
`NotificationHost`. The existing `NotificationBell` remains the sole owner of
`useNotifications`, its polling interval, shared unread/archive state and arrival
queue. Both card and dropdown reuse `NotificationList`, extracted from the original
bell without changing row content, review-draft copying, safe HTTPS links,
archive, errors/retry, paging or refresh. Opening the bell still refreshes; opening
it pauses the homepage card's read observation. No separate fetching hook/poller
is mounted for the homepage.

The inline list follows visible-row reading: at least 80% of a row must be inside
its own scroll area, clipping ancestors and the viewport, with the document visible.
Offscreen, hidden/inert or modal-obscured card rows are not marked read just because
they were fetched. Archive and read changes update the card and bell together.
Managers and integration roles do not acquire access. No backend/API/schema changes.

New source: `DashboardNotificationsCard.jsx`, shared `NotificationList.jsx` and
its geometry tests. Existing Bell/Host and homepage composition are updated.
Focused synthetic tests cover shared archive state, offscreen/partial visibility,
modal suspension, one poller, navigation cleanup and denied-role access.
Browser inspection at 1600×900 verified the third card with real local list content
and an expanded CheckIn. No Archive/Review links were clicked; visible local rows
may be marked read under the existing visible-row policy.

Final Notificaciones checks: 41 tests passed across six notification/host/homepage
suites. Changed-source ESLint and whitespace checks passed with no errors or
warnings. Optimized production build completed with existing repository warnings.


Header refinement: all three homepage operational cards share a 54px teal title bar via `DashboardCardHeader`, with identical white typography and horizontal padding. Actividad date/navigation controls remain below the title bar. Legacy consumers retain their original headers.

Homepage Alertas tabs use the compact labels Pagos, Conflictos and Reseñas, retaining their counts and actions. Other consumers retain the original longer labels.

Homepage refinement: Notificaciones removes its grey footer and places the same refresh action in the teal title bar. The bell dropdown retains its existing footer. Alertas tabs share the available row width equally.

## Service Jobs timeout audit

After the final full run (282 passed; scheduling/allocation timeouts), the two
cases were compared sequentially without a concurrent build. A temporary copy of
`origin/main` ServiceJobs, HK form and month picker passed both original tests:
scheduling 4.761s, allocation 7.336s. The feature allocation passed in 7.421s;
scheduling initially exceeded its 5s budget, then completed in 4.859s during a
diagnostic run. That command raised only Jest's default timeout for diagnosis;
repository tests/settings were not edited.

The final isolated run of the complete, unchanged Service Jobs suite with normal
timeouts passed all nine tests. Scheduling took 4.729s; allocation 7.721s. These
results support existing timing sensitivity rather than a demonstrated functional
regression. The earlier full-suite failures remain recorded; do not describe that
full run as green. All temporary baseline files were removed. No business data or
external integration calls were used, and no commit/push/merge was performed.

## Homepage HK attachment retry fix

The homepage opts into `resumeAttachmentRetries` on the real HK creation form.
After a successful create response, the mounted form retains that result/ID and
its transaction-field snapshot. Upload retries bypass creation and use the same
ID and metadata. Successful files are recorded and cleared from pending fields,
so subsequent attempts submit only remaining attachments. Creation and attachment
errors have separate messages; the latter explicitly says the transaction exists
and successful attachments are kept. Unknown create outcomes after a connection
error require checking HK Transactions before retrying. An acknowledged create
without an ID blocks resubmission rather than risking a duplicate.

The form locks transaction fields after creation and prevents simultaneous
submissions, file changes and closing while requests are pending. Completion and
homepage refresh happen only after all selected attachments finish, or immediately
after creation if there are none. A close/reopen starts a separate form session;
the already-created transaction and uploaded files remain saved. This is in-memory
recovery for acknowledged creation, not server-side idempotency across reloads or
lost create responses.

Ordinary HK Transactions and Service Jobs allocation do not opt in and keep their
original submission handlers/lifecycle. New regression tests use the actual HK
form and fields inside DashboardQuickActions with synthetic mocked API requests;
only unrelated forms are replaced. Tests cover partial success/retry, repeated
failures, creation failure, missing-ID safety, no-attachment success and pending
request guards. No live S3, production or business-data writes were used.

Retry-fix validation: focused checks passed 24 tests in four suites, including six
real-form retry cases and existing HK billing/homepage Service Jobs coverage.
The final full frontend run passed all 290 tests in 53 suites. ServiceJobs.test.jsx
passed in the full run with unchanged timeouts, so no failure-triggered isolated
rerun was needed. Optimized production build passed with existing warnings.
Changed-source ESLint had zero errors and five pre-existing HK form warnings;
whitespace checks passed. The fix was committed as `7fd1d9c` and included in squash-merged release #143.

The dashboard counts Reservations and Guests by check-in date. It excludes
blocks, unconfirmed holds and cancelled stays. Confirmed holds count as private
reservations. Occupancy averages every eligible unit, including units with zero
occupied nights. Monthly slices include carry-over reservation nights, and each
unit contributes the full period to capacity, including blocked nights. The
overall, city and year-to-date occupancy figures follow the same rule.

The month picker is right-aligned in the summary header. The five operational and revenue tiles show the portfolio figure above Playa and Tulum. Reservations and Guests share a tile, with reservations first in each pair. Resultado Neto remains company-wide.
