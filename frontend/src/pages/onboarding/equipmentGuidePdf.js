import { cells, colors, equalColumns, panel, right, rule, width } from '../../documents/hausinPdf';
import { simulationBeds } from './simulation';

const { teal, muted, amber, mint, sand } = colors;
const gap = 10;
const size = 8.3;

export function unitLabel(n, es) {
  if (!n) return es ? 'Estudio' : 'Studio';
  return n + (es ? ' recámara' : ' bedroom') + (n === 1 ? '' : 's');
}

function overview({ layout, beds }, es) {
  const none = es ? 'No' : 'None';
  const unknown = es ? 'Por confirmar' : 'To confirm';
  const outdoor = {
    none, balcony: es ? 'Balcón' : 'Balcony', terrace: es ? 'Terraza' : 'Terrace',
    patio: 'Patio', both: es ? 'Balcón y terraza' : 'Balcony and terrace',
  };
  const sleeping = Object.values(simulationBeds(beds || {})).flatMap(room => Object.entries(room));
  const bedCount = sleeping.reduce((sum, [, count]) => sum + count, 0);
  const bedType = sleeping.length === 1 ? sleeping[0][0] : null;
  const sizes = es ? { king: 'king size', queen: 'queen size', double: 'matrimonial', single: 'individual', bunk: 'litera' }
    : { king: 'king', queen: 'queen', double: 'double', single: 'single', bunk: 'bunk' };
  const bedLabel = bedCount === 1 && sizes[bedType] ? '1 ' + sizes[bedType] : bedCount || unknown;
  const outside = [layout.outdoor !== 'none' && outdoor[layout.outdoor], layout.rooftop && (es ? 'Azotea privada' : 'Private rooftop')];
  const areas = outside.filter(Boolean).join(' · ') || (layout.outdoor === 'none' ? none : unknown);
  const labels = es
    ? ['Tipo de unidad', 'Capacidad', 'Baños completos', 'Medios baños', 'Áreas exteriores', 'Espacio de trabajo', 'Lugares en el comedor', 'Camas']
    : ['Unit type', 'Guest capacity', 'Full baths', 'Half baths', 'Outdoor areas', 'Office space', 'Dining seats', 'Beds'];
  const values = [
    unitLabel(layout.bedroom, es), layout.pax, layout.bathroom, layout.half_bath,
    areas, [none, es ? 'Oficina' : 'Office', es ? 'Área de trabajo' : 'Office area'][layout.office],
    layout.dining === 0 ? 0 : layout.dining_seats, bedLabel,
  ];
  const fields = labels.map((text, i) => ({
    stack: [{ text, fontSize: 7.6, color: muted }, { text: String(values[i] ?? unknown), bold: true, fontSize: 9, margin: [0, 2, 0, 0] }],
  }));
  const overviewRow = start => equalColumns(fields.slice(start, start + 4), 0, width - 20);
  return { ...panel({ stack: [overviewRow(0), { ...overviewRow(4), margin: [0, 7, 0, 0] }] }, '#F4F8F7', 10, 7),
    margin: [0, 6, 0, 6] };
}

// Allow for the checkbox, count and gutters. Long catalog labels wrap in a wider column.
function fitsPair(items, available) {
  const half = (available - gap) / 2;
  return items.every(({ name, count }) => {
    const units = Array.from(name).reduce((sum, ch) => {
      if (/[MW@mw]/.test(ch)) return sum + 0.9;
      if (/[ il.,'|í]/.test(ch)) return sum + 0.27;
      if (/[rtf]/.test(ch)) return sum + 0.4;
      return sum + (/[A-Z]/.test(ch) ? 0.72 : 0.56);
    }, 0);
    return size * units + 19 + String(count).length * 6 <= half;
  });
}

function category(items, optional, es, available, solo) {
  const color = optional ? amber : teal;
  const label = optional ? (es ? 'Opcionales' : 'Optional') : (es ? 'Esenciales' : 'Essentials');
  const qty = optional ? (es ? 'Cant. sugerida' : 'Suggested qty') : (es ? 'Cant. mínima' : 'Min. qty');
  const split = items.length >= (solo ? 2 : 10) && fitsPair(items, available);
  const rows = split ? Math.ceil(items.length / 2) : items.length;
  const columnWidth = split ? (available - gap) / 2 : available;
  const header = panel({ columns: [
    { text: label, bold: true, fontSize: 8.6, color },
    { ...right(qty), width: 'auto', fontSize: 7.5, color },
  ] }, optional ? sand : mint, 5, 2.5);
  const column = item => {
    if (!item) return { text: '' };
    const countWidth = 6 + 6 * String(item.count).length;
    return { stack: [
      { columns: [
        { width: 12, canvas: [{ type: 'rect', x: 2, y: 2, w: 6, h: 6, r: 1, lineColor: '#96AAA9', lineWidth: 0.5 }] },
        { text: item.name, width: columnWidth - 12 - countWidth, fontSize: size },
        { ...right(String(item.count)), width: countWidth, margin: [3, 0, 3, 0], bold: true, fontSize: size, color },
      ], columnGap: 0, margin: [0, 1.1, 0, 1.1] },
      rule(columnWidth),
    ] };
  };
  return { header, rows, row: i => equalColumns(
    split ? [column(items[i]), column(items[i + rows])] : [column(items[i])], gap, available,
  ) };
}

function section(room, es) {
  const { essential, optional } = room;
  const solo = !essential.length || !optional.length;
  const left = solo ? (essential.length + optional.length === 1 ? 165 : 341)
    : essential.length > 2 * optional.length && essential.length >= 10 ? 341 : (width - gap) / 2;
  const lists = [];
  if (essential.length) lists.push(category(essential, false, es, left, solo));
  if (optional.length) lists.push(category(optional, true, es, solo ? left : width - gap - left, solo));
  const line = get => ({ columns: lists.map((list, i) => ({ ...get(list), width: i ? width - gap - left : left })), columnGap: gap });
  const rows = Math.max(...lists.map(list => list.rows));
  const body = [[{ stack: [
    { text: [room.title, room.details].filter(Boolean).join('  ·  '), bold: true, fontSize: 10, margin: [0, 0, 0, 2] },
    line(list => list.header),
  ] }]];
  for (let i = 0; i < rows; i++) body.push([line(list => i < list.rows ? list.row(i) : { text: '' })]);
  // A large group of alternatives can exceed a page. Never make those rows atomic.
  const labels = essential.concat(optional).map(item => item.name);
  const longest = Math.max(...labels.map(label => label.length));
  const compact = rows <= 12 && longest <= 60;
  const allowSplit = longest > 400 || labels.some(label => /[\r\n]/.test(label));
  return {
    margin: [0, 7, 0, 0], layout: cells(0, 0),
    table: { widths: [width], headerRows: 1, keepWithHeaderRows: allowSplit ? 0 : compact ? rows : 1,
      dontBreakRows: !allowSplit, body },
  };
}

export function equipmentGuide(draft, rooms, es) {
  if (!rooms.length) throw new Error('No applicable items');
  return [
    overview(draft, es),
    ...rooms.map(room => section(room, es)),
    { text: es ? 'Las alternativas unidas por «o» comparten una cantidad mínima.'
      : 'Items joined by “or” share one minimum.', fontSize: 8, color: muted, margin: [0, 10, 0, 0] },
    { text: es ? 'Consulta los requisitos locales de seguridad antes de considerar opcionales los detectores o el extintor.'
      : 'Check local safety requirements before treating alarms or fire extinguishers as optional.', fontSize: 8, color: muted, margin: [0, 4, 0, 0] },
  ];
}
