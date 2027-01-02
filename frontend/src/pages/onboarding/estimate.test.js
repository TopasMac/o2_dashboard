import { estimate, photographyCents } from './estimate';
import { simulationDocument } from './simulationPdf';

jest.mock('../../documents/renderPdf', () => ({}));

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

test.each([['', null, 'en', 'Quote needed'], ['0', 0, 'es', 'No se requiere'], ['123,45', 12345, 'es', 'MXN 123,45']])(
  'two towel sets per guest even with more bathrooms, photography %s', (input, fee, lang, label) => {
    const quote = estimate({ ...draft, photography_cents: photographyCents(input) }, catalog, prices, lang);
    expect(quote.lines.map(row => row.count)).toEqual([2, 4]);
    expect(quote).toMatchObject({ fee, total: 276000 + (fee || 0), test: true });
    const doc = simulationDocument(draft, catalog, lang, quote);
    const cards = doc.content[2].columns.map(card => card.table.body[0][0].stack[1].text);
    expect(cards).toEqual(['MXN 2.760,00', 'MXN 0,00', label, fee ? 'MXN 2.883,45' : 'MXN 2.760,00']);
    const output = JSON.stringify(doc.content);
    expect(output).toContain(lang === 'es' ? 'PRECIOS DE PRUEBA' : 'TEST PRICES');
    expect(output.includes('Photography requires a separate quote.')).toBe(fee === null);
    expect(output).toContain(lang === 'es' ? '1 ajustable, 1 plana y 2 fundas' : '1 fitted, 1 flat and 2 pillowcases');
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
  const label = lang === 'es' ? 'Artículos opcionales bajo pedido' : 'Optional items available on request';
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
  expect(pdf(row)).toContain('MXN 3.373,20');
  expect(pdf(row)).toContain(extra[lang]);
  expect(() => pdf({ ...draft, requested_items: [{ item_id: 201, qty: 1 }] })).toThrow(/selling price/);
  expect(() => pdf({ ...draft, requested_items: [{ item_id: 200, qty: 0 }] })).toThrow(/quantity/);
  expect(() => pdf({ ...draft, requested_items: [{ item_id: 86, qty: 1 }] })).toThrow(/unavailable/);
});

const supply = (id, qty = 1) => ({ ...item(id, { basis: 'unit', qty }), es: 'Artículo ' + id });
const each = (item_id, selling_cents) => ({ item_id, selling_cents, active: true, unit: 'each' });
const bundle = (id, cents, shared = 3, qty = 1) => ({
  ...each(id, cents), unit: 'set', set_name: 'Set ' + id,
  parts: [{ item_id: id, qty: 1 }, { item_id: shared, qty }],
});
const alternatives = [
  { ...supply(9), kind: 'group', en: 'Window covering', es: 'Cortina' },
  { ...supply(1), group_id: 9 }, { ...supply(2), group_id: 9 },
];
const pair = [bundle(1, 10000), bundle(2, 15000)];
const calculate = (rows, refs, lang = 'en') => estimate(draft, { rows }, { sets: {}, rows: refs }, lang);

const mixed = [alternatives[0], alternatives[1], { ...alternatives[2], procurement: 'on_request' }];
const options = [each(1, 10000), each(2, 15000)];

test.each(['en', 'es'])('a shared requirement cannot charge both Standard alternatives (%s)', lang => {
  for (const costs of [options, [...options].reverse(), [options[0]], []]) {
    expect(() => calculate(alternatives, costs, lang)).toThrow(/Multiple Standard alternatives.*Unit Amenities/);
  }
  expect(calculate(mixed, options, lang).total).toBe(10000);
  expect(calculate([mixed[0], { ...mixed[1], procurement: 'on_request' }, alternatives[2]], options, lang).total).toBe(15000);
  const group = { ...mixed[0], settings: { ...mixed[0].settings, rooms: ['bathroom'], basis: 'room', qty: 2 } };
  const rows = [group, ...mixed.slice(1)];
  const quote = calculate(rows, options, lang);
  expect(quote.lines).toHaveLength(1);
  expect(quote.lines[0]).toMatchObject({ name: mixed[1][lang], count: 6, amount: 60000 });
  expect(quote.total).toBe(60000);
  const explicit = estimate({ ...draft, requested_items: [{ item_id: 2, qty: 1 }] }, { rows }, { sets: {}, rows: options }, lang);
  expect(explicit).toMatchObject({ standardTotal: 60000, requestedTotal: 15000, total: 75000 });
  const pdf = JSON.stringify(simulationDocument(draft, { rows }, lang, quote).content);
  expect(pdf).toContain('MXN 600,00');
  expect(pdf).toContain(mixed[1][lang]);
  expect(pdf).not.toContain(mixed[2][lang]);
});

test('missing, inactive or backup prices cannot substitute the On request alternative', () => {
  for (const refs of [[], [{ ...options[0], active: false }], [{ ...options[0], second_option: true }]]) {
    expect(() => calculate(mixed, [...refs, options[1]])).toThrow(/selling price for Item 1/);
  }
  expect(calculate([...mixed.slice(0, 2), { ...alternatives[2], active: false }], options).total).toBe(10000);
});

test('inactive, inapplicable and entirely On request groups have no automatic charge', () => {
  const [group, a, b] = alternatives;
  for (const rows of [
    [{ ...group, active: false }, a, b],
    [{ ...group, settings: { ...group.settings, rooms: ['studio'] } }, a, b],
    [group, { ...a, procurement: 'on_request' }, mixed[2]],
  ]) {
    expect(calculate([...rows, supply(4)], [...options, each(4, 500)]).total).toBe(500);
  }
});

describe.each([false, true])('whole set coverage (reverse %s)', reverse => {
  const refs = reverse ? [...pair].reverse() : pair;
  test('blocks a residual that either set could supply', () => {
    expect(() => calculate([supply(1), supply(2), supply(3, 3)], refs))
      .toThrow(/Overlapping sets .*Set 1, Set 2.*1 × Item 3.*Costs/);
  });
  test('credits all forced purchases before checking the shared requirement', () => {
    const quote = calculate([supply(1), supply(2), supply(3, 2)], refs);
    expect(quote.total).toBe(25000);
    expect(quote).toEqual(calculate([supply(1), supply(2), supply(3, 2)], [...refs].reverse()));
    expect(quote.lines.map(line => line.count)).toEqual([1, 1]);
    expect(calculate([supply(1, 2), supply(2), supply(3, 3)], refs).total).toBe(35000);
    expect(calculate([supply(1, 2), supply(3)], refs).total).toBe(20000);
  });
  test('takes component quantities into account and ignores inactive and backup suppliers', () => {
    const multi = refs.map(ref => ref.item_id === 1 ? bundle(1, 10000, 3, 2) : ref);
    expect(calculate([supply(1), supply(2), supply(3, 3)], multi).total).toBe(25000);
    const single = multi.map(ref => ref.item_id === 2 ? { ...ref, active: false } : ref);
    expect(calculate([supply(1), supply(3, 3)], [...single, { ...pair[1], second_option: true }]).total).toBe(20000);
  });
});

test('independent sets, split sets and multipacks retain per-sale prices and quantities', () => {
  const costs = [bundle(1, 10000, 3, 2), bundle(2, 15000, 4), { ...each(5, 1001), package_qty: 3 },
    { ...each(6, 800), parts: [{ item_id: 6, qty: 2, selling_cents: 300 }, { item_id: 7, qty: 1, selling_cents: 200 }] }];
  const quote = calculate([supply(1), supply(2), supply(3, 3), supply(4, 2), supply(5, 2), supply(6), supply(7, 2)], costs);
  expect(quote.total).toBe(52702);
});

test.each(['en', 'es'])('adjusted Standard sets and exclusions reach the %s report', lang => {
  const edited = { ...draft, photography_cents: 12550, standard_adjustments: [
    { item_id: 86, unit: 'set', qty: 3 }, { item_id: 136, unit: 'set', qty: 0 },
  ] };
  const quote = estimate(edited, catalog, prices, lang);
  expect(quote.total).toBe(246550);
  expect(quote.lines).toHaveLength(1);
  expect(quote.lines[0]).toMatchObject({ count: 3, price: 78000, amount: 234000 });
  const pdf = JSON.stringify(simulationDocument(edited, catalog, lang, quote).content);
  expect(pdf).toContain(lang === 'es' ? 'Ajustada' : 'Adjusted');
  expect(pdf).toContain('2.465,50');
  expect(pdf).not.toMatch(/Towel set|Juego de toallas/);
  const without = estimate({ ...edited, standard_adjustments: edited.standard_adjustments.map(l => ({ ...l, qty: 0 })) }, catalog, prices, lang);
  expect(without.total).toBe(12550);
  expect(without.lines).toHaveLength(0);
  expect(estimate(draft, catalog, prices, lang).total).toBe(276000);
});

test('a set adjustment never transfers to an individual item, and invalid edits cannot be quoted', () => {
  const rows = [supply(66)];
  const adjustment = { item_id: 66, unit: 'set', qty: 0 };
  const quote = (change) => estimate({ ...draft, standard_adjustments: [change] }, { rows }, { sets: {}, rows: [each(66, 15000)] }, 'en');
  expect(quote(adjustment).total).toBe(15000);
  for (const qty of ['', -1, 1.2, 10000]) expect(() => quote({ ...adjustment, unit: 'each', qty })).toThrow(/quantity/);
});

test.each(['en', 'es'])('whole towel prices cover individual requirements exactly once (%s)', lang => {
  const singles = [each(136, 22000), each(138, 9000)];
  const rows = [...prices.rows, ...singles];
  for (const order of [rows, [...rows].reverse()]) {
    const quote = estimate(draft, catalog, { ...prices, rows: order }, lang);
    expect(quote.lines.map(line => line.amount)).toEqual([156000, 120000]);
    expect(quote.total).toBe(276000);
  }
});

test.each(['en', 'es'])('Standard towels always require a current whole set (%s)', lang => {
  const towel = prices.rows[2];
  const singles = [each(136, 22000), each(138, 9000)];
  for (const rows of [singles, [...singles, { ...towel, active: false }],
    [...singles, { ...towel, second_option: true }], [{ ...towel, selling_cents: null }],
    [{ ...towel, unit: 'each', parts: singles }], [{ ...towel, parts: towel.parts.slice(0, 1) }]]) {
    for (const editing of [true, false]) {
      expect(() => estimate({ ...draft, standard_adjustments: [{ item_id: 136, unit: 'set', qty: 0 }] },
        { rows: [supply(136), supply(138)] }, { sets: {}, rows }, lang, { editing })).toThrow(/Towels.*Costs/);
    }
  }
  const handOnly = { rows: [{ ...supply(136), procurement: 'on_request' }, supply(138)] };
  expect(() => estimate(draft, handOnly, { sets: {}, rows: singles }, lang)).toThrow(/Towels.*Costs/);
  expect(estimate(draft, handOnly, prices, lang).lines).toMatchObject([{ unit: 'set', count: 4, amount: 120000 }]);
});

test('an explicit On request bath towel uses the individual price in either order', () => {
  const supplies = { rows: catalog.rows.map(row => [136, 138].includes(row.id)
    ? { ...row, procurement: 'on_request' } : row) };
  const request = { ...draft, requested_items: [{ item_id: 136, qty: 1 }] };
  const rows = [...prices.rows, each(136, 22000)];
  for (const order of [rows, [...rows].reverse()]) {
    const quote = estimate(request, supplies, { ...prices, rows: order }, 'en');
    expect(quote.requestedTotal).toBe(22000);
  }
});

test.each([[136, 138], [86, 90]])('a Standard component cannot use an unavailable reference %i', (id, component) => {
  for (const rows of [[supply(component)], [{ ...supply(id), active: false }, supply(component)]]) {
    expect(() => estimate(draft, { rows }, prices, 'en')).toThrow(/active purchasing reference/);
  }
});
