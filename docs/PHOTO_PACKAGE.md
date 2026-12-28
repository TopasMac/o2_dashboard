# HausIn unit and condo photo packages v2

## Shared condo workflow

In Condo Details → Overview save amenities. In Pictures → Download condo brief, get the name, numeric ID and enabled amenity values, including pool counts. Give this JSON and the shared originals to the local HausIn photo-processing skill. The brief includes amenityNotes keyed by enabled area name. Review this free text for private details before sharing. General condo notes and disabled amenity notes are excluded. Use verified hours and restrictions in both languages in the area descriptions. Keep raw notes out of the ZIP.

For a shared ZIP, replace the unit fields in the example below with `"condo": "Garden", "condoId": 7`. Both must match the open condo. Keep enabledAmenities in the processing plan only. Use its exact keys for photos[].room and areas[].name. Pool and Rooftop Pool are separate groups. Use null for uncertain photos. Never combine owners.

Use Condo Details → Pictures → Import from ChatGPT. Review Shared areas and Photos separately. Unknown suggestions default to skipped descriptions or unassigned photos. The server checks enabled amenities again when saving. Shared media and descriptions are visible to all linked units. Choose listing labels and order separately per unit.

### Updating an Airbnb guide

The condo brief includes saved bilingual descriptions and active photo metadata for enabled amenities in currentGuide. Review this data before sharing. Each condo photo can carry a recommendation such as `{"decision":"use","order":1,"reason":"Wide deck view"}`. Use use or archive, a positive integer order and a reason up to 500 characters. These are suggestions only.

On reimport the dashboard compares final image checksums within that condo. Select Update existing photos to accept proposed captions, visual descriptions and guide changes. Existing areas, labels, ordering and files stay intact. Changed image bytes create a new photo. Omitted files remain in the library. Review area descriptions separately. Changes to operational notes appear alongside saved text in the guide, and new bilingual wording requires an edit or reviewed import.

## Unit workflow

Unit packages can carry the same per-photo recommendation as condos. The first private pick is the cover. The top shared pick follows the first two private picks, then the remaining private and shared photos follow in their respective orders. Without private recommendations the guide uses saved Airbnb unit photos or a gallery cover as a starting point. Export recommended follows this combined sequence without writing listing labels. Local registry migration 16 retains existing recommendations in photo_guide.

In Unit Details → Pictures → Import from ChatGPT, select one ZIP for the open unit. Review the final images before importing. Deselect any inaccurate enhancements. Edit both languages and choose a saved room if known. The Photos tab preselects unique saved room names, ignoring case and whitespace. Ambiguous or missing matches stay Unassigned. You can change any selection before importing.

Each area description is independent of its photos. Rooms & Areas preselects unique matches using the same rules. Unmatched or repeated descriptions default to Skip description. The dialog warns before replacing existing text. You can skip a description without affecting photo assignments. Existing photo duplicates can be skipped while still importing area text.

This local admin feature makes no calls to ChatGPT or AWS. Only share photos with a separate chat when appropriate. Remove sensitive materials before sharing.

## Copy into a photo processing chat

> Prepare a HausIn v2 ZIP for the unit I specify using the example below. Return a downloadable ZIP. Keep sources separately and store their exact basenames in originalFilename. Include only metadata.json and one final file per image in enhanced/. Prepare each final image using conventional photographic corrections for exposure, shadows, highlights and color balance. Keep the full resolution, composition, geometry, furnishings, views and visible defects. Do not generate, replace or remove details. If you cannot preserve the scene, flag the photo for review and use an unchanged copy.
>
> Write a short, accurate guest-facing caption and concise visual alt text in English and Spanish for every photo. Describe visible details only. Use room names only as suggestions. Use numbered rooms only if I supply an explicit mapping, such as IMG_01 through IMG_04 belonging to Bedroom 1. Otherwise omit the room or use null. Add an areas list for confirmed private spaces in the first ZIP, with name, description in English and descriptionEs in Mexican Spanish. Keep shared condo descriptions separate. Arrange entries in suggested viewing order. Validate all paths and include only the files listed below.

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
      "description": "The balcony has a table and seating for two.",
      "descriptionEs": "El balcón cuenta con una mesa y dos sillas."
    }
  ],
  "photos": [
    {
      "originalFilename": "IMG_4501.jpg",
      "enhanced": "enhanced/5aLia_13_01.jpg",
      "room": null,
      "caption": "A table for two on the balcony.",
      "alt": "Two black folding chairs and a small table beside a glass railing.",
      "captionEs": "Una mesa para dos en el balcón.",
      "altEs": "Dos sillas plegables negras y una mesa pequeña junto a una barandilla de vidrio."
    }
  ]
}
```

- Use the exact dashboard unit name. Optional numeric unitId must match the open unit. The dashboard determines ownership from the route.
- Optional areas contains up to 100 entries. Each name is at most 100 characters. Include both descriptions, up to 2,000 characters each. Keep these independent of the per-photo room suggestion.
- Supply 1–25 photos. Each caption is required and limited to 1,000 characters. Each alt text is required and limited to 500. Optional room is null or up to 100 characters.
- JPEG, PNG and WebP only. Limit each file to 20 MiB, 32 megapixels and 16,000 pixels per edge. Limit metadata.json to 512 KiB and both compressed and expanded totals to 128 MiB. Split larger batches.
- HausIn saves the enhanced file byte for byte as the original and generates a preview and thumbnail from it. The uploaded source basename remains in metadata. Keep your source files separately. The ZIP contains only the final images and metadata.
- Photos matching a stored full-resolution image in the unit, including Archived, or an earlier accepted file in the ZIP are skipped by byte checksum. A different enhancement of the same unsaved source can be imported as a new photo. Unit imports skip existing photos. Selected photos are appended in manifest order with no Airbnb or HausIn labels. Condo packages use the same duplicate checks within their own gallery.

Older v1 packages with both originals/ and enhanced/ remain supported. Their review shows both versions. Only the final image is saved at full resolution.
