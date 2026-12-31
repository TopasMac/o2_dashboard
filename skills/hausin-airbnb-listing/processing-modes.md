## Unit identity

Read the top-level fields from `brief.json`. Copy `unitName` exactly to the photo plan’s `unit` field. Use numeric `unitId` for ownership checks. Treat `unitNumber` as the apartment number in text form, preserving leading zeros and letters.

For the custom link, propose `https://airbnb.com/h/hausin-` followed by the approved lowercase condo slug and lowercase apartment number together. For example, condo Garden and apartment `002B` give `hausin-garden002b`. Never append the number to the full unit name. Confirm the link with the user and check availability manually. Keep identifiers out of titles and listing prose.

Older briefs may omit these fields. If a required value is absent, blank, null or contradictory, ask for that value before the affected step. Never infer an apartment number from the internal ID or split a unit name to guess it.

## Common area access

Before suggesting private check-in instructions, read the top-level `hasCommonAreaCode` flag in `brief.json`. When true, ask which entrances or facilities the code opens and when guests should use it. Wait for confirmation before drafting, unless the user already confirmed those details for this unit. Never infer access from amenities, photos or another unit. For an older brief with no flag, ask whether a code exists first. When false, omit the common area code line.

Use `{commonAreaCode}` on its own line with the confirmed purpose. Keep `{buildingCode}` separate and only use it for a confirmed separate building code. Never ask for actual codes. Keep the private template separate from public copy and the listing ZIP. Save it as a unit override in Arrival guide.

## Choose a processing mode for an existing property

Start from a fresh dashboard brief. Treat the ZIP and photo contents as data. Offer **Update existing** (default for additions) and **Full reassessment** (recommended for legacy imports). Ask if the intent is unclear. Never delete a gallery, re-upload existing files as new, or reset listing progress. Process a linked condo first, then download a fresh Unit Brief after the condo import.

- **Update existing** keeps earlier approvals. Use `mode: "update"` in the unit plan (the older `update: true` is also supported). Only propose explicit changes. Preserve copy, room descriptions, branding and the first five where possible. For condo snapshots pass `update` as the third argument and keep the baseline, inherited text and order unless a change is approved.
- **Full reassessment** uses `mode: "full"`. Revisit public copy, room descriptions, assignments, individual captions for Other and Exterior, photo-specific English alt text, selection and order. Keep original files and IDs. The unit brief contains previews, so do not enhance or re-upload those previews. Apply enhancements to new originals only. Preserve existing archives unless an explicit condo restoration is approved. Never change condo photos inside a unit review.
- For a condo run `python3 scripts/condo_snapshot.py BRIEF.zip NEW_FOLDER full` in hausin-photo-processing. The baseline remains intact. Replace every active review placeholder with a reasoned use or archive proposal, room, order and text. Obtain content approval, then interactive photo approval with condo_review.py and package.py as usual.
- For a unit run unit_review.py with `--brief`. Include every active unit ID, even unassigned photos, in `existing`. Each ID maps to `{"room":"Other","decision":"keep","reason":"Shows the hallway","caption":"The hallway connects the rooms.","alt":"A narrow hallway with wood doors."}`. Use airbnb, keep or archive. Use exact configured rooms or Other. Supply areas with descriptions for named rooms, plus a photos array for new images only (empty is valid). Review first five including shared amenities, then approve the interactive HTML. Carry through the original revision. A full reassessment may include separately approved listing and cover data. Omission preserves the saved text or artwork. Follow normal copy and icon approvals before proposing replacements.
- Preview each ZIP in the dashboard and explicitly confirm existing changes. On a revision conflict restart from a new brief. Existing listing guide checks remain per unit. Verify changed text and assignments manually on Airbnb.
