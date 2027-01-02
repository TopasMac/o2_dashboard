import { simulationDocument } from './simulationPdf';
import { simulationRooms } from './simulation';

jest.mock('./simulation', () => ({ simulationRooms: jest.fn() }));
jest.mock('pdfmake/build/pdfmake', () => ({}));
jest.mock('pdfmake/build/vfs_fonts', () => ({}));

test.each([[5, 2], [1, 7], [0, 3], [4, 0], [1, 0], [3, 3], [2, 0], [43, 14], [9, 13], [2, 2], [1, 1]])('PDF keeps %i essentials and %i optionals in filled columns', (a, b) => {
  const items = (kind, length) => Array.from({ length }, (_, i) => ({ name: kind + i, count: i + 10 }));
  const room = { title: 'Kitchen', details: '', essential: items('E', a), optional: items('O', b) };
  simulationRooms.mockReturnValue([room]);
  const doc = simulationDocument({ name: '', layout: { bedroom: 0, pax: 2, bathroom: 1 } }, {}, 'en');
  const section = doc.content.find(node => node.table);
  expect(section.layout.defaultBorder).toBe(false);
  const { body } = section.table;
  const rows = body.slice(1);
  const read = i => rows.filter(row => row[i + 1].text)
    .map(row => ({ name: row[i].text, count: Number(row[i + 1].text) }));
  const columns = [0, 2, 4].map(read);
  const cells = [0, 2, 4].flatMap(i => rows.map(row => row[i]));
  const used = a + b + (a && b ? 2 : 0);
  expect(cells.slice(0, used).every(cell => cell.text)).toBe(true);
  expect(cells.slice(used).every(cell => cell === '')).toBe(true);
  for (const i of [0, 2, 4]) {
    expect(rows[rows.length - 1][i].colSpan).toBeUndefined();
  }
  expect(columns.flat()).toEqual([...room.essential, ...room.optional]);
  const title = body[0][0].text.map(part => part.text).join('');
  const labels = ['Essentials', 'Optional'];
  const starts = labels.filter(label => title.includes(label)).map(label => [label, 0]);
  let count = 0;
  for (const i of [0, 2, 4]) {
    for (const row of rows) {
      if (row[i].colSpan === 2) starts.push([row[i].text, count]);
      if (row[i + 1].text) count++;
    }
  }
  expect(starts).toEqual([...(a ? [['Essentials', 0]] : []), ...(b ? [['Optional', a]] : [])]);
});

test('laundry keeps the washer-dryer below the drying rack and leaves the third column blank', () => {
  const item = name => ({ name, count: 1 });
  simulationRooms.mockReturnValue([{ title: 'Laundry', essential: [item('Iron'), item('Ironing board')],
    optional: [item('Clothes drying rack'), item('Washer-dryer combo')] }]);
  const doc = simulationDocument({ name: '', layout: { bedroom: 0, pax: 2, bathroom: 1 } }, {}, 'en');
  const rows = doc.content.find(node => node.table).table.body.slice(1);
  expect(rows.map(row => row[2].text)).toEqual(['Optional', 'Clothes drying rack', 'Washer-dryer combo']);
  expect(rows.every(row => row[4] === '' && row[5] === '')).toBe(true);
});
