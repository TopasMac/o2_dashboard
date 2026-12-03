# HausIn UI Design-System Implementation Status

## Purpose

Release #106 (`0d87b65`) deployed the HausIn desktop table foundations and Unit Transactions reference page on 2026-11-21 (America/Cancun). Other table pages can adopt the approved patterns in focused, independently verified PRs from current `main`.

## Authoritative Documentation

The following documents define the intended UI. Legacy styles are
implementation history, not the design authority.

- `docs/ui/patterns/table-page.md`
- `docs/ui/components/tables.md`
- `docs/ui/components/table-toolbar.md`
- `docs/ui/components/buttons.md`
- `docs/ui/components/inputs-filters.md`
- `docs/ui/foundations/colors.md`

## Global Layout Boundary

The following already exist and are outside this redesign:

- AppShell/global header
- Top navigation
- Left sidebar
- Grey application background
- Outer placement and dimensions of the white content card

The new table-page design starts **inside the existing white content card**.

## Validated Table-Page Layout

```text
Page Title                                      Page Actions

Filters...

Table column headers
Table rows
```

- The title is on the left and actions are grouped on the right.
- Filters appear below the title/actions row.
- Do not add a subtitle by default.
- Desktop controls use a standard `36px` height.
- Floating labels must have enough vertical clearance and must not be clipped.
- Search controls may be wider than selects, but should use bounded widths.
- `Clear Filters` follows the filter group.

## Unit Transactions Prototype Status

`frontend/src/pages/Owners2UnitTransactions.jsx` is the first prototype.

Completed and visually validated:

- `Unit Transactions` title inside the white card
- `+ New Transaction` primary teal action adjacent to the page title
- Unit autocomplete moved from the table header to the toolbar
- Type control moved from the table header to the toolbar; it searches category text using case-insensitive substring matching, as approved by the owner
- Description search moved from the table header to the toolbar
- `Clear Filters` replaces `Reset Filters` in the new toolbar and is disabled
  when no filters are active
- Table filters are page-controlled rather than cleared by remounting
  `TableLite`
- `TableLite` header filter controls are hidden on this page while its filtering
  engine remains active
- Unit and Type options still derive from the complete unfiltered transaction
  dataset
- Multiple filters retain AND semantics
- MUI floating-label spacing and notch behavior were corrected
- First `TableLite` visual-treatment pass completed through the opt-in HausIn
  variant: compact typography, neutral separators, subtle teal hover, and teal
  selected-row treatment
- Table now fills the remaining white-card height without changing shared
  default sizing
- Description column reduced to `260px`; Documents header and actions are
  centered
- Document preview actions use compact MUI icon buttons with tooltip, hover,
  and keyboard-focus treatment
- Existing transaction business logic, drawers, document preview,
  deep links, highlighting, scrolling, and column resizing were preserved

## Shared Implementation Completed

- `frontend/src/theme.js`
  - Contains opt-in `theme.hausin` design tokens.
- `frontend/src/components/layout/TableToolbar.jsx`
  - Shared title/actions/filters toolbar.
  - Supports `auto`, `inline`, and `stacked` layouts.
- `frontend/src/components/layout/PageScaffold.jsx`
  - Supports opt-in `tableToolbar` behavior.
  - Existing consumers retain legacy/default behavior.
- `frontend/src/components/layout/TableLite.jsx`
  - Supports `showHeaderFilters`.
  - Defaults to `true` for backward compatibility.
  - Unit Transactions opts out while retaining controlled filtering.
  - Supports `visualVariant="hausin"` as an opt-in table presentation; legacy
    consumers retain their existing appearance.

- `frontend/src/components/layout/TablePaginationFooter.jsx`
  - Shared results count, page indicator, and Previous/Next controls outside vertical scrolling.
- `frontend/src/components/layout/useClientTablePagination.js`
  - Fixed 25-row paging for the pilot after filtering, with filter resets and dataset clamping.

## Important Backward-Compatibility Strategy

The design system is intentionally **opt-in during migration**. Do not globally
restyle existing pages merely because the new tokens and components exist.

Existing pages should retain their current appearance until they are
intentionally migrated and tested.

## Approved Pilot Behavior

- Fixed 25-row client-side pages retain newest-first ordering after filtering.
- The footer remains outside vertical scrolling. Page changes reset scrolling; filters reset the page; dataset changes clamp it.
- Unit and category substring searches persist through blur and page navigation. Filters combine with AND semantics.
- The Type label searches category text. This behavior is approved.
- The View Comments shortcut was intentionally removed because the owner does not use that workflow. The report-comments page and its data remain.

## Rollout Status and Remaining Work

- Converted and deployed — Unit Transactions.
- Pending migration — Reservations, Units, Clients, Owners2 Transactions, HK Transactions, and other comparable table pages.
- Service Jobs and Service Providers retain their existing presentation; compatibility was checked during the pilot.
- General form layouts, typography beyond the documented table controls, and other new patterns require design and approval.
- Server-side filtering, sorting, and pagination remain future work. The current pilot uses client-side pagination. Plan backend changes separately when dataset size or performance requires them.
- Review loading and error treatments during each page migration. The pilot's empty and final-page states were verified.

Preserve column behavior, two-line cells, document actions, amount formatting, sticky headers, internal scrolling, resizing, highlights, and operational permissions when adapting another page. Record each completed migration here.

## Release and Recovery Points

- Production release — `0d87b65`, PR #106.
- Previous production release and rollback point — `745c827`.
- Original recovery branch — `feature/ui-design-system` at `5ed9023`.
- The continuation branch `codex/ui-design-system-pagination` was squash-merged and cleaned up. Start subsequent stages from current `main` on a fresh purpose-specific branch.

## Booking Date Validation

New/edit booking forms retain their current layout. Checkout calendars use check-in plus one day as the minimum. These forms opt into visible date-field validation messages with room below the control; other shared date-picker consumers retain their existing helper-text presentation. This is a focused validation correction, not a general form-layout standard or table-page migration.

## Validation Status

The feature chat reported the following against the integrated release candidate with standard test timeouts.

- Backend — 64 passed, 2 guarded integration tests skipped.
- Frontend — 87 passed, 1 Service Jobs allocation test failed intermittently. All 3 Service Jobs tests passed when rerun alone. The full-suite failure remains a verification limitation.
- Production build and whitespace checks passed; the build emitted warnings.
- Local visual checks covered 729 transactions, final/empty pages, filters, pagination, sticky headers, scrolling, responsive footer, and transaction drawers. Shared Service Jobs and Service Providers consumers were checked.
- The owner confirmed production smoke tests passed after deployment. Production HEAD was `0d87b65`, the tree was clean, Nginx was active, and migrations showed 242 executed, 242 available, and 0 new.
- Mobile publishing was not required by the owner.

## Working Method

Read these standards before UI work, inspect the current implementation, and reuse shared components. Work in small stages from current `main`, preserving unrelated behavior. Verify each migrated page locally, run the relevant regression checks, and complete release smoke tests. Update this status file with approved decisions and converted pages so work can continue across chats and releases.

## HK cancellation controls

HK Reconciliation and HK Cleanings retain their current table layouts. Cancelled is the last status option in reconciliation row dropdowns and both reconciliation filters, and remains last in the HK Cleanings header filter. Cancellation takes precedence over the retained report status in both pages and uses the HausIn semantic danger color (`#D9534F`) as soft red text.

Reconciliation cancellation opens a dialog reading “Confirm Cancel {unit_name} on {dd-mm-yyyy}?” with a teal Confirm button and red Cancel text button. Either button closes the dialog; only Confirm saves. Cancelled rows remain visible and can be reopened to Pending or explicitly Reported. This is a focused workflow change, not a table-page migration or a new general form standard.

## O2 Results: Playa Cleaning Results

Focused card change: Playa displays its total and three balance rows (Limpiezas, Limpiezas Extra, Blancos Extra) for reported, non-cancelled cleanings. Categories 7 and 8 use reconciliation’s service-month charge minus total cleaning/laundry costs, so no generated transaction is required; category 13 uses separate transaction balances linked to reported cleanings. The prior Charged, Laundry, Fixed HR cost, and External HR cost rows are removed from this section. Existing card styling and Tulum presentation are preserved; this is not a table-page migration.

Playa category labels include the matching transaction count in parentheses when nonzero; zero counts leave the label unchanged. Counts use the same reported-cleaning filters as balances.

## Service Jobs: extra-cleaning description

For category 8 (Limpieza Extra), Add/Edit Service Job replaces the free-text Description input with a required Cleaning Type select: Initial, Mid-stay, Redo, Refresh, Other, Sofa cleaning, Deep cleaning. The selected text is stored in the existing Description field and prefills allocation descriptions. Switching to or from category 8 clears the description to prevent carrying a mismatched value. Existing custom descriptions remain selectable when editing historical jobs. Other categories retain the free-text field and the existing layout. Spanish client report pages and HTML/PDF rendering localize recognized category-8 descriptions without modifying stored text. No schema change is required.

Playa’s Cleaning Results card also displays nonzero warning counts for Done but not reported and Pending cleanings in the selected service month. Cancelled and Reported cleanings are excluded from warnings. The summary uses the same cleaning rows and charge/cost rules as HK reconciliation; linked transactions do not duplicate these balances.

## Playa Cleaning Results: December Service Jobs cutover

From December 2026, Limpiezas Extra and Blancos Extra use Done, unit-assigned Service Jobs (categories 8/13) scheduled from December 1. Saved allocations contribute charged minus paid by transaction month; each allocated job counts once even with several lines. Checkout totals still use Reported reconciliation records in the service month. November and earlier retain the historical calculation. Nonzero warnings separately identify Done-but-unreported / Pending checkout cleanings and Done-but-unallocated / Pending Service Jobs; job warnings follow scheduled month. Service Jobs remain in their own page and do not create reconciliation rows. Blancos Extra is available for Service Job scheduling and financial allocation. No database changes.

Cleaning Results shows two expandable review totals for each city, collapsed by default: “Cleanings to review” (Pending + Not reported) and “Services to review” (Pending + Not allocated). Each total and its expanded subcounts display zero when empty. Expansion is independent by city/work type and resets on month change. Tulum review counts read directly from cleaning/job source records for the selected month, independently of generated transactions; financial totals retain their current behavior. From December the cleaning count covers checkout cleanings, consistent with the Service Jobs cutover. Services refers only to categories 8/13. Cancelled and Reported/allocated work is excluded from review totals as appropriate.

## Cleaning Results: in-page review drawer trial

Each expanded Pending / Not reported / Not allocated subcount opens a right-side review drawer scoped to city, month, and workflow state. The parent Results page retains its month and scroll position. Lists show date/unit, type, and available charge/cost/balance details. Selecting a row opens explicit Mark Done controls, cost review with Save and mark Reported, or the shared Service Job allocation form (including attachments). Services remain Admin-only through the existing API; cleaning review requires Manager/Admin. Save success refreshes both the review list and parent summary; failures retain the selected form. An empty list is explicit. Pending Tulum rows are supplied through a separate read-only reconciliation review route; the original reconciliation page’s visibility rules remain unchanged. Browser verification covered list and pending-detail rendering without changing existing records; save flows are covered by synthetic mocked-API tests. This trial does not establish a general form layout standard.

### Combined compact cleaning review

Selecting “Cleanings to review” now directly opens “Review Playa Cleanings” / “Review Tulum Cleanings”, including both Pending and Not reported rows. The 900px drawer uses five compact columns: Date/Unit (including HK ID), Type, Charged/Paid/Balance (editable cleaning and laundry costs), Notes, and Status. Status choices are Pending for unfinished rows, Not reported (Done), and Reported; each row has explicit Save. Completing/reporting unfinished work requires that explicit save action. Existing completion and reconciliation endpoints are reused. Successful reporting removes the row, refreshes the parent summary, and preserves unsaved edits in other rows. Tulum pending costs can only be saved when completing or reporting the work, preserving its backend restriction. No bulk completion, cancellation, or reopening is added. Service review keeps its existing breakdown and forms. Browser QA verified the compact Playa layout without writing data; synthetic API tests cover both statuses and saved/unsaved row behavior.

### Cleaning review cost entry and unsaved changes

The combined cleaning drawer omits Notes (stored notes are preserved) and uses a 780px desktop panel with four columns. Editing Paid or Laundry to a valid non-negative amount, including an explicitly entered zero, selects Reported in that row’s draft. This does not save or complete work until the user selects Save. Close, Escape/backdrop dismissal, and Refresh check for unsaved row edits and offer Keep editing or Discard changes; saving clears that row’s dirty state without clearing other row drafts.

Compact cleaning review rows show the payer below Type (Owners2 → O2, Client, Guest, Housekeepers). A single line below the Paid/Laundry inputs shows Charged, combined Paid, and Diff; positive Diff is teal (#1E6F68), negative Diff is soft red (#D9534F), and zero is neutral. The duplicate Charged line above the inputs is removed.

Paid/Laundry zero values clear on focus for entry and restore to zero on blur if left blank. Focus alone does not select Reported or count as a financial edit; nonzero values stay unchanged on focus.

### Direct service review and automatic refresh

Both “Cleanings to review” and “Services to review” now open their city’s combined review drawer directly, with no expandable card submenu or arrow. “Review Playa Services” / “Review Tulum Services” lists Pending and Not allocated jobs together, identifies each status, and opens completion or the shared allocation form as appropriate. Saving refreshes the drawer records and parent Results summary automatically. The manual Refresh link is removed from both drawers. Completed-but-unallocated services stay in the combined list until allocated; resolved cleanings/allocated services leave their review list.

Services to review now covers all Service Job categories (including Mantenimiento and Servicios Externos), with no December cutoff for workflow review. Parent counts and the combined drawer use the same selected city/month and Pending or Done-without-allocation criteria. Cleaning financial category filters remain unchanged. November local verification: Playa has two Done-but-unallocated jobs plus one Pending job, total three.

### Services review table and retained allocations

Services review now uses four compact columns: Date/Unit (dd-mm-yyyy), Description (description above smaller grey category * provider * payer), Status, and Allocation. The Charged/Paid/Balance column is removed. Unallocated rows use the existing Pending/Done/Cancelled status choices; allocated rows show Allocated, matching the Service Jobs table. Done jobs offer Add plus the same Wrench/Cube allocation icons and Labour/Equipment tooltips as Service Jobs. Icons reopen existing allocation lines for editing with their allocation ID and attachment limits. Successfully allocated jobs are retained in the open drawer session, while parent review counters update to exclude them. Add creates a fresh allocation request key for another line. Reopening the drawer starts with outstanding review work again. Cleaning and service detail dates use dd-mm-yyyy.

## Tulum Cleaning Results alignment

Tulum now uses the same Cleaning Results layout and shared city-scoped calculation as Playa: Limpiezas, Limpiezas Extra, Blancos Extra (with nonzero counts), Cleanings to review, and Services to review. This replaces Tulum’s former Charged/Paid/External HR rows and transaction-only attention list. Reported cleaning balances are Charged minus (cleaning Paid + Laundry), using reconciliation’s computed fields. The December transition to Done allocated category-8/13 Service Jobs and the distinction between allocation month and scheduled-month workflow review apply to both cities. Service allocation Paid values already represent each line’s cost and are subtracted once. The city heading sums the three category balances. Review drawers and all-category service workflow counts remain intact.

HK reconciliation’s regular list now includes Pending cleanings for Tulum as well as Playa, matching the review drawer’s visibility. Pending rows retain their statuses and do not count as Reported. Existing completion, financial-save and authorization rules remain unchanged.

## Reservation-aware category totals and Client checkout classification

By Type / Category now gets its cleaning figures from the same Reported reconciliation rows as Cleaning Results. Linked guest checkout charges use all_bookings.cleaning_fee with null-only fallback; an intentional zero stays zero. Reconciliation excludes the checkout placeholder for owner stays and retains the separate Client-billed owner cleaning’s own charge. Owner cleanings count as normal Limpiezas (category 7) in Cleaning Results, including after December, and remain normal checkout work operationally (mobile “Salida” and desktop CheckOut). Stored entity types, reservation fees and billing are not rewritten. The category card’s All row replaces raw categories 7/8/14 with these canonical cleaning figures, so costs/laundry are counted once; other extra types and December extra-service allocations are included under the cleaning group. December allocations belonging to cleaning/linen Service Jobs are grouped by job category, preventing their equipment lines from being counted again under generic equipment. Other report summary cards are not redesigned by this change.

HK Monthly Result headline/API totals now use the same category-card basis: Reported canonical cleaning charges/costs replace raw categories 7/8/14, other transaction categories remain, and HR is added once by the existing summary presentation. This also corrects the HK contribution in the All-tab combined summary. November local verification: Charged 51,875, Paid 44,142, Balance 7,733 (no HR in that month).

The Month result menu now includes Playa del Carmen and Tulum alongside All. City figures use the same canonical Reported cleaning and non-cleaning transaction basis as the global headline, with Service Job allocations scoped to the unit city and HR deducted once. Selecting a city updates the Month result label/value; global Charged/Paid totals remain global.

Owners2 Results includes a warning above the monthly summary when cancelled reservations relevant to the selected month retain monetary amounts. Expand “Review reservations” for unit/reference, dd-mm-yyyy dates and nonzero amounts. The wording explicitly acknowledges legitimate retained cancellation fees. No warning renders for an empty result; the warning is hidden while the selected month has not finished loading. It does not modify or exclude financial records.
