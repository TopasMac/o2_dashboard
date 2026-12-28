import { briefFacts } from './unitOverview/airbnbBrief';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import api from '../api';
import AirbnbContent, { UnitAmenities, UnitContent } from './AirbnbContent';

jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn() }));

beforeEach(() => localStorage.clear());

function openDrafts() {
  fireEvent.click(screen.getByText('Listing content · Local drafts'));
}

test('condo copy is bilingual, inherited by ID and separate from global templates', () => {
  const { unmount } = render(<AirbnbContent condoId={7} condoName="Example" editCondo facts="Gym · 09:00–17:00" />);
  openDrafts();
  fireEvent.click(screen.getByText('Edit Condo descriptions · Example'));
  expect(screen.getByText(/Gym · 09:00/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Guest access · English'), { target: { value: 'Shared gym' } });
  fireEvent.change(screen.getByLabelText('Guest access · Español (México)'), { target: { value: 'Gimnasio compartido' } });
  fireEvent.click(screen.getByText('Save draft'));
  fireEvent.click(screen.getByText('Edit HausIn templates'));
  fireEvent.change(screen.getByLabelText('Interaction with guests · English'), { target: { value: 'Message our team' } });
  fireEvent.click(screen.getByText('Save draft'));
  unmount();
  const { rerender } = render(<AirbnbContent condoId={7} condoName="Example" />);
  openDrafts();
  expect(screen.getByText('Shared gym')).toBeInTheDocument();
  expect(screen.queryByText(/Edit Condo descriptions/)).toBeNull();
  fireEvent.click(screen.getByText('Español (México)'));
  expect(screen.getByText('Gimnasio compartido')).toBeInTheDocument();
  rerender(<AirbnbContent condoId={8} condoName="Example" />);
  expect(screen.queryByText('Gimnasio compartido')).toBeNull();
  fireEvent.click(screen.getByText('English'));
  expect(screen.getByText('Message our team')).toBeInTheDocument();
});

test('unknown and no are distinct, and amenities stay with the unit', () => {
  const { unmount } = render(<UnitAmenities id={1} />);
  fireEvent.click(screen.getByLabelText('Edit Unit-wide amenities'));
  fireEvent.mouseDown(screen.getByLabelText('Wi-Fi'));
  fireEvent.click(screen.getByRole('option', { name: 'No' }));
  fireEvent.click(screen.getByText('Save draft'));
  expect(screen.getByText('None')).toBeInTheDocument();
  unmount();
  render(<UnitAmenities id={2} />);
  expect(screen.getByText('To confirm')).toBeInTheDocument();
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
  api.get.mockResolvedValueOnce({ data: { id: 5, condo_id: 9, condo_name: 'Example' } });
  render(<UnitContent unit={{ id: 5 }} library={{ error: 'Unavailable' }} />);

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
  expect(facts.amenities).toEqual({});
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
  expect(screen.getByText(/Only guests included/)).toBeVisible();
  expect(screen.getByText(/return all beach towels/)).toBeVisible();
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
  expect(screen.getByText('Return towels.')).toBeVisible();
});

test('listing privacy protects shared text and the custom link independently per unit', () => {
  localStorage.setItem('hausin:listing:v1:condo-7', JSON.stringify({
    access: { en: 'Guests at Amira can use the gym.' }, location: { en: 'Located at AMIRA.' },
  }));
  const listing = id => <AirbnbContent unitId={id} condoId={7} condoName="Amira" city="Tulum" unitName="Amira_211" unitNumber="211" />;
  localStorage.setItem('hausin:listing:v1:listing-1', JSON.stringify({ allowCondo: true, allowNumber: true }));
  const { rerender } = render(listing(1));
  expect(screen.queryByText('Listing details')).toBeNull();
  expect(screen.queryByText('Description privacy')).toBeNull();
  expect(screen.getAllByRole('tab')[1]).toHaveTextContent('Arrival guide');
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
  const title = screen.getByLabelText('Title');
  fireEvent.change(title, { target: { value: '2 bedrooms near the beach' } });
  expect(screen.getByLabelText('Copy Title')).toBeVisible();
  fireEvent.change(title, { target: { value: 'Apartment 2 near the beach' } });
  expect(screen.getByLabelText('Copy Title')).toBeDisabled();
});

test('custom links normalize the public alias and use the current city exactly once', () => {
  const { rerender } = render(<AirbnbContent unitId={3} city="Tulum" />);
  fireEvent.change(screen.getByLabelText('Public alias'), { target: { value: 'HausIn-Oceanview-Tulum' } });
  expect(screen.getByText('https://airbnb.com/h/hausin-oceanview-tulum')).toBeVisible();
  rerender(<AirbnbContent unitId={3} city="Playa del Carmen" />);
  expect(screen.getByText('https://airbnb.com/h/hausin-oceanview-playa')).toBeVisible();
  rerender(<AirbnbContent unitId={3} />);
  expect(screen.getByLabelText('Copy Custom link')).toBeDisabled();
});

test('manual listing checks are scoped by unit and cleaning fee changes need review', async () => {
  api.get.mockResolvedValue({ data: { private_ical_enabled: false } });
  const listing = (id, fee) => <AirbnbContent unitId={id} cleaningFee={fee} />;
  const { rerender } = render(listing(41, 0));
  fireEvent.click(screen.getByRole('tab', { name: 'Setup & Checklist' }));
  expect(await screen.findByText('Sync off')).toBeVisible();
  expect(screen.getAllByRole('checkbox')).toHaveLength(7);
  fireEvent.click(screen.getByLabelText('Availability'));
  fireEvent.click(screen.getByLabelText('Cleaning fee'));
  fireEvent.click(screen.getByLabelText('Scheduled messages'));
  expect(screen.getByText(/3 of 7/)).toBeVisible();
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
  api.post.mockResolvedValueOnce({ data });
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
    expect(screen.getByLabelText('Imported Title')).toHaveTextContent('Private terrace');
    expect(screen.getByLabelText('Title')).toHaveValue('Terrace view');
    fireEvent.click(screen.getByLabelText('Restore imported Title'));
    expect(screen.getByLabelText('Title')).toHaveValue('Private terrace');
  } finally { confirm.mockRestore(); }
});
test('editing requires selection and leaving a changed field requires confirmation', () => {
  render(<AirbnbContent unitId={14} condoId={7} />);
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
  const inputs = screen.getAllByRole('textbox');
  expect(inputs).toHaveLength(6);
  expect(inputs.map(input => input.tagName)).toEqual(['INPUT', 'INPUT', 'TEXTAREA', 'TEXTAREA', 'TEXTAREA', 'TEXTAREA']);
  const buttons = screen.getAllByRole('button', { name: /^Copy / });
  expect(buttons).toHaveLength(6);
  buttons.forEach(button => expect(button).toBeDisabled());
  fireEvent.change(screen.getByLabelText('Your property'), { target: { value: 'Long line'.repeat(100) } });
  expect(screen.getByLabelText('Copy Your property')).toBeEnabled();
});

test('house rules copy only the instructions while keeping headings on screen', () => {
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
    expect(stay).toMatch(/^Only guests included/);
    expect(stay.split('\n\n')).toHaveLength(4);
    expect(stay).not.toMatch(/VISITORS|CARE OF THE HOME|ENERGY USE|SHARED AREAS/);
    expect(screen.getByText(/VISITORS/)).toBeVisible();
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
