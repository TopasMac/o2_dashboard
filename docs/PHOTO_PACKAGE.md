# HausIn unit and condo photo packages v2

Use English only for unit and condo copy, room and area descriptions, captions and alt text. Omit captionEs, altEs and descriptionEs from new packages. Existing translations stay in storage for future website use.

## Airbnb listing import

Start in Airbnb Listing → Setup & Checklist. Download Unit Brief and return the reviewed ZIP through Import listing ZIP. The same control handles text alone, photos alone or both. Combined v2 packages include a validated listing.json in the final batch. New listing payloads use title, summary, property and the full customLink. Guest access and Other things to note stay linked to Condo Content. Legacy five-field packages remain supported. After a successful import, wait for listing saves to finish. Photo changes and draft writes are separate. Retry failed draft saves without reimporting photos. A photo-only update preserves the draft.

When gallery.branded is true the package includes cover/overlay.png (384 × 1024 transparent PNG, up to 256 KiB) and optionally cover/cover.png as a rendered proof. Neither creates a photo record. Production stores the overlay per unit in the admin draft table. Development keeps it in the importing browser. A false flag removes it. The cover is pinned independently of the rest of the gallery. Export Airbnb Photos composites the layer onto the first photo only. The Unit Brief always uses clean images.

## Existing photos

Use [the processing modes](airbnb/unit-brief.md) with a fresh brief. Update existing preserves approved copy and room assignments. Full reassessment proposes new selections, allocations, order and English descriptions against stable photo IDs. Unit packages use `unitUpdate.mode` set to `full` with one decision per active unit photo. Shared photos come from the condo. Existing images stay intact. Full reassessment does not regenerate image files from Unit Brief previews. Confirm changes before importing. Review affected Airbnb listings after each condo update.

## Shared condo workflow

In Condo Details → Overview save amenities. In Overview → Download Brief, get the name, numeric ID and enabled amenity values, including pool counts. Give this private ZIP and only new shared originals to the local HausIn photo-processing skill. The brief includes amenityNotes keyed by enabled area name. Review this free text for private details before sharing. General condo notes and disabled amenity notes are excluded. Use verified hours and restrictions in the area descriptions. Keep raw notes out of the ZIP.

For a shared ZIP, replace the unit fields in the example below with `"condo": "Garden", "condoId": 7`. Both must match the open condo. Keep enabledAmenities in the processing plan only. Use its exact area keys for photos[].room and areas[].name. Exterior is also available for photos when unchecked. Importing an active Exterior photo checks that amenity. Preview, skipped and archived photos leave the setting unchanged. For Other, photos[].tag can be Elevator, Security or Front Desk. Pool and Rooftop Pool are separate groups. Use null for uncertain photos. Never combine owners.

Use Condo Details → Overview → Upload ZIP. Review Shared areas and Photos separately. Unknown suggestions default to skipped descriptions or unassigned photos. The server checks enabled amenities again when saving. Shared media and descriptions are visible to all linked units. Airbnb inclusion is automatic. Set order and cover separately per unit.

### Reviewed local condo packages

The Overview brief includes city, saved Maps link and coordinates, guest-facing neighborhood notes and prior output. Keep these files private. The [photo-processing skill](../skills/hausin-photo-processing/SKILL.md) first presents neighborhood research in chat. Approve the wording, then review the offline HTML, change assignments, order, decisions and English descriptions, and return its downloaded JSON. Alternatively approve specific changes by photo ID in chat. Review JSON is bound to the source plan and photo contents and is never uploaded to the dashboard.

The resulting v2 manifest uses `approvedCondo: true` with a required recommendation on each photo. This marks reviewed intent, not authentication. Admin preview and confirmation are still required. Newly selected archive photos require matching `archive: true` in the import selection and go directly to Archived in the same transaction. All active condo photos are shared, including Unassigned under Additional photos. Archive to exclude. Restore to share again. The first part can include `neighborhoodOutput` (1–6000 characters). With that field a content-only package may use empty photos and areas. The validated output is saved separately in the condo draft after confirmation and included in the Unit Brief. It does not replace manual notes. Additional photo packages omit that field.

Select all numbered ZIPs together for a unit or condo. Each has its own preview, confirmation and transaction in numeric filename order. Skip a ZIP to advance without importing it. Cancel stops the queue without undoing completed parts. Retry failed parts only. Limits remain 25 photos and 128 MiB per ZIP.

### Updating an existing condo

Overview → Condo Information generates the current Condo Brief ZIP on demand. Extract photo-guide.html to read the included offline guide. No file history is kept. The ZIP includes condo.json, saved area descriptions, active originals including Unassigned, and archived thumbnails. The guide is read-only. In Overview → Condo Content, edit the English descriptions for allocated areas or save English Guest access. The latter is stored as access.en and included as guestAccess in condo.json. Review it alongside neighborhood text during the first approval. The first reviewed ZIP may carry guestAccess (1–6000 characters) alongside neighborhoodOutput. The same package can include otherThingsToNote, the approved English location text (1–6000 characters). Each text has its own checkbox during import. Keep the company closing out of the body. The brief includes aboutHausIn as a read-only reference and the dashboard appends the current About HausIn template when copying or displaying shared notes. Updates to the template apply across linked listings. Unit overrides stay intact. The skill creates an editable review separately.

For a replacement, supply `replaces` on the new kept file with the existing active condo photo ID and an explicit archive change for that ID in the same ZIP. Each unit inherits the replacement in its own order. Reopen each guide to confirm any affected lead photos and remove previously uploaded copies on Airbnb. A restored photo only needs uploading where the previous upload is no longer marked complete.

For a snapshot update, part 01 includes baseRevision and changes. Each change references an existing photo ID, room (null for Unassigned), recommendation and any revised English text. Confirm existing changes separately. Archive and restore decisions keep the original file. Omitted photos stay unchanged. Only new photos need image entries. If the gallery has changed, download a fresh snapshot and review again. Keep both downloads private. Review this data before sharing. Each condo photo can carry a recommendation such as `{"decision":"use","order":1,"reason":"Wide deck view"}`. Use use or archive, a positive integer order and a reason up to 500 characters. These are suggestions only in legacy packages.

For legacy imports the dashboard compares final image checksums within that condo. Select Update existing photos to accept proposed captions, visual descriptions and guide changes. Existing areas, labels, ordering and files stay intact. Changed image bytes create a new photo. Omitted files remain in the library. Review area descriptions separately. Changes to operational notes appear alongside saved text in the guide, and new English wording requires an edit or reviewed import.

## Unit workflow

In the offline unit review, allocate each photo to a saved room, Other or Unassigned. Check Airbnb to label a photo, check Archive to retain its allocation outside the active library, or leave both unchecked to keep it active without a listing label. Archive and Airbnb are mutually exclusive. Return the downloaded approval JSON to the skill. Only approve a review for the current unit and unchanged source set.

Reviewed unit metadata requires version 2, reviewedUnit true, the exact unit and integer unitId, and one disposition per photo (airbnb, keep or archive). Never mix with legacy recommendations. Submit the matching disposition in each selected import row and archive true for archive rows. The importer checks the preview digest, requires a saved room or Other for Airbnb, and applies each batch atomically. Import batches in sequence. Without gallery metadata, reviewed picks append in file order.

The Unit Brief includes every active unit preview and every allocated shared preview in approved condo order, including Other. Older photos without ranks follow ranked photos in existing gallery order. Pass --brief Unit_Brief.zip to both unit review commands. The final batch alone includes gallery with firstFive, private and shared arrays. Existing references use brief IDs. New references use new: plus the enhanced SHA-256 digest. The importer validates membership and inherited order against the linked condo, promotes unique picks, then appends remaining private photos in walkthrough order followed by the shared sequence. A gallery-only package can update the order without copying photos. Refresh the brief after selection changes. A unit can still reorder independently under Airbnb Listing → Photos. Legacy ZIP recommendations remain advisory.

In Unit Details → Pictures → Import from ChatGPT, select one ZIP for the open unit. Review the final images before importing. Deselect any inaccurate enhancements. Edit English and choose a saved room if known. The Photos tab preselects unique saved room names, ignoring case and whitespace. Ambiguous or missing matches stay Unassigned. You can change any selection before importing.

Each area description is independent of its photos. Rooms & Areas preselects unique matches using the same rules. Unmatched or repeated descriptions default to Skip description. The dialog warns before replacing existing text. You can skip a description without affecting photo assignments. Existing photo duplicates can be skipped while still importing area text.

This local admin feature makes no calls to ChatGPT or AWS. Only share photos with a separate chat when appropriate. Remove sensitive materials before sharing.

## Copy into a photo processing chat

> Prepare a HausIn v2 ZIP for the unit I specify using the example below. Return a downloadable ZIP. Keep sources separately and store their exact basenames in originalFilename. Include only metadata.json and one final file per image in enhanced/. Prepare each final image using conventional photographic corrections for exposure, shadows, highlights and color balance. Keep the full resolution, composition, geometry, furnishings, views and visible defects. Do not generate, replace or remove details. If you cannot preserve the scene, flag the photo for review and use an unchanged copy.
>
> Use one English Description per exact room or area for all its photos. Keep Bedroom 1 separate from Bedroom 2 and private spaces separate from shared spaces. For Exterior and Other, write a distinct caption per photo describing that view. Use a temporary individual caption for Unassigned. Always write a unique Visual description (alt) per photo describing the visible objects and spatial relationships for accessibility. Use at most 250 characters per field. Keep verified guest benefits in the Description and avoid promotional language in alt. Do not use an Exterior or Other area summary as a photo caption. Describe visible details only. Use room names only as suggestions. Use numbered rooms only if I supply an explicit mapping, such as IMG_01 through IMG_04 belonging to Bedroom 1. Otherwise omit the room or use null. Add an areas list for confirmed private spaces in the first ZIP, with name, description in English. Keep shared condo descriptions separate. Arrange entries in suggested viewing order. Validate all paths and include only the files listed below.

Include the following format and limits with the prompt.

## ZIP contents

Use a flat ZIP root without a containing directory. The ZIP filename is arbitrary. File paths are case-sensitive and unique even when compared without case. Each listed file must appear exactly once. No extra files, nested folders, encryption or system metadata.

```text
metadata.json
enhanced/5aLia_13_01.jpg
```

Example UTF-8 metadata.json

```json
{
  "version": 2,
  "unit": "5aLia_13",
  "areas": [
    {
      "name": "Balcony",
      "description": "The balcony has a table and seating for two."
    }
  ],
  "photos": [
    {
      "originalFilename": "IMG_4501.jpg",
      "enhanced": "enhanced/5aLia_13_01.jpg",
      "room": null,
      "caption": "A table for two on the balcony.",
      "alt": "Two black folding chairs and a small table beside a glass railing."
    }
  ]
}
```

- Use the exact dashboard unit name. Optional numeric unitId must match the open unit. The dashboard determines ownership from the route.
- Optional areas contains up to 100 entries. Each name is at most 100 characters. Include the English description, up to 2,000 characters. Keep these independent of the per-photo room suggestion.
- New roomDescriptions packages materialize the room text as each caption and preserve individual Exterior and Other captions. Use 250 characters maximum for each English field.
- Legacy limits apply to older packages. Each caption is required and limited to 1,000 characters. Each alt text is required and limited to 500. Optional room is null or up to 100 characters.
- JPEG, PNG and WebP only. Limit each file to 20 MiB, 32 megapixels and 16,000 pixels per edge. Limit metadata.json to 512 KiB and both compressed and expanded totals to 128 MiB. Split larger batches.
- HausIn saves the enhanced file byte for byte as the original and generates a preview and thumbnail from it. The uploaded source basename remains in metadata. Keep your source files separately. The ZIP contains only the final images and metadata.
- Photos matching a stored full-resolution image in the unit, including Archived, or an earlier accepted file in the ZIP are skipped by byte checksum. A different enhancement of the same unsaved source can be imported as a new photo. Unit imports skip existing photos. Legacy selections are appended without labels. Reviewed unit packages use the decisions above. Condo packages use the same duplicate checks within their own gallery.

Older v1 packages with both originals/ and enhanced/ remain supported. Their review shows both versions. Only the final image is saved at full resolution.

### Update existing unit photos

Use the [photo update procedure](airbnb/unit-brief.md) for a completed listing. The brief includes revision, airbnbOrder (cover first) and branded. The reviewed v2 metadata adds unitUpdate with revision and a decisions array of {id, decision} for changed active private photos only. The importer requires the matching unit, original gallery revision, reviewed selection, digest and confirmation for existing changes. Each update is one transaction and one ZIP. Existing photo IDs point to stored files. Only new pictures have image bytes. No listing.json or cover override is accepted.

Pending changes are derived from saved guide progress. Mark Uploaded for existing Airbnb photos before the first update. After import, reopen the guide. Mark a removal only after removing that asset manually on Airbnb. This clears its prior checks so a later re-addition needs uploading again. Cover artwork and the clean room photo have separate tasks. The pending ZIP uses room folders and skips files already marked uploaded, including those needing only a description.
