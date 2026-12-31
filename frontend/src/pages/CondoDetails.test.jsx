import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import Condos from './Condos';
import CondoDetails from './CondoDetails';

jest.mock('react-router-dom', () => {
  Object.assign(global, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../utils/breakpoints', () => ({ useIsMobile: () => false }));
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('../components/common/DocumentPreview', () => () => null);
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader, currentPath }) => <>{currentPath === '/condos' && stickyHeader}{children}</>);
jest.mock('../components/drawers/CondoContactsDrawer', () => () => null);
jest.mock('../components/forms/CondoNew_DrawerForm', () => () => null);
jest.mock('../components/forms/CondoEdit_DrawerForm', () => ({ open }) => open ? <div>Edit drawer</div> : null);
jest.mock('../components/forms/CondoContactNewDrawerForm', () => ({ condoIri }) => <div>New for {condoIri}</div>);
jest.mock('../components/forms/CondoContactEditDrawerForm', () => ({ contact }) => <div>Editing {contact.name}</div>);

const condo = { id: 7, condoName: 'Garden', city: 'Tulum', hoaAccountNr: '001234', doorCode: '0123', googleMaps: 'https://maps.app.goo.gl/demo' };
const profile = { condo, units: [{ id: 45, unitName: 'Garden_2' }], contacts: [
  { id: 14, department: 'Front Desk', name: 'Alex', notes: 'Weekends', phone: '555', email: 'alex@example.invalid' },
], amenities: { pool: 0, gym: true, security: false }, revision: 3 };

const originalFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    enabledAmenities: { Gym: true }, active: [{ division: 'Gym' }], archive: [],
  }) }));
});
afterEach(() => { global.fetch = originalFetch; });

function mount(path = '/condos/7/overview') {
  api.get.mockImplementation(async url => ({ data: url.endsWith('/table-summary') ? { 7: {
    sections: ['Amenities'], areas: 1, missingRooms: ['Gym'], empty: false, photoCount: 4, contacts: profile.contacts,
    units: [{ id: 44, unitName: 'Garden_10', unitNumber: '10', updates: 'current' }, { id: 45, unitName: 'Garden_02b', unitNumber: '02b', updates: 'pending' },
      { id: 46, unitName: 'Garden_Penthouse', unitNumber: '219b', updates: 'initial' }],
  } }
    : url === '/api/condos-list' ? [condo] : profile }));
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/condos" element={<Condos canOpenDetails />} />
    <Route path="/condos/:id/overview" element={<CondoDetails />} />
  </Routes></MemoryRouter></ThemeProvider>);
}

test('row opens the matching condo, its map, active units and contacts', async () => {
  mount('/condos');
  expect(await screen.findByRole('link', { name: /Missing information/ })).toHaveAttribute('href', '/condos/7/overview');
  expect(screen.getByRole('link', { name: /1 area missing photos/ })).toHaveAttribute('href', '/condos/7/overview?tab=pictures');
  expect(screen.queryByText('0123')).toBeNull();
  expect(screen.getByText('Gym')).toBeVisible();
  fireEvent.click(screen.getByText('Tulum'));
  expect(await screen.findByRole('heading', { name: 'Garden' })).toBeVisible();
  expect(api.get).toHaveBeenCalledWith('/api/admin/condo-details/7');
  expect(screen.getByText('001234')).toBeVisible();
  expect(screen.getByText('Missing coordinates')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Regular pools' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Rooftop pools' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Gym' })).toBeChecked();
  expect(screen.getByRole('region', { name: 'Condo Information' })).toHaveTextContent('Notes—');
  expect(screen.getByRole('region', { name: 'HOA Payments' })).toHaveTextContent('BankMissing');
  expect(screen.queryByLabelText('Copy HOA email')).toBeNull();
  expect(screen.getByText('Weekends')).toBeVisible();
  expect(screen.getByText('Open in Google Maps')).toHaveAttribute('href', condo.googleMaps);
  expect(screen.getByRole('link', { name: /Garden_2/ })).toHaveAttribute('href', '/units/45/overview');
  fireEvent.click(screen.getByLabelText('Edit Alex'));
  expect(screen.getByText('Editing Alex')).toBeVisible();
});

test('name still opens existing edit drawer and Enter on the row opens details', async () => {
  mount('/condos');
  const name = await screen.findByText('Garden');
  fireEvent.click(name);
  expect(screen.getByText('Edit drawer')).toBeVisible();
  fireEvent.keyDown(screen.getByRole('row', { name: /Garden/ }), { key: 'Enter' });
  fireEvent.click(await screen.findByText('Add contact'));
  expect(screen.getByText('New for /api/condos/7')).toBeVisible();
});

test('checked amenities come first and retain their original order within each group', async () => {
  mount();
  await screen.findByRole('checkbox', { name: 'Gym' });
  const firstThree = () => screen.getAllByRole('checkbox').slice(0, 3).map(box => box.getAttribute('aria-label'));
  expect(firstThree()).toEqual(['Gym', 'Regular pools', 'Rooftop pools']);
  fireEvent.click(screen.getByLabelText('Rooftop pools'));
  expect(firstThree()).toEqual(['Rooftop pools', 'Gym', 'Regular pools']);
  fireEvent.change(screen.getByLabelText('Rooftop pools count'), { target: { value: '' } });
  expect(firstThree()).toEqual(['Rooftop pools', 'Gym', 'Regular pools']);
});

test('unchecked amenities save immediately and a failed write can be retried', async () => {
  mount();
  api.put.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async (_, body) => ({ data: { ...body, revision: 4 } }));
  const gym = await screen.findByRole('checkbox', { name: 'Gym' });
  expect(screen.getByLabelText('Spa')).not.toBeChecked();
  fireEvent.click(gym);
  expect(gym).not.toBeChecked();
  expect(screen.queryByText('Cancel')).toBeNull();
  expect(screen.queryByText('Save')).toBeNull();
  fireEvent.click(await screen.findByText('Retry'));
  await waitFor(() => expect(screen.queryByText('Retry')).toBeNull());
  expect(api.put).toHaveBeenLastCalledWith('/api/admin/condo-details/7', expect.objectContaining({
    amenities: expect.objectContaining({ gym: false }),
  }));
});

test('amenities save explicit defaults, parking and rooftop pool count', async () => {
  mount();
  api.put.mockImplementation(async (_, body) => ({ data: { ...body, revision: 4 } }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Gym' }));
  expect(screen.queryByRole('checkbox', { name: /Patio|Garage/ })).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Elevator' })).not.toBeChecked();
  expect(screen.queryByLabelText('Security notes')).toBeNull();
  fireEvent.change(screen.getByLabelText('Gym notes'), { target: { value: '09:00–17:00' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Rooftop pools' }));
  fireEvent.change(screen.getByLabelText('Rooftop pools count'), { target: { value: '2' } });
  expect(screen.getByLabelText('Rooftop pools notes')).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Parking' }));
  expect(screen.getByText('Choose a parking type.')).toBeVisible();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  // Opening the menu can redirect the release and click away from the trigger.
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Parking type' }));
  fireEvent.mouseUp(document.body);
  fireEvent.click(document.body);
  fireEvent.click(await screen.findByRole('option', { name: 'First come, first served' }));
  fireEvent.mouseDown(document.body);
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/condo-details/7', {
    revision: 4, amenityNotes: { gym: '09:00–17:00' }, amenities: { pool: 0, gym: true, security: false, rooftopPool: 2, parking: 'firstCome',
      work: false, kids: false, spa: false, frontDesk: false, elevator: false, laundryRoom: false, exterior: false, gameRoom: false,
      garage: false, hotTub: false, movieTheater: false, rooftop: false, patio: false },
  }));
  await waitFor(() => expect(screen.getByText('Download Brief')).toBeEnabled());
  expect(screen.getByText('09:00–17:00')).toBeVisible();
  fireEvent.click(screen.getByText('Qty: 2'));
  expect(screen.getByLabelText('Rooftop pools count')).toHaveValue(2);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  fireEvent.mouseDown(document.body);
  fireEvent.click(document.body);
  expect(screen.queryByLabelText('Rooftop pools count')).toBeNull();
  expect(screen.getByText('Qty: 2')).toBeVisible();
  expect(screen.getByText('First come, first served')).toBeVisible();
});

test('pictures load the selected shared gallery and expose the condo area editor', async () => {
  const fetch = global.fetch;
  try {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ active: [], archive: [], areas: [{ key: 'Gym' }] }) }));
    mount();
    fireEvent.click(await screen.findByRole('tab', { name: 'Pictures' }));
    expect(await screen.findByText('Upload the first photos for Garden.')).toBeVisible();
    expect(global.fetch).toHaveBeenCalledWith('/api/admin/property-photos/condo/7', expect.anything());
    expect(screen.queryByText('Shared areas')).toBeNull();
    expect(screen.queryByText('Upload photos')).toBeNull();
    expect(screen.getByText('Download')).toBeDisabled();
    fireEvent.click(screen.getByText('All Photos (0)'));
    expect(screen.queryByText('Shared areas')).toBeNull();
  } finally { global.fetch = fetch; }
});

test('opens the saved condo map on the first render without resolving the share link', async () => {
  api.post.mockClear();
  api.get.mockResolvedValueOnce({ data: { ...profile, location: { latitude: 20, longitude: -87 } } });
  mount();
  expect(await screen.findByTitle('Condo location')).toHaveAttribute('src', expect.stringContaining('20%2C-87'));
  expect(api.post).not.toHaveBeenCalled();
});

test('reviews the Google pin and saves only the corrected coordinates', async () => {
  api.post.mockResolvedValueOnce({ data: { pin: [20, -87] } });
  const location = { latitude: 20.12, longitude: -87 };
  api.put.mockClear().mockResolvedValueOnce({ data: { location } });
  mount();
  fireEvent.click(await screen.findByLabelText('Edit coordinates'));
  expect(screen.getByText('Save')).toBeDisabled();
  fireEvent.click(screen.getByText('Get pin from Google Maps link'));
  expect(await screen.findByTitle('Condo location')).toHaveAttribute('src', expect.stringContaining('20%2C-87'));
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: /Latitude/ }), { target: { value: '20.12' } });
  fireEvent.click(screen.getByText('Save'));
  await screen.findByText('Open saved pin ↗');
  expect(api.put).toHaveBeenCalledWith('/api/admin/condo-details/7/map', { ...location, revision: 3 });
  expect(screen.queryByText('Show map')).toBeNull();
  expect(screen.getByTitle('Condo location')).toHaveAttribute('src', expect.stringContaining('20.12%2C-87'));
});

test('map preview links to the unsaved decimal-comma pin in a new tab', async () => {
  api.put.mockClear();
  mount();
  fireEvent.click(await screen.findByLabelText('Edit coordinates'));
  const latitude = screen.getByRole('textbox', { name: /Latitude/ });
  fireEvent.change(latitude, { target: { value: '20,2107413' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Longitude/ }), { target: { value: '-87,4528118' } });
  const link = screen.getByRole('link', { name: /Preview on Google Maps/ });
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(link).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=20.2107413%2C-87.4528118');
  fireEvent.click(link);
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.change(latitude, { target: { value: '91' } });
  expect(screen.queryByRole('link', { name: /Preview on Google Maps/ })).toBeNull();
  expect(screen.getByText('Save')).toBeDisabled();
});

test('photo tour groups populated areas before Other, missing amenities and storage', async () => {
  const old = global.fetch;
  try {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
      enabledAmenities: { Gym: true, Pool: 1 }, areas: [],
      active: ['Other', '', 'Pool', 'Exterior', 'Spa'].map((division, id) => ({ id: String(id), division, caption: division || 'None', cover: division === 'Spa', labels: [] })), archive: [],
    }) }));
    mount('/condos/7/overview?tab=pictures');
    await screen.findByRole('button', { name: 'Pool 1 photo' });
    expect(screen.getAllByRole('button', { name: / [01] photos?$/ }))
      .toEqual(['Exterior 1 photo', 'Pool 1 photo', 'Spa 1 photo', 'Other 1 photo', 'Gym 0 photos', 'Unassigned 1 photo', 'Archived 0 photos'].map(name => screen.getByRole('button', { name })));
    fireEvent.click(screen.getByText('All Photos (5)'));
    await waitFor(() => expect(screen.queryAllByRole('progressbar')).toHaveLength(0));
    expect(screen.getAllByRole('button', { name: /Open photo/ }).map(button => button.title))
      .toEqual(['Spa', 'Exterior', 'Pool', 'Other', 'None']);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Room or area' }));
    expect(screen.getAllByRole('option').map(option => option.textContent))
      .toEqual(['All areas', 'Exterior', 'Pool', 'Spa', 'Unassigned', 'Other']);
  } finally { global.fetch = old; }
});

test('overview opens only enabled amenity warnings and ignores archived photos', async () => {
  const old = global.fetch;
  const data = { enabledAmenities: { Gym: true, Pool: 1 }, areas: [{ key: 'Spa' }],
    active: [{ id: 'p', division: 'Pool', labels: [] }], archive: [{ id: 'g', division: 'Gym', labels: [] }] };
  try {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => data }));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /1 amenity missing photos/ }));
    expect(await screen.findByRole('button', { name: 'Gym 0 photos' })).toHaveTextContent('Missing photo');
    expect(screen.getAllByText('Missing photo')).toHaveLength(1);
  } finally { global.fetch = old; }
});

test('condo tour separates amenities, Other and archived photos', async () => {
  const old = global.fetch;
  const photo = { labels: [], caption: '', alt: '' };
  const gallery = { enabledAmenities: { Gym: true, 'Rooftop Pool': 1 },
    active: [{ ...photo, id: 'a', division: 'Gym' }, { ...photo, id: 'b', division: '' }],
    archive: [{ ...photo, id: 'c', division: 'Gym' }] };
  try {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => gallery }));
    mount('/condos/7/overview?tab=pictures');
    const open = async name => fireEvent.click(await screen.findByRole('button', { name }));
    expect(await screen.findByRole('button', { name: 'Gym 1 photo' })).toBeVisible();
    await open('Rooftop Pool 0 photos');
    expect(screen.getByText('Upload to Rooftop Pool')).toBeVisible();
    await open('Photo Tour');
    expect(screen.getByRole('button', { name: 'Other 0 photos' })).toBeVisible();
    await open('Unassigned 1 photo');
    expect(screen.getByText('Unassigned area')).toBeVisible();
    await open('Photo Tour');
    await open('Archived 1 photo');
    expect(screen.getByText('Gym')).toBeVisible();
    await open('Photo Tour');
    expect(screen.queryByText(/Open an area to view/)).toBeNull();
    expect(screen.queryByLabelText('Choose ChatGPT ZIP')).toBeNull();
    await open('Download');
    expect(await screen.findByRole('menuitem', { name: 'Selected' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'All' })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await open('All Photos (3)');
    expect(screen.getByText('Archived')).toBeVisible();
    expect(screen.getByLabelText('Select picture 3')).toBeDisabled();
    expect(screen.queryByText('Upload Condo Pictures')).toBeNull();
    expect(screen.queryByText('Import from ChatGPT')).toBeNull();
    expect(screen.getByRole('group', { name: 'All photos controls' })).toHaveTextContent('Select all');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Room or area' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Unassigned' }));
    expect(screen.getAllByRole('button', { name: /Open photo/ })).toHaveLength(1);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Room or area' }));
    fireEvent.click(await screen.findByRole('option', { name: 'All areas' }));
    expect(screen.queryByText('Sort by')).toBeNull();
    expect(screen.queryByText('Shared areas')).toBeNull();
    expect(screen.getAllByRole('button', { name: /Open photo/ })).toHaveLength(3);
    await waitFor(() => expect(screen.queryAllByRole('progressbar')).toHaveLength(0));
  } finally { global.fetch = old; }
});

test('shared gallery selects by checkbox and photo, cancels deletion and moves both together', async () => {
  const old = global.fetch;
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  const gallery = { enabledAmenities: { Gym: true, Pool: 1 }, archive: [], revision: 'r1',
    linkedUnits: { 5: 'Suite A', 6: 'Suite B' }, usage: { a: { 5: { Airbnb: 'cover' } } },
    active: ['a', 'b'].map(id => ({ id, division: 'Gym', labels: [], alt: '', caption: '' })) };
  const edits = [];
  try {
    global.fetch = jest.fn(async (path, options) => {
      if (options.method === 'PATCH') {
        edits.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ ...gallery, active: gallery.active.map(p => ({ ...p, division: 'Pool' })) }) };
      }
      return { ok: true, json: async () => gallery };
    });
    mount('/condos/7/overview?tab=pictures');
    const click = async name => fireEvent.click(await screen.findByRole('button', { name }));
    await click('Gym 2 photos');
    fireEvent.click(screen.getByLabelText('Select picture 1'));
    await click('Open photo 2');
    expect(screen.getByText('2 selected')).toBeVisible();
    await click('Delete selected');
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('ALL units in Garden'));
    expect(confirm.mock.calls[0][0]).toContain('Suite A');
    expect(confirm.mock.calls[0][0]).toContain('Airbnb cover');
    expect(confirm.mock.calls[0][0]).toContain('Suite B');
    expect(edits).toHaveLength(0);
    await click('Move to…');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pool' }));
    expect(await screen.findByText('Moved 2 shared photos to Pool')).toBeVisible();
    expect(edits).toEqual([{ revision: 'r1', ids: ['a','b'], action: 'move', archived: false, division: 'Pool' }]);
    expect(screen.queryByText('2 selected')).toBeNull();
  } finally { confirm.mockRestore(); global.fetch = old; }
});

test('assigned shared photo can switch to an empty configured area without clearing first', async () => {
  const old = global.fetch;
  const gallery = { enabledAmenities: { 'Rooftop Pool': 1, Gym: true }, archive: [], revision: 'r1',
    active: [{ id: 'a', division: 'Rooftop Pool', labels: [], alt: '', caption: '' }] };
  try {
    global.fetch = jest.fn(async (_, options) => {
      if (options.method === 'PATCH') {
        gallery.active = [{ ...gallery.active[0], division: JSON.parse(options.body).division }];
      }
      return { ok: true, json: async () => gallery };
    });
    mount('/condos/7/overview?tab=pictures');
    fireEvent.click(await screen.findByRole('button', { name: 'Rooftop Pool 1 photo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open photo 1' }));
    const input = await screen.findByRole('combobox', { name: /Room or area/ });
    expect(input).toHaveTextContent('Rooftop Pool');
    fireEvent.mouseDown(input);
    fireEvent.click(await screen.findByRole('option', { name: 'Gym' }));
    expect(input).toHaveTextContent('Gym');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('No matching photos')).toBeVisible();
    const patch = fetch.mock.calls.find(([, options]) => options.method === 'PATCH');
    expect(JSON.parse(patch[1].body).division).toBe('Gym');
  } finally { global.fetch = old; }
});

test('HOA Payments truncates long addresses visually and copies the entire email', async () => {
  const email = 'long-hoa-payments-address@example.invalid';
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    api.get.mockResolvedValueOnce({ data: { ...profile, condo: { ...condo, hoaEmail: email } } });
    mount();
    expect(await screen.findByText(email)).toHaveClass('uo-truncate');
    fireEvent.click(screen.getByLabelText('Copy HOA email'));
    expect(await screen.findByText('HOA email copied')).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(email);
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else delete navigator.clipboard;
  }
});

test('condo location deep link prepares guest access without schedules or private notes', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ active: [], areas: [] }) }));
  api.get.mockResolvedValueOnce({ data: {
    ...profile, amenities: { gym: true, pool: 0, rooftopPool: 2, frontDesk: true, parking: 'assigned' },
    amenityNotes: { gym: '09:00 to 21:00', frontDesk: 'Staff contact only' },
  } });
  mount('/condos/7/overview?tab=airbnb&content=location');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Condo descriptions · Garden' }));
  expect(screen.getByLabelText('Guest access · English')).toHaveValue(
    ['🔑 Guests have access to the following amenities:',
      ['<b>2 rooftop pools:</b> Head up to the rooftop for a refreshing swim.',
        '<b>Gym:</b> Keep up with your workouts in the building’s gym.',
        '<b>Front desk:</b> A front desk is available in the building.'].join('\n'),
      'Use of shared amenities is subject to the condominium’s rules and operating hours.'].join('\n\n'));
  expect(screen.queryByLabelText('Guest access · Español (México)')).toBeNull();
  fireEvent.click(screen.getByText('Cancel'));
});

test('combined condo notes save separately from read-only tool output and existing data', async () => {
  const key = 'hausin:listing:v1:condo-7';
  const original = { neighborhood: { en: 'Centro', es: 'Centro' }, otherDetails: { en: 'Daytime construction' },
    neighborhoodOutput: 'Tool recommendation' };
  localStorage.setItem(key, JSON.stringify(original));
  try {
    mount();
    const notes = await screen.findByLabelText('Your notes');
    expect(notes).toHaveValue('Centro\n\nDaytime construction');
    const output = screen.getByLabelText('Tool output');
    expect(output).toHaveAttribute('readonly');
    expect(output).toHaveValue('Tool recommendation');
    fireEvent.change(notes, { target: { value: 'Near the park' } });
    fireEvent.blur(notes);
    expect(JSON.parse(localStorage.getItem(key))).toEqual({ ...original, neighborhoodNotes: 'Near the park' });
  } finally { localStorage.removeItem(key); }
});

test('Overview exports only guest context and active shared guide data', async () => {
  const key = 'hausin:listing:v1:condo-7';
  localStorage.setItem(key, JSON.stringify({ neighborhoodNotes: 'Near a park', privateNote: 'private' }));
  URL.createObjectURL = jest.fn(() => 'blob:brief');
  URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const old = global.fetch;
  try {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ active: [], archive: [] }), blob: async () => new Blob(['fixture']) }));
    mount();
    await waitFor(() => expect(screen.getByLabelText('Choose ChatGPT ZIP')).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Upload ZIP' })).toBeVisible();
    fireEvent.click(screen.getByText('Download Brief'));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(screen.queryByText('Photo guide')).toBeNull();
    expect(screen.queryByText('Condo Content')).toBeNull();
    expect(click.mock.instances.map(a => a.download)).toEqual(['HausIn-condo-7-brief.zip']);
    const bodies = global.fetch.mock.calls.filter(([url]) => url.endsWith('/snapshot')).map(([,opts]) => JSON.parse(opts.body));
    expect(bodies.map(b => b.format)).toEqual(['brief']);
    expect(bodies[0].neighborhoodNotes).toBe('Near a park');
    expect(JSON.stringify(bodies)).not.toContain('private');
  } finally { global.fetch = old; click.mockRestore(); localStorage.removeItem(key); }
});

test('Condo Content edits allocated areas and guest access without replacing notes', async () => {
  const key = 'hausin:listing:v1:condo-7';
  localStorage.setItem(key, JSON.stringify({ neighborhoodNotes: 'Keep me', access: { en: 'Pool hours' } }));
  const gallery = { revision: 'abc', active: [{ id: 'a', division: 'Gym' }, { id: 'b', division: '' }],
    areas: [{ key: 'Gym', description: 'Weights', descriptionEs: 'Pesas' }, { key: 'Spa', description: 'Unused' }] };
  global.fetch = jest.fn(async (url, options) => {
    if (options?.method === 'PUT') gallery.areas[0] = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ...gallery }) };
  });
  try {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Condo Content' }));
    expect(await screen.findByLabelText('Gym · English')).toHaveValue('Weights');
    expect(screen.queryByDisplayValue('Unused')).toBeNull();
    fireEvent.change(screen.getByLabelText('Gym · English'), { target: { value: 'Free weights' } });
    fireEvent.click(screen.getByText('Save Gym'));
    await screen.findByText('Gym saved');
    expect(gallery.areas[0]).toEqual({ key: 'Gym', revision: 'abc', description: 'Free weights' });
    fireEvent.click(screen.getByRole('tab', { name: 'Guest access' }));
    fireEvent.change(screen.getByLabelText('Guest access · English'), { target: { value: 'Shared pool' } });
    fireEvent.click(screen.getByText('Save guest access'));
    expect(JSON.parse(localStorage.getItem(key))).toEqual({ neighborhoodNotes: 'Keep me', access: { en: 'Shared pool' } });
    fireEvent.click(screen.getByText('Close'));
    fireEvent.click(await screen.findByRole('button', { name: 'Condo Content' }));
    expect(await screen.findByLabelText('Gym · English')).toHaveValue('Free weights');
    fireEvent.click(screen.getByRole('tab', { name: 'Guest access' }));
    expect(screen.getByLabelText('Guest access · English')).toHaveValue('Shared pool');
    fireEvent.click(screen.getByRole('tab', { name: 'Other things to note' }));
    fireEvent.change(screen.getByLabelText('Other things to note · English'), { target: { value: 'Near the park' } });
    fireEvent.click(screen.getByText('Save other things to note'));
    expect(JSON.parse(localStorage.getItem(key))).toEqual({ neighborhoodNotes: 'Keep me', access: { en: 'Shared pool' }, otherThingsToNote: 'Near the park' });
  } finally { localStorage.removeItem(key); }
});

test('Condo Content suggests confirmed 24-hour reception, singular pool and first-come parking', async () => {
  api.get.mockResolvedValueOnce({ data: { ...profile,
    amenities: { rooftopPool: 1, parking: 'firstCome', frontDesk: true },
    amenityNotes: { rooftopPool: '09:00 to 21:00', frontDesk: '24h' } } });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Condo Content' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Guest access' }));
  const text = screen.getByLabelText('Guest access · English').value;
  expect(text).toContain('<b>Rooftop pool:</b> ');
  expect(text).toContain('<b>Front desk:</b> The front desk is staffed 24 hours a day.');
  expect(text).toContain('<b>Parking:</b> Available on a first-come, first-served basis.');
  expect(text).not.toContain('09:00');
});

test('an archived condo photo can be restored into Other without an Elevator destination from its details', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  const photo = { id: 'a', division: 'Unassigned', labels: [], caption: 'Elevator doors' };
  const gallery = { revision: 'r1', enabledAmenities: { Parking: true, Elevator: true, Security: true, 'Front Desk': true, Exterior: true }, archive: [photo], active: [] };
  global.fetch = jest.fn(async (_, options) => ({ ok: true, json: async () => options.method === 'PATCH'
    ? { ...gallery, archive: [], active: [{ ...photo, division: 'Other' }] } : gallery }));
  try {
    mount('/condos/7/overview?tab=pictures');
    const click = async name => fireEvent.click(await screen.findByRole('button', { name }));
    await click('Archived 1 photo');
    await click('Open photo 1');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Room or area' }));
    expect(screen.getAllByRole('option').map(option => option.textContent))
      .toEqual(['Exterior', 'Parking', 'Other', 'Unassigned']);
    fireEvent.click(await screen.findByRole('option', { name: 'Other' }));
    expect(screen.queryByRole('button', { name: 'Restore photo' })).toBeNull();
    expect(screen.getByText('Save to restore this photo to Other.')).toBeVisible();
    await click('Save');
    expect(await screen.findByText('Archive is empty')).toBeVisible();
    const edits = global.fetch.mock.calls.filter(([, options]) => options.method === 'PATCH');
    expect(edits).toHaveLength(1);
    expect(JSON.parse(edits[0][1].body)).toEqual({ revision: 'r1', ids: ['a'], action: 'restore', archived: true, division: 'Other' });
    await click('Photo Tour');
    expect(await screen.findByRole('button', { name: 'Other 1 photo' })).toBeVisible();
  } finally { confirm.mockRestore(); }
});

test('switch condos by keyboard after retrying the list and keep Pictures open', async () => {
  mount('/condos/7/overview?tab=pictures');
  const trigger = await screen.findByRole('button', { name: 'Garden' });
  const next = { ...condo, id: 8, condoName: 'Beach' };
  api.get.mockRejectedValueOnce(new Error('offline')).mockImplementation(async url => ({
    data: url === '/api/condos-list' ? [condo, next] : { ...profile, condo: next },
  }));
  fireEvent.click(trigger);
  const input = screen.getByRole('combobox', { name: 'Search condos' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(input, { target: { value: 'beach' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await screen.findByRole('option', { name: /Beach/ });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByRole('heading', { name: 'Beach' })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Pictures', selected: true })).toBeVisible();
  expect(api.get).toHaveBeenCalledWith('/api/admin/condo-details/8');
});

// jsdom has no text layout. Use predictable glyph widths and simulate a column resize.
describe('active unit wrapping', () => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  const observer = global.ResizeObserver;
  let width, resize, bounds;
  beforeEach(() => {
    width = 180;
    bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      if (this.firstElementChild?.style.visibility === 'hidden') return { width };
      if (this.parentElement?.style.visibility === 'hidden') return { width: this.textContent.length * 8 };
      return original.call(this);
    });
    global.ResizeObserver = class {
      constructor(callback) { this.callback = callback; }
      observe(element) { if (element.style.visibility === 'hidden') resize = this.callback; }
      disconnect() {}
    };
  });
  afterEach(() => { bounds.mockRestore(); global.ResizeObserver = observer; });

  test('fills one or two lines before showing the remaining count', async () => {
    mount('/condos');
    const first = await screen.findByRole('link', { name: 'Garden_02b' });
    const last = screen.getByRole('link', { name: 'Garden_Penthouse' });
    expect(first.parentElement).not.toBe(last.parentElement);
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
    act(() => { width = 400; resize(); });
    expect(first.parentElement).toBe(screen.getByRole('link', { name: 'Garden_Penthouse' }).parentElement);
    act(() => { width = 95; resize(); });
    expect(screen.getByRole('button', { name: '+2 more' })).toBeVisible();
  });

  test('directory shows regular-weight unit names and all active units on demand', async () => {
    width = 160;
    mount('/condos');
    expect(await screen.findByRole('link', { name: 'Garden_02b' })).toHaveAttribute('href', '/units/45/overview');
    expect(screen.getByRole('link', { name: 'Garden_02b' })).toHaveStyle({ fontWeight: '400' });
    expect(screen.getByRole('link', { name: 'Garden_10' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Garden_Penthouse' })).toBeNull();
    expect(screen.getByText('1 pending')).toHaveAttribute('href', '/condos/7/overview');
    expect(screen.getByText('4 photos')).toHaveAttribute('href', '/condos/7/overview?tab=pictures');
    fireEvent.click(screen.getByRole('button', { name: '+1 more' }));
    expect(await screen.findByRole('link', { name: 'Garden_Penthouse' })).toHaveAttribute('href', '/units/46/overview');
  });

  test('directory filters by hidden unit number and opens contact cards without navigating', async () => {
    width = 160;
    mount('/condos');
    await screen.findByRole('link', { name: 'Garden_02b' });
    const input = screen.getByPlaceholderText('Condo, unit name or number');
    fireEvent.change(input, { target: { value: '404' } });
    expect(screen.queryByRole('link', { name: 'Garden_02b' })).toBeNull();
    fireEvent.change(input, { target: { value: 'penthouse' } });
    expect(screen.getByRole('link', { name: 'Garden_02b' })).toBeVisible();
    fireEvent.change(input, { target: { value: '219B' } });
    expect(screen.getByRole('link', { name: 'Garden_02b' })).toBeVisible();
    fireEvent.click(screen.getByLabelText('Contacts for Garden'));
    expect(await screen.findByText('555')).toHaveAttribute('href', 'tel:555');
    expect(screen.getByLabelText('Copy Alex email')).toBeVisible();
    expect(screen.getByText('Manage contacts')).toBeVisible();
  });
});
