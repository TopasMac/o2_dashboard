import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import theme from '../../theme';
import api from '../../api';
import Units from '../Units';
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
jest.mock('../UnitDetails', () => ({ unitId }) => <div>Drawer {unitId}</div>);

const unit = { id: 42, cfe: 1, cfe_name: 'Example holder', cfe_reference: '00789', cfe_period: 'BiMonthly', cfe_payment_day: 10, cfe_starting_month: 3, internet: true, water: true, hoa: 0, notes: 'Check spare keys', cleaning_fee: 0, available: { access_code: true }, date_started: '2025-08-22', date_ended: '2026-01-09', baths: 0, pax: 5, unit_name: 'Suite_42', client_name: 'Test client', status: 'Active', city: 'Tulum', condo_name: 'Palms' };

function mount(path = '/units', canManage = false, overview = unit) {
  api.get.mockImplementation(async url => ({ data: url.endsWith('/cards/access') ? {
    access_type: 'Lockbox', access_code: '0012', backup_lockbox: '1230', door_code: '4567', wifi_name: 'Test network', wifi_password: 'Sample pass',
  } : url === '/api/clients' ? [{ id: 33, name: 'Jane Example' }] : url === '/api/unit-list' ? [unit] : url === '/api/condos' ? [{ id: 7, condoName: 'Beach', city: 'Playa del Carmen' }] : overview }));
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/units" element={<Units />} />
    <Route path="/units/:id/overview" element={<UnitOverview canManage={canManage} />} />
  </Routes></MemoryRouter></ThemeProvider>);
}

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
  expect(screen.getByText('Drawer 42')).toBeVisible();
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
  let edits;
  beforeEach(() => {
    edits = [];
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();
    const picture = { division: 'Bedroom', caption: '', alt: 'Pillows', labels: ['Airbnb'], size: 2048, created: '2026-02-10' };
    const gallery = {
      revision: 'v1', condoId: 9, archive: [],
      active: [{ ...picture, id: 'a', type: 'unit', owner: 42 },
        { ...picture, id: 'b', type: 'condo', owner: 9, division: 'Pool', alt: 'Water' }],
      channels: {
        Internal: { order: ['a','b'], main: 'a' },
        Airbnb: { order: ['a','b'], main: 'b' },
        HausIn: { order: [], main: null },
      },
    };
    global.fetch = jest.fn(async (path, options) => {
      if (path.endsWith('/rooms')) return { ok: true, json: async () => ({
        revision: 0, rooms: [], source: {}, types: {}, bedTypes: {},
        configuration: { layout: { bedroom: null, pax: null } },
      }) };
      if (options.method === 'PATCH') edits.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ ...gallery }), blob: async () => new Blob() };
    });
  });
  afterEach(() => { global.fetch = original; });

  test('configuration shows the layout inline and warns before losing edits', async () => {
    mount('/units/42/overview', true);
    expect(await screen.findByAltText('Pillows')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Edit|Reveal|Copy/ })).toBeNull();
    expect(screen.queryByText('Check spare keys')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Configuration' }));
    await screen.findByText('Property Layout');
    expect(screen.getByRole('tab', { name: 'Configuration' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Property Layout')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Edit Property Layout'));
    fireEvent.change(screen.getByLabelText('Guest capacity'), { target: { value: '4' } });
    expect(screen.getByLabelText('Edit Internal Notes')).toBeDisabled();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByLabelText('Guest capacity')).toHaveValue(4);
    confirm.mockRestore();
  });

  test('configuration cards open scoped dialogs, notes retain the drawer and access is visible', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Configuration' }));
    await screen.findByText('Check spare keys');
    for (const name of ['Unit Information','Management & Financial','Access & Connectivity','Services','Property Layout','Sleeping Arrangements','Internal Notes']) {
      expect(screen.getByRole('region', { name })).toBeVisible();
    }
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
    for (const value of ['Lockbox', '0012', '1230', '4567', 'Test network', 'Sample pass']) {
      expect(await access.findByText(value)).toBeVisible();
    }
    expect(access.getByLabelText('Copy Access code')).toBeVisible();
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

  test('city follows the condo and only the condo ID is submitted', async () => {
    mount('/units/42/overview?tab=configuration', true);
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
    for (const value of ['0012', '1230', '4567', 'Sample pass']) {
      expect(await dialog.findByDisplayValue(value)).toHaveAttribute('type', 'text');
    }
    expect(dialog.queryByRole('button', { name: /Reveal|Hide/ })).toBeNull();
    expect(screen.getByLabelText('Building code (condo)')).toHaveAttribute('readonly');
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByLabelText('Edit Management & Financial'));
    expect(await screen.findByLabelText('Management end')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Management end')).toHaveValue('09-01-2026');
    expect(screen.getByDisplayValue('22-08-2025')).toBeInTheDocument();
  });

  test.each([
    ['Unit Information','identity','Floor','3',{ unit_floor: '3' }],
    ['Management & Financial','management','Cleaning fee','12.50',{ cleaning_fee: 12.5 }],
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

  test('overview shortcut opens the scoped editor and saves condo labels for this unit', async () => {
    mount('/units/42/overview', true);
    fireEvent.click(await screen.findByRole('tab', { name: 'Pictures' }));
    expect(screen.getByRole('tab', { name: 'Pictures' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByText('Condo Pictures (1)'));
    fireEvent.click(screen.getByLabelText('Edit picture 1'));
    expect(screen.getByRole('dialog', { name: 'Edit picture' })).toBeVisible();
    expect(screen.getByText(/shared by all units/)).toBeVisible();
    fireEvent.click(screen.getByLabelText('HausIn', { selector: 'input' }));
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByText('Cancel'));
    expect(confirm).toHaveBeenCalledWith('Discard unsaved picture changes?');
    confirm.mockRestore();
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(screen.queryByText('Save Changes')).not.toBeInTheDocument());
    expect(edits[0]).toMatchObject({ ids: ['b'], action: 'edit', add: ['Airbnb','HausIn'], revision: 'v1' });
    expect(fetch).toHaveBeenCalledWith('/api/admin/property-photos/unit/42/workspace', expect.objectContaining({ method: 'PATCH' }));
  });

  test('condo upload targets the shared album, not a listing or the unit itself', async () => {
    mount('/units/42/overview?tab=pictures', true);
    fireEvent.click(await screen.findByText('Condo Pictures (1)'));
    const file = new File(['test'], 'pool.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Choose pictures'), { target: { files: [file] } });
    expect(await screen.findByText('1 added to condo pictures')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/admin/property-photos/condo/9', expect.objectContaining({ method: 'POST', body: file }));
    expect(edits).toEqual([]);
    await waitFor(() => expect(screen.queryByText('1 added to condo pictures')).not.toBeInTheDocument(), { timeout: 4000 });
  });

  test('channel drag and bulk selection send separate scoped changes', async () => {
    mount('/units/42/overview?tab=pictures', true);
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
