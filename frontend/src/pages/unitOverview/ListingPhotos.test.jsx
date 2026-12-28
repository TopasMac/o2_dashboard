import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { briefFacts } from './airbnbBrief';
import ListingPhotos from './ListingPhotos';

jest.mock('../photoLibrary', () => ({ Photo: ({ alt }) => <img alt={alt} /> }));

function setup() {
  const photo = (id, type, division, order) => ({ id, type, division, alt: id, roomId: division,
    recommendation: order ? { decision: 'use', order } : { decision: 'archive' } });
  const data = {
    revision: 'one',
    channels: { Airbnb: { order: ['a','c'], main: 'c' } },
    active: [photo('a','unit','Bedroom',1), photo('b','unit','Kitchen',2), photo('c','unit','Bedroom'),
      photo('d','condo','Pool'), photo('e','condo','Gym',1), photo('f','unit','Balcony',3)],
    archive: [photo('old','condo','Pool',2)],
    sharedAreas: [{ key: 'Pool', description: 'Rooftop swimming' }],
  };
  const save = jest.fn().mockResolvedValue(true);
  render(<ListingPhotos library={{ data, save }} unit={{ id: 1 }} />);
  return save;
}

const preview = () => within(screen.getByRole('group', { name: 'Listing preview' })).getAllByRole('img').map(i => i.alt);

test('shows just the saved channel with no membership controls', () => {
  const save = setup();
  expect(preview()).toEqual(['c','a']);
  expect(screen.queryByText('Apply recommendations')).toBeNull();
  expect(screen.queryByText('Add photos')).toBeNull();
  fireEvent.click(screen.getByText('Photo tour'));
  expect(screen.getByText('Bedroom (2)')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});

test('brief allowlists public fields and preserves room facts', () => {
  const unit = { id: 1, unit_name: 'private', access_code: 'secret', wifi_password: 'secret', notes: 'secret' };
  const facts = briefFacts(unit, { revision: 1, rooms: [{ name: 'Bedroom', beds: { king: 1 } }],
    configuration: { layout: { pax: 2, password: 'secret' } } }, { condoAmenities: { gym: true, code: 'secret' } });
  expect(facts.rooms[0].beds.king).toBe(1);
  expect(facts.condo.amenities.gym).toBe(true);
  expect(JSON.stringify(facts)).not.toMatch(/secret|private/);
});

test.each([
  ['Make photo 2 cover', ['a','c']],
  ['Move photo 1 later', ['a','c']],
])('Final respects saved cover and selection for %s', async (label, ids) => {
  const save = setup();
  expect(preview()).toEqual(['c','a']);
  fireEvent.click(screen.getByLabelText(label));
  expect(save).toHaveBeenCalledWith({ action: 'airbnbSelection', ids });
});

test('dragging in Final saves the new order', () => {
  const save = setup();
  const dataTransfer = { getData: () => 'c' };
  fireEvent.drop(screen.getByText('2 · Bedroom'), { dataTransfer });
  expect(save).toHaveBeenCalledWith({ action: 'airbnbSelection', ids: ['a','c'] });
});

test('brief uses the saved layout, beds and room amenities without exposing private fields', () => {
  const unit = { id: 101, type: 'Studio', pax: 2 };
  const key = 'hausin:listing:v1:unit-101';
  localStorage.setItem(key, JSON.stringify({ wifi: 'yes', password: 'secret',
    rooms: { 8: { safe: 'yes' }, 9: { outdoorFurniture: 'no' }, 10: { code: 'secret' } } }));
  const plan = { revision: 2, configuration: { layout: { bedroom: 1, pax: 3, half_bath: 0,
    office: 2, dining: 1, pool: 2, laundry: 0, outdoor: 'both' } }, rooms: [
    { id: 8, type: 'bedroom', name: 'Bedroom 1', beds: { king: 1 } },
    { id: 9, type: 'terrace', name: 'Terrace' },
    { id: 10, type: 'living', name: 'Living Room', beds: { sofa_bed: 1 } },
  ] };
  const facts = briefFacts(unit, plan, { condoParking: 'assigned' });
  localStorage.removeItem(key);
  expect(facts.propertyLayout).toMatchObject({ unitType: '1 Bdr', guestCapacity: 3, halfBathrooms: 0,
    office: 'Office area', dining: 'Dining room', privatePool: 'Jacuzzi', laundryMachine: 'No' });
  expect(facts.sleepingArrangements).toEqual([{ room: 'Bedroom 1', beds: { king: 1 } },
    { room: 'Living Room', beds: { sofa_bed: 1 } }]);
  expect(facts.unitAmenities).toEqual({ unitWide: { wifi: 'yes' }, areas: [
    { area: 'Bedroom 1', amenities: { safe: 'yes' } }, { area: 'Terrace', amenities: { outdoorFurniture: 'no' } },
  ] });
  expect(JSON.stringify(facts)).not.toContain('secret');
  expect(briefFacts(unit, { ...plan, revision: 0 }, {})).toMatchObject({ propertyLayout: null, sleepingArrangements: [] });
});
