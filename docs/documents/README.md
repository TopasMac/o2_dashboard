# HausIn document and communication standards

These decisions apply when a feature creates or revises a document. Existing features adopt them individually. A design approval does not authorize changing unrelated reports, sending mail or deploying.

| Scope | Status | Reference |
| --- | --- | --- |
| Equipment Guide and Onboarding Cost PDFs | Release 1, implemented on the feature branch | [Onboarding specifications and checks](onboarding.md) |
| Monthly reports, payment handling and email | Approved design, implementation deferred | [Future release handoff](deferred.md) |

## Common PDF rules

- Use HausIn and approved artwork. The horizontal logo can appear with or without the tagline. Use the mark alone when space requires it. Keep the aspect ratio. Avoid text imitations.
- Use a restrained A4 layout. For operational and financial reports put the logo on the left and the translated document type, property reference and date or period on the right, separated by vertical rules. A fine teal rule precedes the content by 7 mm. Repeat the header. Keep the property name and client name legible, with long values allowed to wrap in the body.
- Use Inter regular and semibold. In the onboarding reference the property name is 18 pt, section labels 10–11 pt, regular copy 9–9.5 pt, compact lists 8.3 pt and supporting labels 7.5–8.5 pt. Use 8 pt for financial definitions. Favor fine rules and modest spacing over large banners.
- Use #1F2937 for text, #596570 for secondary text, #005953 for headings and final totals, #00867F for accents and #DBE3E2 for rules. Intermediate sums use warm ivory #FAF6EF. Reserve semantic color for meaning and always include a text label or sign.
- Currency is Mexican pesos. Identify MXN in cards, totals or the amount column. Right-align numeric columns. Use periods for thousands, commas for decimals, two decimal places and a leading minus for negative amounts, e.g. MXN −1.048,86. Keep integers for quantities. Preserve the authoritative values, rounding and calculation order.
- Keep section headings with their first row. Repeat table headings across pages. Keep short groups together when possible. Show a localized continuation cue on nonfinal pages and current / total page numbers. Preserve original third-party attachments intact.
- Use a date appropriate to the document. Onboarding shows the issue date in Cancún and monthly reports show the reporting month. For new file naming use sortable ISO dates, translated type and property reference, e.g. 2027-01_MonthlyReport_CasaPalma.pdf or 2027-01_ReporteMensual_CasaPalma.pdf. Preserve existing storage IDs and download contracts unless a change is specifically authorized.

## Overflow and pagination

- Give every variable text column a numeric width within its parent, including nested lists and cards. Deduct padding, gutters, checkboxes and numeric fields first. Use `equalColumns` for equal shares. In pdfmake an unbroken token can expand a star or auto column before wrapping starts.
- Keep full references and recipient names in the body. Only the repeated reference in the header may be abbreviated. Wrap names, alternatives, set contents and quantity rules vertically, including uninterrupted text. Preserve font sizes, quantities and monetary precision. Reserve enough space for the widest right-aligned value, including subtotals.
- Allow oversized rows to flow across pages with repeated headings. Check the rendered PDF with the bundled fonts and artwork in both languages. Verify line bounds, adjacent columns, header and footer clearance, complete values, page numbering and the applicable storage limit. Include maximum-length names, accents, hyphens, underscores and large amounts. Compare ordinary content against the approved layout.

## Implementation boundaries

The opt-in frontend helpers in `frontend/src/documents/hausinPdf.js` provide the document frame, date and money formatting, color values and table primitives. `renderPdf.js` loads the bundled HausIn PNG (same artwork as `website/public/logo.png`) and Inter Latin WOFF files from the existing Fontsource package. Pass fonts and images to the specific pdfmake document. Do not set global pdfmake fonts, change app CSS or import a new renderer into unrelated reports. Server templates can follow these standards independently in their own release.

Use synthetic fixtures to inspect the actual PDF, including accented text, wrapped labels, large quantities, empty and multipage cases. For communications check the [approved audience and signature rules](deferred.md). Keep design mockups separate from production data and from deployed assets.
