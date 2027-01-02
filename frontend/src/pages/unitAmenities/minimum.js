export const bases = { unit: 'Per unit', guest: 'Per guest', dining_seat: 'Per dining seat', room: 'Per room', bed: 'Per bed type', range: 'Guest ranges' };
export const bedNames = { king: 'King', queen: 'Queen', double: 'Double', single: 'Single', bunk: 'Bunk', sofa_bed: 'Sofa bed' };

export function describe(rule) {
  if (rule.basis === 'guest') {
    const extra = rule.additional ? ' + ' + rule.additional : '';
    const floor = rule.minimumTotal ? ' · min ' + rule.minimumTotal : '';
    return rule.qty + ' per guest' + extra + floor;
  }
  if (rule.basis === 'bed') return Object.entries(rule.beds).filter(([, n]) => n)
    .map(([key, n]) => n + ' × ' + bedNames[key]).join(' · ');
  if (rule.basis === 'range') return rule.ranges.map(({ from, qty }, i, rows) =>
    (rows[i+1] ? from + '–' + (rows[i+1].from - 1) : from + '+') + ' guests → ' + qty).join(' · ');
  return rule.qty + ' ' + bases[rule.basis].toLowerCase();
}

const fields = {
  studio: 'bedroom', kitchen: 'cooking', kitchenette: 'cooking', dining_area: 'dining',
  office_area: 'office', balcony: 'outdoor', terrace: 'outdoor', patio: 'outdoor', jacuzzi: 'pool',
};

// A null result excludes a known mismatch. Missing configuration stays visible.
export function minimum(rule, view) {
  if (rule.classification === 'optional') return 0;
  return quantity(rule, view);
}

export function quantity(rule, view) {
  const { type, rooms, beds, layout, pax } = view;
  if (rule.types.length && !type) return 'Check unit type';
  if (rule.types.length && !rule.types.includes(type)) return null;
  if (rule.basis === 'dining_seat') {
    if (layout.dining === 0) return null;
    if (layout.dining == null) return 'Check rooms';
    const code = layout.dining === 1 ? 'dining' : 'dining_area';
    if (!rule.rooms.includes(code)) return null;
    const seats = layout.dining_seats;
    return Number.isInteger(seats) && seats > 0 ? seats * rule.qty : 'Check dining seats';
  }
  const matches = rooms.filter(key => rule.rooms.includes(key.split(':')[0]));
  const unknown = rule.rooms.some(code => layout[fields[code] || code] == null);
  if (rule.rooms.length && !matches.length) return unknown ? 'Check rooms' : null;
  switch (rule.basis) {
    case 'unit': return rule.qty;
    case 'room': return unknown ? 'Check rooms' : rule.qty * matches.length;
    case 'bed': {
      // Associations determine applicability. Count each assigned bed once across the unit.
      const sleeping = rooms.filter(key => /^(studio|bedroom):/.test(key));
      if (layout.bedroom == null || !sleeping.length || sleeping.some(key => !Object.keys(beds[key] || {}).length)) return 'Check beds';
      return Object.values(beds).reduce((sum, group) => sum + bedCount(rule, group), 0) || null;
    }
    case 'guest': return pax ? Math.max(rule.minimumTotal ?? 0, pax * rule.qty + (rule.additional ?? 0)) : 'Check capacity';
    case 'range': return pax ? rule.ranges.filter(row => row.from <= pax).pop().qty : 'Check capacity';
    default: return 'Check rule';
  }
}

function bedCount(rule, group) {
  return Object.entries(group).reduce((n, [code, count]) => n + count * (rule.beds[code] || 0), 0);
}

export function roomRequirements(rule, view) {
  const total = quantity(rule, view);
  if (total === null) return [];
  if (typeof total === 'string') return [['review', total]];
  if (rule.basis === 'dining_seat') {
    const code = view.layout.dining === 1 ? 'dining' : 'dining_area';
    const room = view.rooms.find(key => key.startsWith(code + ':'));
    return room ? [[room, total]] : [['review', 'Check rooms']];
  }
  if (rule.basis === 'room') {
    return view.rooms.filter(key => rule.rooms.includes(key.split(':')[0])).map(key => [key, rule.qty]);
  }
  if (rule.basis === 'bed') {
    return Object.entries(view.beds).map(([key, group]) => [key, bedCount(rule, group)])
      .filter(([, count]) => count > 0);
  }
  return [['shared', total]];
}

export function roomLabels(view, labels) {
  const result = {};
  const rooms = view?.rooms || [];
  for (const key of rooms) {
    const [code, number] = key.split(':');
    const numbered = code === 'bedroom' || rooms.some(other => other !== key && other.startsWith(code + ':'));
    const label = code === 'dining_area' && view.layout?.dining === 3 ? 'Breakfast bar' : labels[code];
    result[key] = (label || code) + (numbered ? ' ' + number : '');
  }
  return { ...result, shared: 'Whole unit', review: 'Needs review' };
}
