/** @jest-environment node */
import fs from 'fs';
import setAdjustments from './__fixtures__/setAdjustments.json';
import pdfMake from 'pdfmake/build/pdfmake';
import { amount, margin, width } from '../../documents/hausinPdf';
import { estimate as calculate } from './estimate';
import { simulationDocument } from './simulationPdf';

const fonts = { Inter: { normal: 'Regular.woff', bold: 'Semibold.woff' } };
const font = weight => fs.readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`), 'base64');
const files = { 'Regular.woff': font(400), 'Semibold.woff': font(600) };
const hausin = 'data:image/png;base64,' + fs.readFileSync('src/documents/hausin.png', 'base64');
const compact = text => text.replace(/\s/g, '');
const edge = margin + width;

async function render(draft, rows, language, quote) {
  const definition = simulationDocument(draft, { rows }, language, quote);
  const pdf = pdfMake.createPdf({ ...definition, images: { hausin } }, undefined, fonts, files);
  // pdfmake 0.2 exposes the final line boxes alongside the bytes in its internal flush callback.
  const { bytes, pages } = await new Promise(resolve => {
    pdf._createDoc({}, doc => pdf._flushDoc(doc, (bytes, pages) => resolve({ bytes, pages })));
  });
  expect(bytes.toString('base64').length).toBeLessThanOrEqual(1400000);
  return pages.map((page, index) => {
    const lines = page.items.filter(entry => entry.type === 'line').map(({ item }) => ({
      size: item.inlines[0].fontSize, x: item.x, end: item.x + item.getWidth(), y: item.y, bottom: item.y + item.getHeight(),
      text: item.inlines.map(i => i.text).join(''),
    })).filter(line => line.text.trim());
    const invalid = lines.filter(l => l.x < margin - 0.01 || l.end > edge + 0.01 ||
      !(l.y >= 18 && l.bottom <= 63 || l.y >= 73 && l.bottom <= 787.9 || l.y >= 795 && l.bottom <= 841.89));
    expect(invalid).toEqual([]);
    const collisions = lines.filter((l, i) => lines.slice(i + 1).some(r =>
      Math.min(l.bottom, r.bottom) - Math.max(l.y, r.y) > 0.1 && Math.min(l.end, r.end) - Math.max(l.x, r.x) > 0.1));
    expect(collisions).toEqual([]);
    expect(lines.some(l => l.y < 63 && l.text.includes(draft.name.slice(0, 25)))).toBe(true);
    expect(lines.some(l => l.y >= 795 && l.text === `${index + 1} / ${pages.length}`)).toBe(true);
    return lines.filter(l => l.y >= 73 && l.y < 788);
  });
}

const reference = 'Residencias_Playa_del_Carmen_Torre_Norte_1203';
const kit = 'Kit_de_equipamiento_para_departamento_de_dos_recamaras_con_cocina_completa';
const draft = { name: reference, client_name: 'Andrea García', beds: { 'studio:1': { king: 1 } },
  layout: { bedroom: 0, bathroom: 1, pax: 2, outdoor: 'both', rooftop: 1, cooking: 'kitchenette', dining: 0 } };
const maxDraft = { ...draft, name: reference.padEnd(120, 'W'), client_name: 'María-José Álvarez_'.padEnd(160, 'Ñ') };
const item = (name, id, optional = false) => ({
  id, kind: 'item', en: name, es: name, active: true, settings: { basis: 'room', rooms: ['kitchenette'],
    types: [], qty: optional ? 17 : 23, classification: optional ? 'optional' : 'essential' },
});
const textOf = lines => compact(lines.map(l => l.text).join(''));
const line = (name, contents = '', count = 2, price = 78000) =>
  ({ name, contents, rule: '2 per bed', count, price, amount: count * price });
function estimate(lines, requested = [], fee = 0) {
  const sum = rows => rows.reduce((n, row) => n + row.amount, 0);
  const standardTotal = sum(lines) + (fee ?? 0);
  const requestedTotal = sum(requested);
  return { test: true, lines, requested, fee, standardTotal, requestedTotal, total: standardTotal + requestedTotal };
}

describe.each(['en', 'es'])('real onboarding PDFs (%s)', language => {
  test('mixed procurement prints the adjusted sheet set and excludes the zero towel set', async () => {
    const rows = [86, 90, 136, 138].map(id => ({ ...item('Item ' + id, id),
      procurement: [90, 138].includes(id) ? 'standard' : 'on_request' }));
    const costs = { sets: { 86: { size: 'King', flat: 90 } }, rows: [
      { item_id: 86, active: true, unit: 'set', selling_cents: 78000 },
      { item_id: 136, active: true, unit: 'set', selling_cents: 30000,
        parts: [{ item_id: 136, qty: 1 }, { item_id: 138, qty: 1 }] },
    ] };
    const quote = calculate({ ...draft, standard_adjustments: setAdjustments }, { rows }, costs, language);
    expect(quote.total).toBe(234000);
    const text = textOf((await render(draft, rows, language, quote)).flat());
    expect(text).toContain(language === 'es' ? 'Ajustada' : 'Adjusted');
    expect(text).toContain('2.340,00');
    expect(text).not.toMatch(/Towelset|Juegodetoallas/);
  });

  test('zero Standard quantities are absent from the rendered report', async () => {
    const rows = [item('ExcludedProduct', 330), item('IncludedProduct', 331)].map(row => ({ ...row, procurement: 'standard' }));
    const costs = { sets: {}, rows: rows.map(row => ({ item_id: row.id, active: true, unit: 'each', selling_cents: 15000 })) };
    const changes = [{ item_id: 330, qty: 0, unit: 'each' }, { item_id: 331, qty: 3, unit: 'each' }];
    const quote = calculate({ ...draft, standard_adjustments: changes }, { rows }, costs, language);
    const text = textOf((await render(draft, rows, language, quote)).flat());
    expect(text).not.toContain('ExcludedProduct');
    expect(text).toContain('IncludedProduct');
    expect(text).toContain(language === 'es' ? 'Ajustada' : 'Adjusted');
    expect(text).toContain('450,00');
  });

  test.each([[reference, kit], ['Sumatra', 'Lamp']])('keeps both sides visible for %s', async (name, label) => {
    const property = { ...draft, name };
    const guide = await render(property, [item(label, 500)], language);
    const cost = await render(property, [], language, estimate([line(label)]));
    for (const pages of [guide, cost]) {
      expect(pages).toHaveLength(1);
      const text = textOf(pages[0]);
      for (const value of [name, draft.client_name, label]) expect(text).toContain(compact(value));
    }
    const at = value => cost[0].find(l => l.text === value);
    expect(at('780,00').end).toBeCloseTo(edge - 99);
    expect(at('1.560,00').end).toBeCloseTo(edge - 6);
    expect(at('780,00').y).toBe(at('1.560,00').y);
  });

  test('wraps both equipment lists and a group spanning pages', async () => {
    const group = { ...item('Choices', 600), kind: 'group' };
    const rows = Array.from({ length: 50 }, (_, i) => ({
      ...item(('Equipo-' + i + '_').padEnd(120, 'W'), 700 + i, i % 2 === 1 && i >= 20),
      group_id: i < 20 ? group.id : null,
    }));
    const pages = await render(maxDraft, [group, ...rows], language);
    expect(pages.length).toBeGreaterThan(1);
    const all = pages.flat();
    for (const value of [maxDraft.name, maxDraft.client_name]) expect(textOf(all)).toContain(compact(value));
    const left = all.filter(l => l.x < margin + width / 2);
    const right = all.filter(l => l.x > margin + width / 2);
    for (const row of rows) {
      const side = row.settings.qty === 23 ? left : right;
      expect(textOf(side.filter(l => l.size === 8.3 && !['17', '23'].includes(l.text)))).toContain(row.en);
    }
    expect(left.filter(l => l.text === '23')).toHaveLength(16);
    expect(right.filter(l => l.text === '17')).toHaveLength(15);
    for (const page of pages) expect(page.some(l => l.text === (language === 'es' ? 'Esenciales' : 'Essentials'))).toBe(true);
  });

  test.each([null, 0, 25000])('keeps large amounts and set contents with photography %s', async fee => {
    const items = Array.from({ length: 12 }, (_, i) => line(('Sábanas_' + i + '-').padEnd(150, 'W'),
      i || fee !== null ? 'Toallas de baño y fundas '.repeat(3) : 'Árbol_de_baño '.repeat(130), 9999, 2147483647));
    const quote = estimate(items.slice(0, 6), items.slice(6), fee);
    const pages = await render(maxDraft, [], language, quote);
    expect(pages.length).toBeGreaterThan(2);
    const all = pages.flat();
    const text = textOf(all);
    for (const value of [maxDraft.name, maxDraft.client_name, amount(quote.total)]) expect(text).toContain(compact(value));
    const descriptions = textOf(all.filter(l => l.x === margin + 6 && (l.size === 9.5 || l.size === 8.3)));
    for (const row of items) expect(descriptions).toContain(row.name + '(' + compact(row.contents) + ')');
    expect(text.split(amount(quote.total))).toHaveLength(3);
    const photo = fee === null ? (language === 'es' ? 'Por cotizar' : 'Quote needed')
      : fee === 0 ? (language === 'es' ? 'No se requiere' : 'Not required') : 'MXN ' + amount(fee);
    expect(text.split(compact(photo))).toHaveLength(3);
    expect(all.filter(l => l.text === '2 per bed')).toHaveLength(items.length);
    const matching = value => all.filter(l => l.text === value);
    for (const value of ['9999', amount(items[0].price), amount(items[0].amount)]) {
      const values = matching(value);
      expect(values).toHaveLength(items.length);
      for (const l of values) expect(l.end).toBeCloseTo(values[0].end);
    }
    expect(matching(amount(items[0].amount))[0].end).toBeCloseTo(edge - 6);
    expect(matching(amount(quote.requestedTotal)).filter(l => Math.abs(l.end - edge + 6) < 0.01)).toHaveLength(2);
    for (const page of pages.filter(p => p.some(l => l.text === '9999'))) {
      expect(page.some(l => l.text === (language === 'es' ? 'Concepto' : 'Item'))).toBe(true);
    }
  });
});
