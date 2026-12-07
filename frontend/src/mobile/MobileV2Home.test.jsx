import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import { AgendaEntry } from './AgendaEntries';
import MobileV2Home from './MobileV2Home';
import api from '../api';

jest.mock('../pages/ServiceJobs', () => () => null);
jest.mock('../components/cards/DashboardQuickActions', () => () => null);
jest.mock('../api', () => ({ get: jest.fn(), put: jest.fn() }));
jest.mock('./calendarModel', () => ({ getTodayYmd: () => '2026-12-06' }));
const date = '2026-12-06';
const unit = { unit_id: 1, unit_name: 'Test unit', city: 'Tulum' };
const rows = [
  { ...unit, id: 7, guest: 'Departing', event_check_out: true, check_out: date, hk_cleaning_id: 23, hk_status: 'pending', cleaner_notes: 'Worker report' },
  { ...unit, id: 8, guest: 'Arriving', event_check_in: true, check_in: date, guests: 2, notes: 'General only' },
  { ...unit, unit_id: 2, city: 'Playa del Carmen', id: 9, event_check_in: true, check_in: date },
];
test('groups turnovers, edits the matching records and preserves the view on refresh', async () => {
  const data = { '/api/bookings/check-activity': rows, '/api/service-jobs/activity': { jobs: [{ id: 33, status: 'done', ...unit, unitName: unit.unit_name, scheduledDate: date }] },
    '/api/dashboard/alerts': { serviceAlerts: [] }, '/api/notifications': { unread_count: 4 }, '/api/alert-states': { states: {} } };
  api.get.mockImplementation(url => Promise.resolve({ data: data[url] }));
  api.put.mockResolvedValue({ data: {} });
  render(<ThemeProvider theme={theme}><MobileV2Home /></ThemeProvider>);
  const turnover = await screen.findByRole('button', { name: 'Cambios (1) 0/1' });
  expect(screen.getByRole('button', { name: 'Solo salidas (0) 0/0' })).toBeVisible();
  expect(turnover).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: 'Solo entradas (1)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Servicios (1) 1/1' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tulum' }));
  expect(screen.getByRole('button', { name: 'Solo entradas (0)' })).toBeInTheDocument();
  fireEvent.click(turnover);
  expect(screen.queryByText('General only')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Editar entrada de Arriving' }));
  fireEvent.change(screen.getByLabelText('Notas CheckIn'), { target: { value: 'Arrival note' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Guardar'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/bookings/8', { checkInNotes: 'Arrival note' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Pendiente' }));
  expect(screen.getByText('Worker report')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Notas Checkout'), { target: { value: 'Checkout note' } });
  fireEvent.change(screen.getByLabelText('Notas Limpieza'), { target: { value: 'Cleaning note' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Guardar'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/hk-cleanings/23', { notes: 'Cleaning note' }));
  expect(api.put).toHaveBeenCalledWith('/api/bookings/7', { checkOutNotes: 'Checkout note' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar inicio' }));
  await waitFor(() => expect(turnover).toHaveAttribute('aria-expanded', 'true'));
  expect(screen.getByRole('button', { name: 'Tulum' })).toHaveAttribute('aria-pressed', 'true');
});

test('date changes retain the location and only reload the selected day', async () => {
  api.get.mockClear();
  api.get.mockImplementation(async url => ({ data: {
    '/api/bookings/check-activity': rows, '/api/service-jobs/activity': { jobs: [] },
    '/api/dashboard/alerts': { serviceAlerts: [] }, '/api/notifications': { unread_count: 2 }, '/api/alert-states': { states: {} },
  }[url] }));
  render(<ThemeProvider theme={theme}><MobileV2Home /></ThemeProvider>);
  await screen.findByRole('button', { name: 'Cambios (1) 0/1' });
  fireEvent.click(screen.getByRole('button', { name: 'Tulum' }));
  const todayButton = screen.getByRole('button', { name: 'Volver a hoy' });
  const header = screen.getByLabelText('Seleccionar fecha').closest('label');
  const todayLabel = header.textContent;
  expect(todayButton).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
  await screen.findByRole('button', { name: 'Cambios (0) 0/0' });
  expect(screen.getByLabelText('Seleccionar fecha')).toHaveValue('2026-12-07');
  expect(header).toHaveTextContent(todayLabel);
  expect(todayButton).toBeEnabled();
  fireEvent.click(todayButton);
  expect(todayButton).toBeDisabled();
  await screen.findByRole('button', { name: 'Cambios (1) 0/1' });
  expect(screen.getByRole('button', { name: 'Tulum' })).toHaveAttribute('aria-pressed', 'true');
  expect(api.get.mock.calls.filter(([url]) => url === '/api/notifications')).toHaveLength(1);
});

test.each([[6, false], [7, true], [12, true], [null, false]])('check-in vacancy badge for a %s-day gap', (days, visible) => {
  const row = { guest: 'Test', check_in: '2025-01-14', days_since_last_checkout: days };
  const item = { unitName: 'Test unit', row };
  const { rerender } = render(<AgendaEntry type="checkins" item={item} />);
  expect(Boolean(screen.queryByText(days + ' días'))).toBe(visible);
  rerender(<AgendaEntry type="turnovers" item={{ ...item, checkIns: [{ row, bookingId: 1 }], checkOuts: [{ row, bookingId: 2 }] }} />);
  expect(screen.queryByText(days + ' días')).toBeNull();
});

test('Inicio reservation cards show source, guest details and activity-specific notes', () => {
  const row = { source: 'Airbnb', guest: 'Synthetic guest', guests: 3, notes: 'General only', hk_status: 'pending' };
  const item = { unitName: 'Test unit', row };
  const { rerender } = render(<AgendaEntry type="checkins" item={item} />);
  expect(screen.getByRole('img', { name: 'Airbnb' })).toBeVisible();
  expect(screen.getByText(/Synthetic guest · 3 pax/)).toBeVisible();
  expect(screen.getByText('Notas CheckIn:')).toBeVisible();
  expect(screen.queryByText('General only')).toBeNull();
  rerender(<AgendaEntry type="checkouts" item={item} />);
  expect(screen.getByText('Notas CheckOut:')).toBeVisible();
  expect(screen.getByText('Notas Limpieza:')).toBeVisible();
  expect(screen.queryByText('Sin asignar')).toBeNull();
  expect(screen.queryByText('Notas HK:')).toBeNull();
  rerender(<AgendaEntry type="checkouts" item={{ ...item, row: { ...row, source: 'Private', hk_status: 'done', cleaner_notes: 'Finished' } }} />);
  expect(screen.getByRole('img', { name: 'HausIn' })).toBeVisible();
  expect(screen.getByText('Notas HK:')).toBeVisible();
  expect(screen.getByText('Finished')).toBeVisible();
});

test('Inicio shows service instructions without a label and labels provider notes as Notas', () => {
  render(<AgendaEntry type="services" item={{ unitName: 'Test unit', notes: 'Deliver before noon', workerNotes: 'Left at reception' }} />);
  expect(screen.getByText('Deliver before noon')).toHaveTextContent(/^Deliver before noon$/);
  expect(screen.getByText('Notas').parentElement).toHaveTextContent('Notas Left at reception');
  expect(screen.queryByText('Notas del proveedor')).toBeNull();
});

test('Inicio shows the recorded completion hour in Cancún only for completed service jobs', () => {
  const job = { unitName: 'Test unit', status: 'done', doneAt: '2026-12-08T01:30:00Z' };
  const { rerender } = render(<AgendaEntry type="services" item={job} />);
  expect(screen.getByText(/Completada/)).toHaveTextContent(/Completada · 20:30$/);
  rerender(<AgendaEntry type="services" item={{ ...job, status: 'pending' }} />);
  expect(screen.queryByText(/20:30/)).toBeNull();
  rerender(<AgendaEntry type="services" item={{ ...job, doneAt: null }} />);
  expect(screen.getByText(/Completada/)).toHaveTextContent(/Completada$/);
});
