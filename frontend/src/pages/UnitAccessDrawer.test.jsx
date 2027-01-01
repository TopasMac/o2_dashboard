import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import UnitAccessDrawer from './UnitAccessDrawer';

jest.mock('../api', () => ({ get: jest.fn() }));

const row = {
  id: 42, unit_name: 'Test_7', city: 'Tulum', condo_name: 'Test', condo_google_maps: 'https://example.org/map',
  unit_number: '07', unit_floor: 0, access_type: 'Lockbox', access_code: '0012', door_code: '0007#',
  wifi_name: 'Test Network', wifi_password: 'demo-only', notes: 'Internal only', parking: 'Lot 1',
};
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const writeText = jest.fn();
beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  writeText.mockReset();
  api.get.mockResolvedValue({ data: row });
});
afterEach(() => {
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else delete navigator.clipboard;
});

function mount() {
  return render(<ThemeProvider theme={theme}><UnitAccessDrawer unitId={42} /></ThemeProvider>);
}

test.each([
  ['unit details in Spanish', '*Condo:* Test\n📍 https://example.org/map\n\n*Departamento:* 07\n*Piso:* 0\n*Acceso:* Lockbox\n*Codigo:* 0012\n*Codigo Edificio:* 0007#\n\n*Wifi:* Test Network\n*Password:* demo-only'],
  ['unit details in English', '*Condo:* Test\n📍 https://example.org/map\n\n*Apartment:* 07\n*Floor:* 0\n*Access:* Lockbox\n*Code:* 0012\n*Building code:* 0007#\n\n*Wi-Fi:* Test Network\n*Password:* demo-only'],
  ['Google Maps link', 'https://example.org/map'],
  ['Wi-Fi in Spanish', '*Información de Wi-Fi*\n\n*Red:* Test Network\n*Contraseña:* demo-only'],
  ['Wi-Fi in English', '*Wi-Fi information*\n\n*Network:* Test Network\n*Password:* demo-only'],
])('copies only the requested %s', async (action, expected) => {
  mount();
  fireEvent.click(await screen.findByLabelText('Copy ' + action));
  expect(await screen.findByText('Copied to clipboard')).toBeVisible();
  expect(screen.queryByText(/More details|Edit unit/i)).toBeNull();
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith(expected);
});

test('rejects another unit, retries and omits unavailable fields and invalid links', async () => {
  api.get.mockResolvedValueOnce({ data: { ...row, id: 43 } }).mockResolvedValueOnce({
    data: { id: 42, unit_name: 'Test', unit_number: '9', condo_google_maps: 'javascript:alert(1)' },
  });
  mount();
  fireEvent.click(await screen.findByText('Retry'));
  writeText.mockRejectedValueOnce(new Error('denied'));
  fireEvent.click(await screen.findByLabelText('Copy unit details in English'));
  expect(await screen.findByText(/Could not copy/)).toBeVisible();
  expect(writeText).toHaveBeenCalledWith('*Apartment:* 9');
  expect(screen.queryByLabelText(/Copy Wi-Fi|Copy Google Maps/)).toBeNull();
  expect(screen.queryByText(row.access_code)).toBeNull();
});

test('closing the drawer cancels the request for private data', async () => {
  api.get.mockReturnValueOnce(new Promise(() => {}));
  const view = mount();
  const [url, { signal }] = api.get.mock.calls.at(-1);
  expect(url).toBe('/api/unit-details/42');
  view.unmount();
  await waitFor(() => expect(signal.aborted).toBe(true));
});
