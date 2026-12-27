import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api';
import UnitEditFormRHF from './UnitEditFormRHF';

jest.mock('../../api', () => ({ get: jest.fn(), patch: jest.fn() }));
jest.mock('./rhf/RHFDatePicker', () => () => null);

const edit = '/api/admin/units/42/edit';
const copy = '/api/admin/units/42/calendar-link';

beforeEach(() => {
  api.get.mockImplementation(async path => ({ data: path === edit
    ? { unit_name: 'Suite', beds: 2, payment_type: 'CLIENT', airbnb_pay_route: 'Santander', host_type: 'Co-Host', private_ical_enabled: true, airbnb_pass: 'ignored', ical_export_token: 'ignored' }
    : path === copy ? { path: '/ical/export/unit/42.ics?token=fixture' } : [] }));
  api.patch.mockResolvedValue({});
});
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });

test('password is replacement-only and the export link loads only on explicit copy', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  jest.spyOn(window, 'alert').mockImplementation(() => {});
  try {
    const saved = jest.fn();
    render(<><UnitEditFormRHF unitId={42} initialSection="airbnb" onSuccess={saved} /><button form="unit-edit-form">Submit unit</button></>);
    const password = await screen.findByLabelText('New Airbnb password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveValue('');
    expect(api.get).not.toHaveBeenCalledWith(copy);
    fireEvent.click(screen.getByText('Copy iCal URL'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(window.location.origin + '/ical/export/unit/42.ics?token=fixture'));
    fireEvent.click(screen.getByText('Submit unit'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.change(password, { target: { value: 'replacement' } });
    fireEvent.click(screen.getByText('Submit unit'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/admin/units/42/edit', { airbnb_pass: 'replacement' }));
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete navigator.clipboard;
  }
});

test('configured units direct layout changes to Configuration while other fields stay editable', async () => {
  api.get.mockResolvedValueOnce({ data: { unit_name: 'Suite', configurationManaged: true, beds: 2, type: '2 Bdr' } });
  render(<UnitEditFormRHF unitId={42} initialSection="details" />);
  expect(await screen.findByRole('link', { name: 'Open Configuration' })).toHaveAttribute('href', '/units/42/overview?tab=configuration');
  expect(screen.queryByLabelText('Beds')).toBeNull();
  expect(screen.queryByLabelText('Pax')).toBeNull();
  expect(screen.getByLabelText('Unit Number')).toBeEnabled();
});

test('a denied prefill cannot open an empty edit form', async () => {
  api.get.mockRejectedValue(new Error('Forbidden'));
  render(<UnitEditFormRHF unitId={42} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load unit');
  expect(screen.queryByText('Airbnb Info')).toBeNull();
  expect(api.patch).not.toHaveBeenCalled();
});

test.each(['detach', 'switch', 'standalone'])('unit editor keeps the correct city on %s', async action => {
  const condos = [{ id: 6, condoName: 'Palms', city: 'Tulum' }, { id: 7, condoName: 'Beach', city: 'Playa del Carmen' }];
  api.get.mockImplementation(async path => ({ data: path === edit
    ? { unit_name: 'Suite', city: 'Tulum', ...(action === 'standalone' ? {} : { condo_id: 6, condo_name: 'Palms' }) }
    : path === '/api/condos' ? condos : [] }));
  render(<><UnitEditFormRHF unitId={42} /><button form="unit-edit-form">Submit unit</button></>);
  const city = await screen.findByRole('combobox', { name: 'City' });
  expect(city).toHaveTextContent('Tulum');
  if (action === 'standalone') {
    fireEvent.mouseDown(city);
    fireEvent.click(await screen.findByRole('option', { name: 'Playa del Carmen' }));
  } else {
    expect(city).toHaveAttribute('aria-disabled', 'true');
    const condo = screen.getByLabelText('Condo');
    await waitFor(() => expect(condo).toHaveValue('Palms'));
    if (action === 'detach') {
      fireEvent.click(condo.closest('.MuiAutocomplete-root').querySelector('[title="Clear"]'));
      expect(city).not.toHaveAttribute('aria-disabled', 'true');
      expect(city).toHaveTextContent('Tulum');
    } else {
      fireEvent.change(condo, { target: { value: 'Beach' } });
      fireEvent.click(await screen.findByRole('option', { name: 'Beach' }));
      expect(city).toHaveTextContent('Playa del Carmen');
    }
  }
  fireEvent.click(screen.getByText('Submit unit'));
  const expected = action === 'standalone' ? { city: 'Playa del Carmen' } : { condo_id: action === 'detach' ? null : 7 };
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(edit, expected));
});
