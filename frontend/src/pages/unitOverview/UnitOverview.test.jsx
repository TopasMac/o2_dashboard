import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import theme from '../../theme';
import api from '../../api';
import Units from '../Units';
import { listingOrder } from '../CondoGuide';
import { Summary } from './OverviewCards';
import UnitOverview from './UnitOverview';

jest.mock('react-router-dom', () => {
  Object.assign(global, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../../node_modules/react-router');
}, { virtual: true });
jest.mock('../../api', () => ({ get: jest.fn(), patch: jest.fn() }));
jest.mock('../../components/common/DocumentPreview', () => () => null);
jest.mock('../../components/layout/PageScaffold', () => ({ children }) => <>{children}</>);
jest.mock('../../components/common/AppDrawer', () => ({ open, children }) => open ? children : null);
jest.mock('../../components/forms/UnitNewFormRHF', () => () => null);
jest.mock('../../components/forms/UnitEditFormRHF', () => ({ unitId, initialSection }) => <div data-section={initialSection}>Editing {unitId}</div>);

const unit = { id: 42, cfe: 1, cfe_name: 'Example holder', cfe_reference: '00789', cfe_period: 'BiMonthly', cfe_payment_day: 10, cfe_starting_month: 3, internet: true, water: true, hoa: 0, notes: 'Check spare keys', cleaning_fee: 0, available: { access_code: true }, date_started: '2025-08-22', date_ended: '2026-01-09', baths: 0, pax: 5, unit_name: 'Suite_42', client_name: 'Test client', status: 'Active', city: 'Tulum', condo_name: 'Palms' };

function mount(path = '/units', canManage = false, overview = unit) {
  api.get.mockImplementation(async url => ({ data: url.endsWith('/warnings') ? { 42: { sections: ['Sleeping Arrangements'], areas: 2, empty: false } }
    : url.endsWith('/cards/access') ? {
    access_type: 'Lockbox', access_code: '0012', backup_lockbox: '1230', door_code: '4567', wifi_name: 'Test network', wifi_password: 'Long-synthetic-password-without-any-spaces-12345',
  } : url === '/api/clients' ? [{ id: 33, name: 'Jane Example' }] : url === '/api/unit-list' ? [unit] : url === '/api/condos' ? [{ id: 7, condoName: 'Beach', city: 'Playa del Carmen' }] : overview }));
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/units" element={<Units canManage={canManage} />} />
    <Route path="/units/:id/overview" element={<UnitOverview canManage={canManage} />} />
  </Routes></MemoryRouter></ThemeProvider>);
}

test('admin unit warnings point to configuration and pictures', async () => {
  mount('/units', true);
  expect(await screen.findByRole('link', { name: /Missing information · Sleeping Arrangements/ }))
    .toHaveAttribute('href', '/units/42/overview?tab=configuration');
  expect(screen.getByRole('link', { name: /2 areas missing photos/ })).toHaveAttribute('href', '/units/42/overview?tab=pictures');
});

test('table row opens the selected unit and navigation stays scoped to its ID', async () => {
  mount();
  fireEvent.click(await screen.findByText('Test client'));
  expect(await screen.findByRole('heading', { name: /Suite_42/ })).toBeVisible();
  expect(api.get).toHaveBeenCalledWith('/api/unit-details/42/overview');
  expect(screen.getByRole('link', { name: 'View Calendar' })).toHaveAttribute('href', '/bookings-timeline/unit/42');
  expect(screen.getByText('Test client')).toBeVisible();
  expect(screen.getByText('22-08-2025')).toBeVisible();
  expect(screen.getByText('0')).toBeVisible();
  expect(screen.getByText('5')).toBeVisible();
  expect(screen.queryByText(/Sample|Manage Pictures|Performance|Recent Activity|Quick Actions/)).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Pictures' })).toBeNull();
  expect(screen.queryByText('Edit Unit')).toBeNull();
  expect(screen.queryByLabelText(/Dynamic pricing/i)).toBeNull();
  expect(api.get).not.toHaveBeenCalledWith('/api/unit-details/42/cards/access');
  fireEvent.click(screen.getByRole('link', { name: 'Units' }));
  expect(await screen.findByText('Test client')).toBeVisible();
});

test('drawer, edit and city filter retain their own clicks and Enter opens the row', async () => {
  mount();
  const row = await screen.findByRole('row', { name: /Suite_42/ });
  fireEvent.click(screen.getByText('Tulum'));
  fireEvent.click(screen.getByText('Suite_42'));
  expect(screen.getByText('Editing 42')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Open details drawer/ }));
  expect(await screen.findByRole('button', { name: 'Copy unit details in Spanish' })).toBeVisible();
  fireEvent.click(screen.getByLabelText('Close unit details'));
  fireEvent.keyDown(row, { key: 'Enter' });
  expect(await screen.findByRole('heading', { name: /Suite_42/ })).toBeVisible();
});

test('invalid unit never shows example pictures', async () => {
  mount('/units/999/overview');
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load');
  expect(screen.queryByRole('img', { name: /Sample/ })).toBeNull();
});

describe('local admin workspace', () => {
  const original = global.fetch;
  let edits, configuredRooms, previewOnly, pipeTo;
  beforeEach(() => {
    edits = [];
    previewOnly = false;
    pipeTo = jest.fn();
    configuredRooms = [];
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();
    const picture = { division: 'Bedroom', caption: '', alt: 'Pillows', labels: ['Airbnb'], size: 2048, created: '2026-02-10' };
    const gallery = {
      sharedAreas: [{ key: 'Pool', configured: true, description: 'Shared pool', descriptionEs: 'Piscina compartida' }],
      thumbnailSelected: false, revision: 'v1', condoId: 9, condoLocation: { latitude: 20, longitude: -87 }, archive: [{ ...picture, id: 'old', type: 'unit', owner: 42 }],
      active: [{ ...picture, id: 'a', type: 'unit', owner: 42 },
        { ...picture, id: 'b', type: 'condo', owner: 9, division: 'Pool', alt: 'Water', recommendation: { decision: 'use', order: 1, reason: 'Pool deck' } }],
      channels: {
        Internal: { order: ['a','b'], main: 'a' },
        Airbnb: { order: ['a','b'], main: 'b' },
        HausIn: { order: [], main: null },
      },
    };
    global.fetch = jest.fn(async (path, options) => {
      if (path.endsWith('/export')) return { ok: true, body: { pipeTo }, text: async () => '<!--listing-tabs--><main id="photos"></main>' };
      if (path.endsWith('/rooms')) return { ok: true, json: async () => ({
        revision: configuredRooms.length ? 1 : 0, rooms: configuredRooms, source: {}, types: {}, bedTypes: {},
        configuration: { layout: { bedroom: null, pax: null } },
      }) };
      if (options.method === 'POST') return { ok: true, json: async () => ({ id: options.body.name }) };
      if (options.method === 'PATCH') edits.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ ...gallery, previewOnly }), blob: async () => new Blob() };
    });
  });
  afterEach(() => { global.fetch = original; });

  test('switch units by city and retain the listing section with the new unit identity', async () => {
    mount('/units/42/overview?tab=airbnb', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Title & description' }));
    const next = { ...unit, id: 43, unit_name: 'Suite_9', city: 'Playa del Carmen' };
    api.get.mockImplementation(async url => ({ data: url === '/api/unit-list' ? [unit, next] : next }));
    fireEvent.click(screen.getByRole('button', { name: 'Suite_42' }));
    const input = await screen.findByRole('combobox', { name: 'Search units' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(input, { target: { value: 'Suite' } });
    expect(await screen.findByRole('option', { selected: true })).toHaveTextContent('Suite_42');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Suite_9');
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.change(input, { target: { value: 'playa' } });
    fireEvent.click(screen.getByRole('option'));
    expect(await screen.findByRole('heading', { name: /Suite_9/ })).toBeVisible();
    expect(screen.getByRole('link', { name: 'View Calendar' })).toHaveAttribute('href', '/bookings-timeline/unit/43');
    expect(await screen.findByRole('tab', { name: 'Title & description', selected: true })).toBeVisible();
  });

  test.each([
    [false, true, Date.now(), 'Sync off'],
    [true, false, null, 'Sync on'],
    [true, true, null, 'Sync on'],
    [true, true, Date.now(), 'Sync on'],
    [true, true, Date.now() - 7200000, 'Sync on'],
  ])('calendar status for enabled=%s configured=%s last=%s', async (enabled, configured, time, label) => {
    mount('/units/42/overview', true, { ...unit, calendar_sync: {
      enabled, configured, last_success: time ? new Date(time).toISOString() : null,
    } });
    expect(await screen.findAllByText('Airbnb · ' + label)).toHaveLength(2);
    expect(api.get).not.toHaveBeenCalledWith('/api/unit-details/42/cards/setup');
  });

  test('arrival uses private configuration only while open and never stores access data', async () => {
    mount('/units/42/overview', true, { ...unit, unit_number: '010', unit_floor: 0 });
    fireEvent.click(await screen.findByRole('tab', { name: 'Airbnb Listing' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Arrival guide' }));
    expect(await screen.findByText(/building, use code 4567.*the ground floor, unit 010.*code 0012/)).toBeVisible();
    expect(screen.getByText('Lockbox')).toBeVisible();
    expect(screen.getByText('0012')).toBeVisible();
    expect(screen.queryByLabelText('Copy Check-in method')).toBeNull();
    expect(screen.queryByLabelText('Copy Access code')).toBeNull();
    expect(screen.getByLabelText('Copy Check-in instructions')).toBeEnabled();
    expect(screen.getByText('Test network')).toBeVisible();
    expect(screen.getByText(/Beach towel: 300 pesos/)).toBeVisible();
    const directions = within(screen.getByRole('region', { name: 'Directions & Wi-Fi' }));
    expect(directions.getByText('https://www.google.com/maps/search/?api=1&query=20%2C-87')).toBeVisible();
    expect(directions.getByText('Test network')).toBeVisible();
    expect(directions.getByText('Long-synthetic-password-without-any-spaces-12345')).toBeVisible();
    expect(directions.queryByRole('link')).toBeNull();
    expect(directions.queryByRole('textbox')).toBeNull();
    for (const label of ['Directions', 'Wi-Fi network name', 'Wi-Fi password']) {
      expect(directions.getByRole('button', { name: 'Copy ' + label })).toBeEnabled();
    }
    fireEvent.click(screen.getByRole('tab', { name: 'House rules' }));
    expect(screen.queryByText('Test network')).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain('Long-synthetic-password');
  });

  test('Open guide opens a private tab without posting credentials or downloading a file', async () => {
    const tab = { document: { body: {} }, location: { replace: jest.fn() }, close: jest.fn() };
    const open = jest.spyOn(window, 'open').mockReturnValue(tab);
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      mount('/units/42/overview', true);
      fireEvent.click(await screen.findByRole('tab', { name: 'Airbnb Listing' }));
      const files = within(screen.getByRole('group', { name: 'Listing files' }));
      const guide = files.getByText('Open guide');
      await waitFor(() => expect(guide).toBeEnabled());
      expect(files.queryByText('Download Airbnb Guide')).toBeNull();
      fireEvent.click(guide);
      expect(open).toHaveBeenCalledWith('about:blank', '_blank');
      await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('blob:preview'));
      expect(click).not.toHaveBeenCalled();
      const body = global.fetch.mock.calls.find(([path]) => path.endsWith('/export'))[1].body;
      expect(JSON.parse(body)).toEqual({ format: 'guide', revision: 'v1' });
    } finally {
      open.mockRestore();
      click.mockRestore();
    }
  });

  test('admin Overview links reflect saved setup without exposing an unconfigured link', async () => {
    const pricing = 'https://pricing.example.org/units/42';
    const key = 'hausin:listing:v1:pricing-42';
    try {
      mount('/units/42/overview', true, { ...unit, airbnb_id: '123' });
      expect(await screen.findByRole('link', { name: 'Open Airbnb listing in a new tab' }))
        .toHaveAttribute('href', 'https://www.airbnb.com/rooms/123');
      expect(screen.getByRole('button', { name: 'HausIn listing · Not configured' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Dynamic pricing · Not configured' })).toBeDisabled();
      fireEvent.click(screen.getByRole('tab', { name: 'Airbnb Listing' }));
      fireEvent.click(await screen.findByLabelText('Edit HausIn URL'));
      fireEvent.change(screen.getByLabelText('HausIn URL'), { target: { value: 'https://example.org/stay' } });
      fireEvent.click(screen.getByLabelText('Save HausIn URL'));
      expect(await screen.findByText('https://example.org/stay')).toBeVisible();
      fireEvent.click(await screen.findByLabelText('Edit Dynamic Pricing URL'));
      fireEvent.change(screen.getByLabelText('Dynamic Pricing URL'), { target: { value: 'http://example.org' } });
      fireEvent.click(screen.getByLabelText('Save Dynamic Pricing URL'));
      expect(await screen.findByText(/Enter an HTTPS pricing URL/)).toBeVisible();
      fireEvent.change(screen.getByLabelText('Dynamic Pricing URL'), { target: { value: pricing } });
      fireEvent.click(screen.getByLabelText('Save Dynamic Pricing URL'));
      expect(await screen.findByText(pricing)).toBeVisible();
      fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
      const link = await screen.findByRole('link', { name: 'Open Dynamic pricing in a new tab' });
      const hausin = screen.getByRole('link', { name: 'Open HausIn listing in a new tab' });
      expect(hausin).toHaveAttribute('href', 'https://example.org/stay');
      expect(link).toHaveStyle({ color: '#2563eb' });
      expect(screen.getByRole('link', { name: 'Open Airbnb listing in a new tab' })).toHaveStyle({ color: '#ff385c' });
      expect(link).toHaveAttribute('href', pricing);
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveAttribute('target', '_blank');
    } finally { localStorage.removeItem(key); localStorage.removeItem('hausin:listing:v1:hausin-42'); }
  });

  test('Airbnb listing uses the tagged cover and order without changing labels', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Airbnb Listing' }));
    expect(screen.getByRole('tab', { name: 'Setup & Checklist' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByText('Download Unit Brief')).toBeEnabled());
    expect(screen.getByRole('group', { name: 'Listing files' })).toContainElement(screen.getByText('Download Unit Brief'));
    expect(screen.getByRole('group', { name: 'Listing files' })).toContainElement(screen.getByLabelText('Import listing ZIP'));
    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    expect(screen.queryByText('Español')).toBeNull();
    expect(await screen.findByText('Photo tour')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Shared · Pool 1 photo' })).toBeVisible();
    fireEvent.click(screen.getByText('All photos'));
    expect(await screen.findByText('1 · Shared · Pool')).toBeVisible();
    expect(screen.getByText('2 · Bedroom')).toBeVisible();
    expect(screen.getByText('Export Airbnb Photos')).toBeEnabled();
    expect(screen.getByText('Download Unit Brief')).not.toBeVisible();
    expect(edits).toEqual([]);
  });

  test('preview navigation leaves the main picture unchanged and opens All Photos', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByLabelText('Next photo'));
    expect(await screen.findByAltText('Water')).toBeVisible();
    fireEvent.click(screen.getByText('View All Photos (2)'));
    expect(await screen.findByLabelText('Edit picture 1')).toBeVisible();
    expect(edits).toEqual([]);
  });

  test('missing photos link to the tour and exclude special groups and covered shared areas', async () => {
    configuredRooms = [{ id: 15, type: 'bedroom', name: 'Bedroom 1', beds: {} }];
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('button', { name: /1 area missing photos/ }));
    expect(await screen.findByText('Photo Tour')).toBeVisible();
    expect(screen.getAllByText('Missing photo')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Bedroom 1 0 photos' })).toHaveTextContent('Missing photo');
  });

  test('can explicitly keep the automatic thumbnail before changing the Airbnb cover', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose unit thumbnail' }));
    fireEvent.click(await screen.findByText('Set thumbnail'));
    await waitFor(() => expect(edits).toEqual([{ action: 'cover', channel: 'Internal', ids: ['a'], revision: 'v1' }]));
  });

  test('a single overview thumbnail can change without editing listing covers', async () => {
    mount('/units/42/overview', true);
    const thumbnail = await screen.findByRole('button', { name: 'Choose unit thumbnail' });
    expect(screen.getByRole('region', { name: 'Photo preview' })).toContainElement(thumbnail);
    expect(screen.getByTitle('Condo location')).toHaveAttribute('src', expect.stringContaining('20%2C-87'));
    expect(screen.queryByText('Unit Pictures')).toBeNull();
    expect(screen.queryByAltText('Water')).toBeNull();
    const location = within(screen.getByRole('region', { name: 'Location' }));
    expect(location.getByRole('link', { name: 'Palms Condo' })).toHaveAttribute('href', '/condos/9/overview');
    expect(location.getByRole('link', { name: /Open in Google Maps/ })).toHaveAttribute('target', '_blank');
    fireEvent.click(thumbnail);
    fireEvent.click(await screen.findByRole('button', { name: '2 · Shared · Pool' }));
    fireEvent.click(screen.getByText('Set thumbnail'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(edits).toEqual([{ action: 'cover', channel: 'Internal', ids: ['b'], revision: 'v1' }]);
  });

  test('configuration shows the layout inline and warns before losing edits', async () => {
    mount('/units/42/overview', true);
    expect(await screen.findByAltText('Pillows')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Edit|Reveal|Copy/ })).toBeNull();
    expect(screen.queryByText('Check spare keys')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Configuration' }));
    await screen.findByText('Property Layout');
    expect(screen.queryByRole('button', { name: 'Edit Unit' })).toBeNull();
    expect(screen.getByRole('link', { name: 'View Calendar' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Configuration' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Property Layout')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Guest capacity'), { target: { value: '4' } });
    expect(screen.getByLabelText('Edit Internal Notes')).toBeDisabled();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(confirm).toHaveBeenCalled();
    confirm.mockClear();
    api.get.mockResolvedValueOnce({ data: [{ ...unit, id: 43, unit_name: 'Suite_43' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Suite_42' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '43' } });
    fireEvent.click(await screen.findByRole('option', { name: /Suite_43/ }));
    expect(confirm).toHaveBeenCalledWith('Discard unsaved changes?');
    expect(screen.getByLabelText('Guest capacity')).toHaveValue(4);
    confirm.mockRestore();
  });

  test('Airbnb setup keeps host and payment controls separate from unit fees', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Airbnb Listing' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Setup & Checklist' }));
    const card = within(await screen.findByRole('region', { name: 'Management & Financial' }));
    const missing = card.getAllByText('Missing');
    expect(missing).toHaveLength(3);
    missing.forEach(value => expect(value).toHaveClass('uo-missing'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    for (const label of ['Host type', 'Payment type', 'Payment route']) {
      expect(await dialog.findByLabelText(label)).toBeVisible();
    }
    expect(dialog.queryByLabelText('Cleaning fee')).toBeNull();
  });

  test('management end is hidden until a date is recorded', async () => {
    mount('/units/42/overview', true, { ...unit, date_ended: null });
    fireEvent.click(await screen.findByRole('tab', { name: 'Configuration' }));
    expect(await screen.findByRole('region', { name: 'Management & Financial' })).not.toHaveTextContent('Management end');
  });

  test('configuration cards open scoped dialogs, notes retain the drawer and access is visible', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Configuration' }));
    await screen.findByText('Check spare keys');
    for (const name of ['Unit Information','Management & Financial','Access & Connectivity','Services','Property Layout','Sleeping Arrangements','Internal Notes']) {
      expect(screen.getByRole('region', { name })).toBeVisible();
    }
    const management = screen.getByRole('region', { name: 'Management & Financial' });
    expect(management).toHaveTextContent('Management end09-01-2026');
    expect(management).toHaveTextContent('CC email—');
    expect(management).toHaveTextContent('Cleaning fee0.00');
    expect(management).not.toHaveTextContent(/Host type|Payment type|Payment route/);
    const services = within(screen.getByRole('region', { name: 'Services' })).getAllByRole('listitem');
    expect(services).toHaveLength(4);
    const cfe = within(services[0]);
    expect(cfe.getByText('Example holder')).not.toBeVisible();
    fireEvent.click(cfe.getByText('CFE'));
    for (const value of ['Example holder', '00789', 'Period', 'BiMonthly', 'Day', '10', 'Starting month', '3']) {
      expect(cfe.getByText(value)).toBeVisible();
    }
    fireEvent.click(cfe.getByText('CFE'));
    expect(cfe.getByText('Example holder')).not.toBeVisible();
    ['CFE', 'Internet', 'Water (Aguakan)', 'HOA'].forEach((label, index) => {
      expect(services[index]).toHaveTextContent(label);
      expect(within(services[index]).getByTitle(index === 3 ? 'HausIn does not pay' : 'HausIn pays')).toBeInTheDocument();
    });
    expect(screen.getByText('0.00')).toBeVisible();
    const access = within(screen.getByRole('region', { name: 'Access & Connectivity' }));
    for (const value of ['Lockbox', '0012', '1230', '4567', 'Test network', 'Long-synthetic-password-without-any-spaces-12345']) {
      expect(await access.findByText(value)).toBeVisible();
    }
    expect(access.getByLabelText('Copy Access code')).toBeVisible();
    const password = 'Long-synthetic-password-without-any-spaces-12345';
    expect(access.getByText(password)).toHaveClass('uo-truncate');
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = jest.fn();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      fireEvent.click(access.getByLabelText('Copy Wi-Fi password'));
      expect(await screen.findByText('Wi-Fi password copied')).toBeVisible();
      expect(writeText).toHaveBeenCalledWith(password);
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete navigator.clipboard;
    }
    for (const [title, section] of [['Unit Information','identity'], ['Management & Financial','management'], ['Access & Connectivity','access'], ['Services','services']]) {
      fireEvent.click(screen.getByLabelText('Edit ' + title));
      expect(await screen.findByRole('dialog')).toHaveTextContent(title);
      expect(api.get).toHaveBeenCalledWith('/api/unit-details/42/cards/' + section);
      expect(screen.getByText('Save')).toBeDisabled();
      fireEvent.click(screen.getByText('Cancel'));
    }
    fireEvent.click(screen.getByLabelText('Edit Internal Notes'));
    expect(screen.getByText('Editing 42')).toHaveAttribute('data-section', 'notes');
  });

  test('unit information shows only the six editable fields in row order', async () => {
    mount('/units/42/overview?tab=configuration', true);
    fireEvent.click(await screen.findByLabelText('Edit Unit Information'));
    await screen.findByLabelText('Floor');
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByText('Internal ID')).toBeNull();
    const fields = dialog.getAllByText(/.+/, { selector: "label" });
    expect(fields).toHaveLength(6);
    ['Unit name', 'Status', 'Condominium', 'City', 'Unit number', 'Floor'].forEach((label, index) => {
      expect(fields[index]).toHaveTextContent(label);
    });
  });

  test.each([false, true])('detaching preserves city unless explicitly edited (edit: %s)', async editCity => {
    mount('/units/42/overview?tab=configuration', true, { ...unit, condo_id: 6 });
    fireEvent.click(await screen.findByLabelText('Edit Unit Information'));
    const dialog = within(await screen.findByRole('dialog'));
    await dialog.findByDisplayValue('Palms');
    fireEvent.click(dialog.getByTitle('Clear'));
    const city = dialog.getByRole('combobox', { name: 'City' });
    expect(city).toHaveTextContent('Tulum');
    if (editCity) {
      fireEvent.mouseDown(city);
      fireEvent.click(await screen.findByRole('option', { name: 'Playa del Carmen' }));
    }
    fireEvent.click(dialog.getByText('Save'));
    const expected = editCity ? { condo_id: null, city: 'Playa del Carmen' } : { condo_id: null };
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/unit-details/42/cards/identity', expected));
  });

  test('city follows the condo and only the condo ID is submitted', async () => {
    mount('/units/42/overview?tab=configuration', true, { ...unit, condo_id: 6 });
    fireEvent.click(await screen.findByLabelText('Edit Unit Information'));
    const city = await screen.findByLabelText('City');
    expect(city).toHaveAttribute('readonly');
    const input = screen.getByLabelText('Condominium');
    fireEvent.mouseDown(input);
    fireEvent.focus(input);
    expect(input).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(input, { target: { value: 'Bea' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Beach' }));
    expect(api.get).toHaveBeenCalledWith('/api/condos', { params: { condoName: 'Bea' } });
    expect(city).toHaveValue('Playa del Carmen');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/unit-details/42/cards/identity', { condo_id: 7 }));
    expect(await screen.findByText('Property Layout')).toBeVisible();
  });

  test('client suggestions appear after typing and save the selected ID', async () => {
    mount('/units/42/overview?tab=configuration', true);
    fireEvent.click(await screen.findByLabelText('Edit Management & Financial'));
    const input = await screen.findByLabelText('Client');
    fireEvent.mouseDown(input);
    fireEvent.focus(input);
    expect(input).toHaveAttribute('aria-expanded', 'false');
    fireEvent.change(input, { target: { value: 'jan' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Jane Example' }));
    expect(api.get).toHaveBeenCalledWith('/api/clients', { params: { name: 'jan' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/unit-details/42/cards/management', { client_id: 33 }));
    expect(await screen.findByText('Property Layout')).toBeVisible();
  });

  test('paid HOA expands to show unit amount and condo bank details', async () => {
    mount('/units/42/overview?tab=configuration', true, {
      ...unit, hoa: true, hoa_amount: 1250, hoa_bank: 'Example Bank',
      hoa_account_name: 'Example Condo', hoa_account_nr: '001234567890123456',
    });
    const services = within(await screen.findByRole('region', { name: 'Services' }));
    expect(services.getByText('Example Bank')).not.toBeVisible();
    fireEvent.click(services.getByText('CFE'));
    expect(services.getByText('00789')).toBeVisible();
    fireEvent.click(services.getByText('HOA'));
    expect(services.getByText('00789')).not.toBeVisible();
    for (const value of ['1,250.00', 'Example Bank', 'Example Condo', '001234567890123456']) {
      expect(services.getByText(value)).toBeVisible();
    }
    fireEvent.click(services.getByText('CFE'));
    expect(services.getByText('Example Bank')).not.toBeVisible();
    expect(services.getByText('00789')).toBeVisible();
  });

  test('paid Internet expands with separate client and payment references', async () => {
    mount('/units/42/overview?tab=configuration', true, {
      ...unit, internet_isp: 'Telmex', internet_reference: '00123', internet_cost: 499,
      internet_deadline: 15, internet_pago: '00456',
    });
    const services = within(await screen.findByRole('region', { name: 'Services' }));
    fireEvent.click(services.getByText('CFE'));
    fireEvent.click(services.getByText('Internet'));
    expect(services.getByText('00789')).not.toBeVisible();
    const internet = services.getAllByRole('listitem')[1];
    expect(internet).toHaveTextContent('ISPTelmexClient00123Amount499.00Deadline15Reference00456');
  });

  test('paid Water expands with reference and deadline and closes CFE', async () => {
    mount('/units/42/overview?tab=configuration', true, {
      ...unit, water_reference: '00123', water_deadline: 12,
    });
    const services = within(await screen.findByRole('region', { name: 'Services' }));
    expect(services.getByText('00123')).not.toBeVisible();
    fireEvent.click(services.getByText('CFE'));
    fireEvent.click(services.getByText('Water (Aguakan)'));
    expect(services.getByText('00789')).not.toBeVisible();
    expect(services.getByText('00123')).toBeVisible();
    expect(services.getByText('12')).toBeVisible();
  });

  test('unchecked services can save details independently of payment responsibility', async () => {
    mount('/units/42/overview?tab=configuration', true);
    fireEvent.click(await screen.findByLabelText('Edit Services'));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('button', { name: 'HOA' }));
    expect(dialog.getByRole('checkbox', { name: 'HOA' })).not.toBeChecked();
    fireEvent.change(dialog.getByLabelText('Monthly amount'), { target: { value: '1250' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Internet' }));
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Internet' }));
    expect(dialog.getByLabelText('Payment reference')).toBeVisible();
    fireEvent.change(dialog.getByLabelText('Payment reference'), { target: { value: '00089' } });
    fireEvent.click(dialog.getByText('Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/unit-details/42/cards/services',
      { hoa_amount: 1250, internet: false, internet_pago: '00089' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Property Layout')).toBeVisible();
  });

  test('Water can be enabled and saved with Aguakan billing details', async () => {
    mount('/units/42/overview?tab=configuration', true);
    const edit = await screen.findByLabelText('Edit Services');
    api.get.mockResolvedValueOnce({ data: { cfe: true, internet: true, water: false } });
    fireEvent.click(edit);
    const water = await screen.findByRole('checkbox', { name: 'Water (Aguakan)' });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getAllByRole('checkbox')).toHaveLength(4);
    expect(dialog.queryByRole('button', { expanded: true })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Water (Aguakan)' }));
    expect(water).not.toBeChecked();
    fireEvent.click(water);
    const billing = within(screen.getByRole('group', { name: 'Water (Aguakan)' }));
    fireEvent.change(billing.getByLabelText('Water reference'), { target: { value: '00123' } });
    fireEvent.click(dialog.getByRole('button', { name: 'CFE' }));
    expect(billing.getByLabelText('Water reference')).not.toBeVisible();
    expect(water).toBeChecked();
    fireEvent.click(dialog.getByRole('button', { name: 'Water (Aguakan)' }));
    expect(billing.getByLabelText('Water reference')).toHaveValue('00123');
    fireEvent.change(billing.getByLabelText('Payment day'), { target: { value: '12' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/unit-details/42/cards/services',
      { water: true, water_reference: '00123', water_deadline: 12 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Property Layout')).toBeVisible();
  });

  test('dialogs show access values and protect fields managed elsewhere', async () => {
    mount('/units/42/overview?tab=configuration', true);
    fireEvent.click(await screen.findByLabelText('Edit Access & Connectivity'));
    const dialog = within(await screen.findByRole('dialog'));
    for (const value of ['0012', '1230', '4567', 'Long-synthetic-password-without-any-spaces-12345']) {
      expect(await dialog.findByDisplayValue(value)).toHaveAttribute('type', 'text');
    }
    expect(dialog.queryByRole('button', { name: /Reveal|Hide/ })).toBeNull();
    expect(screen.getByLabelText('Building code (condo)')).toHaveAttribute('readonly');
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByLabelText('Edit Management & Financial'));
    expect(await screen.findByLabelText('Management end')).toHaveAttribute('readonly');
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/Host type|Payment type|Payment route/);
    expect(screen.getByLabelText('Management end')).toHaveValue('09-01-2026');
    expect(screen.getByDisplayValue('22-08-2025')).toBeInTheDocument();
  });

  test.each([
    ['Unit Information','identity','Floor','3',{ unit_floor: '3' }],
    ['Management & Financial','management','Cleaning fee','12.50',{ cleaning_fee: 12.5 }],
    ['Access & Connectivity','access','Common area code','0017#',{ common_area_code: '0017#' }],
    ['Access & Connectivity','access','Access code','0017',{ access_code: '0017' }],
    ['Services','services','Payment reference','00123',{ internet_pago: '00123' }],
  ])('%s saves only edited fields', async (title, card, label, value, expected) => {
    mount('/units/42/overview?tab=configuration', true);
    fireEvent.click(await screen.findByLabelText('Edit ' + title));
    if (card === 'services') fireEvent.click(await screen.findByRole('button', { name: 'Internet' }));
    const field = await screen.findByLabelText(label);
    fireEvent.change(field, { target: { value } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/unit-details/42/cards/' + card, expected));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Property Layout')).toBeVisible();
  });

  test('read-only previews support all three picture views without enabling downloads', async () => {
    previewOnly = true;
    mount('/units/42/overview?tab=pictures', true);
    expect(await screen.findByText('Download All')).toBeDisabled();
    fireEvent.click(screen.getByText('All Photos'));
    expect(screen.getByText('Archived · 3 · Bedroom')).toBeVisible();
    expect(screen.queryByText('Upload Unit Pictures')).toBeNull();
    fireEvent.click(screen.getByText('Airbnb Photos'));
    expect(screen.getByText('Download Airbnb')).toBeDisabled();
    expect(screen.queryByText('Archived')).toBeNull();
    expect(screen.getByText('1 · Shared · Pool')).toBeVisible();
    fireEvent.click(screen.getByText('Photo Tour'));
    await waitFor(() => expect(screen.getAllByAltText('')).toHaveLength(3));
    expect(screen.getByText('Download All')).toBeDisabled();
  });

  test('Pictures offers the full archive in both library views and clean Airbnb photos in its filter', async () => {
    const previous = window.showSaveFilePicker;
    window.showSaveFilePicker = jest.fn().mockResolvedValue({ createWritable: async () => ({}) });
    try {
      mount('/units/42/overview?tab=pictures', true);
      expect(await screen.findByText('Photo Tour')).toHaveAttribute('aria-pressed', 'true');
      for (const [view, label, format, suggestedName] of [
        ['Photo Tour', 'Download All', 'library', 'All_Photos.zip'],
        ['All Photos', 'Download All', 'library', 'All_Photos.zip'],
        ['Airbnb Photos', 'Download Airbnb', 'rooms', 'Airbnb_Rooms.zip'],
      ]) {
        fireEvent.click(screen.getByText(view));
        if (view === 'All Photos') {
          expect(screen.getByText('2 · Shared · Pool')).toBeVisible();
          expect(screen.getByText('Archived · 3 · Bedroom')).toBeVisible();
        }
        const button = screen.getByText(label);
        fireEvent.click(button);
        await waitFor(() => expect(button).toBeEnabled());
        expect(window.showSaveFilePicker).toHaveBeenLastCalledWith(expect.objectContaining({ suggestedName }));
        const call = fetch.mock.calls.filter(([url]) => url.endsWith('/export')).at(-1);
        expect(JSON.parse(call[1].body)).toEqual({ format, revision: 'v1' });
      }
      expect(pipeTo).toHaveBeenCalledTimes(3);
    } finally { window.showSaveFilePicker = previous; }
  });

  test('shared areas appear separately and Airbnb export starts with the listing cover', async () => {
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Shared · Pool 1 photo' }));
    expect(await screen.findByText('Shared pool')).toBeVisible();
    fireEvent.click(screen.getByText('Close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByText('Airbnb Photos'));
    expect(await screen.findByText('1 · Shared · Pool')).toBeVisible();
    expect(screen.getByText('Download Airbnb')).toBeVisible();
    expect(screen.queryByText('Export pending photos')).toBeNull();
    fireEvent.click(screen.getByText('Photo tour'));
    expect(screen.queryByText('Visual description')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Shared · Pool 1 photo' }));
    expect(screen.getByText('Shared · Pool (1)')).toBeVisible();
    expect(screen.getByText('Visual description')).toBeVisible();
    expect(screen.queryByText('ES')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Copy Visual description' })).toHaveLength(1);
    const copy = jest.fn().mockResolvedValue(undefined);
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } });
    try {
      fireEvent.click(screen.getAllByRole('button', { name: 'Copy Description' }).at(-1));
      await screen.findByText('Copied');
      expect(copy).toHaveBeenCalledWith('Shared pool');
    } finally {
      if (previous) Object.defineProperty(navigator, 'clipboard', previous);
      else delete navigator.clipboard;
    }
  });

  test('room descriptions can be saved without any photos', async () => {
    configuredRooms = [{ id: 15, name: 'Bedroom 1' }];
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Bedroom 1 0 photos' }));
    fireEvent.click(screen.getByText('Room description'));
    fireEvent.change(screen.getByLabelText('Area description · EN'), { target: { value: 'Bedroom' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fetch).toHaveBeenCalledWith('/api/admin/property-photos/unit/42/areas', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ key: 15, description: 'Bedroom' }),
    }));
  });

  test('Archived moves directly into a saved room', async () => {
    configuredRooms = [{ id: 15, name: 'Bedroom 1' }];
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Archived 1 photo' }));
    fireEvent.click(screen.getByText('Select all'));
    fireEvent.click(screen.getByText('Move to…'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bedroom 1' }));
    await waitFor(() => expect(edits[0]).toMatchObject({ action: 'restore', roomId: 15, ids: ['old'] }));
  });

  test('single photo menu deletes only the chosen archived photo', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      mount('/units/42/overview?tab=pictures', true);
      fireEvent.click(await screen.findByRole('button', { name: 'Archived 1 photo' }));
      fireEvent.click(screen.getByLabelText('Picture 1 actions'));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      await waitFor(() => expect(edits[0]).toEqual({ action: 'delete', archived: true, ids: ['old'], revision: 'v1' }));
    } finally { confirm.mockRestore(); }
  });

  test('mixed selections allow listing changes and protect shared sources', async () => {
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByText('All Photos'));
    fireEvent.click(screen.getByText('Select all'));
    expect(screen.queryByText('Delete selected')).toBeNull();
    expect(screen.queryByText('Move to Archived')).toBeNull();
    expect(await screen.findByText('+ HausIn')).toBeEnabled();
    expect(edits).toEqual([]);
  });

  test('tour keeps condo photos separate and assigns selected unit photos by saved room ID', async () => {
    configuredRooms = [{ id: 15, name: 'Bedroom 1' }];
    mount('/units/42/overview?tab=pictures', true);
    expect(await screen.findByRole('button', { name: 'Bedroom 1 0 photos' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Other 0 photos' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Unassigned 1 photo' }));
    fireEvent.click(screen.getByText('Select all'));
    fireEvent.click(screen.getByText('Move to…'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bedroom 1' }));
    await waitFor(() => expect(screen.queryByText('Move to…')).toBeNull());
    expect(edits).toEqual([{ action: 'bulk', ids: ['a'], roomId: 15, revision: 'v1' }]);
    fireEvent.click(screen.getByText('Photo Tour'));
    expect(await screen.findByText('All Photos')).toBeVisible();
  });

  test.each([['tour', ''], ['Bedroom 1', '?roomId=15'], ['Other', '?roomId=other']])(
    'multi-file uploads target %s', async (name, suffix) => {
      configuredRooms = [{ id: 15, name: 'Bedroom 1' }];
      mount('/units/42/overview?tab=pictures', true);
      await screen.findByText('Bedroom 1');
      if (name !== 'tour') fireEvent.click(screen.getByText(name));
      const files = ['one','two'].map(n => new File([n], n + '.jpg', { type: 'image/jpeg' }));
      fireEvent.change(screen.getByLabelText(name === 'tour' ? 'Upload to Unassigned' : 'Choose pictures'), { target: { files } });
      await screen.findByText('2 added to unit pictures');
      for (const file of files) {
        expect(fetch).toHaveBeenCalledWith('/api/admin/property-photos/unit/42' + suffix, expect.objectContaining({ method: 'POST', body: file }));
      }
    }
  );

  test('overview shortcut opens the scoped editor and saves condo labels for this unit', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Pictures' }));
    expect(screen.getByRole('tab', { name: 'Pictures' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(await screen.findByText('All Photos'));
    fireEvent.click(screen.getByText('Condo Pictures (1)'));
    fireEvent.click(screen.getByLabelText('Edit picture 1'));
    expect(screen.getByRole('dialog', { name: 'Edit picture' })).toBeVisible();
    expect(screen.getByText(/shared by all units/)).toBeVisible();
    expect(screen.getByLabelText('Caption')).toBeDisabled();
    expect(screen.queryByText('Delete')).toBeNull();
    fireEvent.click(screen.getByLabelText('HausIn', { selector: 'input' }));
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByText('Cancel'));
    expect(confirm).toHaveBeenCalledWith('Discard unsaved picture changes?');
    confirm.mockRestore();
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(screen.queryByText('Save Changes')).not.toBeInTheDocument());
    expect(edits[0]).not.toHaveProperty('caption');
    expect(edits[0]).not.toHaveProperty('division');
    expect(edits[0]).toMatchObject({ ids: ['b'], action: 'edit', add: ['Airbnb','HausIn'], revision: 'v1' });
    expect(fetch).toHaveBeenCalledWith('/api/admin/property-photos/unit/42/workspace', expect.objectContaining({ method: 'PATCH' }));
  });

  test('shared photos are managed from the linked condo', async () => {
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByText('All Photos'));
    fireEvent.click(await screen.findByText('Condo Pictures (1)'));
    expect(screen.queryByText('Upload Condo Pictures')).toBeNull();
    expect(screen.getByRole('link', { name: 'Manage in Condo Details' })).toHaveAttribute('href', '/condos/9/overview?tab=pictures');
    fireEvent.click(screen.getByLabelText('Picture 1 actions'));
    expect(screen.queryByText('Delete')).toBeNull();
    expect(screen.queryByText('Move to Archived')).toBeNull();
  });

  test('channel drag and bulk selection send separate scoped changes', async () => {
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByText('All Photos'));
    fireEvent.click(await screen.findByText('Airbnb (2)'));
    expect(screen.getByText('Main · Airbnb')).toBeVisible();
    fireEvent.dragStart(screen.getByLabelText('Edit picture 1'), { dataTransfer: { setData: jest.fn() } });
    fireEvent.drop(screen.getByLabelText('Edit picture 2'));
    expect(edits[0]).toMatchObject({ action: 'order', channel: 'Airbnb', ids: ['b','a'] });
    await waitFor(() => expect(screen.getByText('Select all')).toBeEnabled());
    fireEvent.click(screen.getByText('Select all'));
    fireEvent.click(await screen.findByText('+ HausIn'));
    await waitFor(() => expect(screen.queryByText('+ HausIn')).not.toBeInTheDocument());
    expect(edits[1]).toMatchObject({ action: 'bulk', add: ['HausIn'], ids: ['a','b'] });
  });
});

test('highest ranked shared view comes third and alternates stay out of the shortlist', () => {
  const photo = (type, order, decision = 'use') => ({ id: type + order, type, recommendation: { order, decision } });
  const data = { channels: { Airbnb: { order: [] } }, active: [photo('condo', 2), photo('unit', 3),
    photo('unit', 4, 'archive'), photo('condo', 1), photo('unit', 2), photo('unit', 1)] };
  expect(listingOrder(data).filter(p => p.recommendation.decision === 'use').map(p => p.id))
    .toEqual(['unit1', 'unit2', 'condo1', 'unit3', 'condo2']);
});

test('Overview totals beds and distinguishes private machines from shared laundry access', () => {
  const layout = { bedroom: 2, bathroom: 1, half_bath: 0, laundry: 0, office: 2 };
  const plan = { revision: 1, configuration: { layout }, bedTypes: { king: 'King', queen: 'Queen' },
    rooms: [{ beds: { king: 1 } }, { beds: { king: 1, queen: 1 } }] };
  const summary = sharedLaundry => <Summary unit={{ parking: 'No' }} plan={plan} library={{ data: { active: [], sharedLaundry } }} />;
  const { rerender } = render(summary(true));
  expect(screen.getByText('2 King; 1 Queen')).toBeTruthy();
  expect(screen.getByText('Office Area')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Unit Information' })).toHaveTextContent('Laundry MachineNo');
  expect(screen.getByRole('region', { name: 'Unit Information' })).toHaveTextContent('ParkingNo');
  expect(screen.getByText('Shared Laundry Room')).toBeTruthy();
  expect(screen.queryByText('Half-bathrooms')).toBeNull();
  layout.half_bath = 1;
  rerender(summary(false));
  expect(screen.getByText('Half-bathrooms')).toBeTruthy();
  expect(screen.queryByText('Shared Laundry Room')).toBeNull();
});

test('first-come parking overrides unit parking only while enabled', () => {
  const plan = { revision: 1, rooms: [], configuration: { layout: { parking: 1 } } };
  const summary = condoParking => <Summary plan={plan} unit={{ parking: 'No' }} library={{ data: { active: [], condoParking } }} />;
  const { rerender } = render(summary('firstCome'));
  expect(screen.getByText('First come')).not.toHaveAttribute('title');
  expect(screen.getByText('First come')).toHaveStyle({ whiteSpace: 'nowrap' });
  rerender(summary('none'));
  expect(screen.getByText('No')).toBeVisible();
  rerender(summary('assigned'));
  expect(screen.getByText('Yes')).toBeVisible();
});

test.each([
  ['Alex Taylor Morgan', 'Alex Morgan'],
  ['Alex  Lee Taylor Morgan', 'Alex Morgan'],
  ['Alex Morgan', 'Alex Morgan'],
  ['Alex', 'Alex'],
])('overview shows first and last words for owner %s', (name, expected) => {
  render(<Summary unit={{ client_name: name }} library={{ data: { active: [] } }} />);
  expect(within(screen.getByRole('region', { name: 'Unit Information' })).getByText(expected)).toBeVisible();
});
