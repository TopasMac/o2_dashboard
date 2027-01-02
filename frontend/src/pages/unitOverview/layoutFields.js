export const areas = {
  living: 'Living room', dining: 'Dining', pool: 'Private pool',
  rooftop: 'Private rooftop', laundry: 'Laundry Machine', office: 'Office',
};
// Keep 1 for existing rooms and pools. Value 2 selects the alternate type.
export const alternateType = { pool: 'jacuzzi', dining: 'dining_area', office: 'office_area' };
export const spaceOptions = {
  pool: [['0','No'], ['1','Yes'], ['2','Jacuzzi']],
  office: [['0','No'], ['2','Office area'], ['1','Office']],
  dining: [['0','No'], ['2','Dining area'], ['1','Dining room'], ['3','Breakfast bar']],
};
export const maxBedrooms = 4;
export const bathCounts = { bathroom: 'Bathrooms', half_bath: 'Half-bathrooms' };
export const choices = {
  cooking: { none: 'No', kitchen: 'Full kitchen', kitchenette: 'Kitchenette' },
  outdoor: { none: 'No', balcony: 'Balcony', terrace: 'Terrace', patio: 'Patio', both: 'Balcony and terrace' },
};
export const unitType = n => n == null ? '—' : n === 0 ? 'Studio' : n + ' Bdr';

export function targets(layout) {
  const result = { bedroom: layout.bedroom ?? 0, studio: Number(layout.bedroom === 0) };
  for (const code of Object.keys(bathCounts)) result[code] = layout[code] ?? 0;
  for (const code of Object.keys(areas)) result[code] = layout[code] ? 1 : 0;
  for (const code of Object.keys(spaceOptions)) {
    result[code] = Number(layout[code] === 1);
    result[alternateType[code]] = Number(layout[code] >= 2);
  }
  for (const code of ['kitchen','kitchenette']) result[code] = Number(layout.cooking === code);
  result.patio = Number(layout.outdoor === 'patio');
  for (const code of ['balcony','terrace']) result[code] = Number([code,'both'].includes(layout.outdoor));
  return result;
}
