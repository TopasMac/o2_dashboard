import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
jest.mock('../components/layout/PageScaffold', () => ({ children }) => <>{children}</>);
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
  api.get.mockImplementation(async url => ({ data: url.endsWith('/warnings') ? { 7: { sections: ['Amenities'], areas: 1, empty: false } }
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
  fireEvent.click(await screen.findByText('0123'));
  expect(await screen.findByRole('heading', { name: 'Garden' })).toBeVisible();
  expect(api.get).toHaveBeenCalledWith('/api/admin/condo-details/7');
  expect(screen.getByText('001234')).toBeVisible();
  expect(screen.getByText('Missing coordinates')).toBeVisible();
  expect(screen.getByRole('region', { name: 'Amenities' })).toHaveTextContent('Regular pools0Rooftop poolsMissing');
  expect(screen.getByRole('region', { name: 'Condo Information' })).toHaveTextContent('Notes—');
  expect(screen.getByRole('region', { name: 'HOA Payments' })).toHaveTextContent('BankMissing');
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

test('amenities preserve zero, unknown and false independently and save parking and rooftop pool count', async () => {
  mount();
  api.put.mockImplementation(async (_, body) => ({ data: { ...body, revision: 4 } }));
  fireEvent.click(await screen.findByLabelText('Edit amenities'));
  expect(screen.queryByLabelText('Security notes')).toBeNull();
  fireEvent.change(screen.getByLabelText('Gym notes'), { target: { value: '09:00–17:00' } });
  fireEvent.change(screen.getByLabelText('Rooftop pools'), { target: { value: '2' } });
  expect(screen.getByLabelText('Rooftop pools notes')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Parking' }));
  fireEvent.click(await screen.findByRole('option', { name: 'First come, first served' }));
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/condo-details/7', {
    revision: 3, amenityNotes: { gym: '09:00–17:00' }, amenities: { pool: 0, gym: true, security: false, rooftopPool: 2, parking: 'firstCome' },
  }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('09:00–17:00')).toBeVisible();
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
    fireEvent.click(screen.getByText('Shared areas'));
    expect(await screen.findByText('Shared condo areas')).toBeVisible();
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
  fireEvent.change(screen.getByRole('spinbutton', { name: /Latitude/ }), { target: { value: '20.12' } });
  fireEvent.click(screen.getByText('Save'));
  await screen.findByText('Open saved pin ↗');
  expect(api.put).toHaveBeenCalledWith('/api/admin/condo-details/7/map', { ...location, revision: 3 });
  expect(screen.queryByText('Show map')).toBeNull();
  expect(screen.getByTitle('Condo location')).toHaveAttribute('src', expect.stringContaining('20.12%2C-87'));
});

test('Airbnb guide reads the latest shared selection and bilingual text', async () => {
  const old = global.fetch;
  try {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
      areas: [{ key: 'Gym', description: 'Open until nine', descriptionEs: 'Abre hasta las nueve' }],
      active: [{ id: 'a', division: 'Gym', recommendation: { decision: 'use', order: 1, reason: 'Wide view' } }],
    }) }));
    mount();
    fireEvent.click(await screen.findByRole('tab', { name: 'Airbnb guide' }));
    expect(await screen.findByText('Wide view')).toBeVisible();
    expect(screen.getByText('Open until nine')).toBeVisible();
    fireEvent.click(screen.getByText('Español'));
    expect(screen.getByText('Abre hasta las nueve')).toBeVisible();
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
    await open('Other 1 photo');
    expect(screen.getByText('Unassigned area')).toBeVisible();
    await open('Photo Tour');
    await open('Archived 1 photo');
    expect(screen.getByText('Gym')).toBeVisible();
    await open('Photo Tour');
    await open('All Photos (2)');
    expect(screen.getAllByRole('button', { name: /Open photo/ })).toHaveLength(2);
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
