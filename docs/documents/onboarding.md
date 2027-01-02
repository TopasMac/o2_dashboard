# Onboarding PDF design • Release 1

Deployed alongside the onboarding foundation on 2027-01-02 in dashboard v2027.010 (#260 and #261, `4063651`). All twelve migrations came from #260. The design applies to newly rendered onboarding PDFs. Existing stored PDFs remain available as saved.

## Equipment guide

Use the selected English or Spanish language. Show the property reference, client name and an overview of unit type, guests, full and half baths, outdoor space, office space, dining seats and beds. Use the existing layout meanings, including balcony and terrace together, patio and office area. Show bedroom-specific bed counts and sizes when the room has items. Use Recámara in Spanish, including for studio sleeping areas. Exclude client email and phone.

Keep existing catalog ordering, shared minimums, selection rules, exclusions, alternative labels and counts from `simulationRooms`. Do not infer purchases or replace an item with a different one to fit the page.

- Group by room. Teal Essentials / Esenciales on the left shows minimum quantities. Sand Optional / Opcionales on the right shows suggestions. Each line has a printable checkbox and a right-aligned integer.
- For mixed rooms, one column for 1–9 items per category. From 10 items split into balanced columns if the labels fit. Allow a wider essentials block for a large kitchen. Sleeping areas can use two columns per side. Read each list down, then across.
- If only one category exists, start on the left. Two or more short items share two columns across about 65% of the page body. A single item occupies one compact column. Omit empty categories. Long labels take precedence over compactness.
- Repeat the room and category labels when necessary. Explain the shared minimum for alternatives, exclusion of HausIn supplies and local safety check.

## Cost estimate

Show the property and recipient, compact layout, test-price warning for sample prices, four summary cards and three independent detail sections. Show inline set contents, count, quantity rule, unit price and amount. Keep an empty optional card at zero and omit the detail table when there are no selected extras. Keep authoritative values in centavos.

| Card | Source |
| --- | --- |
| Essential items / Artículos esenciales | Standard total less the photography fee already included by #260 |
| Optional items / Artículos opcionales | Selected items available on request only |
| Photography / Sesión fotográfica | Independent service line, with the states below |
| Total | Existing quote total, including optional items and any priced photography exactly once |

| Photography input | Card and service row | Bottom bar |
| --- | --- | --- |
| Missing price | Quote needed / Por cotizar, amount shown as a dash | Subtotal. Add only “Photography requires a separate quote.” / “La fotografía se cotiza por separado.” |
| Positive price | MXN amount and one on-site session | Estimated total |
| Explicit zero | Not required / No se requiere, amount MXN 0,00 | Estimated total |

On feature/costsitem, use the simulation’s adjusted quantities for Standard lines. Show Adjusted / Ajustada in the basis column for manual quantities. Omit zero-quantity rows and omit the essential detail table if all its quantities are zero. Keep the summary card at zero in that case. Use the adjusted estimate note when any active quantity was changed, including setting it to zero.

Keep the price-change disclaimer and currency explanation. Preserve revalidation of current prices and alternative or bundle handling. No revisions to catalog pricing, downloads, API permissions, linking, saving, revision checks or replacement logic. Preview is read-only. Generating from preview reuses its PDF. A complete edit can replace a saved PDF and incomplete edits retain the previous file.

## Verification

Run `CI=true npm test -- --watch=false --runInBand --testPathPattern=pdfOverflow` from frontend for the real renderer checks. These use the packaged Inter fonts and HausIn logo, a 120-character reference, a 160-character recipient, 120-character equipment labels and 150-character purchasing set names. The A4 body spans 34–561.28 pt horizontally and 73–787.89 pt vertically. Check both purchasing tables, shared quantities for alternatives, multipage bundles and all photography states. The tests inspect pdfmake 0.2 line boxes and output bytes. Revisit the test adapter when upgrading pdfmake.

Use the root Node pin. From frontend run `CI=true npm test -- --watch=false --runInBand --testPathPattern='[Oo]nboarding|[Uu]nitAmenities|/documents/|unitMonthlyReport'` and `npm run build`. Verify English and Spanish renders with synthetic data and compare to the design references in the [handoff](deferred.md). Include 43 kitchen essentials, 10/13 bedroom items, single-category rooms, long names, a long estimate, no extras and all photography states. Check the 1,400,000-character base64 storage limit from #260.
