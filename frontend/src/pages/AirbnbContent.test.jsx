import { addGuideTabs } from './unitOverview/listingGuide';
import { request } from './photoLibrary';
import { briefFacts } from './unitOverview/airbnbBrief';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import api from '../api';
import AirbnbContent, { adminGuide, UnitAmenities, UnitContent } from './AirbnbContent';

jest.mock('./photoLibrary', () => ({ request: jest.fn(), api: '/photos' }));
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn() }));
beforeEach(() => { localStorage.clear(); api.get.mockReturnValue(new Promise(() => {})); });

function openDrafts() {
  fireEvent.click(screen.getByText('Listing content · Local drafts'));
}

test('condo copy is English only, inherited by ID and separate from global templates', () => {
  const { unmount } = render(<AirbnbContent condoId={7} condoName="Example" editCondo facts="Gym · 09:00–17:00" />);
  openDrafts();
  fireEvent.click(screen.getByText('Edit Condo descriptions · Example'));
  expect(screen.getByText(/Gym · 09:00/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Guest access · English'), { target: { value: 'Shared gym' } });
  expect(screen.queryByLabelText(/Español/)).toBeNull();
  fireEvent.click(screen.getByText('Save draft'));
  fireEvent.click(screen.getByText('Edit HausIn templates'));
  fireEvent.change(screen.getByLabelText('Interaction with guests · English'), { target: { value: 'Message our team' } });
  fireEvent.click(screen.getByText('Save draft'));
  unmount();
  const { rerender } = render(<AirbnbContent condoId={7} condoName="Example" />);
  openDrafts();
  expect(screen.getByText('Shared gym')).toBeInTheDocument();
  expect(screen.queryByText(/Edit Condo descriptions/)).toBeNull();
  expect(screen.queryByText(/Español/)).toBeNull();
  rerender(<AirbnbContent condoId={8} condoName="Example" />);
  expect(screen.queryByText('Shared gym')).toBeNull();
  expect(screen.getByText('Message our team')).toBeInTheDocument();
});

test('Wi-Fi defaults to Yes and preserves a saved No per unit', () => {
  const { unmount } = render(<UnitAmenities id={1} />);
  fireEvent.click(screen.getByLabelText('Edit Unit-wide amenities'));
  expect(screen.getByLabelText('Wi-Fi')).toHaveTextContent('Yes');
  fireEvent.mouseDown(screen.getByLabelText('Wi-Fi'));
  fireEvent.click(screen.getByRole('option', { name: 'No' }));
  fireEvent.click(screen.getByText('Save draft'));
  expect(screen.getByText('None')).toBeInTheDocument();
  unmount();
  render(<UnitAmenities id={2} />);
  expect(screen.getByText('Wi-Fi')).toBeInTheDocument();
  expect(briefFacts({ id: 2 }, {}, {}).unitAmenities.unitWide.wifi).toBe('yes');
  expect(briefFacts({ id: 1 }, {}, {}).unitAmenities.unitWide.wifi).toBe('no');
});

test('cancel discards edits and stale drafts cannot overwrite another tab', () => {
  render(<AirbnbContent />);
  openDrafts();
  fireEvent.click(screen.getByText('Edit HausIn templates'));
  localStorage.setItem('hausin:listing:v1:global', JSON.stringify({ interaction: { en: 'New version' } }));
  fireEvent.click(screen.getByText('Save draft'));
  expect(screen.getByText(/changed elsewhere/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.getByText('New version')).toBeInTheDocument();
});

test('linked units can read condo drafts when the photo library is unavailable', async () => {
  localStorage.setItem('hausin:listing:v1:condo-9', JSON.stringify({ access: { en: 'Shared pool access' } }));
  api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/identity') ? { id: 5, condo_id: 9, condo_name: 'Example' } : {} }));
  render(<UnitContent unit={{ id: 5 }} library={{ error: 'Unavailable' }} />);

  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  expect(await screen.findByDisplayValue(/Shared pool access/)).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/api/unit-details/5/cards/identity');
});

test('configured balconies and terraces have independent outdoor amenities in the brief', () => {
  const rooms = [{ id: 1, name: 'Balcony', type: 'balcony' }, { id: 2, name: 'Terrace', type: 'terrace' }];
  const { rerender } = render(<UnitAmenities id={8} rooms={rooms.slice(0, 1)} />);
  expect(screen.queryByLabelText('Edit Terrace')).toBeNull();
  rerender(<UnitAmenities id={8} rooms={rooms} />);
  for (const [name, field] of [['Balcony', 'Outdoor furniture'], ['Terrace', 'Outdoor dining area']]) {
    fireEvent.click(screen.getByLabelText('Edit ' + name));
    expect(screen.getByLabelText('Outdoor furniture')).toHaveTextContent('Unknown');
    expect(screen.getByLabelText('Outdoor dining area')).toHaveTextContent('Unknown');
    fireEvent.mouseDown(screen.getByLabelText(field));
    fireEvent.click(screen.getByRole('option', { name: 'Yes' }));
    fireEvent.click(screen.getByText('Save draft'));
  }
  const facts = briefFacts({ id: 8 }, { revision: 1, rooms }, {});
  expect(facts.rooms.map(r => r.amenities)).toEqual([{ outdoorFurniture: 'yes' }, { outdoorDiningArea: 'yes' }]);
});

test.each(['kitchen', 'kitchenette'])('%s inherits appliance answers and exports only applicable fields', type => {
  const rooms = [{ id: 1, type, name: type }, { id: 2, type: 'bathroom', name: 'Bathroom' }];
  localStorage.setItem('hausin:listing:v1:unit-4', JSON.stringify({ fridge: 'yes', iron: 'yes', dishwasher: 'yes',
    rooms: { 2: { tv: 'yes' } } }));
  render(<UnitAmenities id={4} rooms={rooms} />);
  expect(screen.queryByText('Bathroom')).toBeNull();
  fireEvent.click(screen.getByLabelText('Edit ' + type));
  expect(screen.getByLabelText('Refrigerator')).toHaveTextContent('Yes');
  expect(screen.queryByText(/Iron|Dishwasher|Smart TV/)).toBeNull();
  fireEvent.mouseDown(screen.getByLabelText('Coffee maker'));
  fireEvent.click(screen.getByRole('option', { name: 'No' }));
  fireEvent.click(screen.getByText('Save draft'));
  const facts = briefFacts({ id: 4 }, { revision: 1, rooms }, {});
  expect(facts.rooms.map(r => r.amenities)).toEqual([{ fridge: 'yes', coffee: 'no' }, {}]);
  expect(facts.amenities).toEqual({ wifi: 'yes' });
});

test('TVs and fans follow saved area IDs independently across reordering', () => {
  const rooms = [{ id: 7, type: 'living', name: 'Living room' }, { id: 9, type: 'bedroom', name: 'Bedroom 1' }];
  localStorage.setItem('hausin:listing:v1:unit-3', JSON.stringify({ tv: 'yes', dryer: 'yes', hairdryer: 'yes' }));
  const { unmount } = render(<UnitAmenities id={3} rooms={rooms} />);
  const choose = field => {
    fireEvent.mouseDown(screen.getByLabelText(field));
    fireEvent.click(screen.getByRole('option', { name: 'Yes' }));
  };
  fireEvent.click(screen.getByLabelText('Edit Living room'));
  expect(screen.queryByLabelText('Safe')).toBeNull();
  expect(screen.getByLabelText('Blackout shades')).toBeVisible();
  choose('Smart TV');
  fireEvent.click(screen.getByText('Save draft'));
  fireEvent.click(screen.getByLabelText('Edit Bedroom 1'));
  expect(screen.getByLabelText('Safe')).toBeVisible();
  expect(screen.getByLabelText('Blackout shades')).toBeVisible();
  choose('Smart TV');
  choose('Ceiling fan');
  fireEvent.click(screen.getByText('Save draft'));
  unmount();
  render(<UnitAmenities id={3} rooms={[rooms[1], rooms[0]]} />);
  expect(screen.getByText('Smart TV · Ceiling fan')).toBeInTheDocument();
  expect(screen.getByText('Smart TV')).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('hausin:listing:v1:unit-3'))).toMatchObject({
    dryer: 'yes', hairdryer: 'yes', rooms: { 7: { tv: 'yes' }, 9: { tv: 'yes', fan: 'yes' } },
  });
});

test.each([['Title', 50], ['Listing description', 500]])('%s enforces the limit without truncating pasted text', (label, limit) => {
  render(<AirbnbContent unitId={14} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const input = screen.getByRole('textbox', { name: label });
  fireEvent.change(input, { target: { value: 'a'.repeat(limit + 1) } });
  expect(screen.getByLabelText('Save ' + label)).toBeDisabled();
  expect(input).toHaveValue('a'.repeat(limit + 1));
  fireEvent.change(input, { target: { value: 'a'.repeat(limit) } });
  fireEvent.click(screen.getByLabelText('Save ' + label));
  expect(input).toHaveValue('a'.repeat(limit));
});

test('unit listing uses English only and preserves other languages and units', () => {
  const key = 'hausin:listing:v1:listing-14';
  localStorage.setItem(key, JSON.stringify({ title: { es: 'Terraza' } }));
  const { rerender } = render(<AirbnbContent unitId={14} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  expect(screen.queryByText('Español (México)')).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Garden terrace' } });
  fireEvent.click(screen.getByLabelText('Save Title'));
  expect(JSON.parse(localStorage.getItem(key)).title).toEqual({ en: 'Garden terrace', es: 'Terraza' });
  fireEvent.click(screen.getByRole('tab', { name: 'HausIn templates' }));
  expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
  fireEvent.click(screen.getByText('Edit HausIn templates'));
  expect(screen.getAllByRole('textbox')).toHaveLength(2);
  fireEvent.click(screen.getByText('Cancel'));
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Garden terrace');
  rerender(<AirbnbContent unitId={15} />);
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('');
});

test('notes copy use the complete field without appending shared text', () => {
  localStorage.setItem('hausin:listing:v1:condo-7', JSON.stringify({ location: { en: 'Garden district' } }));
  localStorage.setItem('hausin:listing:v1:global', JSON.stringify({ about: { en: 'Hosted by HausIn' } }));
  const { rerender } = render(<AirbnbContent unitId={4} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const notes = '<b>Stairs</b><br>Two flights';
  fireEvent.change(screen.getByRole('textbox', { name: 'Other details to note' }), { target: { value: notes } });
  rerender(<AirbnbContent unitId={4} condoId={7} />);


  fireEvent.click(screen.getByLabelText('Save Other details to note'));
  expect(JSON.parse(localStorage.getItem('hausin:listing:v1:listing-4'))).toEqual({ notes: { en: notes } });
  const original = navigator.clipboard;
  const writeText = jest.fn(() => new Promise(() => {}));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Copy Other details to note' }));
    expect(writeText).toHaveBeenCalledWith(notes);
  } finally {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: original });
  }
});

test('listing fields follow Airbnb order and retain edits across tabs', () => {
  localStorage.setItem('hausin:listing:v1:condo-8', JSON.stringify({ access: { en: 'Shared gym' } }));
  render(<AirbnbContent unitId={9} condoId={8} condoName="Example" />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const fields = screen.getAllByRole('textbox');
  ['Title', 'Public alias', 'Listing description', 'Your property', 'Guest access', 'Other details to note'].forEach((label, i) => {
    expect(fields[i]).toHaveAccessibleName(label);
  });
  expect(fields[4]).toHaveValue('Shared gym');
  expect(fields[4]).toHaveAttribute('readonly');
  fireEvent.click(fields[0]);
  fireEvent.change(fields[0], { target: { value: 'Terrace' } });
  fireEvent.click(screen.getByLabelText('Cancel Title'));
  fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  expect(fields[0]).toHaveValue('');
});

test('condo location facts stay in Condo Details and shared access remains available', () => {
  const key = 'hausin:listing:v1:condo-12';
  localStorage.setItem(key, JSON.stringify({ access: { en: 'Reviewed gym access' } }));
  const { unmount } = render(<AirbnbContent editCondo condoId={12} condoName="Garden" suggestion="New amenities" />);
  openDrafts();
  fireEvent.click(screen.getByText('Edit Condo descriptions · Garden'));
  expect(screen.getByLabelText('Guest access · English')).toHaveValue('Reviewed gym access');
  const facts = { Neighborhood: 'West End', 'Location highlights': 'Park views',
    'Nearby attractions': 'Museum, 10 minutes on foot', 'Location description': 'Next to the park.' };
  Object.entries(facts).forEach(([label,value]) => {
    fireEvent.change(screen.getByLabelText(label + ' · English'), { target: { value } });
  });
  fireEvent.click(screen.getByText('Save draft'));
  unmount();
  render(<AirbnbContent unitId={9} condoId={12} condoName="Garden" />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  Object.values(facts).forEach(text => expect(screen.queryByText(text)).toBeNull());
  expect(screen.queryByText(/Location · Garden/)).toBeNull();
  expect(screen.queryByText(/Enter only unit-specific/)).toBeNull();
  expect(screen.getByLabelText('Other details to note')).toHaveValue('');
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('');
  expect(screen.getByRole('textbox', { name: 'Listing description' })).toHaveValue('');
  expect(screen.getByRole('textbox', { name: 'Guest access' })).toHaveValue('Reviewed gym access');

  expect(screen.queryByText('West End')).toBeNull();
  expect(screen.queryByText(/Next to the park/)).toBeNull();
});

test('house rules use saved capacity, shared instructions and condo-specific quiet hours', () => {
  const listing = (id, condoId) => <UnitContent unit={{ id, pax: 2 }} library={{ data: { condoId } }}
    plan={{ revision: 1, configuration: { layout: { pax: 6 } } }} />;
  const { rerender } = render(listing(1, 7));
  fireEvent.click(screen.getByRole('tab', { name: 'House rules' }));
  expect(screen.getByText('Up to 6')).toBeVisible();
  expect(screen.getByText('22:00 – 08:00')).toBeVisible();
  expect(screen.queryByText(/Only guests included/)).toBeNull();
  expect(screen.queryByText(/return all beach towels/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Copy Lock up at checkout' })).toBeVisible();
  fireEvent.click(screen.getByText('Edit condo hours'));
  fireEvent.change(screen.getByLabelText('Quiet hours start'), { target: { value: '08:00' } });
  expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Quiet hours start'), { target: { value: '21:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  fireEvent.click(screen.getByText('Edit HausIn defaults'));
  fireEvent.change(screen.getByLabelText('Before checkout'), { target: { value: 'Return towels.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  rerender(listing(2, 7));
  expect(screen.getByText('21:00 – 08:00')).toBeVisible();
  rerender(listing(3, 8));
  expect(screen.getByText('22:00 – 08:00')).toBeVisible();
  fireEvent.click(screen.getByText('Edit HausIn defaults'));
  expect(screen.getByLabelText('Before checkout')).toHaveValue('Return towels.');
});

test('listing privacy protects shared text and the custom link independently per unit', () => {
  localStorage.setItem('hausin:listing:v1:condo-7', JSON.stringify({
    access: { en: 'Guests at Amira can use the gym.' }, location: { en: 'Located at AMIRA.' },
  }));
  const listing = id => <AirbnbContent unitId={id} condoId={7} condoName="Amira" city="Tulum" unitName="Amira_211" unitNumber="211" />;
  localStorage.setItem('hausin:listing:v1:listing-1', JSON.stringify({ allowCondo: true, allowNumber: true }));
  const { rerender } = render(listing(1));
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  expect(screen.queryByText('Listing details')).toBeNull();
  expect(screen.queryByText('Description privacy')).toBeNull();
  expect(screen.getAllByRole('tab')[0]).toHaveTextContent('Setup & Checklist');
  expect(screen.getAllByRole('tab')[2]).toHaveTextContent('Arrival guide');
  expect(screen.getByLabelText('Copy Guest access')).toBeDisabled();
  expect(screen.queryByText(/Shared location omitted/)).toBeNull();
  expect(screen.getByLabelText('Copy Custom link')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Public alias'), { target: { value: 'Palm Retreat' } });
  expect(screen.getByText('https://airbnb.com/h/hausin-palm-retreat-tulum')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Public alias'), { target: { value: 'amira-211' } });
  expect(screen.getByLabelText('Copy Custom link')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Public alias'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Suite 211' } });
  expect(screen.queryByLabelText('Allow condo name')).toBeNull();
  expect(screen.queryByLabelText('Allow unit number')).toBeNull();
  expect(screen.getByLabelText('Copy Title')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Save Title'));
  for (const value of ['amira', 'private-211', 'amira211']) {
    fireEvent.change(screen.getByLabelText('Public alias'), { target: { value } });
    expect(screen.getByLabelText('Copy Custom link')).toBeDisabled();
  }
  fireEvent.click(screen.getByLabelText('Cancel Public alias'));
  rerender(listing(2));
  expect(screen.getByLabelText('Copy Custom link')).toBeDisabled();

  expect(screen.getByLabelText('Copy Guest access')).toBeDisabled();
  expect(screen.getByLabelText('Title')).toHaveValue('');
});

test('room counts are allowed while explicit unit numbers remain restricted', () => {
  render(<AirbnbContent unitId={77} unitName="Garden_2" condoName="Garden" unitNumber="2" />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const title = screen.getByLabelText('Title');
  fireEvent.change(title, { target: { value: '2 bedrooms near the beach' } });
  expect(screen.getByLabelText('Copy Title')).toBeVisible();
  fireEvent.change(title, { target: { value: 'Apartment 2 near the beach' } });
  expect(screen.getByLabelText('Copy Title')).toBeDisabled();
});

test('custom links normalize the public alias and use the current city exactly once', () => {
  const { rerender } = render(<AirbnbContent unitId={3} city="Tulum" />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  fireEvent.change(screen.getByLabelText('Public alias'), { target: { value: 'HausIn-Oceanview-Tulum' } });
  expect(screen.getByText('https://airbnb.com/h/hausin-oceanview-tulum')).toBeVisible();
  rerender(<AirbnbContent unitId={3} city="Playa del Carmen" />);
  expect(screen.getByText('https://airbnb.com/h/hausin-oceanview-playa')).toBeVisible();
  rerender(<AirbnbContent unitId={3} />);
  expect(screen.getByLabelText('Copy Custom link')).toBeDisabled();
});

test('shared guide checks override cached totals and count each complete photo once', async () => {
  const checks = { 'field:0': true, 'photo:a:0': true, 'photo:a:1': true, 'photo:b:2': true };
  api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/guide-progress') ? { checks } : {} }));
  const data = { revision: 'rev', channels: { Airbnb: { order: ['b','a'] } },
    active: [{ id: 'a', division: 'Kitchen' }, { id: 'b', division: 'Other' }] };
  localStorage.setItem('hausin:listing:v1:guide-progress:26:rev', JSON.stringify({ done: 10, total: 10 }));
  render(<AirbnbContent unitId={26} library={{ data }} />);
  expect(await screen.findByText('2 of 11 tasks')).toBeVisible();
  expect(screen.getByLabelText('Listing info')).not.toBeChecked();
});

test.each([[true, '2 of 10 tasks'], [false, '1 of 9 tasks']])(
  'guide counts only present field IDs with common code %s', async (hasCommonAreaCode, expected) => {
    const checks = { 'field:8': true, 'field:9': true };
    api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/guide-progress') ? { checks, hasCommonAreaCode } : {} }));
    render(<AirbnbContent unitId={26} library={{ data: { revision: 'rev' } }} />);
    expect(await screen.findByText(expected)).toBeVisible();
  });

test('listing checklist follows guide totals live and reverses completion', async () => {
  api.get.mockResolvedValue({ data: { private_ical_enabled: false } });
  const data = { revision: 'rev', channels: { Airbnb: { order: ['a','b'] } },
    active: [{ id: 'a', division: 'Kitchen' }, { id: 'b', division: 'Other' }] };
  localStorage.setItem('hausin:airbnb:cover:v1:26', 'layer');
  const key = 'hausin:listing:v1:guide-progress:26:rev:cover';
  localStorage.setItem(key, JSON.stringify({ done: 4, total: 12 }));
  render(<AirbnbContent unitId={26} library={{ data }} />);
  const box = await screen.findByLabelText('Listing info');
  expect(box).toBeDisabled();
  expect(screen.getByText('4 of 12 tasks')).toBeVisible();
  for (const done of [12, 11]) {
    localStorage.setItem(key, JSON.stringify({ done, total: 12 }));
    fireEvent(window, new StorageEvent('storage', { key }));
    expect(box.checked).toBe(done === 12);
    expect(screen.getByText('Listing checklist · ' + (done === 12 ? 1 : 0) + ' of 8')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Airbnb guide progress' })).toHaveAttribute('aria-valuenow', String(Math.round(100 * done / 12)));
  }
});

test('manual listing checks are scoped by unit and cleaning fee changes need review', async () => {
  api.get.mockResolvedValue({ data: { private_ical_enabled: false } });
  const listing = (id, fee) => <AirbnbContent unitId={id} cleaningFee={fee} />;
  const { rerender } = render(listing(41, 0));
  fireEvent.click(screen.getByRole('tab', { name: 'Setup & Checklist' }));
  expect(await screen.findByText('Sync off')).toBeVisible();
  expect(screen.getAllByRole('checkbox')).toHaveLength(8);
  expect(screen.getByText('Connect the listing and verify the rates')).toBeVisible();
  expect(screen.getByText('Dynamic pricing').closest('label').parentElement.nextElementSibling).toBeNull();
  fireEvent.click(screen.getByLabelText('Availability'));
  fireEvent.click(screen.getByLabelText('Cleaning fee'));
  fireEvent.click(screen.getByLabelText('Scheduled messages'));
  expect(screen.getByText(/3 of 8/)).toBeVisible();
  rerender(listing(42, null));
  expect(await screen.findByText('Sync off')).toBeVisible();
  expect(screen.getByLabelText('Scheduled messages')).not.toBeChecked();
  expect(screen.getByLabelText('Availability')).not.toBeChecked();
  expect(screen.getByLabelText('Cleaning fee')).toBeDisabled();
  rerender(listing(41, 300));
  expect(await screen.findByText('Sync off')).toBeVisible();
  expect(screen.getByLabelText('Scheduled messages')).toBeChecked();
  expect(screen.getByLabelText('Availability')).toBeChecked();
  expect(screen.getByLabelText('Cleaning fee')).not.toBeChecked();
});


test('listing import keeps a separate immutable original across edits and saves', async () => {
  const data = { title: 'Private terrace', summary: 'Park views', property: 'One bedroom', access: 'Gym', notes: 'Two steps', publicAlias: 'terrace' };
  request.mockResolvedValueOnce({ json: async () => ({ listingOnly: true, listing: data }) });
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  const listing = <AirbnbContent unitId={9} condoId={4} city="Tulum" />;
  try {
    const { unmount } = render(listing);
    fireEvent.change(screen.getByLabelText('Import listing ZIP'), { target: { files: [new File(['zip'], 'test.zip')] } });
    expect(await screen.findByDisplayValue('Private terrace')).toBeVisible();
    expect(screen.getByLabelText('Guest access')).toHaveValue('Gym');
    expect(screen.getByLabelText('Imported Custom link')).toHaveTextContent('hausin-terrace-tulum');
    expect(screen.getByLabelText('Public alias')).toHaveValue('terrace');
    expect(JSON.parse(localStorage.getItem('hausin:listing:v1:listing-9'))).toMatchObject({ imported: data, title: { en: data.title } });
    expect(screen.queryByText('Guest preview')).toBeNull();
    expect(screen.queryByText('Save draft')).toBeNull();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Terrace view' } });
    fireEvent.click(screen.getByLabelText('Save Title'));
    unmount();
    render(listing);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
    expect(screen.getByLabelText('Imported Title')).toHaveTextContent('Private terrace');
    expect(screen.getByLabelText('Title')).toHaveValue('Terrace view');
    fireEvent.click(screen.getByLabelText('Restore imported Title'));
    expect(screen.getByLabelText('Title')).toHaveValue('Private terrace');
  } finally { confirm.mockRestore(); }
});
test('editing requires selection and leaving a changed field requires confirmation', () => {
  render(<AirbnbContent unitId={14} condoId={7} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const title = screen.getByLabelText('Title');
  const access = screen.getByLabelText('Guest access');
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    expect(title).toHaveAttribute('readonly');
    fireEvent.click(title);
    expect(title).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('Save Title')).toBeDisabled();
    expect(screen.getByLabelText('Cancel Title')).toBeDisabled();
    fireEvent.change(title, { target: { value: 'Terrace' } });
    expect(screen.getByLabelText('Save Title')).toBeEnabled();
    expect(screen.getByLabelText('Cancel Title')).toBeEnabled();
    fireEvent.click(access);
    expect(title).toHaveValue('Terrace');
    expect(access).toHaveAttribute('readonly');
    fireEvent.click(access);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(title).toHaveValue('');
    expect(access).not.toHaveAttribute('readonly');
    fireEvent.change(access, { target: { value: 'Pool' } });
    fireEvent.click(screen.getByLabelText('Save Guest access'));
    expect(access).toHaveAttribute('readonly');
    expect(JSON.parse(localStorage.getItem('hausin:listing:v1:listing-14'))).toEqual({ accessCondo: 7, access: { en: 'Pool' } });
  } finally { confirm.mockRestore(); }
});

test('listing descriptions wrap and all fields expose a copy control', () => {
  render(<AirbnbContent unitId={14} city="Tulum" />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const inputs = screen.getAllByRole('textbox');
  expect(inputs).toHaveLength(6);
  expect(inputs.map(input => input.tagName)).toEqual(['INPUT', 'INPUT', 'TEXTAREA', 'TEXTAREA', 'TEXTAREA', 'TEXTAREA']);
  const buttons = screen.getAllByRole('button', { name: /^Copy / });
  expect(buttons).toHaveLength(6);
  buttons.forEach(button => expect(button).toBeDisabled());
  fireEvent.change(screen.getByLabelText('Your property'), { target: { value: 'Long line'.repeat(100) } });
  expect(screen.getByLabelText('Copy Your property')).toBeEnabled();
});

test('house rules preserve internal headings and omit the field label', () => {
  const original = navigator.clipboard;
  const writeText = jest.fn(() => new Promise(() => {}));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<AirbnbContent unitId={14} />);
    fireEvent.click(screen.getByRole('tab', { name: 'House rules' }));
    for (const label of ['Lock up at checkout', 'Before checkout', 'During the stay']) {
      fireEvent.click(screen.getByLabelText('Copy ' + label));
    }
    const [lock, checkout, stay] = writeText.mock.calls.map(([text]) => text);
    expect(lock).toMatch(/^Before leaving, please make sure/);
    expect(checkout).toMatch(/^Before leaving, please turn off/);
    expect(stay).not.toMatch(/During the stay/i);
    expect(stay.split('\n\n').filter((_, i) => i % 2 === 0)).toEqual([
      'VISITORS', 'CARE OF THE HOME', 'ENERGY USE', 'SHARED AREAS',
    ]);
    expect(screen.queryByText(/VISITORS/)).toBeNull();
  } finally {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: original });
  }
});

test('setup edits sync without rewriting the private feed and reads the saved state back', async () => {
  const setup = { private_ical_enabled: true, airbnb_id: '123', export_ready: true,
    airbnb_ical: 'https://www.airbnb.com/calendar/ical/123.ics?s=synthetic', last_success: '2026-01-01T00:00:00Z' };
  api.get.mockResolvedValueOnce({ data: setup }).mockResolvedValueOnce({ data: { ...setup, private_ical_enabled: false } });
  api.patch.mockResolvedValueOnce({ data: { id: 7 } });
  render(<AirbnbContent unitId={7} unit={{ host_type: 'Co-Host', airbnb_pay_route: 'Santander' }} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Setup & Checklist' }));
  expect(await screen.findByText('Sync on')).toBeVisible();
  const listingLink = screen.getByRole('link', { name: 'Open Airbnb listing in a new tab' });
  expect(listingLink).toHaveAttribute('href', 'https://www.airbnb.com/rooms/123');
  expect(listingLink).toHaveAttribute('target', '_blank');
  expect(screen.queryByLabelText('Copy Listing URL')).toBeNull();
  expect(screen.getByText('Santander')).toBeVisible();
  expect(screen.queryByText('Linens fee')).toBeNull();
  expect(screen.getByRole('switch', { name: 'Airbnb calendar sync' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByLabelText('Airbnb → HausIn')).toBeChecked();
  expect(screen.queryByDisplayValue(setup.airbnb_ical)).toBeNull();
  fireEvent.click(screen.getByLabelText('HausIn → Airbnb'));
  expect(localStorage.getItem('hausin:listing:v1:checklist:7')).toBe('{"outbound":true}');
  expect(screen.queryByText('Edit connection')).toBeNull();
  fireEvent.click(screen.getByLabelText('Airbnb calendar sync'));
  expect(await screen.findByText('Sync off')).toBeVisible();
  expect(api.patch).toHaveBeenCalledWith('/api/unit-details/7/cards/setup', { private_ical_enabled: false });
  expect(screen.getByText('Copy HausIn iCal URL')).toBeDisabled();
  expect(screen.getByLabelText('Airbnb → HausIn')).not.toBeChecked();
});

test('URL rows edit in place and only submit the selected field', async () => {
  const setup = { airbnb_ical: 'https://www.airbnb.com/calendar/ical/123.ics?s=test', airbnb_id: '123' };
  api.get.mockResolvedValueOnce({ data: setup }).mockResolvedValueOnce({ data: setup });
  api.patch.mockResolvedValueOnce({ data: { id: 7 } });
  render(<AirbnbContent unitId={7} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Setup & Checklist' }));
  fireEvent.click(await screen.findByLabelText('Edit Listing URL'));
  expect(screen.getByLabelText('Listing URL')).toHaveValue('https://www.airbnb.com/rooms/123');
  expect(screen.getByLabelText('Save Listing URL')).toBeDisabled();
  expect(screen.queryByDisplayValue(setup.airbnb_ical)).toBeNull();
  fireEvent.click(screen.getByLabelText('Edit Airbnb iCal URL'));
  const feed = screen.getByLabelText('Airbnb iCal URL');
  expect(feed).toHaveValue(setup.airbnb_ical);
  fireEvent.change(feed, { target: { value: setup.airbnb_ical + '2' } });
  fireEvent.click(screen.getByLabelText('Save Airbnb iCal URL'));
  expect(await screen.findByLabelText('Edit Airbnb iCal URL')).toBeVisible();
  expect(api.patch).toHaveBeenLastCalledWith('/api/unit-details/7/cards/setup', { airbnb_ical: setup.airbnb_ical + '2' });
});

test('linked listings inherit condo notes and the latest closing without changing legacy unit drafts', () => {
  const key = 'hausin:listing:v1:';
  localStorage.setItem(key + 'condo-72', JSON.stringify({ otherThingsToNote: 'Near the park' }));
  localStorage.setItem(key + 'listing-71', JSON.stringify({ notes: { en: 'Legacy draft' } }));
  localStorage.setItem(key + 'global', JSON.stringify({ about: { en: 'Hosted by HausIn' } }));
  const { rerender } = render(<AirbnbContent unitId={71} condoId={72} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  const field = screen.getByLabelText('Other things to note');
  expect(field).toHaveValue('Near the park\n\nHosted by HausIn');
  expect(field).toHaveAttribute('readonly');
  rerender(<AirbnbContent unitId={73} condoId={72} />);
  expect(screen.getByLabelText('Other things to note')).toHaveValue('Near the park\n\nHosted by HausIn');
  rerender(<AirbnbContent unitId={71} condoId={74} />);
  expect(screen.getByLabelText('Other details to note')).toHaveValue('Legacy draft');
});

test.each([
  [2, 'living', 'Dining table', 'diningTable'],
  [3, 'kitchen', 'Breakfast bar', 'breakfastBar'],
  [3, 'kitchenette', 'Breakfast bar', 'breakfastBar'],
])('dining option %i applies only in %s and follows layout changes', (dining, type, label, key) => {
  const rooms = [{ id: 1, name: 'Room', type }];
  const { rerender } = render(<UnitAmenities id={8} rooms={rooms} dining={dining} />);
  fireEvent.click(screen.getByLabelText('Edit Room'));
  fireEvent.mouseDown(screen.getByLabelText(label));
  fireEvent.click(screen.getByRole('option', { name: 'Yes' }));
  fireEvent.click(screen.getByText('Save draft'));
  const facts = value => briefFacts({ id: 8 }, { revision: 1, rooms, configuration: { layout: { dining: value } } }, {});
  expect(facts(dining).unitAmenities.areas[0].amenities[key]).toBe('yes');
  for (const value of [0, 1, dining === 2 ? 3 : 2]) {
    rerender(<UnitAmenities id={8} rooms={rooms} dining={value} />);
    expect(screen.queryByText(label)).toBeNull();
    expect(facts(value).rooms[0].amenities[key]).toBeUndefined();
  }
});

test('reference column shows condo content before import and keeps unit edits separate', () => {
  const prefix = 'hausin:listing:v1:';
  localStorage.setItem(prefix + 'condo-81', JSON.stringify({ access: { en: 'Shared rooftop' }, otherThingsToNote: 'Near the beach' }));
  localStorage.setItem(prefix + 'global', JSON.stringify({ about: { en: 'Hosted by HausIn' } }));
  const { rerender } = render(<AirbnbContent unitId={80} condoId={81} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  expect(screen.getByLabelText('Imported Guest access')).toHaveTextContent('Shared rooftop');
  expect(screen.getByLabelText('Imported Other things to note')).toHaveTextContent('Near the beach Hosted by HausIn');
  fireEvent.change(screen.getByLabelText('Guest access'), { target: { value: 'Private terrace' } });
  fireEvent.click(screen.getByLabelText('Save Guest access'));
  expect(screen.getByLabelText('Imported Guest access')).toHaveTextContent('Shared rooftop');
  expect(screen.getByLabelText('Guest access')).toHaveValue('Private terrace');
  rerender(<AirbnbContent unitId={80} condoId={82} />);
  expect(screen.getByLabelText('Imported Guest access')).toHaveTextContent('—');
});

test('editing access after a condo switch cannot revive the old ZIP shared fields', () => {
  const prefix = 'hausin:listing:v1:';
  localStorage.setItem(prefix + 'listing-90', JSON.stringify({ accessCondo: 91, imported: { access: 'Old gym', notes: 'Old location' } }));
  localStorage.setItem(prefix + 'condo-92', JSON.stringify({ access: { en: 'New pool' }, otherThingsToNote: 'New location' }));
  render(<AirbnbContent unitId={90} condoId={92} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Title & description' }));
  fireEvent.change(screen.getByLabelText('Guest access'), { target: { value: 'Pool and garden' } });
  fireEvent.click(screen.getByLabelText('Save Guest access'));
  expect(screen.getByLabelText('Imported Guest access')).toHaveTextContent('New pool');
  expect(screen.getByLabelText('Imported Other things to note')).toHaveTextContent('New location');
});

test('arrival times default and save separately for each unit', async () => {
  api.get.mockResolvedValue({ data: { access_type: 'Lockbox' } });
  async function open(id) {
    const view = render(<AirbnbContent unitId={id} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Arrival guide' }));
    await screen.findByText('Lockbox');
    return view;
  }
  const fields = ['Start time', 'End time', 'Checkout time'];
  const check = values => fields.forEach((label, i) => expect(screen.getByLabelText(label)).toHaveTextContent(values[i]));
  const first = await open(52);
  const defaults = ['3:00 PM', 'Flexible', '11:00 AM'];
  const custom = ['2:30 PM', '10:00 PM', '12:00 PM'];
  check(defaults);
  fields.forEach((label, i) => {
    fireEvent.mouseDown(screen.getByLabelText(label));
    fireEvent.click(screen.getByRole('option', { name: custom[i] }));
  });
  first.unmount();
  const second = await open(53);
  check(defaults);
  second.unmount();
  await open(52);
  check(custom);
});

test('arrival edits store wording only, retain live codes and support discard', async () => {
  async function open(code, extra) {
    api.get.mockResolvedValue({ data: { access_type: 'Lockbox', access_code: code, ...extra } });
    const view = render(<AirbnbContent unitId={78} unitFloor={0} unitNumber="08" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Arrival guide' }));
    await screen.findByText('Lockbox');
    return view;
  }
  const first = await open('0039', { door_code: '#3846', common_area_code: 'B-535' });
  expect(screen.getByText('Building code')).toBeVisible();
  expect(screen.getByText('Common area code')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Edit check-in instructions'));
  const input = screen.getByRole('textbox', { name: 'Check-in instructions' });
  const save = screen.getByLabelText('Save check-in instructions');
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: 'Use 0039' } });
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: 'Enter {accessCode}. Pool gate {commonAreaCode}.' } });
  fireEvent.click(save);
  expect(screen.getByText('Enter 0039. Pool gate B-535.')).toBeVisible();
  expect(JSON.stringify(localStorage)).not.toMatch(/0039|3846|B-535/);
  first.unmount();
  const second = await open('0040', { door_code: '#3876', common_area_code: 'B-536' });
  fireEvent.click(screen.getByLabelText('Edit check-in instructions'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Check-in instructions' }), { target: { value: 'Discard me' } });
  fireEvent.click(screen.getByLabelText('Discard check-in instructions'));
  expect(screen.getByText('Enter 0040. Pool gate B-536.')).toBeVisible();
  second.unmount();
  await open('0041', { common_area_code: ' ' });
  expect(screen.getByText('Enter 0041.')).toBeVisible();
  expect(screen.queryByText('Common area code')).toBeNull();
  expect(screen.queryByText('Building code')).toBeNull();
});

test('check-in defaults apply across units and unit overrides can be reset', async () => {
  api.get.mockResolvedValue({ data: { access_type: 'Lockbox', access_code: '0067' } });
  const unit = id => <AirbnbContent unitId={id} unitFloor={0} unitNumber="08" />;
  const { unmount } = render(unit(301));
  fireEvent.click(screen.getByRole('tab', { name: 'HausIn templates' }));
  fireEvent.click(screen.getByText('Edit check-in templates'));
  fireEvent.change(screen.getByLabelText('Lockbox'), { target: { value: 'Shared key box {accessCode}' } });
  fireEvent.click(screen.getByText('Save draft'));
  unmount();
  render(unit(302));
  fireEvent.click(screen.getByRole('tab', { name: 'Arrival guide' }));
  fireEvent.click(await screen.findByText('Shared key box 0067'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Check-in instructions' }), { target: { value: 'Side door {accessCode}' } });
  fireEvent.click(screen.getByLabelText('Save check-in instructions'));
  expect(screen.getByText('Side door 0067')).toBeVisible();
  fireEvent.click(screen.getByText('Use HausIn default'));
  expect(screen.getByText('Shared key box 0067')).toBeVisible();
});

test('four-field ZIP keeps the exact sharing link and inherits condo copy', async () => {
  const listing = { title: 'Near the beach', summary: 'Walk to the beach', property: 'King bed',
    customLink: 'https://airbnb.com/h/hausin-garden203' };
  localStorage.setItem('hausin:listing:v1:condo-97', JSON.stringify({ access: { en: 'Shared pool' }, otherThingsToNote: 'Nearby park' }));
  request.mockResolvedValueOnce({ json: async () => ({ listingOnly: true, listing }) });
  render(<AirbnbContent unitId={26} condoId={97} condoName="Garden" unitNumber="203" city="Playa del Carmen" />);
  fireEvent.change(screen.getByLabelText('Import listing ZIP'), { target: { files: [new File(['zip'], 'test.zip')] } });
  expect(await screen.findByDisplayValue('Near the beach')).toBeVisible();
  expect(screen.getByLabelText('Imported Custom link')).toHaveTextContent(listing.customLink);
  expect(screen.getByLabelText('Public alias')).toHaveValue(listing.customLink);
  const original = navigator.clipboard;
  const writeText = jest.fn(() => new Promise(() => {}));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    fireEvent.click(screen.getByLabelText('Copy Custom link'));
    expect(writeText).toHaveBeenCalledWith('hausin-garden203');
  } finally {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: original });
  }
  expect(screen.getByLabelText('Guest access')).toHaveValue('Shared pool');
  expect(screen.getByLabelText('Other things to note').value).toContain('Nearby park');
});

test('admin export uses current overrides and inherited fields, with private arrival data only in the guide', async () => {
  const save = (scope, data) => localStorage.setItem('hausin:listing:v1:' + scope, JSON.stringify(data));
  save('listing-26', { imported: { summary: 'Stale import' }, summary: { en: 'Latest copy' },
    accessCondo: 19, access: { en: 'Unit access' }, publicAlias: 'https://airbnb.com/h/hausin-example203' });
  save('condo-19', { access: { en: 'Default access' }, otherThingsToNote: 'Latest location' });
  save('global', { about: { en: 'Team closing' }, interaction: { en: 'Message our team' } });
  save('quiet-hours-19', { start: '21:00', end: '07:00' });
  save('rules', { stay: 'No visitors' });
  save('manual', { manual: { en: 'Revised manual' } });
  save('arrival-copy-26-19', { Lockbox: 'Building {buildingCode}.\n\nEnter {accessCode} at {unit}.' });
  api.get.mockResolvedValueOnce({ data: { access_type: 'Lockbox', access_code: '0012', door_code: 'A1',
    wifi_name: 'Network', wifi_password: 'testing-only', backup_lockbox: 'omit-me' } })
    .mockResolvedValueOnce({ data: { condo: { id: 19, googleMaps: 'https://maps.app.goo.gl/fake' } } });
  const guide = await adminGuide({ unitId: 26, condoId: 19, unitNumber: '203', unitFloor: 2 });
  expect(Object.fromEntries(guide.listing)).toMatchObject({ 'Listing description': 'Latest copy', 'Guest access': 'Unit access',
    'Other details to note': 'Latest location\n\nTeam closing', 'Custom link': 'https://airbnb.com/h/hausin-example203' });
  const html = new DOMParser().parseFromString(addGuideTabs('<!--listing-tabs-->', guide), 'text/html');
  expect(html.querySelectorAll('#listing input + strong + button svg')).toHaveLength(7);
  expect(guide.listing[4]).toEqual(['Interaction with guests', 'Message our team']);
  expect(html.querySelector('#listing [data-copy]').textContent).toBe('hausin-example203');
  for (const section of ['rules', 'arrival']) {
    expect(html.querySelectorAll('#' + section + ' input')).toHaveLength(1);
    expect(html.querySelector('#' + section + ' h1 input')).not.toBeNull();
  }
  const row = html.querySelector('#rules section');
  expect([...row.querySelectorAll('strong')].map(el => el.textContent)).toEqual([
    'Overnight guests', 'Pets', 'Smoking', 'Events', 'Commercial photography', 'Quiet hours',
  ]);
  expect(row.textContent).toContain('Allowed outdoors only');
  expect(row.querySelector('button')).toBeNull();
  const actions = html.querySelector('#rules section:last-child');
  expect(actions.querySelectorAll('button svg')).toHaveLength(3);
  expect(actions.querySelectorAll('p[hidden]')).toHaveLength(3);
  expect(actions.querySelector('[aria-label="Copy During the stay"]').nextElementSibling.textContent).toBe('No visitors');
  expect(row.textContent).toContain('21:00 – 07:00');
  expect(Object.fromEntries(guide.rules)).toMatchObject({ 'During the stay': 'No visitors' });
  const arrival = html.querySelector('#arrival section');
  expect(arrival.firstElementChild.textContent).toMatch(/3:00 PM – Flexible\s+Checkout 11:00 AM/);
  expect(arrival.firstElementChild.querySelector('button')).toBeNull();
  expect(arrival.textContent).toContain('Check-in method · Lockbox');
  expect(arrival.textContent).not.toMatch(/Access code|Building code/);
  const directions = arrival.querySelector('[aria-label="Copy Directions"]');
  expect(directions.querySelector('svg')).not.toBeNull();
  expect(directions.nextElementSibling.hidden).toBe(true);
  expect(directions.nextElementSibling.textContent).toBe('https://maps.app.goo.gl/fake');
  const instructions = arrival.querySelector('[aria-label="Copy check-in instructions"]');
  expect(instructions.querySelector('svg')).not.toBeNull();
  expect(instructions.previousSibling.textContent).toContain('Lockbox');
  expect(instructions.nextElementSibling.hidden).toBe(false);
  expect(instructions.nextElementSibling.textContent)
    .toBe('Building A1.\nEnter 0012 at 203.');
  const wifi = arrival.querySelector('[aria-label="Copy Wi-Fi network name"]').parentElement.parentElement;
  expect(wifi.querySelectorAll('button svg')).toHaveLength(2);
  expect([...wifi.querySelectorAll('p:not([hidden])')].map(el => el.textContent)).toEqual(['Network', 'testing-only']);
  const manual = arrival.querySelector('[aria-label="Copy House manual"]');
  expect(manual.querySelector('svg')).not.toBeNull();
  expect(manual.nextElementSibling.hidden).toBe(true);
  expect(manual.nextElementSibling.textContent).toBe('Revised manual');
  expect(Object.fromEntries(guide.arrival)).toMatchObject({ 'Wi-Fi password': 'testing-only', 'House manual': 'Revised manual', Directions: 'https://maps.app.goo.gl/fake' });
  expect(JSON.stringify(guide)).not.toMatch(/omit-me|Stale import/);
  expect(JSON.stringify(localStorage)).not.toContain('testing-only');
});

test('a guide opened from Condo Overview uses the unit snapshot without reading unrelated local drafts', async () => {
  localStorage.setItem('hausin:listing:v1:listing-26', JSON.stringify({ summary: { en: 'Old browser copy' } }));
  api.get.mockResolvedValueOnce({ data: { access_type: 'Lockbox' } }).mockResolvedValueOnce({ data: {} });
  const guide = await adminGuide({ unitId: 26, condoId: 19 }, {
    'listing-26': { value: { summary: { en: 'Saved unit copy' } } },
    'condo-19': { value: { access: { en: 'Shared rooftop' } } },
  });
  expect(JSON.stringify(guide.listing)).toContain('Saved unit copy');
  expect(JSON.stringify(guide.listing)).toContain('Shared rooftop');
  expect(JSON.stringify(guide.listing)).not.toContain('Old browser copy');
});
