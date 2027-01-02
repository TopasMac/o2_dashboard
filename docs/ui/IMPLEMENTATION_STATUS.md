# HausIn UI Design-System Implementation Status

## Website inquiries

On Mobile V2, tapping the summary leaves an inquiry unread. **View inquiry** opens the same details dialog as the desktop dashboard.

The desktop dashboard and notification bell show Management Inquiry, Broker Inquiry and General Inquiry as High priority in standard 72 px rows. **View inquiry** marks the alert read and opens the submission in a dialog. **Retry** resubmits failed read requests for opened inquiries. The dialog shows the form language, contact details, relevant property or broker fields and any message. Email and optional WhatsApp actions open the respective client. Phone numbers can be copied. Archive is manual. See [production configuration](../website-inquiries.md#production-activation-and-rollback).

## Management → Onboarding

The admin page at `/onboarding` uses the desktop table scaffold, search and pagination. New Onboarding opens a dialog for property layout and room-specific beds. Save a partial assessment with a provisional reference or calculate without saving. Select a saved row to resume. Layout status reflects whether the inputs for calculation are complete.

Generate essentials uses the current Unit Amenities catalog. Unit totals and By room show bilingual names, shared alternatives and searchable minimums. Edit layout preserves inputs. Saving stores the reference, layout and beds independently of any registered unit. Calculations refresh on each generation.

The Property setup heading follows the My Tasks shortcuts pattern. **Onboarding** and **Simulations** have separate lists and creation actions. **+ New Simulation** opens a layout with an English or Spanish PDF language. **Save simulation** requires a property reference and accepts incomplete layouts. Client name, email and phone are searchable and optional for drafts. Contacts displays email above phone. Last updated shows the creation or most recent save date in Cancún time, with a dash for older records until saved again. New guides and cost PDFs show the client name only. Email and phone stay private. Select a simulation row to edit it and use **Save changes** to update it.

Select a saved onboarding or equipment guide row and use **Create Onboarding Cost** to start a linked estimate from its saved details. Save any pending changes first. The action becomes **Edit Onboarding Cost** once the linked estimate is saved. Editing a source does not refresh the independent estimate. Deleting a guide keeps its estimate.

**+ Onboarding Cost** creates a separate simulation. Copying from an onboarding or guide without a linked estimate also links the saved report to that source. Copy configuration from a saved simulation, onboarding assessment or registered unit, or complete a blank form. Copying a simulation includes its language and contact details. The estimate has independent edits and its own PDF. Linked reports share a row using the equipment guide’s client and layout details and the most recent edit date. Search covers both reports. Standalone cost estimates have their own row. Professional photography accepts a blank for a pending quote, zero for a session that is not required or a positive MXN amount to include in the total. The estimate uses current Standard selling prices and flags local sample prices. A missing price blocks PDF generation.

In **Onboarding Cost**, an editable Standard table below sleeping arrangements shows set contents, rules, quantities, selling prices and amounts in the selected report language once the layout and beds are complete. Its subtotal excludes photography and On request items. Standard and On request have inline labels inset into their top borders and right-aligned subtotals below their items. Both tables show one line per item, with set contents inline for Standard and full text on hover. The On request table shares the Item, Qty, Unit price and Amount columns with Standard. Typing a nonblank search shows active On request items with a current selling price in Costs. Search matches both English and Spanish names. Selected items use only the current PDF language and update when it changes. Already selected items, inactive prices and second options are excluded. Admins can adjust quantities and remove selections. Previously saved items without a current price retain their estimate-specific price field. Incomplete pricing can be saved as a draft before the first PDF. The bilingual report places contents beside set names and quantity rules beside counts. A manual quantity differing from the rule is marked “as requested” or “a solicitud”. Only estimates with selected extras show an itemized optional section. The PDF always separates essential items, optional items, photography and the total in four summary cards. The Professional photography input sits directly above Standard with guidance alongside it on desktop and below it on narrow screens. The live cost summary at the bottom of the form adds Standard, On request and professional photography in MXN. A pending photography fee remains excluded and is labeled accordingly. Incomplete quantities or prices suppress the combined total until corrected.

Standard quantities start from the layout and bed rules. Set adjustments use the active purchasing reference ID (bath towel or fitted sheet) even when only the hand towel or matching flat sheet is Standard. Either active Standard component qualifies its own set. Pillowcases alone cannot select a sheet size. Individual adjustments require an active Standard item outside these sets. Edit a quantity for this estimate alone. Setting it to zero keeps the row editable with a zero amount and omits it from the PDF. The reset icon restores the latest calculated quantity and Reset Standard clears all changes. Adjustments persist by item ID and selling unit. Unedited quantities still track layout changes. Copying another configuration clears Standard adjustments. Current prices, group validation, set coverage, On request selections and photography calculations keep their existing rules.

Cost estimates use the active alternative group’s shared rule once per applicable requirement. Set exactly one active member to Standard in **Items & Categories** for automatic pricing. Multiple Standard members block an applicable quote even when only one has a current price. A sole Standard choice must be priced. On request members stay manual. Groups with no Standard members add no automatic cost.

Whole sets can share components. The calculator first counts sets required by components unique to each set and credits their contents against all requirements. If two or more current sets could supply a remaining quantity, the form names the sets, item and shortfall and blocks preview and generation. Review the current references in **Unit Amenities → Costs**. This check depends on the layout, so Settings still accepts overlaps. The fixed towel and sheet rules continue to apply. Second options never fill gaps automatically.

The form and PDF share the supply calculation and total. Preview, generation and replacement recheck current references. When the quote changes, review the refreshed figures before issuing the PDF. If the initial catalog or pricing request fails, Retry reloads both. A successful recovery through Preview PDF, Generate PDF or Save changes restores the breakdown for review and stops before rendering or replacing a PDF. Repeat the action after reviewing the refreshed estimate. Previously saved documents remain unchanged until successfully replaced.

Both PDF actions require a property reference, client name, valid email, phone, PDF language and beds in every bedroom or studio sleeping area. Equipment guides require all applicable layout answers. Cost reports only ask for unit type, guest capacity and full bathrooms. Property Layout and Sleeping Arrangements sit side by side in the cost form with labels inset into their top borders like the Client name field. The cards stack when the dialog is too narrow for both. Kitchen towels are included unless the copied layout specifies no kitchen. New simulations start with blank layout fields. Explicit No and zero counts are accepted where applicable. Dining seats are required only when dining is present. **Preview PDF** shows the guide without saving. **Edit simulation** retains the inputs. **Generate PDF** requires a property reference, saves the simulation and downloads the guide after a successful save. Generating from preview reuses the displayed file. The Simulations table shows client name and language (Eng or Esp) above the property reference, unit type alongside guest capacity, and combined full and half baths. A plus icon in a cell without a PDF opens the saved draft or starts the missing report with the other report’s contact details, language, layout and beds. File icons in **Equipment Guide** and **Onboarding Cost** each open the corresponding saved PDF in a dialog with a download action. Both guide previews use a wide dialog and request a fit-to-width view with thumbnails initially collapsed in supporting browsers. Selecting the rest of the row edits the simulation. **Delete** opens a confirmation for the saved property reference. **Delete permanently** removes the simulation and its stored PDF. If the revision has changed, the form stays open and the deletion is blocked. Regenerating from the form uses the current catalog.

Saving a complete edit to a simulation with an existing guide replaces the PDF in the same write as the inputs. Saving an incomplete draft preserves the last file with an amber PDF icon and an outdated warning. Drafts and older records without a stored guide get their first PDF icon on generation.

Both dialogs reuse the Unit Details Property Layout and bed controls. Each bedroom or studio can have multiple bed types with separate quantities. Simulations omit sofa beds from sleeping arrangements, calculations and furniture alternatives. The living room still requires a sofa. Existing sofa bed assignments are ignored when opening a simulation and removed from that simulation on its next save. Regular onboarding retains sofa beds.

See [onboarding PDF design](../documents/onboarding.md) for the bilingual layout, guide columns and cost cards. Breakfast bars include one bar stool per configured dining seat, independently of catalog placemats. Bedroom headings list the bed sizes and counts. Duvets, covers and mattress protectors are totaled across sizes per room and classification. Unit-wide quantities appear once. Safety equipment, access items and the safe share Security and Access. The hair dryer appears in the first full bathroom. Items without a specific location fall back to their catalog category. Alternatives share one minimum. The guide excludes sheets, pillowcases, towels, bath rugs and soap and shampoo dispensers. Duvet covers, the kitchen sponge holder and salt and pepper shakers remain owner responsibilities. Update the item IDs in `onboarding/simulation.js` when adding HausIn supplies to the catalog.

## Settings → Unit Amenities

Cost item selectors use active Items & Categories entries. When no item matches, the selector directs users to add or reactivate it there first. On feature/costsitem, choosing Set offers Towels and four sheet sizes (King, Queen, Double and Single) when their catalog components are active. The drawer shows fixed contents. No separate Sets page is required.

Deployed on 2027-01-01 in dashboard v2027.005 (#256, `b2ccd7d`). The owner confirmed smoke tests passed.

On feature/costsitem, Unit Amenities uses the Property setup header with a teal icon, page title and inline view buttons for Items & Categories and Costs. Preview has been removed from Settings. The saved-layout API and calculation helpers remain available for future Inventory work.

The item drawer sets procurement independently of Essential and Optional, including for alternative group members. New items default to On request. Standard covers HausIn onboarding purchases.

The Costs status filter offers All, Current and Available options. Opening Costs or choosing Reset selects Current and Standard. Available options shows current prices, second options and unpriced templates. Current shows only active prices. Supplier links are directly accessible from each row. Open a current record and choose **+ Add second option** to copy the item and package contents into a new reference with blank supplier and price fields. Second options are purchasing references only. A replacement retires the previous second option without changing the current price. All includes inactive records.

Costs includes unpriced sheet and towel templates. The Item column appends the localized size after a middle dot on both name lines for sheets and sized bedding. Unsized items show the name alone. Cost and Sale price display MXN amounts. Provider names are plain text with an adjacent external-link icon that opens the website in a new tab and is disabled when no URL is available. Individual purchases use one unit. For multipacks and sets sold whole, enter the purchase and selling prices for the entire package. Costs displays the selling price per item or per set, rounded to centavos. The exact package total is preserved. Older prices reopen with the unit price multiplied by the package count. Mixed sets share a supplier, link and review date. Sell a set whole for one price or individually by allocating the full MXN purchase cost across item types. Each allocation covers all pieces of that type. The selling price applies to one piece and defaults to its unit cost rounded to centavos. The Format column shows the purchase format above the quantities in one set or multipack. Individual items show the format alone. Sets per package divides the purchase cost into sellable sets. Towels defaults to two sets per package, each with one bath towel and one hand towel. A package selling price of MXN 600 gives a selling price of MXN 300 per towel set. Brand is optional and independent of Provider. Brand, Provider and Website start blank on new references. Existing values remain editable. The Provider cell shows brand and status on the second line. Search matches brand, item and provider.

Sheet sets use each size's fitted sheet ID and are priced whole. Flat sheets and pillowcases stay in inventory without separate price rows. No supplier prices are seeded. Changing the brand or price preserves earlier revisions under Inactive. Individual bath and hand towels remain selectable. Towels (whole), Bath towel and Hand towel each have independent Current and Second option prices. Standard bath and hand towels require a Current whole Towels set at two sets per guest. Without that price, preview, generation and PDF replacement are blocked. Individual and split prices never substitute. An explicit On request item prefers its individual price. The drawer identifies displaced prices before saving. A mixed set uses the first item as its main reference. Activating a conflicting reference retires the entire previous price record, including other component prices when sold individually.

In Onboarding, Generate essentials → By room offers a pillow size selector on each sleeping area's Pillowcase row. Standard is the default for all bed sizes. Saving the assessment stores room choices separately from bed counts. The choice applies to pillow, protector and case sizing without changing set pricing or quantities.

Items and Categories limit cells to two lines. Bilingual names and category rules reserve one line per value. Rooms stays on one line with an ellipsis for overflow. Hovering reveals the full text.

The Categories table shows the active item count in parentheses after the English name, above the Spanish name. Category rows provide the category filter for Items. Reset in Items clears the selection.

The Items and Categories tables align the status icon to the right edge of the name cell, level with the first English line. A green check marks active entries and a gray archive icon marks archived entries. Both have tooltips and accessible labels. Each table retains its Status filter.

The Items & Categories tab gives Items roughly two-thirds of the width and Categories one-third. A thin divider separates the tables and runs horizontally when they stack at 1080px or less. Each has its own search, filters, pagination and add action. Both name columns show English above Spanish. The Items table shows the quantity rule below the category. Search matches either language.

The admin page at `/settings/unit-amenities` uses the shared table scaffold, toolbar and pagination. An item row opens its edit drawer. Selecting a category row filters Items and highlights that category. Selecting it again clears the category filter. The category status icon opens its edit drawer without changing the selection. Archive preserves IDs. The initial catalog includes 30 categories, 168 active items, one archived item and two alternative groups.

Two shared requirements are defined by stable item IDs in UnitAmenityController. Curtains (103) or blackout blinds (104) supply one essential covering per bedroom, studio sleeping area and living room. Sofa (141) or sofa bed (142) supply one essential seat group per living room. The item drawer explains the fixed rule. Group editing and assignment controls have been removed. Historical group rows and links are retained for rollback.

Calculations count each active group with active members once. A per-room rule applies independently in each qualifying room. Surplus in another room cannot meet that requirement. Recording and reconciling inspection counts is future work.

Per dining seat multiplies the item quantity by Dining seats from Unit Configuration. Dining area includes breakfast bars. The rule skips units without dining facilities, flags missing seat counts and assigns the quantity once to the configured dining space. Furniture remains in Unit Configuration.

The per-room calculation groups per-room quantities and assigned bedding by individual room. Fixed, guest and capacity-range rules appear once under Whole unit. Incomplete calculations appear under Needs review.

New items apply to all unit types. The table and drawer omit unit types, and edits preserve any previously saved restrictions. A match in any selected room qualifies the unit. Only the per-room rule multiplies by matching room count. Per-bed rules use all assigned beds by size. Guest ranges use inclusive lower thresholds and maximum capacity. Suggested layouts and missing inputs require review.

Items filter by Essential or Optional. Optional items have a zero minimum and a separate reference quantity. Per-guest rules multiply by capacity, add the extra quantity once, then apply the minimum total. Guest ranges allow zero. Older rules default to Essential with no extra quantity or floor.

## Unit and condo details

The first icon in each Units row opens a quick-access drawer. ES and EN copy WhatsApp-ready details, the pin copies the map link, and Wi-Fi has its own ES and EN actions. The drawer ends after Wi-Fi. Internal notes, parking and type are excluded from messages.

The property name in the breadcrumb opens a compact selector with name and city search. Switching keeps the active tab and Airbnb Listing section. When a ZIP changes existing photos, the required confirmation appears beside Import in the dialog footer. Kitchenette shares position 02 with Full kitchen in the Airbnb Photo Tour, Listing Guide and ZIP folders.

The optional development preview gallery shows unit, shared and archived photos without editing or original download controls.

## Local Airbnb listing

Unit Pictures opens Photo Tour. The toolbar also offers All Photos in room order and Airbnb Photos for the current listing selection. Both use continuous numbered grids with area labels and no filenames. Both tours use room cards with photo counts. Open an Airbnb room to copy descriptions. Download All includes active unit and condo photos plus Unit/Archived. Download Airbnb includes only clean selected photos. Both use Unit and Condo room folders and per-area numbering. Unit views and downloads exclude archived condo photos. Cover and order controls stay in Airbnb Listing → Photos. Its Export Airbnb Photos keeps the First 5, Unit and Shared folders and includes the branded cover when configured. Both exports open a save dialog in supporting browsers and use normal downloads elsewhere. Read-only development previews disable exports.

Listing info shows Interaction with guests between Guest access and Other details to note. Custom links display in full and copy as slugs. During the stay keeps its internal headings. Studio bed photos use Sleeping area in position 04. Pool and Rooftop pool have separate guide cards and position 13 folders. The guide uses the normal photo cards for initial setup and tracks subsequent updates after every upload and description is checked. Visual descriptions remain optional. Guide field IDs stay fixed when Common area code (8) is absent. Interaction with guests uses 9. For older guides, a gallery edit checks the previous tour before clearing changed descriptions. An earlier completed browser summary can also reveal pending tasks without checking anything.


Setup & Checklist opens first and groups Download Unit Brief and Import listing ZIP. All photos pins the current branded cover first. Choosing another cover restores the previous photo to its saved order.

## Unit city in both desktop editors

Unit Information and the unit drawer show the saved city. Selecting a condo fills and locks City. Clearing the condo retains the saved city and enables the operational city selector. Only a deliberate standalone city change sends that field.

## Property permissions (local desktop)

Units and Condos use admin-only navigation and route guards. The unit editor stays closed when prefill fails. The masked Airbnb replacement field starts empty. Copy requests the private calendar link on demand. The API independently enforces access. The drawer sends changed fields only. Activation keeps the existing private calendar setting and shows a review message for ended terms.

## Property table warnings (local desktop)

The admin Units and Condos tables load one warning summary per list refresh. A red icon links to incomplete information and an amber icon opens Pictures for empty galleries or uncovered areas. Hover or focus for affected sections or counts. Units count uncovered active private rooms only. Condos own all shared photo warnings. A blank condo door code is optional on both pages. Only active photos count. A question mark indicates an unavailable check.

## Condos directory (desktop)

The enabled property dashboard uses the Units table layout with filters above the headers. Search by condo, active unit name or number. City, active unit count, Airbnb updates and alerts can be combined. Fit naturally sorted, regular-weight unit name links across up to two lines, reserving space for +N more only when needed. Fall back to the number if the name is blank. +N more opens the full active list. Main contact follows saved position, then Administration and alphabetical order. Show the chosen cover, otherwise Exterior, first active photo or a placeholder. The thumbnail and active shared photo count open Pictures. Alerts name missing shared areas, with the full list on hover or focus. Airbnb updates counts active units requiring shared photo work or a cover/First 5 review. Initial setup is separate. This uses saved guide checks, without querying Airbnb.

## Condo Details (local desktop)

Overview marks missing fields and unanswered amenities in red. Notes remain optional. The Amenities warning opens Pictures, where amber badges identify enabled amenities without active photos. Disabled amenities and archived photos do not count.

Local admins select a Condos table row or press Enter on the focused row to open `/condos/:id/overview`. No navigation entry is added. The name opens the edit drawer. The contacts icon opens contact cards with copy actions and a Manage contacts shortcut to the existing drawer. The white card keeps the breadcrumb and Overview / Pictures tabs fixed above the scrolling panel. Overview includes condo information and the saved Google Maps link, HOA payment details, linked active units, amenities and contacts. Pictures opens a Photo Tour using the unit card layout for configured amenities, existing named areas, Other and Archived. All Photos opens the active gallery. Uploads inside a card inherit its area. Select shared pictures with checkboxes or Select all. Move, archive, restore and delete require confirmation for all linked units. Condo Information on Overview groups Download Brief, Condo Content (when available) and Upload ZIP. Pictures focuses on photo management. Review shared area descriptions and photos on separate tabs. The Airbnb guide tab shows current descriptions, recommendations and archive candidates with copy and download controls. The fourth top-row card automatically displays a Google map when the condo has saved coordinates. Its pencil opens a coordinate editor with optional pin lookup and preview. Enabled amenities have an optional notes field alongside the selection. Overview shows notes under the value. Disabling an amenity hides its saved note until re-enabled.

## Unit Details overview and Pictures

The optional Common area code is specific to a unit and edited through the admin Access & Connectivity card. The building code still comes from the condo. Long codes, Wi-Fi passwords and condo HOA email addresses use a single line with an ellipsis. Copy always uses the full value.

Condo All Photos uses the compact two-row photo toolbar and responsive unit photo tiles. Condo-specific actions include shared area descriptions, brief download and import. The location editor opens the current valid draft coordinates in a new Google Maps tab without saving.

Unit and condo galleries request private thumbnails and previews within 300 pixels of the viewport. The tab shares matching requests and caches the returned image bytes for up to three minutes or token expiry, with limits of 100 entries and 32 MiB. This does not cache original downloads or gallery metadata.

Studio units have zero separate bedrooms. Their existing studio room appears as Sleeping Area in Sleeping Arrangements, the photo tour, photo assignment, import matching and the Airbnb guide. It requires an active unit photo just like any other configured room.

Shared condo pictures appear in Unit Details only after assignment to a named area. Blank, Unassigned and Other stay in Condo Details. Unit-owned pictures retain their own Unassigned and Other groups. The condo photo editor opens with all available area choices, including configured amenities without photos.

The Units table uses the stacked HausIn toolbar with external filters, plain headers and client pagination. Search matches unit, city, condo and listing name. The thumbnail opens Pictures. The Units table, Overview and Internal gallery share the saved unit thumbnail. Without an eligible selection they use the clean unit-specific Airbnb cover, then the first active unit photo in Internal order, then a placeholder. A linked condo image can be selected explicitly. Reordering alone does not lock in a fallback. The listing shows calendar connection separately from Setup, which links to the eight-item checklist and exposes guide progress on hover. Services list the expenses managed for the unit.

Select a Units table row or focus it and press Enter to open `/units/:id/overview`. The list icon still opens the compact drawer, the name opens Edit Unit and the city, condo and host controls retain their existing behavior. The legacy `/units/:id` page remains available. There is no permanent navigation entry for the overview.

Unit Details fills the shared PageScaffold white card. The header and tabs stay fixed through the teal divider. Only the active tab panel scrolls vertically. Overview sections use light borders without separate shadows. The compact header combines the breadcrumb and unit title, with status, location and actions on the same line when space permits. Tabs sit directly below. The overview uses `/api/unit-details/{id}/overview` for identity, owner, management start, location, type, status, bathrooms, beds and capacity. Missing values display a dash. Bedroom counts come from unit type until a local room plan is saved. Overview groups beds by type, always shows parking and only shows positive half-bath counts. Laundry Machine describes the unit. Enabling Laundry Room in condo amenities adds shared access to each linked unit on load. First-come parking applies to every linked unit. With assigned parking, Property Layout offers a unit-level Yes/No choice. Condo parking set to None overrides all unit answers without erasing them. View Calendar is the only header action and opens the timeline calendar. Unfinished sections and sample records are hidden. Local development admins also see Pictures and Airbnb Guide. The guide combines private and shared recommendations with a private cover and a separate ordered ZIP export. Future performance work should reuse Portfolio Performance.

Overview shows a compact read-only information card. The local admin overview opens with a photo carousel, two-column Unit Information and Location. The carousel starts at the Internal main photo. Click the image to choose a thumbnail or View All Photos to open the combined gallery. An adjacent Location card shows the linked condo’s saved map automatically when coordinates exist. The picker includes active unit and shared images and leaves listing covers unchanged. Overview links to the Photo Tour when saved unit rooms or enabled condo areas lack active photos. Amber badges identify those areas in Pictures. Configuration shows Unit Information, Management & Financial, Access & Connectivity and Services in the first row. Services shows all four services grouped by payment responsibility and sorted alphabetically within each group. Green checks mark services HausIn pays for, followed by red crosses for the rest. When HausIn pays CFE, the collapsed CFE row expands to show five billing fields. Paid HOA expands to show the unit amount and the condominium bank, account holder and CLABE. Paid Internet shows ISP, client number, amount, deadline and payment reference. Paid Water shows reference and deadline side by side. Only one service expands at a time. The service list scrolls within the card. Property Layout, Sleeping Arrangements and Internal Notes share the second row. Red Missing labels flag unanswered applicable fields and bedrooms or studios without beds. CC email and backup lockbox are optional. The layout drops to two columns at 1230px and one at 790px. The four top pencils open section dialogs using the shared dashboard form styles and actions from New Service Job. Internal ID appears only on the summary card. City follows the selected condominium and is read-only. Clearing the condominium clears the city. Management end and the condominium building code are read-only. The Services dialog lists four checkbox rows. Checkboxes only determine payment responsibility. Any service can expand and save billing details. One section opens at a time and collapsing preserves edits. Internal Notes still uses the Edit Unit drawer. The layout editor is inline. Drawer edits are disabled while layout changes are unsaved. Opening Configuration loads all six Access & Connectivity values from the admin-only access card endpoint. Codes and the Wi-Fi password remain visible with copy buttons while the card is open. The edit dialog also displays these values in plain text. The existing edit form remains independent.

Local admins open Configuration between Overview and Pictures. The picture room selector links directly to the layout editor. Internal Notes wraps below the layout and beds at 1080px or less. All three stack at 790px or less. Layout inputs generate room rows. Zero bedrooms means Studio. Bedrooms are numbered from Bedroom 1, including single bedrooms. Bedroom 1 is the main bedroom by convention. Sleeping Arrangements shows bedroom and bed counts below its title. Room order follows the layout, with compact inline bed quantities and no reorder buttons. Select a bed type to add one and edit the quantity in place. Use the plus button for additional types. Confirm which rooms to remove when reducing counts. Property Layout and Sleeping Arrangements save changes inline without success banners. Validation and save errors remain visible. Unit-wide Wi-Fi defaults to Yes in Configuration and Unit Brief exports. Explicit answers are preserved. Overview reflects saved local counts. Once saved, the old drawer links to Configuration and leaves unrelated fields editable. Original bed data is shown for comparison while assigning beds.

## Private property photos (admin, production disabled)

Unit Details → Pictures opens the admin workspace at `/units/:id/overview?tab=pictures`. Photo Tour shows saved rooms with covers, counts and empty states. Unassigned comes first when populated. Other holds intentionally uncategorized unit photos. Open a room to upload, select and move photos, set its cover or reorder. The All Photos toolbar keeps navigation, source and channel together on the first row. The second row holds room, sort, Unlabeled, selection and upload or condo management. Use the Unit, Condo and All selectors to filter the source, and Internal, Airbnb and HausIn for independent per-unit arrangements. The editor opens in a centered dialog above the full-width gallery, with a preview beside the fields and actions in the footer. Each gallery has a single main picture when nonempty. Drag in Custom order or use the tile menu. Filtered moves preserve other positions. Multiple selection supports batch labeling. Room assignment, archive, restore and delete require unit-only selections. Shared photos display read-only details and editable per-unit labels. Condo Pictures links to the condo editor. Shared archive and delete confirmations list linked units and affected covers.


The unit ZIP review shows label and archive decisions before import. Airbnb requires a saved room or Other. Archiving preserves the room assignment. Legacy suggestions remain advisory.

Local Photo Tour displays private rooms and clearly marked shared condo tiles. Saved rooms have independent English descriptions. Shared areas are managed in the condo source library. Airbnb export and Export selected provide an English copy view and a ZIP for manual listing uploads.

Photo Tour → Import from ChatGPT opens a ZIP picker and a review dialog. Rooms & Areas and Photos tabs retain independent edits. Unique saved room matches are preselected. Ambiguous suggestions default to skipped descriptions or unassigned photos. Overwrite warnings and live import totals remain visible across tabs. The enhanced file becomes the saved original. Separate downloads remain available for legacy pairs. Archived is a Photo Tour group outside All Photos. Unit photos can move back to saved rooms. Single and bulk Delete require confirmation, including a shared condo warning. No manual enhancement controls remain.

Management no longer lists Property Photos or Unit Media. Both standalone routes have been retired. Manage private and shared originals through Units or Condos → select a row → Pictures. Existing legacy media is preserved.

## Mobile V2 Agenda and Mi agenda (local)

Inicio, Agenda, Mi agenda, Calendario, Mis Tareas, Pagos and Notificaciones share a 6px top inset or the device safe area, whichever is larger. On both Agenda pages the header, dates, totals and any available city selector stay pinned throughout scrolling. City-scoped cleaners still see no city selector. Changing the date or city returns to the first section.

## Personal task refresh (local)

Mobile Inicio and Mis Tareas, desktop My Day and desktop My Tasks reload personal task lists on focus, return to the foreground and every 30 seconds while visible. Editors retain unsaved drafts. Completed tasks leave active lists. Desktop Completed history and Undo remain available. A recurring task may generate a separate open occurrence.

## Mobile V2 Admin Inicio (local)

Tap a daily total to show its details. The header through the city selector stays pinned while scrolling expanded details and releases before Mis Tareas. Tap again to close or choose another total to switch. Entradas and Salidas include the corresponding sides of Cambios. City and date apply only to activity. Mis Tareas reserves up to four rows based on available height, keeping Pagos and Notificaciones visible on initial load. It scrolls additional open tasks internally between the fixed filters and actions for Hoy, Vencidas and Ongoing in Cancún time. The active task filter uses a light teal highlight with a thin divider between filters. Hoy, Vencidas and Ver todas order open tasks by action date, high priority first within each date, then newest first. Ver todas opens the admin task page at /tasks with Todas selected. Todas, Vencidas, Hoy and Ongoing exclude undated tasks. Ongoing includes In progress and Waiting. Only the task list scrolls vertically. The title, filters and split Regresar / Nueva Tarea footer stay visible. Each page filter shows its dated task count using the same subtle highlight and dividers as Inicio. The first line shows the action date in teal (red when overdue) and an amber clock for Waiting. A teal repeat icon precedes recurring task labels. Checking a task completes it and reloads the list. Nueva Tarea and row editing reuse the desktop editor. Mobile edits on Inicio and Mis Tareas show Title, Allocation and Description as compact plain text, omitting empty lines. Desktop editing and new task forms keep editable fields. Save Changes requires a valid pending change. Nuevo Servicio and Nueva Reserva remain above Unidades.

## Purpose

My Tasks at `/my-tasks` is available locally under Management for administrators. It uses the Service Jobs two-line pattern, aligned status controls and a fixed 25-row server-paged footer. The MT code opens the editor. The Status selector handles completion and reopening, with Cancelled in Service Jobs red (#C62828). The page defaults to All open. Status sits between Created and Task. View offers All open, Completed and Cancelled. The All open shortcut (without a count) and the Overdue, Today, Ongoing and Backlog counters select open tasks and reset pagination while keeping the other filters. Counts cover all personal Not started, In progress and Waiting tasks, including those without an action date. Title and Description share one column, Unit / Company and Notes share another. The same compact dialog is shared with the desktop New Task shortcut.

Desktop My Tasks recurrence uses the shared Repeat selector in both create and edit dialogs. Never is the default. Daily, weekly, monthly and yearly require an action date. The preview follows the original schedule through individual date changes. Stop repeating preserves the current task. Cancelling a series occurrence requires a skip or stop choice, including from the inline status menu. Both task lists mark recurring rows. Dashboard completion refreshes the next occurrence, including catch-up work.

Both desktop task forms pair Title and Allocation (unit or company). New Task has a full-width Description followed by Action date, Priority and Repeat. Edit Task pairs Description and Priority above Status, Action date and Repeat. Below 800 px this row wraps. Add note sits directly above the activity timeline. The schedule preview and Stop repeating share a full-width row below the date controls. Waiting uses Follow-up date. Completed and Cancelled hide the date without clearing it. The edit header reads Edit Task. Activity shows Started using the first recorded transition out of Not started, in Cancún time. These decisions apply to My Tasks.

The shared task editor accepts an optional Initial note on creation and opens with a blank Add note field on edit. Activity shows three newest entries with Cancún timestamps, expandable to the full history. Only notes and status changes appear, grouped by save. Creation and scheduling metadata are hidden. Legacy notes have no assumed date. Inline Save note and confirmed deletion take effect independently of task edits. Edited notes retain their timestamp and show Edited. Automatic changes remain read-only. The desktop My Day task card prefixes the latest note with its original Cancún date (19/dec · note) when known. The task table previews the latest remaining note and searches current note text.

### Bookings → Reviews — local progress

Administrators can open Airbnb Reviews at `/bookings-reviews`. The shared toolbar defaults to All units and All time. The star precedes the page title. The labelled Unit, Rating, Booking Month (checkout or publication date when checkout is missing) and Publication Period filters combine. Publication Period supports inclusive custom dates. Average rating and total reviews share one card. Each rating shows its count and percentage of all filtered reviews, rounded to one decimal place. The trend groups filtered reviews by booking month and shows the rating above each point and count below. The table sorts by publication date, newest first. Date shows booking month above publication date (DD-MM-YYYY). Unit shows the unit name above the guest name or “Airbnb guest”. Review links open in a separate tab. The chart panels share a row where space permits. A scrollable unit ranking beside the desktop table defaults to all booking months and highest average first, then most reviews, then unit A–Z. Its independent footer selector offers the current Cancún booking month and the prior three months. All months includes older reviews. The main filters and Clear Filters leave this panel unchanged. Unit, Reviews and Average toggle sort direction. Numeric sorts start highest first. It stacks below the table on smaller screens. The table uses HausIn TableLite and 25-row client pagination.

### Desktop My Day redesign — local progress

- Desktop dashboard forms opened from Quick Actions, Agenda and Payments use `dashboardFormSx` and `DashboardFormActions`. Cap dialog width at 600 px. Use a single white title on a teal bar and scroll only the fields. Keep red outlined Cancel and teal Save in a separate footer, with Save linked to the native form by ID. Omit Close and duplicate inline actions. Preserve upload retry labels after partial saves. This standard is scoped to dashboard forms and excludes confirmation prompts.
- Month Summary includes an Airbnb ratings card between Reservations / Guests and Occupancy. Average and count labels appear only on hover and for assistive technology. The star precedes the average, with the review count alongside and five rating counts below. Ratings use publication month across all units. Month Summary, Reviews and Consolidated Results read exclusively from `reviews_airbnb_rating`. Inbox status does not affect reporting. Unrated `review_received` notices and staff review actions are excluded. Empty months show a dash for the average and zero counts. The compact homepage shows only Reservations / Guests, Reviews, Occupancy and Commissions, with visible labels and a two-column fallback. For admins, each star field opens Reviews filtered by rating and the selected publication month.
- Compact upper row under review. Month Summary pairs icons with totals and keeps the city breakdown below. Metric names remain available on hover and to screen readers. Desktop admin Quick Actions uses a two-by-two grid of single-line split buttons in order of New Reservation, New Transaction, New Task and New Service Job. Reservation and Transaction share the anchored menu style. Left icons navigate to Service Jobs, Calendar and My Tasks. Labels and chevrons open creation workflows, including the existing Reservation / Block / Hold choice. The wallet and New Transaction button open separate anchored navigation and creation menus for HausIn, Unit and Housekeepers. Unit choices load on opening the dialog. Saving a task leaves Month Summary and other operational cards alone. Mobile shortcuts are unchanged.
- My Day spans the workspace. Agenda (45%) and My Tasks (28%) use the full height. Payments fills the space above three 72 px notification rows in the right column (27%). Card content scrolls internally. The Notifications header pairs a bell with All and High filters. Manual refresh remains in the separate bell panel. The desktop admin dashboard shares a Cancún date across Agenda and My Tasks from five days before through seven days after today. Agenda loads five days at a time. Both city panels list Cambios, CheckIn and CheckOut in that order. On each date these sections open only when populated. Empty sections remain manually expandable. Cambios groups same-unit departures before arrivals on the selected day. Each source icon and Salida or Entrada label shares a line with the guest’s first and last name. Entrada includes the checkout date and nights. All Agenda sections omit missing, empty and whitespace-only note rows. Those events still count in header totals but do not repeat in the standalone sections. Servicios starts collapsed. The lists scroll inside My Day and Notifications.
- The dashboard Payments list shares the compact day/month date with My Tasks, red for overdue and teal otherwise. Payments stays on the actual current month, independent of the selected date. Preserve existing rules and actions. Place date navigation beside My Day. The teal Payments header switches between Overdue and Today & Upcoming using the Notifications filter style. Default to Overdue when any payments are overdue, otherwise Today & Upcoming. A manual selection takes precedence until the dashboard is reopened. Today & Upcoming lists payments due today followed by upcoming payments. The My Day card excludes expected-versus-paid mismatches from both rows and counts. Conflicts and Reviews open their respective dialog tabs directly from the My Day header. A nonzero conflict count uses a warning treatment.
- The task card refreshes after creation or editing and supports quick completion and undo. A single chevron opens the editor for all other changes. Rows show title and association next to a compact action date, one description line and up to two lines of the latest note. Only Waiting tasks show an amber outline clock beside the date or on its own when undated. The light header shows a plain My Tasks label counting distinct tasks across Overdue, Today, Ongoing and Backlog. Today is selected by default and follows Agenda navigation. Ongoing includes In progress and Waiting regardless of date. Backlog includes undated Not started tasks. Browse upcoming work on the full page. Overdue sorts by ascending action date then high priority. Today and Backlog sort high priority first. Ongoing sorts high priority first then ascending action date with undated last within each priority. Remaining ties use oldest creation then lowest ID. No reminder scheduling in this phase.

On the My Tasks branch, the Manager Dashboard shows Alerts across the top row, with Activity and Airbnb Reviews below. The legacy Employee Tasks route, task card and pre-V2 task screens have been removed. The current mobile home is unchanged.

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
- Pending migration — Reservations full view, Units, Clients, Owners2 Transactions, HK Transactions, and other comparable table pages.
- Service Jobs now opts into the shared stacked TableToolbar, HausIn table styling, and fixed 25-row client pagination. Month, Unit, Category, and Status are top filters with Clear Filters; Unit options derive from all jobs, including historical units. Unit, Description, and Provider column filters are removed. Add Service sits in the title/actions row. Category choices include historical categories used by jobs and sort alphabetically with Otros last. Changing any toolbar filter resets pagination. Filter labels appear above the boxes, matching Unit Transactions. Forms and operational actions retain their existing behavior.
- Service Providers retains its existing presentation; compatibility was checked during the pilot.
- Service Jobs displays scheduled dates newest first, with higher job IDs first for equal dates. This order also applies after filtering and saving; the existing table presentation is retained.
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

## Booking cancellation confirmation

The shared booking edit form retains its current layout. Selecting Cancelled sets Payout and Cleaning Fee to zero; Payout remains editable and Cleaning Fee is disabled at zero. Save opens the existing shared confirmation dialog with “Confirm Cancellation?” and Confirm/Cancel actions. Confirm submits the displayed values through the existing save handler, which closes the editor on success. Cancel, Escape, or backdrop dismissal retains the editor and its edits without saving. Existing cancelled bookings retain their saved payout override. The backend cleaning-fee cancellation rule remains unchanged. This is a focused workflow change, not a new general form standard.

## Bookings basic table layout

`/bookings?view=basic` adopts the Unit Transactions table-page layout with the shared stacked TableToolbar, HausIn TableLite styling, full-height internal scrolling, sticky headers, and fixed 25-row pagination. The header contains Bookings and the sole creation action + New Booking. The refresh-shaped full-view toggle beside New Booking is removed from the basic view. + New Block is removed from this view. Filters are Check-in month, Status, Unit, and Guest, with labels above the boxes and Clear Filters after them. Table-header filters are hidden. Status matches exactly; Unit and Guest use case-insensitive substring matching and combine with AND. Unit options come from the complete fetched window before local filtering. The Status toolbar dropdown always lists Ongoing, Upcoming, Block / Hold, Past / Expired, Cancelled after All statuses, including options with no current matches. Dropdown options and the selected value share the table status text colors, including Calendar amber and grey for Hold/Block.

Check-in month defaults to the current month and requests its inclusive first/last check-in dates. Current-month requests additionally opt into ongoing stays from earlier check-in months, including live Holds/Blocks; historical month selections retain strict check-in bounds. The opt-in uses the shared Cancun arrival/departure boundaries and excludes Cancelled/Expired rows from the extra ongoing branch. Clearing it restores the existing backend default booking window. Focus links still include and open the requested booking outside that window. Existing status-priority/date sorting, two-line cells, booking edit/create drawers, payment actions, and source/city row actions remain. Filters reset pagination; dataset changes clamp it. The full view retains its existing controls and table presentation. Narrow toolbars retain horizontal scrolling, with a minimum usable Guest field width.

Validation: all three new Bookings layout tests passed, including combined filters, pagination, exact leap-month request bounds, a focus link to page three, drawer actions, and full-view compatibility. The full frontend suite passed 116 of 117 tests; the unchanged Service Jobs scheduling test hit its existing five-second timeout. All five Service Jobs tests passed when rerun alone. The frontend production build passed with existing lint warnings. Local visual checks covered 59 selected-month bookings, the header/action layout, hidden header filters, pagination, narrow-toolbar horizontal scrolling, Guest empty results, and Clear Filters.

### Booking row order

Rows load in Ongoing, Upcoming, Past, Cancelled, Expired order; unknown statuses follow. Ongoing and Upcoming groups sort earliest check-in first. Holds/Blocks (including Owners2 Active rows) join those groups by their stored stay dates using the Cancun 15:00 arrival and 11:00 departure cutoffs, without changing stored statuses. Finished Holds/Blocks join Past; explicit Cancelled/Expired statuses retain their own groups regardless of type. Past/Cancelled/Expired retain newest-checkout-first ordering, with missing dates last. Sorting happens before filtering and 25-row pagination.

Sorting validation: all 121 frontend tests and 75 backend/controller tests passed. Focused sorting/layout checks passed after lint cleanup. New coverage includes the October ongoing → November Block → November ongoing example, future Holds, terminal status precedence, Cancun arrival/departure cutoffs, date aliases, missing dates, and opt-in API query/unit/focus constraints. Targeted ESLint reports no errors and only existing page warnings. Local visual verification confirmed an October 25 ongoing stay leads the current November table.

### Hold and Block display statuses

The Bookings table derives the display label from `guestType`/`guest_type` while retaining the raw API status for edit/save and lifecycle operations. Active Holds render Hold in Calendar amber (`holdAmber`, `#FBBF24`); active Blocks render Block in Calendar grey (`blockGrey`, `#9AA3A7`). These match the existing Bookings Timeline bar colors. Existing Owners2 block reasons such as Maintenance also use Block. Cancelled and Expired take precedence; blocks past their checkout boundary render Past using the existing Cancun cutoff. Hold expiry continues to use the saved Expired status from the existing lifecycle. Both toolbar and full-view status filters use the same display labels as cells. No stored statuses or expiry jobs are changed.

Display-status validation: all nine focused Bookings layout/status/order tests passed, including the amber/grey cells, matching Hold filtering, and Expired/Cancelled/Past precedence. Local inspection confirmed the saved test Hold and Block show their type labels. The full frontend run passed 121 of 123 tests, with failures in unchanged Service Jobs allocation and Service Providers creation tests. A focused rerun of those suites plus the Bookings suites passed all 22 tests. Targeted ESLint passed with existing page warnings only; whitespace checks passed. Calendar-matching color values were verified against `BookingsTimeline.css`.

The Status toolbar uses combined “Block / Hold” and “Past / Expired” options. Past / Expired matches either displayed Past or Expired. It matches either displayed Block or displayed Hold, then combines with Unit and Guest filters using AND. Past and Expired soft rows use Past / Expired; Cancelled retains its own filter. The combined label stays on one line and uses Calendar grey for Block and Calendar amber for Hold, including when selected. Changing this option resets pagination.

Final branch verification (2026-11-26): all 124 frontend tests passed across 28 suites; all 77 backend service and focused booking controller tests passed (299 assertions). Whitespace checks passed. The basic toolbar contains only + New Booking; combined status options preserve their individual text colors and match either status while combining with other filters.

## Service-alert persistence — local implementation


The existing Pagos de Servicios X now waits for authenticated database persistence.
Failed saves leave the alert visible and show an inline error with Reintentar.
Supported legacy browser dismissals expose an optional import button with explicit
account-ownership confirmation; no automatic import runs. Read state alone never
hides an alert. Existing card/tab layouts remain. This is a focused behavior change,
not a new form or notification-dropdown standard. Production release is pending.

## Booking-conflict persistence — local implementation

Conflictos de Reservas retains its layout and existing X eligibility (private date
mismatches with no iCal dates). The X now saves authenticated per-user state and
leaves the row visible on failure using the existing inline error/retry treatment.
The existing optional browser-import action now includes matching current conflict
snapshots; confirmation warns that their dates may have changed. Legacy IDs no
longer hide conflicts silently. Unpaid reservations are unchanged. No dropdown or
new general UI pattern is introduced. This extension is not deployed.

## Service-payment shortcut — local implementation

`feature/paymentShortcut` adds a compact teal payment icon with a tooltip and accessible
label to desktop dashboard service-alert rows. It opens a focused MUI dialog titled
Register {service} Payment. Unit, Pago de Servicios (category ID 1), and description
are fixed; date defaults to today in Cancun and remains editable, alongside amount,
comments, and an optional PDF/JPG/PNG attachment. Water uses the existing Aguakan
transaction description. Known alert amounts prefill the editable amount.
Save uses the existing transaction/document APIs, closes on success, and reloads
server alerts without dismissing them. The displayed alert period explains that
reconciliation uses the chosen payment date. Failed creation retains the form;
failed upload offers a retry against the saved transaction or Close with refresh.
Existing mismatch Open links and dismissal controls remain. This is a focused
workflow, not a new general form standard. No mobile rollout or production release.

Validation: all 9 shortcut tests passed with synthetic mocked requests, including
save/refresh, fixed fields, amount validation, failure retention, and upload retry
without duplicate creation. The 6-suite focused alerts/Unit Transactions run passed
23 tests before the final two amount cases were added. Local browser inspection
verified HOA IT_001 defaults, layout, and Cancel. Production build passed with
existing warnings; targeted ESLint had no errors and 6 existing hook warnings.
The full frontend run passed 137/143 tests; rerunning its affected suites plus the
shortcut passed 28/30, with 2 failures remaining in unchanged Service Jobs tests.
No real S3 upload, production write, or live payment was performed.

## Release #127 status — 2026-12-03 (America/Cancun)

The tulumHK changes described in the implementation notes below are now deployed at `5b84dca` on server and mobile. Desktop and mobile smoke tests passed per the owner. References below to local-only or undeployed status describe the implementation phase and are superseded by [the verified release record](../operations/mobile-service-job-agenda.md). Mi agenda, check-in-only activity, provider indicators, HR navigation, completion display, allocation billing and provider-city selection are available. Handyman access and shared Employee/Provider editing remain future work.

## Mobile check-in-only activity — local implementation

`feature/tulumHK` removes the check-in-only filter from Mobile V2 Limpiezas for both Tulum and Playa del Carmen. Arrival-only cards use the existing arrival and unit-access presentation, without a cleaning-status chip or assignment footer. They contribute to arrival counts, not cleaning totals. Existing cleaning cards remain first, and server-enforced city permissions are unchanged. This is a focused visibility correction, not a new layout standard. Not deployed.

## Service Provider employee indicator — local implementation

Linked providers show a compact badge icon beside the provider name, using the HausIn primary teal token and an “Employee — view HR record” tooltip. The accessible link opens `/employees?focusId=<employee ID>`, loads that exact record, and highlights its existing table row. Clear Filters restores the normal employee list. Unlinked providers have no icon, and provider-name editing retains its behavior. No broader table migration or form redesign is included. Not deployed.

Validation: 13 focused provider/employee frontend tests passed. Backend summary checks verify the nullable employee ID without exposing nested employee details.

## Management navigation order — local implementation

Both the sidebar submenu and top section menu use the shared Management order: Clients, Units, Condos, HR, Service Providers. Tasks is removed from these menus only; its route, data, and workflows remain. Existing role restrictions are preserved, including Admin-only Service Providers. This updates navigation only, not the global shell layout. Not deployed.

## Mi agenda and Service Jobs — local implementation

Approved in the feature chat: rename mobile Limpiezas to Mi agenda (retain its URL), keep the daily date strip and cleaning activity, and add a separate Servicios section with one card per job. Summary has Salidas, Entradas, Limpiezas completed/total, and Servicios completed/total; Service Jobs never inflate cleaning totals. The bottom navigation uses the agenda icon and label.

Service cards use the existing category icon, unit/city, description and instructions, teal left border, key button, and status badge. The key reuses the unit-access drawer; the badge opens Actualizar servicio using the existing mobile drawer/footer. Worker notes are separate from Admin instructions. Selecting Marcar como completado then Guardar saves completion; Cancel discards changes. Completed jobs show actor and Cancun date/time, and are read-only for workers. Admins can reopen through the drawer and save. Job load failures leave cleaning activity usable and show a retry-via-refresh message.

No new general form standard is introduced. No production deployment or mobile publishing has occurred.

Validation: 19 focused mobile frontend tests passed; 25 focused backend tests and the isolated MySQL migration test passed. Production build compiled with warnings. The final unchanged desktop Service Jobs suite had 4 passing tests and one scheduling-test timeout. Physical iPhone service-card/drawer visual verification remains pending.

Service Job completion control now matches the existing Limpiezas control: white background, muted teal outline and text, 8px corners, bold 13px label and check icon; selected state uses green with white text. Wording remains “Marcar como completado” for a service. Save behavior is unchanged.

The Service Job drawer uses a fixed “Notas del servicio” label above the multiline box, associated through label/field IDs. It does not float into the outline on focus. This focused correction applies to this field only; other forms are unchanged.

Service Jobs Notes cells use the shared two-line cell: assignment instructions above provider notes. Provider notes show “-” until the underlying job is Done (including Allocated display rows), then the saved text or italic “sin notas”. Provider cells show provider name above completion date/time and actor, formatted in America/Cancun as “03-12-2026, 14:20 (Jovita)”, or “(Admin)” for Admin completion. Missing historical timestamps show “-”; they are not fabricated. Unassigned jobs retain “Unassigned”. Job editing behavior is unchanged.

## Service Job allocation billing — local implementation

Service Job Bill To and allocation Charge to offer Client, Owners2, Guest and Housekeepers. New allocation lines default to the job's Bill To; an existing line opens with its saved target. Charge to remains editable. Non-Shuttle allocations display the HK ledger’s city cost centre for all four targets. Owners2 charges also post to the corresponding O2 ledger. Either transaction table opens the same allocation editor.

Validation: 14 frontend tests passed across the billing form and desktop Service Jobs suite (all 5 desktop cases passed), plus 33 backend tests. A rolled-back local synthetic API check verified all targets/cities, zero amounts, edited allocation centres, preserved job defaults, and Client-only owner-report inclusion. Existing allocations are not rewritten. Not deployed.

Service Job Bill To and Charge to options are ordered alphabetically: Client, Guest, Housekeepers, Owners2. Selected defaults and allocation behavior are unchanged.

New Service Job categories now include Otros (transaction category 15). Category choices display A-Z: Limpieza Extra, Mantenimiento, Otros, Servicios Externos. The local API verified category 15 and synthetic creation/editing with it; all synthetic rows were rolled back. The focused frontend category-order/create test passed. No schema change or production action.

Category-order adjustment: Otros (ID 15) is pinned last in the Service Job form; the remaining categories stay alphabetical: Limpieza Extra, Mantenimiento, Servicios Externos, Otros.

Service Jobs provider notes and completion-time secondary lines now opt into the existing HausIn two-line-cell class, matching Description metadata at 12px (instead of the shared component's legacy 11px). Other consumers are unchanged.

## Service Job provider selection by unit city — local implementation

Assigned Provider stays disabled until a unit is selected. For Playa del Carmen, choices are active Playa/Both providers; for Tulum, active Tulum/Both providers. Unit changes retain a compatible provider and clear an incompatible selection; clearing the unit also clears/disables provider selection. Provider remains optional. Existing inactive or outside-city assignments can be displayed as unavailable during editing, preserving unrelated edits; they cannot be selected for a new assignment. The server independently enforces coverage for new/changed assignments. Unit options now carry city, and job provider summaries carry area. No schema/data migration.

## O2 Software description choices

New and edit O2 transaction forms include ChatGPT under Software. Description choices display A–Z with Otro last; custom descriptions and saved values retain their existing behavior. ChatGPT is a form choice only and does not add a required monthly expense alert. This focused option update was deployed in release #129 at `4b48ab8` on 2026-12-03 (America/Cancun). Owner-confirmed smoke tests passed. General form-layout standards remain separate work.

## hkReport integration with current main

The local integration retains Service Jobs' newer table, provider-city rules, completion attribution, all four billing targets and Otros (last in category choices), alongside Blancos Extra and the category-8 Cleaning Type field. In-page Services review uses the shared billing labels when defaulting allocations, including Guest and Housekeepers; existing allocation overrides are preserved. No schema changes or data writes are added by this compatibility adjustment.

Integration validation: backend 187 tests with 8 guarded skips; container lint and production build passed (build retains lint warnings). Full frontend run passed 209/210, with one allocation test clicking Save before async validation finished. That test now waits for Save to enable; all 9 Service Jobs tests pass on the focused rerun. The full suite was not repeated after this test-only adjustment. Local frontend/backend/proxy respond; the local database already has Service Job completion columns. No migrations were executed.

## Actividad hoy: checkout cleaning badge — deployed #133

Checkout rows retain their existing compact cards, with a small outlined Spanish status badge under the unit name. The badge is the sole checkout editor trigger; check-in editing is unchanged. Actualizar limpieza uses the existing MUI dialog, with cleaning status, checkout notes, editable cleaning instructions, and separate read-only housekeeper notes (Sin notas when empty). Status options are Pendiente, Completada, Cancelada; Save is explicit and disabled until changed. Cancellation requires a second confirmation explaining linked transaction removal and financial exclusion. Missing cleaning links show disabled Sin limpieza. Errors retain drafts, partial booking saves are not repeated, and completion side-effect warnings remain visible before closing/refetching. This is a focused card/form change, not a general form standard. Deployed in release #133 at `7176558` on 2026-12-03 (America/Cancun).

Validation: 18 focused frontend tests passed (ActivityCard, cleaning model, Mobile Agenda), plus 14 housekeeping completion/cancellation/booking-sync tests (48 assertions). Targeted ESLint and whitespace checks passed; the production build passed with existing warnings. Local browser inspection verified the badge, form fields, status selection and Cancel without saving any record. Initial badge validation preceded the completion-audit backend and schema changes described below.


Checkout completion defaults (release #133): normal checkout/owner cleanings assume Rosario for Playa del Carmen except unit 51, Admin for Playa unit 51 (Mayakoba_102C, no Employee record), and Jovita for Tulum. Other cleaning types retain their employee-selection behavior; Service Jobs are unchanged. The authenticated user who marks completion is stored separately from the assumed performer. Defaults run only for new explicit completions, including checklist, reconciliation and manager bulk actions; booking synchronization does not create completion attribution. Repeated completion preserves recorded attribution; completing reopened work records the new actor and current default performer. No historical backfill.

Migration Version20261203000100 adds nullable done_by_user_id (User foreign key, delete restricted) and completion_recorded_at (UTC). The separate timestamp preserves legacy done_at storage conventions. The activity API returns the actual actor only when recorded, and supplies the performer separately. The completed-cleaning form shows Limpieza realizada por and Registrada como completada, with the Service Jobs Cancun date/time and Admin display rules. Historical employee attribution is displayed as performer only, not inferred as the user who clicked Complete. Unknowns remain dashes. The additive migration passed on isolated MySQL with synthetic data and was applied in production in release #133; the owner verified 250 executed migrations, none pending or unavailable.

Final validation: 203 backend tests passed, 9 guarded tests skipped; 30 focused frontend tests passed. The additive migration passed independently on disposable MySQL (including preservation of historical employee/time and foreign-key checks), and was applied locally. Container lint, targeted ESLint, whitespace checks and production build passed; the build retains existing warnings. Production release #133 and owner smoke checks are complete.

Release verification: all 221 frontend tests passed across 42 suites, 203 backend tests passed with 9 guarded skips, and the production build compiled with warnings. Mobile publishing was not required or performed.


## Admin dashboard notification bell — deployed #137

Release #137 implements the approved compact notification dropdown only on
Admin `/dashboard`. `AppShell.enableNotifications` is opt-in, so nested/outer
legacy shells do not mount a second live notification consumer. Other pages and
roles retain their existing header behavior. Existing dashboard alert cards are
unchanged. The separate full history table remains deferred.

The white rounded panel uses HausIn tokens and MUI controls, with Active/Archived
tabs, type-specific outline icons (review star, service wrench, cleaning sparkles,
reservation calendar, default bell), and separate high/critical color and text.
It shrinks for short lists and scrolls after approximately six compact rows;
height also respects the viewport. Items retain titles, context, portal-receipt
dates in America/Cancun, HTTPS links and Archive/Restore actions. Links open a
separate tab without asserting business completion. No manual Mark as read button.

Only rows at least 80% visible in the open scroll panel are marked read, including
rows revealed by scrolling; hidden browser tabs never mark rows. Archived items
can also be read when actually displayed, but never contribute to the badge.
Loading a list or opening the bell does not mark the entire fetched page read.
The client fetches 25-row pages, appends on scrolling near the bottom, and provides
Load more as a keyboard fallback. Failed saves retain state and expose retry.
Archive/restore refetches from page 1 to avoid skipping rows after list removal.

Unread-active badge refreshes on mount, browser focus/visibility, mutations and
every 10 seconds while the page is visible (including when the bell is open). Reopening, changing views, Refresh or
returning focus reloads the list; it is not a push stream. An open list stays
stable between those refreshes. State lives on the server; no browser dismissal
migration or client-side notification storage is added. Remount by session token
prevents retaining another account’s in-memory notification state.

The dialog explicitly restores MUI focus management despite the app’s global
modal defaults: focus is contained while open, Escape closes, and focus returns
to the bell. Tabs support arrow keys/Home/End. These are focused dropdown decisions,
not a redesign of other modal or form standards. No new dependencies.


Stage 2 validation (2026-12-04): all 14 focused notification/header tests passed.
The full frontend run passed 234/235 tests across 43/44 suites; one unchanged
Service Jobs scheduling test exceeded its 5-second timeout. All nine Service Jobs
tests passed on an isolated rerun with unchanged timeouts. The final optimized
production build passed with existing lint/Browserslist/bundle-size warnings.
Targeted implementation ESLint and whitespace checks passed. Browser checks
verified the six-row scroll/read boundary, retained archive links, restore,
keyboard focus return, and exactly one live bell despite the existing nested
shells. No commit, push, PR or deployment was performed.


## New-notification banner — deployed #137

New Admin dashboard arrivals show the approved top-right white banner beneath
the header, with a teal accent strip, type icon, short title, dot-separated
context, close button and countdown line. Review-received text uses “New review”,
guest · unit · booking dates, then “wrote a review”. Display duration is 3 seconds;
hover pauses and resumes the remaining time. Keyboard focus and inactive windows
also pause the timer. Reduced-motion preference disables the animated line.

The initial successful API snapshot is silent. Subsequent 10-second polling or
focus refreshes detect new unread active events, queue simultaneous arrivals in
ID order, and show them once for that mounted dashboard session. Existing backlog,
retries, read/unread changes and restored archive items are not replayed as new
banners. The recipient-scoped `latest_id` cursor includes archived/read records;
page-based collection handles bursts beyond 25 rows and inserts during collection.
Reloading/re-entering the dashboard takes a new silent baseline. No push transport
or new dependency is introduced.

Banner rendering, timeout and X dismissal change only the local banner queue.
They never call the state API, mark read, archive, open Airbnb or resolve business
actions. A notification remains unread until actually displayed in the open bell
under the existing visible-row rule. Banner behavior does not move the open list.

Synthetic timer tests verify exact 3-second expiry, hover/resume, dismiss, focus and
inactive-window pause; arrival tests verify silent baseline, duplicates, restore
suppression, recovery and multi-page/concurrent bursts. Local browser checks
confirmed the banner layout and unchanged unread badge; database verification
confirmed unread/active state after expiry and dismissal. The two synthetic banner
fixtures were then archived without deleting history; no real flow was triggered.


Banner validation (2026-12-04): all 244 frontend tests passed across 46 suites.
Backend checks passed with 227 passing tests, 11 guarded skips and 1,702 assertions.
Final production build passed with existing lint/Browserslist/bundle-size warnings;
targeted new-source/test ESLint, PHP syntax and whitespace checks passed. Local
browser checks covered top-right placement, dismiss and unchanged unread badge;
SQL verified unread/active state before test-fixture archival. No migration,
production operation, commit, push or PR was performed for the banner change.


## Desktop header utilities — deployed #137

Removed the unused read-only Search placeholder from the shared `TopBar`.
Header right padding is now at least 52px, visually matching the logo-to-Dashboard
gap and moving the bell/profile group inward
without changing the existing left gutter or page content placement. This applies
to current shared-header consumers. Live notification scope remains Admin dashboard
only; enabling it throughout the desktop application is deferred.


Notification priority terminology is normal (default), high and critical. Intake
currently assigns normal in Symfony. Per-type/dynamic rules and Settings UI are
future work; Power Automate supplies factual fields only. High uses the existing
semantic accent token; critical uses danger. Priority is independent of inbox
read/archive state and future delivery-channel decisions.


Release #137 deployed the bell, banners and shared header adjustment at `ff826fc`
on 2026-12-04 (America/Cancun). Admin recipient 1 was verified and configured;
production intake created review notification 1 with intact context/link and
recipient state. The owner confirmed application and notification UI checks
passed. No mobile publishing was required. Final release review passed all 247
frontend tests across 46 suites; the production build compiled with warnings.
Earlier stage-specific validation above records local development history.


## Published-review notifications — deployed #139

Published reviews reuse the Admin bell and three-second banner. The bell row shows
New Airbnb Review, read-only five-star rating, unit, guest message, stay range and
publication date, plus View review and the existing Archive/Restore action. The
banner uses a compact rating/unit/message body. All 1–5 scores use normal priority;
no resolution/completion controls are added. Existing received-review rows remain
unchanged. Read-on-visible and archive semantics are preserved.

Calendar dates render as submitted without timezone conversion: same-month stays
use “11–15 Nov 2026”; cross-month/year stays include enough date context. Publication
date is distinct from portal receipt, which still controls automatic archival.
`theme.hausin.colors.ratingGold` (#D89B0B) supplies filled stars; muted supplies
empty stars. This rating color does not encode urgency or change shared status
colors. The field is read-only and exposes a numeric accessible rating label.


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


Published-review nullable stays: either check-in or checkout may be null. A missing
endpoint suppresses the entire Stay line, while rating, unit, guest message,
publication date and action link remain. The available endpoint (if any) remains
in server metadata; the client never invents a date or year.


Release #139 deployed published-review presentation at `7bf9d96` on 2026-12-04
(America/Cancun). Owner confirmed server smoke checks, published-review intake/UI
checks and identical-payload duplicate retry with the same ID. No mobile publishing.
Final release review: 257 frontend tests passed with one Service Jobs failure;
the isolated Service Jobs rerun had 7 passing and 2 failing tests. The scheduling
failure also reproduced on main; unchanged allocation coverage failed in the
feature rerun. These limitations remain recorded. Production build compiled with
warnings. Earlier validation above describes local development stages.


## Received-review bell refinement — deployed #141

Received-review bell rows use “{guest} wrote a review” with a short Cancun
receipt date (no year) on the title row. The second row shows unit · stay,
a right-aligned Review external link and icon-only Archive/Restore controls
with accessible labels. Long names wrap; compact actions may wrap on narrow
screens. The retention explanation is removed from the panel footer; refresh
and existing 30-day archival behavior remain. Published reviews and arrival
banners retain their existing presentation.

Received-review Review links now copy the same first-name-personalized draft as
Reseñas Airbnb before opening the existing external link. The unchanged text
builder is shared between both consumers. Clipboard feedback is accessible;
clipboard denial does not block navigation or record completion/read/archive.
Published-review View review links do not copy a draft. Focused bell, existing
review-card and banner coverage: 26 tests passed; changed helper/bell ESLint and
whitespace checks passed.

The bell header is now a compact Notifications title/close row. Active/Archived
tabs are removed; the bell lists active notifications only. Archive remains
available per row, while existing backend archived history and restore APIs
are retained. The list is an accessible region rather than a tab panel.

The compact Notifications header uses the approved primaryTeal background with
white title/close icon and a subtle white hover treatment on the close control.

Published-review bell rows now share the 72px minimum row height, with compact
line spacing: title, inline stars/unit, then first name · complete stay range.
Portal receipt date (no year) is top right; View and icon-only Archive are beneath.
Missing stays remain omitted. Long content can increase row height for readability.
Banner presentation remains unchanged. Footer is consistently 40px including padding.
Focused bell/details/banner checks: 29 passed.

All arrival banners now use two text rows: a 14px title and a single-line 13px
detail summary. Received reviews use New Review / guest · unit · stay, without
the separate “wrote a review” line. Published reviews keep read-only stars inline
with the summary. Generic types fall back to their message. Reduced padding and
a 32px icon compact the card; long text truncates with full text in title
attributes. Timing, pause/dismiss and unread behavior are unchanged.

Review type titles: received-review banners use “Guest wrote a review”;
published-review bell and banners use “New Review”. Received-review bell titles
retain the personalized “{guest} wrote a review”.

## Shared desktop notification host — deployed #141

The protected desktop Layout owns one persistent NotificationHost/Bell above
route content. TopBar registers a DOM slot; only the bell button is portaled
into the current header. Nested or remounted AppShells never own a poller or
banner. Pages without TopBar use a fixed top-right bell. The host preserves
the 10-second polling schedule, arrival cursor/queue and banner countdown
through page navigation. Changing headers closes the anchored panel.
JWT Admin claims enable the host; Manager/Cleaner/integration sessions do not
poll, even if cached localStorage roles are stale. A changed session token
resets the host; leaving protected desktop routes unmounts it. Existing server
authorization remains authoritative. Public/login/mobile routes stay outside.

Shared-host validation: 32 focused tests passed across host/bell/banner/arrival
and real-router login integration, followed by 7/7 host checks after adding two
additional cleanup/stale-role cases (34 distinct focused tests overall). Changed
host/bell/header/layout source ESLint and whitespace checks passed. Optimized
production build completed with existing warnings; local frontend returned 200.
No production access, external flow, schema change, commit or push performed.

Outside-click refinement: new-arrival banners previously occupied a higher
layer than the open bell's backdrop, so their rectangle could intercept an
outside click. Banners are now invisible/non-interactive and their countdown
is paused while the panel is open. The mounted banner and remaining time are
preserved, then resume on close. Suspension clears stale hover/focus state.
Regression coverage checks first-click dismissal with a pending arrival and
remaining-time resume; no polling/read/archive behavior changes.


Release #141 deployed these refinements at `7b7b813`; production verification and
owner smoke-test confirmation were received on 2026-12-05 (America/Cancun).
The exact deployment time was not supplied. Requested smoke checks covered
persistent desktop navigation, single bell, banner suspension/resume, review-draft
copy/external navigation, archive and unread counts. Server checkout was clean,
Nginx active, and migrations remained at 252 executed/available with none pending
or unavailable. No mobile publishing. Final release checks: 231 backend tests
passed with 11 guarded skips; all 265 frontend tests passed across 47 suites.
Whitespace checks passed; production build compiled with warnings. Earlier
stage-specific validation above records local development history.

## Money-sent notifications — deployed #145

Airbnb — Money Sent uses a neutral teal banknotes icon, internal unit and amount
on one line, guest and optional booking dates below, with View details and the
standard icon-only Archive. The two-row banner summary includes unit, guest,
amount and optional stay; overflow retains the full title tooltip. Amounts reuse
formatMoney with explicit MXN (4.815,50 MXN). Listing name is retained in metadata
but not displayed. Shared Admin host, priority, timing and read/archive behavior
are unchanged. No financial/reservation or Telegram operations are introduced.

Money-sent validation: 48 focused notification/shared-host tests passed; optimized
frontend build completed with existing warnings. Changed-source ESLint and
whitespace checks passed. No existing review presentation was changed.

## Desktop homepage redesign — deployed #143

`feature/homepagenew` follows the owner-supplied homepage brief and reference:
Quick Actions, one-month KPIs, then equal-width Alertas and
Actividad. See [the implementation notes](homepage-redesign.md) for sources,
placeholders, reuse boundaries and validation. This is a homepage-specific layout;
it does not establish a general form standard. Existing header, rail, notification
host, separate mobile app and backend calculations remain unchanged. Not deployed.

Homepage review refinement: removed the welcome/greeting/date section at the owner’s request to recover vertical space for Alertas and Actividad. The shared application header remains unchanged.

Homepage compact refinement: Quick Actions (250px stacked-action column) and Month Summary share one desktop row, with shorter KPI tiles. They stack below the large breakpoint. This is homepage-only presentation and preserves all operational card behavior.


Homepage Notificaciones refinement (local, pending review): the Admin homepage
adds a third operational card on extra-large screens, reusing the bell's exact
notification list and sole persistent polling controller through a portal target.
Read/archive state, Review/View actions, retry and paging are shared. Visible-row
reading respects the card's scrolling, viewport and hidden document; below-fold
fetching does not blanket-read. Non-Admin access remains disabled. At narrower
desktop widths notifications occupy a second row to preserve activity readability.

Homepage operational card headers now share `DashboardCardHeader`: 54px teal title bars with white 20px titles. Actividad date navigation remains below its title bar. Other consumers of Alertas and Actividad retain their existing headers.


Release #143 deployed the homepage redesign and HK attachment-retry fix at
`ac2f3c1` on 2026-12-05 (America/Cancun). The owner verified a clean production
checkout, active Nginx, 252 executed/available migrations with none pending or
unavailable, and passing smoke tests. Requested checks covered layout, month/city
selection, Quick Actions, Activity controls and shared notification card/bell.
No live attachment-failure/retry test was separately reported. No mobile publishing.
Final frontend verification: 289 passed with one Unit Transactions pagination
5-second timeout; that unchanged test passed alone with its original timeout.
The six real-form HK retry cases and all nine Service Jobs tests passed in the
full run. Production build compiled with warnings; whitespace checks passed.
Earlier stage-specific validation above records local development history.

## Money Sent integration with homepage release #143

The released Money Sent adapter lives in NotificationList, so the homepage
card and bell use identical unit/guest/MXN/stay presentation and View details
links. NotificationBell, NotificationHost, useNotifications and the HK quick-action
attachment retry implementation are retained from current main. A synthetic
integration test checks rendering in both surfaces and shared archive state.
No additional poller/controller or financial writes are introduced.

Integrated-main verification: 295/295 frontend tests passed in all 53 suites,
including shared Money Sent display/archive state, single-poller navigation and
all HK attachment-retry regression cases. Backend suite: 234 passed, 11 skipped,
1,944 assertions. Shared-list/helper/banner ESLint and whitespace checks passed.
Optimized production build completed with existing warnings. Integration is
prepared as an uncommitted merge of origin/main 3a22557 for review; no push,
production operation or external flow invocation performed.


Release #145 deployed Money Sent at `eae8401` on 2026-12-05 (America/Cancun).
Owner confirmed production intake, identical-payload duplicate retry with the same
ID, and correct display in both the bell and homepage card. Application smoke
checks passed; no mobile publishing. Final release review passed all 295 frontend
tests across 53 suites; the production build compiled with warnings.

## Notification refinements — deployed #147

Money Sent rows in the Notificaciones card and bell now show the MXN amount sent
to the guest’s first name, followed by the unit and optional stay dates. The
Airbnb link is labeled View.

Money Sent row headings show a dollar prefix with the existing number formatting
(`$28.223,20`). The shared notification list separates external links from Archive
with a vertical divider wherever both controls appear.

The Notifications card defaults to All and offers High (count). The count includes
all active High notifications across pages, including read messages. Archiving
removes a message from the count. Clicking a row or selecting it with the arrow
keys marks it read without removing it from High. The bell opens with unread items and
keeps displayed rows in the open list as it marks them read. Both surfaces share
the same read state and badge count.

The Money Sent banner uses the same amount-and-first-name heading and unit/stay
line as the notification row. Notification rows omit the year from stay dates.


Release #147 deployed these refinements at `eb0f49d` on 2026-12-05
(America/Cancun), rollback point `eae8401`. Owner verified clean production
checkout, active Nginx, unchanged 252 executed/available migrations with none
pending or unavailable, and passing smoke tests. No mobile publishing.
Requested manual checks included All/Unread selection, unread bell behavior,
Money Sent headings/stays, links/archive and Service Jobs creation/editing.

Final release checks: backend 234 passed, 11 skipped. Full frontend 292 passed,
2 Service Jobs failures: scheduling could not find HKSJ00004; cleaning-type case
exceeded five seconds. Isolated Service Jobs rerun passed 8/9, retaining a
five-second scheduling timeout. The Service Jobs source/tests and shared HK form
are unchanged; notification/homepage tests passed. Whitespace checks passed and
production build compiled with warnings. The automated-test limitation remains
recorded despite successful owner smoke checks.

Reservation change requests use the high priority indicator and show only the
applicable date and guest-count comparisons in the shared notification list.
The banner names the applicable changes. Date comparisons omit the year. Review opens Airbnb for manual
handling, and Archive remains a separate action.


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

### Mobile Admin homepage (feature/appHome, local)

The Admin home uses a five-day Agenda, city filter, independently expandable activity groups, two creation shortcuts, and payment/unread counts. Inicio service jobs show unit and category, then description, optional notes, then provider and status with completion time when recorded. Admin and Cleaner service cards show nonblank Service Job Notes under the description as “Notas:” and nonblank worker notes as “Obs:” only when Done. Inicio shows the first and last words of guest names in Cambios, Solo entradas and Solo salidas. Arrival and departure totals include turnovers. Detail groups show each turnover once, and Servicios includes independent jobs and manual cleanings following desktop Agenda conventions. The mobile shell owns scrolling and bottom navigation. In local development, Recargar at the bottom left reloads the current browser page. Header refresh buttons still refresh only data. On feature/mobilealerts, Pagos opens a read-only Admin page at /payments (/m/v2/payments locally). It lists the same undismissed service payments as the counter, overdue first and then due within seven days. The Pagos header filters the list and count by All (default), Internet, CFE, Agua or HOA. Pagos shares desktop service icons and deadline pills. Internet payment references use 2+5+3+3+4 grouping for 17 digits and copy without spaces. Notificaciones opens the active Admin inbox at /notifications (/m/v2/notifications on localhost). Visible desktop and mobile inboxes synchronize reads and archives for the same account on the 10-second poll. Inicio polls its unread badge independently of the agenda. All (default) and High filter active notifications across pages. The High filter counts all active high-priority items, including read ones. All has no counter. The header counts unread items across both priorities. Opening the list leaves read status unchanged. Tapping a card, Copy, Review or View marks that notification read. Archive runs separately. Mobile uses desktop notification links and labels except for Stripe payments, which have no mobile link. The card action and Archive share a right-aligned row centered beside the details. Archive refreshes the active inbox and counts. Published Airbnb reviews show the rating and unit. Only four- and five-star reviews also show the guest’s first name and stay dates. New Booking copies the front desk message. Review on a guest review copies the draft before opening Airbnb.

The Admin homepage includes an inline Unidades lookup between creation actions and counts. The selector loads names and cities. Selecting a unit requests its scoped access details. Admins retain the standalone Unidades route. In Mi agenda, cleaners tap the unit name in Cambios and Otras salidas to open unit details. These cards omit reservation source icons and the Salida label. In Cambios and Otras salidas, the cleaning status sits to the right of the unit name without a Limpieza label. Servicios opens unit details from the unit name and shows the category beside it, with the status aligned right. Cleaner cards omit guest names and Notas CheckOut. Notas Limpieza shows assignment instructions only. Completed cleaning and service cards show worker notes in the same shaded Obs: row when present.

Workers can tap the completed status to revise their own notes while they retain access. Leaving a changed form prompts before discarding edits. Reported cleanings and allocated services display a blue, non-interactive Cerrado pill. The underlying completion and Admin statuses stay unchanged.

### Mobile Admin Mi agenda (feature/appHome, local)

Mi agenda shares Inicio’s date controls, geographic selector and operational editors. Its three sections open expanded. Limpiezas counts distinct scheduled cleaning records across turnovers and other cleanings. Servicios counts scheduled jobs using their operational status, including completed jobs with allocations. The activity endpoint excludes cancelled jobs. A key beside each unit opens its scoped access information. Cleaners share the agenda layout. City-scoped cleaning records and personally assigned service jobs use the existing worker dialogs.

### Mobile Admin Calendario (feature/appHome, local)

Calendario shares the teal header, current date, date picker, return-to-today icon and refresh control with Inicio and Agenda. The unit selector sits beneath the header. The month grid and booking details scroll together below it.

### HausIn Transactions (local)

AWS expenses saved from a notification with a known billing period show a paperclip in Files. It opens the original month in the AWS console in a new tab. Uploaded files retain the document preview drawer.

The desktop `/o2-transactions` page uses the HausIn table variant and the shared 25-row pagination footer. The title row places New Transaction on the right. Category and Description support typed searches and dropdown suggestions across all visible months, including future-dated transactions.

### Housekeepers Transactions (local)

In New Transaction, selecting the internal Housekeepers unit defaults City to General. General, Playa and Tulum map to HK_General, HK_Playa and HK_Tulum respectively. Allocation Target stays locked to Housekeepers and Cost Centre is read-only. Playa saves as Playa del Carmen.

The desktop `/hk-transactions` page uses the HausIn table and 25-row pagination across all months. The top toolbar offers Unit (including city), Category, Cost Centre and Description suggestions. Cost Centre groups Owners2 and HausIn under HausIn. The orange-outlined Markup button sits immediately left of + New Transaction on the right.

Amounts stacks Charged above Paid. Balance shows charged minus paid, with negative values in red. A missing amount displays as a dash and counts as zero when its counterpart is present. Two missing amounts leave the balance as a dash.

### Cleanings Table (local)

The desktop `/hk-cleanings` table defaults to the current Cancún booking month. The table renders every matching cleaning in a single scrollable list, ordered by latest checkout first by default. The Reservation header arrows select earliest or latest checkout first. Clearing Month shows all dates. Month precedes Unit (including city), Status and Type. The four filters apply together. Units & Fees and + New Cleaning sit on the right of the title row. The rates drawer uses the current Cancún month.

Cleanings Table stacks Charged and Paid under Amounts. Only rows displayed as Reported show a balance (charged minus paid). Negative balances appear in red.

### Bookings Timeline unit calendar (local)

Selecting a unit suggestion or listing cell opens `/bookings-timeline/unit/:unitId`. Hovering or focusing the cell reveals a chevron. Back to timeline restores the search, period, availability filter and scroll position. The searchable unit selector preserves the displayed month. Navigation spans two months before and six months after the current Cancún month.

The desktop calendar uses the existing booking segment positions and shows overlapping segments on separate lines. Selecting a bar opens its read-only details beside the grid. Selecting a day cell clears entry details and shows creation actions for that date. Selecting a bar opens only that entry and clears the day highlight. Reservation headers show the channel logo, guest name, and guest count. Edit opens the existing reservation, Hold or Block form. Occupied nights and occupancy come from Occupancy Watch for the selected unit and month. Reservations counts distinct reservation IDs from the unit’s timeline records in `all_bookings` with at least one occupied night in the selected month, excluding holds, blocks and cancelled stays. Available nights counts dates in the selected month outside all non-cancelled reservation and block intervals. Holds leave nights available, overlapping intervals deduct a night once, and checkout or block end dates are excluded.

The monthly summary shows Reservations, Occupied, Available and Occupancy in four tiles above an occupancy bar. Occupancy uses all nights in the selected month as its denominator, including blocked nights.

Opening a unit in the current month or returning to that month highlights today’s cell. The filled day-number circle marks today even when another day is selected.

The calendar sidebar shows creation buttons in the empty details card. Selecting an available date enables New reservation, New Hold and New Block.

Each reservation shows its channel icon, guest first name, full stay length and payout once. Stays starting in the displayed month use the earliest weekly segment that fits the full label. Carry-over stays and labels too wide for any segment use the widest visible segment.

On both Bookings Timeline and the unit calendar, reservations named Reserva Propietario display “Propietario” and the night count on their calendar bar.

In Reservations Basic, selecting a unit or filtering by guest name shows ongoing stays, all upcoming stays, past stays ending in the selected month, and cancellations with check-in today or later. Clearing both filters restores the month view.

## Service Job shuttle allocations (local)

Service Jobs and the Services review drawer lock Unit, Cost Centre and Category on new Shuttle allocations. Charge to starts with the job’s Bill To and stays editable. The allocation action shows the O2 code or “Shuttle · Break-even”.

HK Transactions and O2 Transactions show a small teal briefcase after each linked transaction code. The Unit Monthly Report’s Gastos section labels linked rows “Service job”. Selecting the transaction or the report edit action opens the Service Jobs allocation editor. Saving or confirming deletion refreshes the originating view.

O2 Transactions shows Cost Centre beneath Category and transaction type beneath the right-aligned Amount. Ingreso amounts use HausIn primary teal.

O2 Transactions identifies standalone HK expenses with a teal link after the code. Selecting it opens the source HK editor. Service Job postings retain the briefcase and allocation editor.

In HK Cleanings Reconcile, Tulum offers Pending, Done, Reported, Needs Review and Cancelled. Pending and Done work auto-reports once Paid and Laundry are entered (Paid alone in Playa). Manual status changes, notes and edits to Reported rows use the row save icon. Filtering or navigating away from drafts offers Proceed or Cancel with the number of changed fields.

HK reconciliation shows a red warning in Result for total cost above Charged and an amber warning on Paid for amounts above the normal rate. Each toolbar filter includes rows that also meet the other warning.

## Financial Results desktop

Phase 1 on the feature branch retains the desktop report route and shared reporting month. The shared header places the highlighted month picker after the title, followed by the company selector and a disabled Download PDF action. Controls wrap when space is limited. HausIn uses a left-aligned summary card targeting one-third of the available width, with net result and margin on the left and supporting amounts on the right, inline financial checks, independently expandable income and expense categories, and a five-category expense distribution. Housekeepers now shares the summary card and shows Charged, Paid, Net Result and margin. Its independently expandable categories support cost centre, billed party and transaction views. The geographic Cleaning Results card retains its separate methodology. Housekeepers and HausIn show Service Job warnings for their own financial workflows. Consolidated opens first. Its single compact white card reuses the individual views’ summary component. Consolidated Result and the reporting month appear on the left, with HausIn and Housekeepers net results on the right. Seven commercial KPIs and four calendar-year charts follow.

Expanded Financial checks use compact overview cards in HausIn and Housekeepers. HausIn lists missing and duplicate software expenses inline. Its cancelled reservations group shows checked and unchecked counts and opens a Review all drawer for booking edits and review marks. The drawer orders pending work first and opens existing editors one at a time. Complete report dates use DD-MM-YYYY.

### Consolidated reporting methodology

- HausIn and Consolidated use the monthly service’s financial totals. It recognizes historical income aliases (Ingreso, Abono, Income, In) and expense aliases (Gasto, Egreso, Expense, Out). Housekeepers expenses include paid amounts and salary/advance payroll. Consolidated sums the two nets. Linked Housekeepers charges and HausIn expense postings can represent the same internal service. Gross amounts are not combined and no elimination is applied.
- Reservations and guests use homepage check-in eligibility and exclude client guest types from arrivals and channel counts. Owner stays count as arrivals. Commercial shares exclude guest type Owner. Private includes confirmed holds. Remaining sources appear under Other / unclassified. Guest counts represent arrivals.
- Gross earnings reuse the homepage sum of monthly property payouts for Owners2 payment-type units. Occupancy divides eligible occupied nights by combined unit capacity. As on the homepage, capacity uses a full calendar month for each eligible unit and eligibility uses its current status. Historical availability and partial-month activations need separate review.
- Monthly overview requests through the selected reporting month supply the calendar-year charts. Current-month figures include scheduled activity. Gross earnings display in whole pesos. Closed months count units started by month-end with no end date or an end date after month-end. The Active Units card and Portfolio Growth chart use the same city counts. Current-month counts use current Active status.
- ADR awaits a revenue-basis decision. Monthly slices carry nights, room fees and payout measures. A payout-derived basis can be investigated using net payout less cleaning fees. Consistent guest-facing pre-deduction accommodation revenue across channels has not been verified. The breakdown uses configured unit types. The Airbnb Rating card shows the average and review count by checkout month. Reviews without checkout dates use the publication month.

## Service Jobs — Shuttle shortcut (feature branch)

New Shuttle jobs prefill editable Notes with passenger, phone, flight and time markers plus an internal Status line. Pickup location places 🔄 Llegada or 🔄 Salida above Status on new templates. Shuttle rows show the passenger and party size beside Llegada or Recogida. The second line shows flight arrival time or departure pickup time and the internal Status. Missing times display a dash. Agenda shuttle cards show the airport and unit in travel order, guest and phone on the next line, then arrival or pickup time and internal Status. Existing templates with Status above the price remain readable. Description follows the route unless manually customized. The shared copy icon beside the unit in Service Jobs and beside the route in Agenda formats the bold route, scheduled date, marked values, unit and available condo map link for WhatsApp. Departures copy ⏰ Recogida: ? when pickup is missing and show the flight number and 🕐 flight time together at the end. Marked fields can appear in any order, separated by semicolons or line breaks. Copy excludes Status and price and does not send a message. Existing jobs are not backfilled.

The Service Jobs page and dashboard quick action share the Add Service Job form. Scheduled Date and Unit share the first row. Category and Assigned Provider share the next row above Bill To. Fields stack on narrow screens. Both Shuttle directions include an internal 💰 amount line before the direction in Notes. Copy excludes this amount. New Shuttle jobs default to Guest, with Pickup location beside Bill To. Switching away from Shuttle restores Client if Guest is still selected. Editing existing jobs preserves the saved billing choice.

## Front desk notifications (feature/shortcuts)

New Booking uses three lines. The calendar title comes first, then unit name, first and last guest names and pax, then stay dates. Copy and Archive align with the New Review actions alongside the two detail lines. Long guest names truncate with the full name on hover. WhatsApp retains the full guest name and the booking’s unit name. Copy on the homepage card and bell places a Spanish front desk message on the clipboard with DD/MM dates and a closing ¡Gracias! Missing names or guest counts appear as [nombre] or X for manual completion. Copy does not archive or send the message.

## Mobile build label (feature/appRefresh, pending review)

Production builds show the non-interactive version (for example `v2026.001`) directly below HausIn at the left of the fixed teal footer. Admins see it on Inicio and Cleaners on Mi agenda. The label uses pale mint (#D2E8E5) at 11px with a 14px line height. The running bundle supplies the label and the full Git SHA in its `data-commit` attribute. There is no update action or prompt. Other pages and desktop layouts are unchanged.

### Reports → Portfolio Performance — deployed in #205

Admins can open `/portfolio-performance`. The read-only `GET /api/portfolio-performance` endpoint supplies unit, rental and managed expense fields without guest identities. The standard PageScaffold, TableToolbar, HausIn TableLite and SVG charts show seven KPIs and three tables. Comparison, column selection and exports are hidden pending implementation.

- History ends yesterday in Cancún. Active units and inactive units with recorded end dates participate within their inclusive management dates. Missing starts use the first recorded rental and display an amber unit warning. Each touched month counts once. Full-period eligibility requires every selected day.
- Rental nights exclude checkout, owner stays, blocks, holds and cancellations. Owner or block nights reduce availability. Overlapping rentals use the earliest check-in. Hover or focus the amber unit indicator for overlaps, missing commission data and missing, zero or negative rates. Missing amounts contribute zero, so financial totals may be understated.
- Standardized projection applies 7% then 20% to room revenue by default. Historical earnings spread each stored commission base less commission over stay nights. Neither mode writes to bookings or financial reports.
- One city and one unit type enable independent utility benchmarks across all comparable managed units. Current service flags and payment types apply retrospectively. Category 1 Client Gasto payments use CFE, Internet and Aguakan/Water descriptions. Bimonthly CFE is split between payment month and previous month. Utilities without coverage are automatically unchecked and disabled. Manual choices persist when coverage returns. After-utility estimates require at least one selected service with coverage. The same average applies for each active unit-month.
- Monthly charts show values without hovering. Paired bar labels follow legend order, and longer periods scroll horizontally within each chart.
- Data notes and any quality warnings share a disclosure below the filters, collapsed on initial load.
- Earnings model settings start collapsed. The summary displays the active model and the projected owner share when applicable.
- The overview stays pinned through the KPI cards. On short screens the header scrolls internally beyond 60% of viewport height to keep the report accessible.
- Estimated Monthly Utilities, Earnings model and Data notes share one row between the filters and KPIs. They start collapsed and expand independently across the full width. Its summary shows the selected monthly cost per unit or the reason an estimate is unavailable.
- Monthly Performance shows up to four scrollable month rows between a pinned column header and the full-period summary.
- Individual Unit Comparison shows up to four unit rows with sortable headers pinned during vertical scrolling.
- The Unit dropdown follows management dates, city, unit type, payment type and full-period eligibility. Changing filters clears incompatible selections. Channel filters rental activity only.
- Unit type and Unit use searchable checkbox lists. Select all applies to the entire eligible list, including options hidden by search. Clearing the list selects none. Reset restores all. Utilities require one city and exactly one selected type.
- Custom periods use inclusive From and To months and stop at the reporting cutoff for the current month.
- Reservation Channel Analysis shows total unit revenue and owner earnings for the filtered period. Unit Revenue Mix % uses each channel’s share of filtered room revenue and displays a dash when total revenue is zero.
- Individual Unit Comparison always uses recorded commission base less commission, independently of projection controls. After utilities deducts each available service’s average over covered active months, using the unit’s own bills regardless of current management flags. A dagger identifies missing services. No bills means no estimate. Missing results display a dash and sort last.

## Airbnb listing preparation

Configuration groups Property Layout and Sleeping Arrangements beside Unit
Amenities and Internal Notes. Property Layout uses three columns, dropping to two in narrow cards. Layout selections save immediately. Numbers save
on blur or Enter. Room removal still requires confirmation. Kitchen and Outdoor space offer No separately from a missing answer. Dining seats are
independent of guest capacity and appear for a dining room, dining area or
breakfast bar. Breakfast bars share the Dining area photo category.
Sleeping Arrangements shows the room and bed totals beside its title. Select a sleeping area to edit its beds inline. Adding and removing bed
types saves immediately. Counts save on blur or Enter.
Edit amenities per saved room. Dining area enables Dining table in the living room. Breakfast bar enables the matching option in the kitchen or kitchenette. The Unit Brief
includes the saved layout, beds, room amenities and condo context. Download
the brief and import the English listing ZIP under Setup & Checklist.
Guest access and Other things to note use linked Condo Content in the reference column when no matching ZIP text exists. Imported suggestions stay read-only alongside editable, individually saved
fields. Review the title (50 characters) and summary (500 including markup).
Arrival guide shows check-in and checkout side by side. Directions and Wi-Fi share a read-only card with individual copy icons. The network and password share one row. Check-in method, access code and any building and common area codes share one row. Select the instructions to edit wording, then save or discard. Copy resolves placeholders using current Configuration values. HausIn templates stores separate Lockbox and Smart Lock wording. Overrides follow the unit, condo and access method. Use HausIn default restores inheritance. Missing building and common area codes hide their lines. Floor 0 renders as the ground floor. Interaction with guests follows House manual in the right column. Time selections save per unit. Defaults are 3 PM, a flexible end and 11 AM checkout.
Condo Details retains English shared copy and location information.

Production saves admin drafts, amenities and artwork by revision in MySQL. Development keeps browser drafts. Keep private data out of drafts. The dashboard has no publishing
connection to Airbnb. Existing production photo management stays available.

Arrival guide follows Title & description. Public listing copy and custom
links exclude condo names and unit numbers without per-unit overrides. Use hausin-{public-alias}-tulum or
hausin-{public-alias}-playa based on the unit city. The editor suggests
a link only. Check availability and set it manually on Airbnb.

Review title, descriptions and links for restricted identifiers before use.
The editor suppresses copying for detected matches, including shared
Guest access. Detection uses
known names, unit numbers and normalized spelling. Review aliases, indirect
identifiers, photos and external outputs separately. These local safeguards
do not change Airbnb, source records or existing photo exports.

Setup & Checklist and Condo Overview place Download Full Backup and Restore Backup next to their brief controls. The restore dialog compares current and resulting counts, separates photos moving to Archived from those returning to active, explains whether the unit layout will change, warns about linked units, and requires acknowledgement before confirmation. Both controls are disabled in read-only preview mode.

Unit and condo imports accept one reviewed ZIP. For large packages the dialog
shows batch progress, then one combined preview with editable photo and area
selections and a single Import action. Existing photo changes still require the
acknowledgement checkbox. Legacy numbered uploads keep their separate reviews.

Unit Details → Airbnb Listing → Photos opens Photo Tour with the First 5 above
room cards. Open a room for descriptions. All Photos shows listing order including
the automatic clean copy after a branded First 5. Reordering updates the unit's
selection and the icon overlay follows the cover. The full photo ZIP retains its
numbered First 5, Unit and Shared folders. Pending export is enabled for missing
uploads after setup, with First 5 only for missing featured files. Other pending
files use Unit or Shared room folders and per-area numbering across the selection.
Both exports prompt for a save location when the browser supports it.

Arrival guide reads access details only while open. The shared
English house manual is editable under HausIn templates. Access
codes and Wi-Fi details stay outside drafts. The admin guide resolves them from Configuration. Directions use the
saved Google Maps link with the condo pin as fallback.

Admin Overview shows Airbnb, HausIn and dynamic pricing shortcuts beside View Calendar.
Unconfigured links are disabled. Airbnb uses the saved listing URL or a numeric
listing ID. Configured shortcuts use Airbnb coral, HausIn teal and blue for dynamic pricing.
Set or clear the HTTPS HausIn URL and Dynamic Pricing URL under Airbnb connection.
Their separate per-unit drafts are browser-local in development and shared by admins in production.

Setup & Checklist manages host type, payment type and payment route.
Configuration keeps fees and management dates. Saving a numeric listing URL or
Airbnb calendar URL derives the listing ID. Conflicting IDs block saving.
The overview badge shows the sync switch. Check import history separately.
Airbnb connection controls both calendar directions. Incoming sync completion
requires a successful import for the current feed. Outgoing confirmation is
manual. Remaining checklist flags are stored per unit.
Check each calendar direction independently. Changing the configured cleaning
fee requires rechecking the amount. No calendar URLs or credentials are saved
in the checklist. The hosted Unit Edit copy action now prefers the HausIn
dashboard domain. Local links keep their development origin.

### Condo Overview

Condo Information offers Download Brief with the offline HTML guide inside the ZIP. When the condo has photos or saved content, Condo Content opens editable English area descriptions with thumbnails, English Guest access and Other things to note with copy controls. Linked units show the saved condo notes with the current About HausIn closing. Earlier unit drafts remain available when no shared body exists. Photo Tour shows populated amenities A–Z, Other, missing amenities A–Z, Unassigned and Archived. All Photos pins the cover first and follows the same area order. Its area filter lists Other last. Download → Selected exports allocated active originals including Other. Download → All also includes Unassigned and Archived. The bottom drop zone accepts new uploads. Card-level editing remains available. The two-column amenities checklist groups checked items first and saves on leaving the editor. Neighborhood & Other Details pairs editable notes with read-only imported output. Contacts completes the desktop row. Ordered multi-ZIP reviews open from Overview for condos and Pictures for units.

Condo ZIP review offers Exterior even when unchecked. It previews automatic activation for active Exterior imports and refreshes Amenities after success.

Elevator, Security and Front desk are amenities for Guest access. Never create photo areas, area descriptions or missing-photo tasks for them. Allocate these photos to Other in the condo library and Additional photos in the unit Airbnb listing. Condo photos in Other can have one optional tag (`Elevator`, `Security` or `Front Desk`). Preserve individual English captions and visual descriptions.

Condo Overview shows each active unit’s pending Airbnb photo updates and links to its guide. Archiving or restoring a shared photo updates all linked selections while preserving per-unit progress.

## Device sessions — deployed in #211

The existing HR / Employees page hosts an Admin-only User Management dialog for persistent devices and confirmed remote logout. The desktop login form includes a collapsed one-time browser enrollment field. These are page-specific additions. The employee table and mobile login layout remain unchanged.

## Cancun Gas notifications (local pilot)

Cancun Gas receipts have High priority. The Admin card and bell show High below the icon in a 72 px row with the property and supplier in the title.
View receipt, Pay receipt and Archive share the second line. The contract number
remains in the payload and Mobile V2 displays it above the actions.
Links open externally with no referrer. Replay, read and archive use the existing notification
store. See the [development pilot](../api/dashboard-notifications.md#cancun-gas-local-pilot).

## Totalplay notifications (local pilot)

Totalplay and GigNet use three lines in the 72 px High priority row. The first shows
provider · unit, the second shows amount · Due: DD/MM, and the third links to the
statement or payment page beside Archive. Mobile stacks the same details. Legacy
Totalplay rows without a discount deadline display a dash.

Unmapped utility bills use (Unknown) in place of the property and add the contract or account
number to the compact row. Resolving a mapping restores the standard row on the next sync.

CFE uses one High utility row per service with a lightning icon and View PDF action.
Unmapped rows show the service number. No XML action is displayed.

GigNet follows the compact internet bill layout with the MXN amount, payment deadline
and Link de pago action. The invoice link is omitted.

## Front desk booking notifications

Manual rows show New Booking · Unit, then first and last name with pax, then dates.
Automated Xifra rows show New Booking · Unit, then name, pax and dates, and finally
delivery status in place of Copy. A teal check indicates Mailpit success or Graph acceptance. The Graph label says “Email accepted by Microsoft” because final delivery is unverified.
Success remains visible with normal priority and the usual archive controls.
