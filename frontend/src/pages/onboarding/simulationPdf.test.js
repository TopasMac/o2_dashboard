import { simulationDocument } from './simulationPdf';
import { amount, issueDate } from '../../documents/hausinPdf';

jest.mock('../../documents/renderPdf', () => ({}));

const draft = {
  name: 'Sumatra', client_name: 'Sample Owner', email: 'private@example.org', phone: '5551234567',
  layout: { bedroom: 0, pax: 2, bathroom: 1, half_bath: 0, cooking: 'kitchenette', office: 2,
    outdoor: 'both', dining: 3, dining_seats: 2 },
  beds: { 'studio:1': { king: 1, sofa_bed: 2 } },
};
const item = (id, optional, room = 'kitchenette') => ({
  id: id + 500, kind: 'item', active: true, en: 'Kitchen ' + id, es: 'Cocina ' + id,
  settings: { types: [], rooms: [room], basis: 'room', qty: id + 10, classification: optional ? 'optional' : 'essential' },
});
const date = new Date('2027-01-03T04:00:00Z');
const build = (rows, language = 'en') => simulationDocument(draft, { rows }, language, null, date);
const section = doc => doc.content.find(node => node.table?.headerRows).table;
const lists = table => table.body[0][0].stack[1].columns;

test.each([[5, 2], [1, 7], [0, 3], [4, 0], [1, 0], [3, 3], [2, 0], [43, 14], [9, 13], [2, 2], [1, 1], [10, 13], [100, 0]])(
  'retains all quantities and category order for %i essentials and %i optional items', (a, b) => {
    const items = Array.from({ length: a + b }, (_, i) => item(i, i >= a));
    const table = section(build(items));
    const labels = lists(table).map(col => col.table.body[0][0].columns[0].text);
    expect(labels).toEqual([...(a ? ['Essentials'] : []), ...(b ? ['Optional'] : [])]);
    const rows = table.body.slice(1);
    labels.forEach((label, j) => {
      const actual = rows.flatMap(row => row[0].columns[j].columns || []).filter(cell => cell.stack)
        .map(cell => cell.stack[0].columns.slice(1).map(v => v.text));
      const expected = items.filter(row => (row.settings.classification === 'optional') === (label === 'Optional'));
      expect(actual.sort()).toEqual(expected.map(row => [row.en, String(row.settings.qty)]).sort());
    });
    expect(table.dontBreakRows).toBe(true);
    expect(table.keepWithHeaderRows).toBeGreaterThan(0);
    if (a === 10 && b === 13) expect(rows).toHaveLength(7);
    if (a === 9 && b === 13) expect(rows).toHaveLength(9);
    if (!a || !b) {
      expect(rows).toHaveLength(Math.ceil((a + b) / 2));
      expect(lists(table)[0].width).toBeLessThan(350);
    }
  });

test('long names fall back to a wider column without truncation', () => {
  const rows = Array.from({ length: 12 }, (_, i) => item(i, false));
  rows[0].en = 'An unusually long equipment label with a detailed description';
  const table = section(build(rows));
  expect(table.body).toHaveLength(13);
  expect(JSON.stringify(table)).toContain(rows[0].en);
});

test('Spanish guide shows the client and layout but no contact data or excluded bedding', () => {
  const doc = build([item(0, false, 'studio'), { ...item(1, false), id: 85 }], 'es');
  const data = JSON.stringify(doc.content);
  for (const label of ['Recámara', 'Cama king size', 'Balcón y terraza', 'Área de trabajo', 'Sample Owner', 'Esenciales']) {
    expect(data).toContain(label);
  }
  for (const label of ['Cocina 1', draft.email, draft.phone, 'sofa_bed']) expect(data).not.toContain(label);
  expect(JSON.stringify(doc.header())).toContain('Sumatra  |  02 ene 2027');
  expect(JSON.stringify(doc.footer(1, 2))).toContain('Continúa en la página 2');
  expect(JSON.stringify(doc.footer(2, 2))).not.toContain('Continúa');
});

test('date uses Cancún time and money uses integer centavos', () => {
  expect(issueDate(date, 'en')).toBe('02 Jan 2027');
  expect(amount(-123456789)).toBe('−1.234.567,89');
  expect(amount(1)).toBe('0,01');
  expect(amount(0)).toBe('0,00');
  expect(() => amount(null)).toThrow();
  expect(() => simulationDocument({ ...draft, layout: { ...draft.layout, dining: 0 } }, { rows: [] }, 'en')).toThrow(/No applicable/);
});
