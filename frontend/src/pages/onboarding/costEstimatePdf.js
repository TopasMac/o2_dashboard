import { amount, cells, colors, equalColumns, heading, panel, right, width } from '../../documents/hausinPdf';
import { unitLabel } from './equipmentGuidePdf';

const { teal, muted, amber, mint, sand, ivory, slate, fog } = colors;
const mxn = cents => 'MXN ' + amount(cents);
const note = text => ({ text, color: muted, fontSize: 8.5, margin: [0, 5, 0, 0] });

function card(label, value, fill, color) {
  return panel({ stack: [
    { text: label, fontSize: 8.5, color: muted },
    { text: value, color, fontSize: value.length > 15 ? 9 : 11.5, bold: true, margin: [0, 8, 0, 0] },
  ] }, fill, 8, 11);
}

function itemCell({ name, contents }, es) {
  if (!contents) return { text: name };
  // Only abbreviate the known set descriptions. Retain custom bundles verbatim.
  const detail = contents
    .replace(/^1 fitted, 1 flat, (\d+ pillowcases?)$/, '1 fitted, 1 flat and $1')
    .replace(/^1 ajustable, 1 plana, (\d+ fundas?) de almohada$/, '1 ajustable, 1 plana y $1')
    .replace(/^1 bath, 1 hand$/, '1 bath and 1 hand')
    .replace(/^1 baño, 1 manos$/, '1 de baño y 1 de manos');
  const label = es ? name.replace(/^Juego de sábanas · /, 'Sábanas ') : name.replace(/^Sheet set · (.+)$/, '$1 sheet set');
  return { text: [label, { text: '  (' + detail + ')', color: muted, fontSize: 8.3 }] };
}

function itemTable(title, items, subtotal, es, optional = false) {
  const labels = es ? ['Concepto', 'Cant.', 'Criterio', 'Precio unitario', 'Importe (MXN)']
    : ['Item', 'Qty', 'Basis', 'Unit price', 'Amount (MXN)'];
  const caption = optional ? (es ? 'Subtotal de opcionales' : 'Optional items subtotal')
    : (es ? 'Subtotal de esenciales' : 'Essential items subtotal');
  const color = optional ? amber : teal;
  // Reserve space for the widest quantity and MXN values before allocating
  // the remaining width to the wrapping description. Include all five cell gutters.
  const moneyWidth = cents => Array.from(amount(cents)).reduce((sum, c) => sum + (/\d/.test(c) ? 6.8 : 3.4), 0);
  const qty = Math.max(30, ...items.map(item => String(item.count).length * 7));
  const unit = Math.max(72, ...items.map(item => moneyWidth(item.price)));
  const total = Math.max(81, moneyWidth(subtotal), ...items.map(item => moneyWidth(item.amount)));
  const description = width - 5 * 12 - qty - 86 - unit - total;
  // Long bundles can exceed a whole page. pdfmake drops oversized unbreakable rows.
  const allowSplit = items.some(({ name, contents = '', rule = '' }) =>
    name.length + (contents || '').length > 400 || rule?.length > 200 || /[\r\n]/.test(name + contents + rule));
  const header = labels.map((text, i) => ({
    text, bold: true, fontSize: 8, color, fillColor: optional ? sand : mint,
    alignment: i === 0 || i === 2 ? 'left' : 'right',
  }));
  const rows = items.map(item => [
    itemCell(item, es), right(String(item.count)), { text: item.rule, fontSize: 8.5, color: muted },
    right(amount(item.price)), right(amount(item.amount)),
  ]);
  const sum = [
    { text: caption, colSpan: 4, bold: true, fillColor: ivory }, {}, {}, {},
    { ...right(amount(subtotal)), bold: true, fillColor: ivory },
  ];
  return {
    margin: [0, 18, 0, 0],
    layout: { ...cells(6, 6), hLineWidth: i => i > 2 && i <= rows.length + 1 ? 0.5 : 0, hLineColor: () => colors.line },
    table: {
      widths: [description, qty, 86, unit, total], headerRows: 2,
      keepWithHeaderRows: allowSplit ? 0 : 1, dontBreakRows: !allowSplit,
      body: [[{ ...heading(title, color), colSpan: 5 }, {}, {}, {}, {}], header, ...rows, sum],
    },
  };
}

export function costEstimate(layout, quote, es, property, prepared) {
  const { fee, total, requestedTotal, requested, lines } = quote;
  // The existing quote includes photography exactly once in standardTotal.
  const supplies = quote.standardTotal - (fee ?? 0);
  const pending = fee === null;
  const photo = pending ? (es ? 'Por cotizar' : 'Quote needed') : fee === 0 ? (es ? 'No se requiere' : 'Not required') : mxn(fee);
  const essential = es ? 'Artículos esenciales' : 'Essential items';
  const guests = es ? ['huésped', 'huéspedes'] : ['guest', 'guests'];
  const baths = es ? ['baño completo', 'baños completos'] : ['full bath', 'full baths'];
  const summary = [
    unitLabel(layout.bedroom, es),
    layout.pax + ' ' + guests[layout.pax === 1 ? 0 : 1],
    layout.bathroom + ' ' + baths[layout.bathroom === 1 ? 0 : 1],
  ].join('   ·   ');
  const totalLabel = pending ? 'Subtotal' : (es ? 'Total estimado' : 'Estimated total');
  const withOptions = requested.length ? (es ? ' con todos los artículos opcionales' : ' with all optional items') : '';
  return [
    equalColumns([property, { ...right(quote.test ? (es ? 'MUESTRA  ·  PRECIOS DE PRUEBA' : 'SAMPLE  ·  TEST PRICES') : ''),
      fontSize: 8, color: amber, bold: true, margin: [0, 6, 0, 0] }]),
    { ...equalColumns([{ text: prepared }, { ...right(summary), color: muted }], 10), fontSize: 9, margin: [0, 5, 0, 16] },
    equalColumns([
      card(essential, mxn(supplies), '#EFF6F5', teal),
      card(es ? 'Artículos opcionales' : 'Optional items', mxn(requestedTotal), ivory, amber),
      card(es ? 'Sesión fotográfica' : 'Photography', photo, fog, slate),
      card('Total', mxn(total), '#DCEFEB', teal),
    ], 6),
    ...(lines.length ? [itemTable(essential, lines, supplies, es)] : []),
    ...(requested.length ? [itemTable(es ? 'Artículos opcionales bajo pedido' : 'Optional items available on request', requested, requestedTotal, es, true)] : []),
    { unbreakable: true, margin: [0, 22, 0, 0], stack: [
      heading(es ? 'Sesión fotográfica profesional' : 'Professional photography'),
      { ...panel({ columns: [
        { text: fee ? (es ? '1 sesión en la propiedad' : '1 on-site photo session') : photo },
        { ...right(pending ? '—' : mxn(fee)), bold: true },
      ] }, fog), margin: [0, 7, 0, 16] },
      panel({ columns: [
        { text: totalLabel + withOptions, fontSize: 10 },
        { ...right(mxn(total)), width: 'auto', fontSize: 13 },
      ], color: '#FFFFFF', bold: true }, teal, 10, 10),
      ...(pending ? [{ ...note(es ? 'La fotografía se cotiza por separado.' : 'Photography requires a separate quote.'), bold: true, color: amber }] : []),
      { ...heading(es ? 'Sobre este presupuesto' : 'About this estimate'), margin: [0, 18, 0, 0] },
      quote.excluded || lines.some(line => line.adjusted)
        ? note(es ? 'La selección y las cantidades se ajustaron para este presupuesto. Los precios se expresan en pesos mexicanos.'
          : 'Items and quantities were adjusted for this estimate. All prices are in Mexican pesos.')
        : note(es ? 'Las cantidades se basan en la distribución y las camas de la propiedad. Los precios se expresan en pesos mexicanos.'
        : 'Quantities reflect the property layout and sleeping arrangements. All prices are in Mexican pesos.'),
      note(es ? 'Este presupuesto es preliminar. Los precios pueden cambiar antes de la compra.'
        : 'This estimate is preliminary. Prices may change before purchase.'),
    ] },
  ];
}
