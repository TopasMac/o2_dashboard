import { estimate, photographyCents } from './estimate';
import { simulationDocument } from './simulationPdf';

jest.mock('pdfmake/build/pdfmake', () => ({}));
jest.mock('pdfmake/build/vfs_fonts', () => ({}));

const draft = { client_name: 'Client', name: 'Property', layout: { bedroom: 1, bathroom: 3, pax: 2 },
  beds: { 'bedroom:1': { king: 1, sofa_bed: 2 } } };
const item = (id, settings) => ({ id, kind: 'item', en: 'Item ' + id, procurement: 'standard', active: true,
  settings: { types: [], rooms: [], qty: 2, ...settings } });
const catalog = { rows: [
  item(136, { basis: 'guest' }), item(138, { basis: 'room', rooms: ['bathroom'] }),
  ...[86, 90, 85].map(id => item(id, { basis: 'bed', beds: { king: id === 85 ? 4 : 2, sofa_bed: 2 } })),
  { ...item(11, { basis: 'unit' }), procurement: 'request' },
] };
const prices = { sets: { 86: { size: 'King', flat: 90 } }, rows: [
  { item_id: 86, active: true, second_option: true, selling_cents: 1 },
  { item_id: 86, active: true, unit: 'set', selling_cents: 78000 },
  { item_id: 136, active: true, unit: 'set', provider: 'TEST · Sample', package_qty: 2,
    selling_cents: 30000, parts: [{ item_id: 136, qty: 1 }, { item_id: 138, qty: 1 }] },
] };

test.each([['', null, 'en', 'Pending quote'], ['0', 0, 'es', '-'], ['123,45', 12345, 'es', '$123.45']])(
  'two towel sets per guest even with more bathrooms, photography %s', (input, fee, lang, label) => {
    const quote = estimate({ ...draft, photography_cents: photographyCents(input) }, catalog, prices, lang);
    expect(quote.lines.map(row => row.count)).toEqual([2, 4]);
    expect(quote).toMatchObject({ fee, total: 276000 + (fee || 0), test: true });
    const doc = simulationDocument(draft, catalog, lang, quote);
    expect(doc.content.filter(node => node.table)[1].table.body[0][1].text).toBe(label);
  });

test('invalid fees and missing current prices cannot create an understated quote', () => {
  for (const value of ['-1', '5.005', 'bad', '42949673']) expect(photographyCents(value)).toBeNaN();
  expect(() => estimate(draft, catalog, { ...prices, rows: prices.rows.slice(0, 1) }, 'en')).toThrow(/King/);
});

test('compact layout includes kitchen towels by default and respects a known absence of cooking facilities', () => {
  const supplies = { rows: [...catalog.rows, item(66, { basis: 'unit', rooms: ['kitchen', 'kitchenette'] })] };
  const costs = { ...prices, rows: [...prices.rows, { item_id: 66, active: true, unit: 'each', selling_cents: 3000 }] };
  const layout = { ...draft.layout, half_bath: null, cooking: null };
  expect(estimate({ ...draft, layout }, supplies, costs, 'en').total).toBe(282000);
  expect(estimate({ ...draft, layout: { ...layout, cooking: 'none' } }, supplies, costs, 'en').total).toBe(276000);
  const doc = simulationDocument({ ...draft, layout: { ...layout, dining: 1, dining_seats: 4, half_bath: 1 } },
    supplies, 'en', estimate(draft, supplies, costs, 'en'));
  expect(JSON.stringify(doc.content)).not.toMatch(/dining seats|half bath/);
});

test.each(['en', 'es'])('only selected extras contribute to the %s report and manual quantities are identified', lang => {
  const extra = { ...item(200, { basis: 'guest' }), en: 'Cushion', es: 'Cojín', procurement: 'on_request' };
  const supplies = { rows: [...catalog.rows, extra, { ...extra, id: 201, en: 'Fan', es: 'Ventilador' }] };
  const costs = { ...prices, rows: [...prices.rows,
    { item_id: 200, unit: 'each', active: true, selling_cents: 11555 },
    { item_id: 201, active: false, selling_cents: 1, second_option: true }] };
  const label = lang === 'es' ? 'Bajo pedido' : 'On request';
  const pdf = row => JSON.stringify(simulationDocument(row, supplies, lang, estimate(row, supplies, costs, lang)).content);
  expect(pdf(draft)).not.toContain(label);
  const row = { ...draft, photography_cents: 100, requested_items: [
    { item_id: 200, qty: 4, quote_cents: 1 }, { item_id: 201, qty: 3, quote_cents: 5000 },
  ] };
  const quote = estimate(row, supplies, costs, lang);
  expect(quote).toMatchObject({ standardTotal: 276100, requestedTotal: 61220, total: 337320 });
  expect(quote.lines[0].contents).toBe(lang === 'es' ? '1 ajustable, 1 plana, 2 fundas de almohada' : '1 fitted, 1 flat, 2 pillowcases');
  expect(quote.lines[1].contents).toBe(lang === 'es' ? '1 baño, 1 manos' : '1 bath, 1 hand');
  expect(quote.requested[0].rule).toBe(lang === 'es' ? '2 por huésped' : '2 per guest');
  expect(quote.requested[1].rule).toBe(lang === 'es' ? 'a solicitud' : 'as requested');
  expect(pdf(row)).toContain(label);
  expect(pdf(row)).toContain('$3,373.20');
  expect(pdf(row)).toContain(extra[lang]);
  expect(() => pdf({ ...draft, requested_items: [{ item_id: 201, qty: 1 }] })).toThrow(/selling price/);
  expect(() => pdf({ ...draft, requested_items: [{ item_id: 200, qty: 0 }] })).toThrow(/quantity/);
  expect(() => pdf({ ...draft, requested_items: [{ item_id: 86, qty: 1 }] })).toThrow(/unavailable/);
});
