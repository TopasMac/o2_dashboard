import { assignedParking, unitType } from './Rooms';

// Explicit public facts only. Never serialize the unit, admin access card or entire drafts.
const pick = (source, keys) => Object.fromEntries(keys.split(' ').filter(key => source?.[key] != null &&
  ['boolean', 'number', 'string'].includes(typeof source[key])).map(key => [key, source[key]]));
const draft = key => JSON.parse(localStorage.getItem('hausin:listing:v1:' + key) || '{}') || {};
const english = (source, keys) => Object.fromEntries(keys.split(' ').filter(key =>
  typeof source[key]?.en === 'string').map(key => [key, source[key].en]));

const living = { tv: 'Smart TV', fan: 'Ceiling fan', ac: 'Air conditioning', blackout: 'Blackout shades' };
const bedroom = { ...living, safe: 'Safe' };
const outdoor = { outdoorFurniture: 'Outdoor furniture', outdoorDiningArea: 'Outdoor dining area' };
const kitchen = { fridge: 'Refrigerator', stove: 'Cooktop', oven: 'Oven', microwave: 'Microwave',
  coffee: 'Coffee maker', cookware: 'Cookware' };

export function roomAmenities(source, room) {
  const fields = { bedroom, studio: bedroom, living, kitchen, kitchenette: kitchen,
    balcony: outdoor, terrace: outdoor }[room.type] || {};
  // Earlier drafts stored kitchen appliances at unit level. The layout allows one cooking area.
  const defaults = fields === kitchen ? pick(source, Object.keys(kitchen).join(' ')) : {};
  const values = { ...defaults, ...source.rooms?.[room.id] };
  if (['smart', 'standard'].includes(values.tv)) values.tv = 'yes';
  return { fields, values: pick(values, Object.keys(fields).join(' ')) };
}

export function briefFacts(unit, plan, data) {
  const amenities = draft('unit-' + unit.id);
  const condo = data.condoId ? draft('condo-' + data.condoId) : {};
  const layout = plan?.revision ? plan.configuration?.layout : null;
  const type = layout?.bedroom != null ? unitType(layout.bedroom) : unit.type;
  const capacity = layout ? layout.pax : unit.pax;
  const rooms = (plan?.revision ? plan.rooms || [] : []).map(room => ({
    name: room.name, type: room.type,
    beds: pick(room.beds, 'king queen double single bunk sofa_bed crib air_mattress'),
    amenities: roomAmenities(amenities, room).values,
  }));
  const unitWide = pick(amenities, 'wifi');
  const parking = { none: 'No', firstCome: 'First come, first served',
    assigned: ['No', 'Assigned'][assignedParking(layout, unit.parking)] }[data.condoParking];
  const yesNo = ['No', 'Yes'];
  const propertyLayout = layout ? {
    unitType: type, guestCapacity: capacity, bedrooms: layout.bedroom, bathrooms: layout.bathroom,
    halfBathrooms: layout.half_bath, kitchen: { kitchen: 'Full kitchen', kitchenette: 'Kitchenette' }[layout.cooking],
    outdoorSpace: layout.outdoor === 'both' ? 'Balcony and terrace' : layout.outdoor,
    livingRoom: yesNo[layout.living], dining: ['No', 'Dining room', 'Dining area'][layout.dining],
    privatePool: ['No', 'Pool', 'Jacuzzi'][layout.pool], privateRooftop: yesNo[layout.rooftop],
    laundryMachine: yesNo[layout.laundry], office: ['No', 'Office', 'Office area'][layout.office], parking,
  } : null;
  return {
    city: unit.city, type, capacity,
    layout: pick(layout, 'bedroom bathroom half_bath cooking living dining pool outdoor rooftop laundry office parking'),
    rooms, amenities: unitWide,
    propertyLayout,
    sleepingArrangements: rooms.filter(r => ['bedroom', 'studio', 'living'].includes(r.type))
      .map(({ name, beds }) => ({ room: name, beds })),
    unitAmenities: { unitWide, areas: rooms.filter(r => Object.keys(r.amenities).length)
      .map(({ name, amenities: values }) => ({ area: name, amenities: values })) },
    condo: {
      ...english(condo, 'neighborhood highlights attractions location access'),
      amenities: pick(data.condoAmenities, 'pool rooftopPool work gym kids spa parking security frontDesk laundryRoom exterior gameRoom garage hotTub movieTheater rooftop patio'),
      areas: (data.sharedAreas || []).filter(a => a.configured).map(a => a.key),
    },
    listing: english(draft('listing-' + unit.id), 'title summary property notes access'),
    about: draft('global').about?.en,
  };
}
