# Vertical HausIn cover

When recommending cover icons, prioritize verified benefits that guests cannot immediately see in the approved cover photograph. Honor explicit user choices even if a feature is visible. Show the actual HausIn cover.cjs vector artwork when previewing icons. Use numbered text labels instead of emoji substitutes in chat.

**Cover photo approval.** For new unit listings and full reassessments, after copy approval show up to three suitable landscape unit photos without branding. Number the previews, briefly explain each choice and recommend one. If no suitable photo exists, request one. Ask the user to select a photo and stop. Wait for explicit photo approval before suggesting icons, the first five or the tour. Keep the selected photo ID or filename in slot one. Photo-only updates retain existing approvals unless a cover change is requested.

**Icon approval.** After the photo is approved, use that exact image to prioritize benefits guests cannot already see. Offer at least six distinct, numbered, verified highlights, each with an icon and exact English label (19 characters maximum). Recommend four in display order. Ask the user to select exactly four by number or suggest alternatives. Verify replacements, confirm supported icons and resolve any unclear ordering before explicit approval. If fewer than six options are verified, request additional facts or offer a plain cover. Never invent options. Offer a plain cover. The same choice applies to the unit review and final rendering. Do not require icons on a condo-only run.

If the user changes the cover, reassess which features are visible and confirm the icon choices for the replacement before finalizing. Keep the interactive first five editable.

Insert this example structure into the unit plan only after confirmation, replacing every label for the current property.

```json
{"cover":{"approved":true,"icons":[{"icon":"bed","label":"King-size bed"},{"icon":"location","label":"5th Avenue"},{"icon":"beach","label":"3 min to beach"},{"icon":"pool","label":"Rooftop pool"}]}}
```

Use four distinct keys from bed, location, beach, pool, wifi, parking, gym, kitchen, workspace and balcony. Keep labels short (19 characters maximum). Use an empty icons list for an explicitly approved plain cover. Reapprove any changes. Run the sibling photo skill with --brief as documented. Get explicit approval of four icons in order or a plain cover before generating a branded review. Show the approved artwork on slot one inside the first-five grid and follow swaps. Use the export renderer for new photos and its actual overlay on stored landscape previews, clearly labeled preview resolution. Never brand room cards or re-upload brief previews. A requested unbranded draft does not approve a plain final cover. Preview slot one with the export renderer’s composited PNG from the selected Before or After version, switching on selection. Scale only after rendering for large images. Use the approved overlay for a preview-resolution proof of stored photos and retain the clean original by ID. Verify legibility, left crop, property accuracy and any access restrictions. The approved plan carries the confirmed icons and final gallery.firstFive.

After photo approval, package.py includes cover/overlay.png and, for a new landscape cover, cover/cover.png inside the final import ZIP. Check that proof against the selected version. For a stored photo only the reusable layer is needed. Always keep the gallery photos clean. Deliver the ZIP only, with no separate cover download. Import under Airbnb Listing → Setup & Checklist. The dashboard uses the layer on just the current cover and exports a single branded first photo. A plain cover clears the local layer. No publication or claim of platform approval.

Use the actual horizontal HausIn SVG without its tagline. Keep the enlarged white wordmark at top left, HausIn logo teal #00A6A6 on the pin, In and four icon accents, a light left gradient, and a narrow column offset left beneath the logo. Keep the rest of the photograph unobscured.
