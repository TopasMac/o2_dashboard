# Approved designs pending implementation • Release 2

These are design references only. No report, email, payment, delivery or storage change is part of Release 1. Start future implementation from main after Release 1 has merged. Recheck real recipients, permissions, financial calculations, attachment order, original filenames, and delivery paths before editing. No live sends for tests.

## Reference library

The design session's original mockups are preserved outside Git. The project supporting-material folder is `HausIn_Portal/Design_Standards/2027-01-02` (see AGENTS.md workspace roles). The English and Spanish PDF pairs below are named by feature. Use the latest approved rules here when earlier mockups differ. Never use mock names, addresses, receipt numbers, prices or bank accounts in production.

| Reference | Use |
| --- | --- |
| Sumatra_EquipmentGuide_ByRoom_Dated.pdf and 2027-01-02_GuiaDeEquipamiento_Sumatra_v2.pdf | Release 1 equipment guides |
| 2027-01-02_OnboardingEstimate_Sumatra_Essentials.pdf and 2027-01-02_PresupuestoInicial_Sumatra_Esenciales.pdf | Release 1 four-card estimates and photography states |
| 2026-11_ReporteMensual_Unidad13_Breve.pdf and 2026-11_ReporteMensual_Riva104_Breve.pdf | Final short explanations for the two monthly report models |
| 2026-11_MonthlyReport_Unit13_MXN_HausInRate.pdf | English booking headings and summary. Use the later compact explanation and payment wording |
| SinCuentaComparacion.pdf | Conditional bank blocks for negative balances without an owner account |
| HausIn_CorreosMensuales_ES.pdf and HausIn_SinCuenta_ES.pdf | Four email examples and neutral variants. Apply the matrix below |
| CorreoAutomatico.pdf, CorreoPropietario.pdf, CorreosES1.png, CorreosES3.png and SinCuentaES.png | Automation footer, department signature, email comparisons |

## Monthly report PDFs

Use the [common standards](README.md). Keep the approved slim header and 7 mm gap. Show month in smaller type above Closing balance / Saldo final on the left of the final balance bar, MXN amount on the right. Avoid payer slogans. Positive teal #005953, negative terracotta #A44432, zero slate #526575. The signed closing balance controls the bar and instructions. A negative monthly result alone changes the amount text to red #BD3935, never the row background or payment decision.

Use a fine outlined summary card on the left. Owner details / Datos del propietario is unboxed on the right, with labeled name and email. Put optional Comentarios above reservations. Show Gastos and Abonos alongside each other separated by a thin vertical rule. Retain empty-state text. No redundant management fee. Keep guest names to first and last. Use compact, single-line headings. Keep report data, effective commission rates, cross-month allocation and rounding authoritative.

- **OWNERS2** collects the booking payments. Owner earnings equal booking base less HausIn commission. Present owner earnings, expenses, credits, monthly result, opening balance and closing balance. Bookings columns are Source, Guest, Stay, Base, Tax, HausIn %, HausIn commission and Owner earnings. Spanish uses Canal, Huésped, Estancia, Base, Impuesto, HausIn %, Comisión HausIn and Propietario. Omit the secondary payment-platform label.
- **CLIENT** receives Airbnb payouts directly. Split Reservas Airbnb and Reservas privadas. For Airbnb show both HausIn commission and cleaning and their combined amount due to HausIn. For private bookings collected by HausIn show the owner's net share. Use Ingresos por reservas privadas, Comisión HausIn · Airbnb, Limpiezas · Airbnb, Gastos, Abonos, Resultado del mes, Saldo inicial and Saldo final. Display the Airbnb deductions once. Show separate subtotals.
- Use three compact 8 pt rows under How your balance is calculated / Cómo se calcula tu saldo. Base is payout less taxes and cleaning, allocated to this month. Monthly result is owner earnings plus credits less expenses for OWNERS2, or private booking proceeds plus credits less Airbnb commission, Airbnb cleaning and expenses for CLIENT. Closing balance is opening balance plus monthly result. Explain positive and negative from the owner's perspective without implying a transfer in neutral cases.

## Approved payment matrix

| Payment type | Closing balance | Registered owner bank account | PDF and email |
| --- | --- | --- | --- |
| Either | Positive | Yes | When paid, show owner bank and last four digits, confirm deposit, include proof in the same PDF |
| Either | Positive | No | Neutral report only |
| OWNERS2 | Negative | Yes | Reimbursement instructions |
| OWNERS2 | Negative | No | Neutral report only |
| CLIENT | Negative | Either | Always include reimbursement instructions |
| Either | Zero | Either | Neutral report only, no bank details |

Never infer payment completion from an account number. Verify proof and actual state. The positive-with-account design assumes a completed payment. Confirm handling of missing proof or pending transfers before implementation.

For reimbursement the PDF includes amount due as a positive amount, receipt address, account holder, bank and 18-digit CLABE. Approved wording is “El saldo pendiente es de MXN {importe}. Una vez hecha la transferencia a esta cuenta, por favor envíanos el comprobante a {correo}.” Keep the sign in the summary and balance bar. The email points to the attached instructions and gives the receipt address, without bank details. For neutral cases omit the entire bank section, payment requests, payment promises and “El saldo es a tu favor.” Use “En el reporte adjunto encontrarás el detalle de las reservas, los gastos y los abonos del mes.” A zero closing balance may add “El mes cerró sin saldo pendiente.”

Append the original bank PDF unchanged after the report, with no added headers, watermark, branding or numbering. Report page counts exclude the bank attachment. Send one combined file with the report filename. The earlier custom receipt mockup was rejected.

## Communications

- Use the recipient language, with “Hola” and first name in both languages. Use tú for existing owners, guests, brokers, partners, service providers and internal recipients. Use usted for prospective owners and formal correspondence. Use HausIn in new and refreshed material.
- Use personal names for personal correspondence. Use department names for reports and notifications. Monthly sender and signature use HausIn · Owner Services / HausIn · Atención al Propietario. Use horizontal logo, fine divider, department, WhatsApp and website, stacking vertically on small screens.
- Subject example: Reporte mensual | Riva_104 | Noviembre 2026. Keep the logo, unit and period, short greeting and introduction, full PDF summary in the same order with the closing bar integrated at its bottom, conditional message, sign-off and signature. Detailed bookings and bank information stay in the PDF. One actual attachment. Do not imply a list selection opens it.
- For automated mail with monitored replies, add a fine rule and small muted notice under the signature. “Este correo se envió automáticamente. Si tienes alguna duda, puedes responder a este mensaje.” / “This email was sent automatically. If you have any questions, feel free to reply.” Omit for personal correspondence.
- Use at most one primary button per email. Use secondary text links where appropriate. No button is necessary for the monthly report. Grouping remains feature-specific. Interactive guides and general UX work remain outside scope.
- Preserve the previously chosen variants for other correspondence when resuming design review. Personal signature A, report signature B. Greeting style B for guests, existing owners and business partners, A for prospects and formal correspondence. Closing variant A for owners and partners, B for others. Report pagination A, formal document pagination B. Where exact variants are unavailable, check the original design conversation before extending beyond these examples.

## Future verification

Trace the actual consumers of reports/owner_report.pdf.twig, reports_v2/unit_report.pdf.twig and the payment request, monthly report controllers and email dispatcher. Test both languages, every matrix row, positive closing with negative monthly result, multi-page continuity, proof integrity, receipt routing and preview versus send behavior. Use synthetic data and local mail capture only.
