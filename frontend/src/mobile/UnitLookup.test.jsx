import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import UnitLookup from './UnitLookup';
import api from '../api';

jest.mock('../api', () => ({ get: jest.fn() }));
const options = [{ id: 1, unit_name: 'Prueba A', city: 'Tulum' }, { id: 2, unit_name: 'Prueba B', city: 'Playa del Carmen' }];
beforeEach(() => {
  api.get.mockReset();
  api.get.mockImplementation(async (_, { params }) => ({ data: params.optionsOnly ? options : [{
    ...options[params.unitId - 1], access_type: 'Lockbox', access_code: '00A#' + params.unitId, wifi_name: 'Synthetic', wifi_password: '00 B!',
  }] }));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockResolvedValue(undefined) } });
});
async function choose(name) {
  fireEvent.focus(screen.getByRole('combobox'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: name } });
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
}
test('loads only the chosen unit and preserves it on refresh and copy', async () => {
  const { rerender } = render(<UnitLookup version={0} />);
  expect(api.get.mock.calls.map(call => call[1].params)).toEqual([{ optionsOnly: 1 }]);
  await choose('Prueba A');
  expect(await screen.findByText('00A#1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copiar Wi-Fi en español' }));
  expect(await screen.findByText('Datos Wi-Fi copiados')).toBeVisible();
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith('*Información de Wi-Fi*\n\n*Red:* Synthetic\n*Contraseña:* 00 B!');
  fireEvent.click(screen.getByRole('button', { name: 'Copiar Wi-Fi en inglés' }));
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('*Wi-Fi information*\n\n*Network:* Synthetic\n*Password:* 00 B!');
  fireEvent.click(screen.getByRole('button', { name: 'Copiar todo en español' }));
  expect(await screen.findByText('Información copiada')).toBeVisible();
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('*Acceso:* Lockbox\n*Codigo:* 00A#1\n\n*Wifi:* Synthetic\n*Password:* 00 B!');
  fireEvent.click(screen.getByRole('button', { name: 'Copiar todo en inglés' }));
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('*Access:* Lockbox\n*Code:* 00A#1\n\n*Wi-Fi:* Synthetic\n*Password:* 00 B!');
  rerender(<UnitLookup version={1} />);
  await waitFor(() => expect(api.get.mock.calls.filter(call => call[1].params.unitId === 1)).toHaveLength(2));
  await choose('Prueba B');
  expect(await screen.findByText('00A#2')).toBeVisible();
  expect(screen.queryByText('00A#1')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar información' }));
  expect(screen.getByRole('combobox')).toHaveValue('');
  await choose('Prueba A');
  await screen.findByText('00A#1');
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar unidades' }));
  expect(screen.getByRole('combobox')).toHaveValue('');
  expect(screen.queryByText('00A#1')).toBeNull();
});

test('opens matches only after typing and closes when the query is erased', async () => {
  render(<UnitLookup version={0} />);
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.mouseDown(input);
  expect(input).toHaveAttribute('aria-expanded', 'false');
  fireEvent.change(input, { target: { value: ' ' } });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(input, { target: { value: 'Tulum' } });
  expect(await screen.findByRole('option', { name: /Prueba A/ })).toBeVisible();
  expect(screen.queryByRole('option', { name: /Prueba B/ })).toBeNull();
  fireEvent.change(input, { target: { value: '' } });
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('the map button copies the URL without navigating', async () => {
  const map = 'https://maps.app.goo.gl/example';
  api.get.mockImplementation(async (_, { params }) => ({ data: params.optionsOnly ? options : [{ ...options[0], condo_google_maps: map }] }));
  render(<UnitLookup version={0} />);
  await choose('Prueba A');
  const button = await screen.findByRole('button', { name: 'Copiar enlace de Google Maps' });
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(button);
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(map);
  expect(await screen.findByText('Enlace copiado')).toBeVisible();
});
