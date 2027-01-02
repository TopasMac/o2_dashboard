import { targets, unitType } from '../unitOverview/layoutFields';
import { catalogRows } from '../unitAmenities/alternatives';
import { quantity, roomLabels, roomRequirements } from '../unitAmenities/minimum';

export const blankAssessment = {
  name: '', beds: {},
  layout: {
    bedroom: null, pax: null, bathroom: null, half_bath: 0, cooking: null,
    living: null, dining: null, dining_seats: null, outdoor: 'none',
    pool: 0, rooftop: 0, laundry: 0, office: 0,
  },
};

// A simulation must distinguish an unanswered field from an explicit No or zero.
export const blankSimulation = {
  ...blankAssessment, simulation_language: 'en',
  layout: Object.fromEntries(Object.keys(blankAssessment.layout).map(key => [key, null])),
};

export function roomKeys(layout) {
  return Object.entries(targets(layout)).flatMap(([type, count]) =>
    Array.from({ length: count }, (_, i) => type + ':' + (i + 1)));
}

export function sleepingRooms(layout) {
  return roomKeys(layout).filter(key => /^(bedroom|studio|living):/.test(key));
}

export function changeLayout(draft, field, value) {
  const layout = { ...draft.layout, [field]: value };
  if (!layout.dining) layout.dining_seats = null;
  const rooms = sleepingRooms(layout);
  const beds = Object.fromEntries(Object.entries(draft.beds).filter(([key]) => rooms.includes(key)));
  return withBeds({ ...draft, layout }, beds);
}

export function withBeds(draft, beds) {
  const next = { ...draft, beds };
  if (draft.pillow_sizes) {
    next.pillow_sizes = Object.fromEntries(Object.entries(draft.pillow_sizes).filter(([key]) => beds[key]));
  }
  return next;
}

export function missingDetails(draft) {
  const { layout, beds, simulation_language: language } = draft;
  const missing = [];
  if (language != null) {
    if (!draft.name?.trim()) missing.push('property reference');
    if (!['en', 'es'].includes(language)) missing.push('PDF language');
    if (!draft.client_name?.trim()) missing.push('client name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email?.trim() || '')) missing.push('valid email');
    if (!draft.phone?.trim()) missing.push('phone');
  }
  const fields = { bedroom: 'unit type', pax: 'guest capacity', bathroom: 'full bathrooms' };
  if (!draft.cost_simulation) Object.assign(fields, {
    half_bath: 'half bathrooms', cooking: 'kitchen type', living: 'living room', dining: 'dining',
  });
  if (!draft.cost_simulation && language != null) Object.assign(fields, {
    outdoor: 'outdoor space', pool: 'private pool', rooftop: 'private rooftop', laundry: 'laundry machine', office: 'office',
  });
  if (!draft.cost_simulation && layout.dining) fields.dining_seats = 'dining seats';
  for (const [key, label] of Object.entries(fields)) {
    if (layout[key] == null || layout[key] === '') missing.push(label);
  }
  for (const key of sleepingRooms(layout)) {
    if (key.startsWith('living:')) continue;
    const entries = Object.entries(beds[key] || {});
    if (!entries.some(([type, n]) => (!language || type !== 'sofa_bed') && Number.isInteger(n) && n > 0)) {
      missing.push(key === 'studio:1' ? 'beds in sleeping area' : 'beds in bedroom ' + key.split(':')[1]);
    }
  }
  return missing;
}

// Feed the same layout shape to both the catalog preview and onboarding.
export function essentials({ layout, beds }, catalog, byRoom) {
  const view = { layout, beds, rooms: roomKeys(layout), pax: layout.pax, type: unitType(layout.bedroom) };
  const labels = roomLabels(view, catalog.rooms);
  const categories = new Map(catalog.rows.filter(r => r.kind === 'category' && r.active).map(r => [r.id, r]));
  const result = [];
  for (const row of catalogRows(catalog.rows, 'requirements')) {
    if (row.settings.classification === 'optional') continue;
    const choices = row.members || [row];
    const names = lang => choices.map(item => item[lang]).join(lang === 'en' ? ' or ' : ' o ');
    const category = lang => [...new Set(choices.map(item => categories.get(item.category_id)?.[lang]))].join(' / ');
    const counts = byRoom ? roomRequirements(row.settings, view) : [['shared', quantity(row.settings, view)]];
    for (const [key, count] of counts) {
      if (count == null || count === 0) continue;
      result.push({
        itemId: row.kind === 'item' ? row.id : null, id: row.kind + row.id + '-' + key, room: key, en: names('en'), es: names('es'), count,
        category: category('en'), categoryEs: category('es'), location: labels[key],
        group: row.members ? row.en : null,
      });
    }
  }
  const order = ['review', 'shared', ...view.rooms];
  return result.sort((a,b) => (byRoom ? order.indexOf(a.room) - order.indexOf(b.room) : 0)
    || a.category.localeCompare(b.category) || a.en.localeCompare(b.en));
}
