import api from '../../api';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { briefFacts } from './airbnbBrief';
import { request } from '../photoLibrary';
import ListingPhotos from './ListingPhotos';

jest.mock('../../api', () => ({ get: jest.fn() }));
beforeEach(() => { api.get.mockReturnValue(new Promise(() => {})); });

jest.mock('../photoLibrary', () => ({ request: jest.fn(), Photo: ({ alt }) => <img alt={alt} /> }));

function setup(roomsOnly = false) {
  const photo = (id, type, division, order) => ({ id, type, division, originalFilename: id + '.jpg', alt: id, roomId: division,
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
  render(<ListingPhotos library={{ data, save }} unit={{ id: 1 }} roomsOnly={roomsOnly} />);
  return save;
}

const preview = () => within(screen.getByRole('group', { name: 'Listing preview' })).getAllByRole('img').map(i => i.alt);

test('shows just the saved channel with no membership controls', () => {
  const save = setup();
  expect(preview()).toEqual(['c','a']);
  expect(screen.queryByText('Apply recommendations')).toBeNull();
  expect(screen.queryByText('Add photos')).toBeNull();
  expect(screen.getByText('Photo tour')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Bedroom 2 photos' }));
  expect(screen.getByText('Bedroom (2)')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});

test('Pictures displays only the clean Airbnb selection without changing the listing', () => {
  localStorage.setItem('hausin:airbnb:cover:v1:1', 'artwork');
  try {
    const save = setup(true);
    expect(screen.queryByRole('group', { name: 'Listing preview' })).toBeNull();
    expect(screen.getAllByRole('img').map(i => i.alt)).toEqual(['c', 'a']);
    expect(screen.queryByLabelText('Make photo 2 cover')).toBeNull();
    expect(screen.queryByText('c.jpg')).toBeNull();
    fireEvent.click(screen.getByText('Photo tour'));
    fireEvent.click(screen.getByRole('button', { name: 'Bedroom 2 photos' }));
    expect(screen.getByText('Bedroom (2)')).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  } finally {
    localStorage.removeItem('hausin:airbnb:cover:v1:1');
  }
});

test('brief allowlists public fields and preserves room facts', () => {
  const unit = { id: 1, unit_name: 'private', access_code: 'secret', wifi_password: 'secret', notes: 'secret' };
  const facts = briefFacts(unit, { revision: 1, rooms: [{ name: 'Bedroom', beds: { king: 1 } }],
    configuration: { layout: { pax: 2, password: 'secret' } } }, { condoAmenities: { gym: true, elevator: true, code: 'secret' } });
  expect(facts.rooms[0].beds.king).toBe(1);
  expect(facts.condo.amenities.elevator).toBe(true);
  expect(facts.condo.amenities.gym).toBe(true);
  expect(JSON.stringify(facts)).not.toMatch(/secret|private/);
});

test.each([

  ['Move photo 1 later', ['a','c']],
])('Final respects saved cover and selection for %s', async (label, ids) => {
  const save = setup();
  expect(preview()).toEqual(['c','a']);
  fireEvent.click(screen.getByText('All photos'));
  fireEvent.click(screen.getByLabelText(label));
  expect(save).toHaveBeenCalledWith({ action: 'airbnbSelection', ids });
});

test('branding follows the pinned cover without changing gallery order', () => {
  localStorage.setItem('hausin:airbnb:cover:v1:1', 'test');
  try {
    const save = setup();
    expect(document.querySelectorAll('img[src="data:image/png;base64,test"]')).toHaveLength(1);
    fireEvent.click(screen.getByText('All photos'));
    expect(screen.queryByRole('group', { name: 'Listing preview' })).toBeNull();
    expect(screen.getByText('3 · Bedroom · Clean cover')).toBeVisible();
    expect(document.querySelectorAll('img[src="data:image/png;base64,test"]')).toHaveLength(1);
    fireEvent.click(screen.getByLabelText('Make photo 2 cover'));
    expect(save).toHaveBeenCalledWith({ action: 'cover', channel: 'Airbnb', ids: ['a'] });
  } finally {
    localStorage.removeItem('hausin:airbnb:cover:v1:1');
  }
});

test('dragging in Final saves the new order', () => {
  const save = setup();
  fireEvent.click(screen.getByText('All photos'));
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
    office: 2, dining: 3, dining_seats: 2, pool: 2, laundry: 0, outdoor: 'both' } }, rooms: [
    { id: 8, type: 'bedroom', name: 'Bedroom 1', beds: { king: 1 } },
    { id: 9, type: 'terrace', name: 'Terrace' },
    { id: 10, type: 'living', name: 'Living Room', beds: { sofa_bed: 1 } },
  ] };
  const facts = briefFacts(unit, plan, { condoParking: 'assigned' });
  localStorage.removeItem(key);
  expect(facts.propertyLayout).toMatchObject({ unitType: '1 Bdr', guestCapacity: 3, halfBathrooms: 0,
    office: 'Office area', dining: 'Breakfast bar', diningSeats: 2, privatePool: 'Jacuzzi', laundryMachine: 'No' });
  expect(facts.sleepingArrangements).toEqual([{ room: 'Bedroom 1', beds: { king: 1 } },
    { room: 'Living Room', beds: { sofa_bed: 1 } }]);
  expect(facts.unitAmenities).toEqual({ unitWide: { wifi: 'yes' }, areas: [
    { area: 'Bedroom 1', amenities: { safe: 'yes' } }, { area: 'Terrace', amenities: { outdoorFurniture: 'no' } },
  ] });
  expect(JSON.stringify(facts)).not.toContain('secret');
  expect(briefFacts(unit, { ...plan, revision: 0 }, {})).toMatchObject({ propertyLayout: null, sleepingArrangements: [] });
});

test('brief separates the condo note from the host closing', () => {
  const key = 'hausin:listing:v1:condo-712';
  localStorage.setItem(key, JSON.stringify({ otherThingsToNote: 'Near the beach' }));
  try {
    const facts = briefFacts({ id: 6 }, {}, { condoId: 712 });
    expect(facts.condo.otherThingsToNote).toBe('Near the beach');
    expect(facts.listing.notes).toBe('Near the beach');
    expect(facts.about).toContain('✨ <b>HausIn: Your trusted host in the Riviera Maya</b>');
    expect(facts.about).toContain('since 2017');
  } finally { localStorage.removeItem(key); }
});

test('Unit Brief distinguishes no kitchen from unknown', () => {
  const kitchen = cooking => briefFacts({ id: 1 }, { revision: 1, configuration: { layout: { cooking } } }, {}).propertyLayout.kitchen;
  expect(kitchen('none')).toBe('No');
  expect(kitchen(null)).toBeUndefined();
});

test('groups room descriptions but keeps individual Exterior and Other captions and all visual descriptions', () => {
  const active = ['Bedroom','Bedroom','Other','Exterior','Exterior'].map((division, i) => ({
    id: String(i), type: i < 3 ? 'unit' : 'condo', division, roomId: division,
    caption: 'View '+i, alt: 'Scene '+i,
  }));
  const data = { active, channels: { Airbnb: { order: ['3','2','0','4','1'], main: '3' } },
    areas: [{ key: 'Bedroom', description: 'King bed' }, { key: 'Other', description: 'Ignore' }],
    sharedAreas: [{ key: 'Exterior', description: 'Ignore' }] };
  render(<ListingPhotos library={{ data }} unit={{ id: 1 }} />);
  expect(preview()).toEqual(['Scene 3','Scene 2','Scene 0','Scene 4','Scene 1']);
  for (const [label, captions] of [['Bedroom 2 photos', ['King bed']], ['Additional photos 1 photo', ['View 2']],
    ['Shared · Exterior 2 photos', ['View 3','View 4']]]) {
    fireEvent.click(screen.getByRole('button', { name: label }));
    for (const text of captions) expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByText('Ignore')).toBeNull();
    expect(screen.queryByText('View 0')).toBeNull();
    expect(screen.getAllByLabelText('Copy Visual description')).toHaveLength(label.includes('2 photos') ? 2 : 1);
    fireEvent.click(screen.getByText('← Photo Tour'));
  }
});


test('photo export cancels before fetching and streams the ZIP to the chosen file on retry', async () => {
  const original = window.showSaveFilePicker;
  const file = {};
  const pipeTo = jest.fn();
  window.showSaveFilePicker = jest.fn()
    .mockRejectedValueOnce(new DOMException('Canceled', 'AbortError'))
    .mockResolvedValueOnce({ createWritable: async () => file });
  request.mockResolvedValueOnce({ body: { pipeTo } });
  try {
    setup();
    const button = screen.getByRole('button', { name: 'Export Airbnb Photos' });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(pipeTo).toHaveBeenCalledWith(file));
    expect(window.showSaveFilePicker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'Airbnb_Photos.zip' }));
  } finally {
    window.showSaveFilePicker = original;
  }
});

test('Photo tour ranks rooms within unit and shared groups independently of the cover', () => {
  const active = [['Pool',13],['Bedroom 10',4],['Other',16],['Bedroom 2',4],['Living Room',1],['Dining Area',3],['Kitchenette',2],['Sleeping Area',4],
    ['Game Room',15],['Gym',11],['Hot Tub',14]].map(([division, tourRank], i) => ({
    id: String(i), type: i > 7 || i === 0 ? 'condo' : 'unit', division, roomId: division, tourRank,
  }));
  const data = { active, channels: { Airbnb: { order: active.map(p => p.id), main: '0' } } };
  render(<ListingPhotos library={{ data }} unit={{ id: 1 }} />);
  expect(screen.getAllByRole('button').filter(el => el.querySelector('small')).map(el => el.querySelector('strong').textContent)).toEqual([
    'Living Room', 'Kitchenette', 'Dining Area', 'Bedroom 2', 'Bedroom 10', 'Sleeping area', 'Additional photos',
    'Shared · Gym', 'Shared · Pool', 'Shared · Hot Tub', 'Shared · Game Room',
  ]);
});

test('pending export requests only missing uploads in a separate ZIP', async () => {
  const previous = window.showSaveFilePicker;
  const pipeTo = jest.fn();
  window.showSaveFilePicker = jest.fn().mockResolvedValue({ createWritable: async () => ({}) });
  request.mockResolvedValueOnce({ body: { pipeTo } });
  try {
    api.get.mockResolvedValueOnce({ data: { checks: { 'photos:ready': true, 'photo:a:0': true } } });
    setup();
    const button = screen.getByRole('button', { name: 'Export pending photos' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(pipeTo).toHaveBeenCalled());
    expect(JSON.parse(request.mock.calls.at(-1)[1].body)).toMatchObject({ format: 'pending', revision: 'one' });
    expect(window.showSaveFilePicker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'Airbnb_Pending_Photos.zip' }));
  } finally {
    window.showSaveFilePicker = previous;
  }
});

test.each([{}, { 'photo:a:0': true }, { 'photos:ready': true, 'photo:a:0': true, 'photo:c:0': true, 'review:first': true }])(
  'pending export stays disabled during setup and for description or order changes alone %j', async checks => {
    api.get.mockResolvedValueOnce({ data: { checks } });
    setup();
    await act(async () => {});
    expect(screen.getByText('Export pending photos')).toBeDisabled();
    expect(screen.getByText('Export Airbnb Photos')).toBeEnabled();
  });
