import pdfMake from 'pdfmake/build/pdfmake';
import fonts from 'pdfmake/build/vfs_fonts';
import { simulationRooms } from './simulation';

const teal = '#176A63';
const ink = '#193634';
const muted = '#536C6A';
const copy = {
  en: {
    title: 'Property equipment guide', heading: 'OWNER GUIDE', studio: 'Studio',
    bedrooms: ['bedroom', 'bedrooms'], guests: ['guest', 'guests'], baths: ['full bath', 'full baths'],
    half: ['half bath', 'half baths'], seats: ['dining seat', 'dining seats'],
    essential: 'Essentials', optional: 'Optional', page: 'Page', of: 'of',
    note: 'Essential quantities are minimums. Optional quantities are suggestions. Items joined by “or” share one minimum.',
    footer: 'Preliminary estimate for the owner. Items supplied by HausIn are excluded.',
  },
  es: {
    title: 'Guía de equipamiento', heading: 'GUÍA PARA PROPIETARIOS', studio: 'Estudio',
    bedrooms: ['recámara', 'recámaras'], guests: ['huésped', 'huéspedes'], baths: ['baño completo', 'baños completos'],
    half: ['medio baño', 'medios baños'], seats: ['asiento de comedor', 'asientos de comedor'],
    essential: 'Esenciales', optional: 'Opcionales', page: 'Página', of: 'de',
    note: 'Las cantidades esenciales son mínimas y las opcionales, sugeridas. Las alternativas comparten un mínimo.',
    footer: 'Estimación preliminar para el propietario. Se excluyen los artículos que aporta HausIn.',
  },
};

function summary(layout, t, compact = false) {
  const units = (n, forms) => n + ' ' + forms[n === 1 ? 0 : 1];
  return [layout.bedroom ? units(layout.bedroom, t.bedrooms) : t.studio,
    units(layout.pax, t.guests), units(layout.bathroom, t.baths),
    !compact && layout.half_bath && units(layout.half_bath, t.half),
    !compact && layout.dining && units(layout.dining_seats, t.seats)].filter(Boolean).join('   ·   ');
}

function section(room, t) {
  const mixed = room.essential.length > 0 && room.optional.length > 0;
  const rows = [];
  for (const kind of ['essential', 'optional']) {
    const required = kind === 'essential';
    const color = required ? teal : '#775227';
    if (mixed) {
      rows.push([{ text: t[kind], colSpan: 2, fillColor: required ? '#E2F1EE' : '#F7F0E5',
        color, bold: true, fontSize: 9.5, margin: [0, 0.5] }, {}]);
    }
    for (const item of room[kind]) {
      rows.push([{ text: item.name }, { text: String(item.count), color, bold: true, alignment: 'right' }]);
    }
  }
  // Count headings in the column height and keep each with its first item.
  let height = Math.ceil(rows.length / 3);
  while (mixed && (room.essential.length + 2) % height === 0) height++;
  const title = [{ text: room.title, bold: true, fontSize: 12 }];
  if (room.details) title.push({ text: '  ·  ' + room.details, color: muted, fontSize: 10 });
  const requiredOnly = room.essential.length > 0;
  if (!mixed) title.push({ text: '  ·  ' + (requiredOnly ? t.essential : t.optional),
    color: requiredOnly ? teal : '#775227', bold: true, fontSize: 9.5 });
  const body = [[{ text: title, colSpan: 6, margin: [0, 1],
    fillColor: mixed ? undefined : requiredOnly ? '#E2F1EE' : '#F7F0E5' }, {}, {}, {}, {}, {}]];
  for (let i = 0; i < height; i++) {
    body.push([0, 1, 2].flatMap(column => {
      const pair = rows[column * height + i];
      if (!pair) return ['', ''];
      const [name, count] = pair;
      name.border = [column > 0, true, false, true];
      if (!name.colSpan) count.border = [false, true, false, true];
      return pair;
    }));
  }
  return {
    margin: [0, 4, 0, 0], fontSize: 9,
    table: { widths: ['*', 16, '*', 16, '*', 16], headerRows: 1,
      keepWithHeaderRows: body.length <= 34 ? body.length - 1 : 3, dontBreakRows: true, body },
    layout: {
      defaultBorder: false,
      hLineWidth: i => i >= 1 ? 0.5 : 0, hLineColor: () => '#DBE4E3',
      vLineWidth: i => i === 2 || i === 4 ? 0.75 : 0, vLineColor: () => '#B1C9C6',
      paddingLeft: i => i % 2 ? 1 : 4, paddingRight: i => i % 2 ? 4 : 1,
      paddingTop: () => 0.5, paddingBottom: () => 0.5,
    },
  };
}

const estimateText = {
  en: {
    title: 'Onboarding cost estimate', heading: 'ONBOARDING', client: 'Prepared for ',
    note: 'Prices in Mexican pesos (MXN). Standard quantities are based on the property layout and sleeping arrangements.',
    fields: ['Standard supplies', 'Qty', 'Unit price', 'Amount'], photo: 'Professional photography',
    request: 'On request', extras: 'On request subtotal', included: 'Subtotal with photography',
    supplies: 'Standard supplies subtotal', combined: 'Estimated total including On request items',
    pending: 'Pending quote', subtotal: 'Total excluding photography', total: 'Estimated total',
    footer: 'Preliminary estimate. Prices may change before purchase.', test: 'SAMPLE · TEST PRICES',
  },
  es: {
    title: 'Estimación de costos de incorporación', heading: 'INCORPORACIÓN', client: 'Preparado para ',
    note: 'Precios en pesos mexicanos (MXN). Las cantidades estándar se basan en la distribución de la propiedad y las camas.',
    fields: ['Suministros estándar', 'Cant.', 'Precio unitario', 'Importe'], photo: 'Fotografía profesional',
    request: 'Bajo pedido', extras: 'Subtotal bajo pedido', included: 'Subtotal con fotografía',
    supplies: 'Subtotal de suministros estándar', combined: 'Total estimado con artículos bajo pedido',
    pending: 'Por cotizar', subtotal: 'Total sin fotografía', total: 'Total estimado',
    footer: 'Estimación preliminar. Los precios pueden cambiar antes de la compra.', test: 'EJEMPLO · PRECIOS DE PRUEBA',
  },
};

function estimateBody(draft, quote, t, language) {
  const format = new Intl.NumberFormat(language === 'es' ? 'es-MX' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amount = cents => '$' + format.format(cents / 100);
  const right = text => ({ text, alignment: 'right' });
  const photo = quote.fee === null ? t.pending : quote.fee === 0 ? '-' : amount(quote.fee);
  const hasRequests = quote.requested.length > 0;
  const totalLabel = quote.fee === null ? t.subtotal : hasRequests ? t.combined : t.total;
  const inline = (text, detail) => ({ text: [
    { text: String(text), bold: true },
    ...(detail ? [{ text: '  (' + detail + ')', color: muted, fontSize: 7.4 }] : []),
  ] });
  const sectionTable = (title, lines) => ({
    margin: [0, 0, 0, 0], fontSize: 9,
    table: { widths: ['*', 88, 61, 60], headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true, body: [
      [title, ...t.fields.slice(1)].map((text, i) => ({ text, bold: true, alignment: i > 1 ? 'right' : 'left', color: '#FFFFFF', fillColor: teal })),
      ...lines.map(line => [inline(line.name, line.contents), inline(line.count, line.rule), right(amount(line.price)), right(amount(line.amount))]),
    ] }, layout: costLayout,
  });
  const sumRow = (label, cents, final = false) => {
    const style = { bold: true, fontSize: final ? 11 : 10, fillColor: '#E2F1EE' };
    return [{ ...style, text: label }, { ...style, ...right(amount(cents)) }];
  };
  const summaryTable = body => ({ unbreakable: true, table: { widths: ['*', 105], body }, layout: costLayout });
  const total = sumRow(totalLabel + ' (MXN)', quote.total, true);
  return [
    ...(quote.test ? [{ text: t.test, color: '#975000', bold: true, margin: [0, 0, 0, 8] }] : []),
    { text: t.title, fontSize: 22, bold: true },
    { text: t.client + draft.client_name.trim(), margin: [0, 8, 0, 2], color: muted, fontSize: 11 },
    { text: draft.name.trim(), bold: true, fontSize: 14 },
    { text: summary(draft.layout, t, true), color: teal, margin: [0, 5, 0, 18], fontSize: 11 },
    sectionTable(t.fields[0], quote.lines),
    summaryTable([
      [{ text: t.photo, bold: true }, right(photo)],
      hasRequests ? sumRow(quote.fee ? t.included : t.supplies, quote.standardTotal) : total,
    ]),
    ...(hasRequests ? [
      { ...sectionTable(t.request, quote.requested), margin: [0, 12, 0, 0] },
      summaryTable([sumRow(t.extras, quote.requestedTotal), total]),
    ] : []),
    { text: t.note, margin: [0, 16, 0, 0], lineHeight: 1.3, color: muted },
  ];
}

const costLayout = {
  vLineWidth: () => 0, hLineWidth: i => i ? 0.5 : 0, hLineColor: () => '#DCE8E6',
  paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 6, paddingBottom: () => 6,
};

export function simulationDocument(draft, catalog, language, quote) {
  const t = quote ? { ...copy[language], ...estimateText[language] } : copy[language];
  const rooms = quote ? null : simulationRooms(draft, catalog, language);
  if (!quote && !rooms.length) throw new Error('No applicable items');
  return {
    info: { title: t.title, author: 'HausIn' },
    pageSize: 'A4', pageMargins: [36, 58, 36, 52],
    defaultStyle: { fontSize: 9.5, color: ink },
    header: () => ({
      margin: [36, 20, 36, 0],
      columns: [
        { text: 'HausIn', fontSize: 19, bold: true, color: teal },
        { text: t.heading, alignment: 'right', color: muted, characterSpacing: 1.5, fontSize: 8, margin: [0, 7, 0, 0] },
      ],
    }),
    footer: (page, pages) => ({
      margin: [36, 10, 36, 0], color: muted, fontSize: 8.5,
      columns: [{ text: t.footer }, { text: [t.page, page, t.of, pages].join(' '), width: 75, alignment: 'right' }],
    }),
    content: quote ? estimateBody(draft, quote, t, language) : [
      { text: t.title, fontSize: 23, bold: true },
      ...(draft.name.trim() ? [{ text: draft.name.trim(), fontSize: 14, margin: [0, 3, 0, 0] }] : []),
      { text: summary(draft.layout, t), color: teal, fontSize: 11, bold: true, margin: [0, 5, 0, 6] },
      { text: t.note, color: muted, lineHeight: 1.2, margin: [0, 0, 0, 3] },
      ...rooms.map(room => section(room, t)),
    ],
  };
}

export function renderSimulation(draft, catalog, language, quote) {
  const definition = simulationDocument(draft, catalog, language, quote);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('PDF generation timed out')), 30000);
    pdfMake.createPdf(definition, undefined, undefined, fonts).getBlob(blob => {
      clearTimeout(timeout);
      resolve(blob);
    });
  });
}
