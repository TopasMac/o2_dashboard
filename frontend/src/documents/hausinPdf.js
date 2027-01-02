// Opt-in pdfmake definitions. Fonts and images are scoped to the document.
export const colors = {
  ink: '#1F2937', muted: '#596570', teal: '#005953', accent: '#00867F',
  line: '#DBE3E2', mint: '#E7F3F1', sand: '#F7F0E6', amber: '#83572B',
  ivory: '#FAF6EF', slate: '#405769', fog: '#F1F4F6',
};
const { ink, muted, teal, line, accent } = colors;
export const margin = 34;
export const width = 595.28 - 2 * margin;

// pdfmake sizes star columns to the longest token BEFORE line breaking.
// Numeric widths let its line breaker split even unspaced text at glyph boundaries.
export function equalColumns(columns, columnGap = 0, available = width) {
  const size = (available - (columns.length - 1) * columnGap) / columns.length;
  return { columns: columns.map(column => ({ ...column, width: size })), columnGap };
}

export function amount(cents) {
  if (!Number.isSafeInteger(cents)) throw new Error('Expected integer centavos');
  const n = Math.abs(cents);
  const whole = String(Math.floor(n / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (cents < 0 ? '−' : '') + whole + ',' + String(n % 100).padStart(2, '0');
}

export function issueDate(date, language) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Cancun', day: '2-digit', month: '2-digit', year: 'numeric',
  }).formatToParts(date);
  const { day, month, year } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const months = language === 'es' ? 'ene feb mar abr may jun jul ago sep oct nov dic' : 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec';
  return [day, months.split(' ')[Number(month) - 1], year].join(' ');
}

export function rule(length = width, color = line) {
  return { canvas: [{ type: 'line', x1: 0, x2: length, y1: 0, y2: 0, lineWidth: 0.5, lineColor: color }] };
}

export const heading = (text, color = teal) => ({ text, color, bold: true, fontSize: 11 });
export const right = text => ({ text, alignment: 'right' });

export function cells(horizontal, vertical) {
  return {
    hLineWidth: () => 0, vLineWidth: () => 0,
    paddingLeft: () => horizontal, paddingRight: () => horizontal,
    paddingTop: () => vertical, paddingBottom: () => vertical,
  };
}

export function panel(content, fillColor, horizontal = 7, vertical = 6) {
  return {
    table: { widths: ['*'], body: [[{ ...content, fillColor }]] },
    layout: cells(horizontal, vertical),
  };
}

export function documentFrame({ title, reference, language, date, footer, content }) {
  const singleLine = reference.replace(/[\r\n]+/g, ' ');
  const shortName = singleLine.length > 34 ? singleLine.slice(0, 33) + '…' : singleLine;
  const caption = [title, shortName, issueDate(date, language)].filter(Boolean).join('  |  ');
  return {
    info: { title, author: 'HausIn' }, pageSize: 'A4', pageMargins: [margin, 73, margin, 54],
    defaultStyle: { font: 'Inter', fontSize: 9.5, color: ink },
    header: () => ({
      margin: [margin, 18, margin, 0],
      stack: [
        { columns: [
          { image: 'hausin', width: 84 },
          { ...right(caption), width: width - 84, fontSize: 8.5, color: teal, margin: [12, 9, 0, 0] },
        ] },
        { ...rule(width, accent), margin: [0, 10, 0, 0] },
      ],
    }),
    footer: (page, pages) => ({
      margin: [margin, 8, margin, 0], fontSize: 7.5, color: muted,
      stack: [rule(), {
        margin: [0, 8, 0, 0], columns: [
          { text: footer },
          ...(page < pages ? [{ text: language === 'es' ? 'Continúa en la página ' + (page + 1) : 'Continued on page ' + (page + 1),
            width: 'auto', color: teal, bold: true }] : []),
          { ...right(page + ' / ' + pages), width: 42 },
        ],
      }],
    }),
    content,
  };
}
