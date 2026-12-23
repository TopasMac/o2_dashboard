import React from 'react';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import AdminWorkAgenda, { WorkAgenda } from './AdminWorkAgenda';
import api from '../api';

jest.mock('../api', () => ({ get: jest.fn(), put: jest.fn() }));
jest.mock('../pages/ServiceJobs', () => () => null);
jest.mock('./calendarModel', () => ({ getTodayYmd: () => '2026-12-07' }));
const date = '2026-12-07';
const unit = { unit_id: 1, unit_name: 'Turnover', city: 'Tulum' };
const rows = [
  { ...unit, id: 1, event_check_in: true, check_in: date, guest: 'New guest', guests: 2, source: 'Airbnb' },
  { ...unit, id: 2, event_check_out: true, check_out: date, guest: 'Departing guest', source: 'private', hk_assigned_to_short_name: 'Assigned cleaner', cleaner_notes: 'Checklist complete', hk_cleaning_id: 40, hk_status: 'done' },
  { ...unit, id: 3, unit_id: 3, unit_name: 'Arrival only', event_check_in: true, check_in: date },
  { ...unit, unit_name: 'Additional', event_cleaning_only: true, service_date: date, hk_cleaning_id: 41, hk_status: 'pending', hk_cleaning_type: 'refresh' },
  { ...unit, unit_id: 2, unit_name: 'Orphan', city: 'Playa del Carmen', event_cleaning_only: true, service_date: date, hk_cleaning_id: 42, hk_status: 'done', hk_cleaning_type: 'checkout' },
];
test('counts distinct cleaning records, separates jobs and edits a cleaning without a booking', async () => {
  api.get.mockImplementation(async url => ({ data: url.includes('service-jobs') ? { jobs: [
    { id: 70, unitId: 1, unitName: 'Turnover', city: 'Tulum', status: 'done', scheduledDate: date, description: 'Synthetic job' },
  ] } : rows }));
  api.put.mockResolvedValue({ data: {} });
  render(<ThemeProvider theme={theme}><AdminWorkAgenda /></ThemeProvider>);
  const pinned = screen.getByRole('heading', { name: 'Agenda' }).closest('.agenda-controls');
  expect(pinned).toHaveClass('pinned');
  expect(pinned).toContainElement(screen.getByRole('group', { name: 'Ciudad' }));
  const other = await screen.findByRole('button', { name: /Salidas \(2\).*1\/2/ });
  expect(other).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Salidas', { selector: '.agenda-totals div' })).toHaveTextContent('1Salidas');
  expect(screen.getByText('Entradas', { selector: '.agenda-totals div' })).toHaveTextContent('2Entradas');
  expect(screen.getByRole('button', { name: /Cambios \(1\).*1\/1/ })).toBeVisible();
  const cambios = within(screen.getByRole('region', { name: 'Cambios' }));
  expect(cambios.getByText(/New guest · 2 pax/)).toBeVisible();
  expect(cambios.getByRole('img', { name: 'Airbnb' })).toBeVisible();
  expect(cambios.getByRole('img', { name: 'HausIn' })).toBeVisible();
  expect(cambios.getByText('Checklist complete')).toBeVisible();
  expect(cambios.queryByText(/Assigned cleaner/)).toBeNull();
  expect(cambios.getByRole('button', { name: 'Ver acceso de Turnover' })).toBeVisible();
  const entries = screen.getByRole('region', { name: 'Entradas' });
  expect(within(entries).getByText('Arrival only')).toBeVisible();
  expect(within(entries).queryByText('Turnover')).toBeNull();
  expect(screen.getAllByRole('region').map(region => region.getAttribute('aria-label'))).toEqual(['Cambios', 'Salidas', 'Entradas', 'Servicios']);
  fireEvent.click(screen.getByRole('button', { name: 'Tulum' }));
  expect(screen.getByRole('button', { name: /Salidas \(1\).*0\/1/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Pendiente' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).queryByLabelText('Notas Checkout')).toBeNull();
  fireEvent.change(within(dialog).getByLabelText('Notas Limpieza'), { target: { value: 'Synthetic note' } });
  fireEvent.click(within(dialog).getByText('Guardar'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/hk-cleanings/41', { notes: 'Synthetic note' }));
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole('button', { name: 'Tulum' })).toHaveAttribute('aria-pressed', 'true');
});

test('retains independent section state on navigation and refresh, and orders incomplete work first', async () => {
  api.get.mockClear();
  api.get.mockImplementation(async (url, { params }) => ({ data: url.includes('service-jobs') ? { jobs: [
    { id: 11, unitId: 2, unitName: 'A done', scheduledDate: params.start, city: 'Tulum', status: 'done' },
    { id: 12, unitId: 3, unitName: 'Z pending', scheduledDate: params.start, city: 'Tulum', status: 'pending' },
  ] } : rows }));
  render(<ThemeProvider theme={theme}><AdminWorkAgenda /></ThemeProvider>);
  expect(screen.getByRole('heading', { name: 'Agenda' })).toBeInTheDocument();
  const services = await screen.findByRole('button', { name: /Servicios \(2\).*1\/2/ });
  expect(within(screen.getByRole('region', { name: 'Servicios' })).getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual(['Z pending', 'A done']);
  fireEvent.click(services);
  const todayButton = screen.getByRole('button', { name: 'Volver a hoy' });
  expect(todayButton).toBeDisabled();
  const headerDate = screen.getByLabelText('Seleccionar fecha').closest('label').textContent;
  fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
  expect(screen.getByLabelText('Seleccionar fecha').closest('label')).toHaveTextContent(headerDate);
  await screen.findByRole('button', { name: /Cambios \(0\)/ });
  expect(screen.getByLabelText('Seleccionar fecha')).toHaveValue('2026-12-08');
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar agenda' }));
  await waitFor(() => expect(api.get.mock.calls.filter(call => call[1].params.start === '2026-12-08')).toHaveLength(4));
  expect(services).toHaveAttribute('aria-expanded', 'false');
  expect(todayButton).toBeEnabled();
  fireEvent.click(todayButton);
  expect(screen.getByLabelText('Seleccionar fecha')).toHaveValue('2026-12-07');
  expect(todayButton).toBeDisabled();
});

test('the key preserves access on scheduled work outside the active unit directory', async () => {
  const job = { id: 80, unitId: 5, unitName: 'Historical unit', city: 'Tulum', scheduledDate: date, status: 'pending' };
  api.get.mockImplementation(async url => ({ data: {
    '/api/bookings/check-activity': [],
    '/api/service-jobs/activity': { jobs: [job] },
    '/api/mobile/units-access': [],
    '/api/mobile/service-jobs': { jobs: [{ ...job, access: { accessCode: '00-test' } }] },
  }[url] }));
  render(<ThemeProvider theme={theme}><AdminWorkAgenda /></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver acceso de Historical unit' }));
  expect(await within(screen.getByRole('dialog')).findByText('00-test')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  expect(await screen.findByRole('button', { name: 'Ver acceso de Historical unit' })).toBeVisible();
});

test.each([false, true])('hides cancelled independent and turnover cleaning work (cleaner=%s)', async cleaner => {
  const bookings = async () => rows.map(row => row.hk_cleaning_id ? { ...row, hk_status: 'cancelled' } : row);
  render(<ThemeProvider theme={theme}><WorkAgenda loadBookings={bookings} loadJobs={async () => []}
    CleanerDialogs={cleaner ? () => null : undefined} /></ThemeProvider>);
  await screen.findByRole('button', { name: cleaner ? /Otras salidas \(0\)/ : /Salidas \(0\)/ });
  expect(screen.queryByText('Additional')).toBeNull();
  expect(screen.queryByText('Cancelada')).toBeNull();
  expect(screen.queryByText('Checklist complete')).toBeNull();
  if (cleaner) expect(screen.getByRole('button', { name: /Cambios \(0\)/ })).toBeVisible();
  else expect(screen.getByText(/New guest · 2 pax/)).toBeVisible();
});
