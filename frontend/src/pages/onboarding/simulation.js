import { catalogRows } from '../unitAmenities/alternatives';
import { roomRequirements } from '../unitAmenities/minimum';
import { unitType } from '../unitOverview/layoutFields';
import { roomKeys } from './assessment';

// Stable item IDs from the initial catalog. These exclusions apply only to prospect PDFs.
const excludedItems = new Set([
  142, // Sofa bed. Keep the sofa as the living room choice.
  64, 126, 127, 128, // Dish, hand, body wash and shampoo dispensers
  66, // Kitchen towel
  85, 86, 87, 88, 89, 90, 91, 92, 93, // Pillowcases, fitted and flat sheets
  136, 137, 138, 139, // Bathroom linens and beach towels
]);

const labels = {
  kitchen: ['Kitchen', 'Cocina'], kitchenette: ['Kitchenette', 'Cocineta'],
  dining: ['Dining room', 'Comedor'], dining_area: ['Dining area', 'Área de comedor'],
  bar: ['Breakfast bar', 'Barra desayunadora'], living: ['Living room', 'Sala'],
  studio: ['Sleeping area', 'Área de descanso'], bedroom: ['Bedroom', 'Recámara'],
  bathroom: ['Full bathroom', 'Baño completo'], half_bath: ['Half bathroom', 'Medio baño'],
  laundry: ['Laundry area', 'Área de lavado'], office: ['Office', 'Oficina'],
  office_area: ['Office area', 'Área de trabajo'], balcony: ['Balcony', 'Balcón'],
  terrace: ['Terrace', 'Terraza'], patio: ['Patio', 'Patio'], rooftop: ['Private rooftop', 'Azotea privada'],
  pool: ['Private pool', 'Alberca privada'], jacuzzi: ['Jacuzzi', 'Jacuzzi'],
};

// Unit-wide quantities appear once, even when several rooms qualify.
// Use stable IDs so edits to the bilingual item names preserve the placement.
function areaFor(item, matches) {
  if (item.id === 134 && matches.length) return matches[0];
  if (item.id === 113 || [188, 193].includes(item.category_id)) return 'security';
  if ([197, 199].includes(item.id)) return 'entrance';
  if (item.id === 198) return 'category:115';
  if (item.id === 59 || item.category_id === 162) return 'category:162';
  return matches.length === 1 ? matches[0] : 'category:' + item.category_id;
}

const areaLabels = {
  entrance: ['Entrance', 'Entrada'],
  security: ['Security and Access', 'Seguridad y acceso'],
};

const bedLabels = {
  king: ['King bed', 'Cama King'], queen: ['Queen bed', 'Cama Queen'],
  double: ['Double bed', 'Cama matrimonial'], single: ['Single bed', 'Cama individual'],
  bunk: ['Bunk bed', 'Litera'],
};

function bedSummary(counts, index) {
  const entries = Object.entries(counts || {});
  return entries.map(([bed, n]) => {
    const prefix = entries.length === 1 && n === 1 ? '' : n + ' × ';
    return prefix + bedLabels[bed][index];
  }).join(' · ');
}

// Short labels are specific to the owner guide. Catalog names stay editable.
const guideLabels = {
  38: ['Corkscrew & bottle opener', 'Sacacorchos y destapador'],
  116: ['A/C with remote control', 'A/C con control remoto'],
  119: ['TV with remote control', 'TV con control remoto'],
  151: ['Streaming device', 'Dispositivo de streaming'],
};
const bedding = [
  { ids: [76, 77, 78, 79], labels: ['Duvet', 'Edredón'] },
  { ids: [81, 82, 83, 84], labels: ['Mattress protector', 'Protector de colchón'] },
  { ids: [94, 95, 96, 97], labels: ['Duvet cover', 'Funda de edredón'] },
];

// Older simulations may contain sofa beds in bedrooms or the living room.
export function simulationBeds(assignments) {
  return Object.fromEntries(Object.entries(assignments).map(([room, counts]) => {
    const beds = { ...counts };
    delete beds.sofa_bed;
    return [room, beds];
  }).filter(([, beds]) => Object.keys(beds).length));
}

export function simulationRooms({ layout, beds: assignments }, catalog, language) {
  const beds = simulationBeds(assignments);
  const es = language === 'es';
  const index = es ? 1 : 0;
  const rooms = roomKeys(layout);
  const view = { layout, beds, rooms, pax: layout.pax, type: unitType(layout.bedroom) };
  const sections = new Map();
  // Breakfast bar seating belongs to the layout, independently of placemats.
  if (layout.dining === 3 && layout.dining_seats > 0) {
    sections.set('dining_area:1', {
      essential: [{ name: es ? 'Banco para barra' : 'Bar stool', count: layout.dining_seats }],
      optional: [],
    });
  }
  const eligible = catalog.rows.filter(row => row.kind !== 'item' || !excludedItems.has(row.id));
  const categories = new Map(eligible.filter(row => row.kind === 'category').map(row => [row.id, row[language]]));
  for (const row of catalogRows(eligible, 'requirements')) {
    const choices = row.members || [row];
    const family = !row.members && row.settings.basis === 'bed' && bedding.find(group => group.ids.includes(row.id));
    const curtains = choices.length === 2 && choices.every(choice => [103, 104].includes(choice.id));
    const name = curtains ? (es ? 'Cortinas o Blackout' : 'Curtains or Blackout')
      : family ? family.labels[index]
      : choices.map(choice => guideLabels[choice.id]?.[index] || choice[language]).join(es ? ' o ' : ' or ');
    const category = categories.get(choices[0].category_id);
    const matches = rooms.filter(key => row.settings.rooms.includes(key.split(':')[0]));
    for (const [key, count] of roomRequirements(row.settings, view)) {
      if (!Number.isInteger(count)) throw new Error('Unresolved quantity');
      if (!count) continue;
      const location = key === 'shared' ? areaFor(choices[0], matches) : key;
      if (!sections.has(location)) sections.set(location, { essential: [], optional: [] });
      const classification = row.settings.classification === 'optional' ? 'optional' : 'essential';
      const items = sections.get(location)[classification];
      const previous = family && items.find(item => item.family === family);
      if (previous) previous.count += count;
      else items.push({ name, count, category, ...(family && { family }) });
    }
  }
  const result = [];
  for (const type of Object.keys(labels)) {
    const keys = rooms.filter(key => key.startsWith(type + ':'));
    for (const key of keys) {
      if (!sections.has(key)) continue;
      const label = type === 'dining_area' && layout.dining === 3 ? 'bar' : type;
      const title = labels[label][index] + (keys.length > 1 || type === 'bedroom' ? ' ' + key.split(':')[1] : '');
      const details = bedSummary(beds[key], index);
      result.push({ title, details, ...sections.get(key) });
    }
  }
  const areaOrder = ['entrance', 'category:162', 'category:181', 'category:176', 'category:115', 'category:153'];
  const extra = [...sections.keys()].filter(key => !rooms.includes(key) && key !== 'security');
  const areas = new Set([...areaOrder, ...extra, 'security']);
  for (const key of areas) {
    if (rooms.includes(key) || !sections.has(key)) continue;
    const section = sections.get(key);
    const title = areaLabels[key]?.[index] || categories.get(Number(key.split(':')[1]))
      || (es ? 'Otros accesorios' : 'Other accessories');
    result.push({ title, details: '', ...section });
  }
  for (const section of result) {
    for (const items of [section.essential, section.optional]) {
      items.sort((a,b) => (a.category || '').localeCompare(b.category || '', language) || a.name.localeCompare(b.name, language));
    }
  }
  return result;
}
