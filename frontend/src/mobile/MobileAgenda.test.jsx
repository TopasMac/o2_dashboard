import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MobileV2Cleanings from './MobileV2Cleanings';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
jest.mock('../pages/ServiceJobs', () => () => { throw new Error('Cleaner opened admin service editor'); });
jest.mock('../api', () => ({ get: jest.fn(), patch: jest.fn() }));
jest.mock('./calendarModel', () => ({ getTodayYmd: () => '2026-12-04' }));
jest.mock('../components/common/mobile/MobileFormDrawer', () => ({ open, children, title }) => open ? <div>{title}{children}</div> : null);
const access = { isCleaner: true, normCity: 'Tulum', permissions: ['mobile.cleanings.view'] };
const job = { id: 12, unitId: 4, scheduledDate: '2026-12-04', unitName: 'Job unit', city: 'Playa del Carmen', categoryName: 'Mantenimiento', description: 'Deliver towels', instructions: 'Leave them on the shelf.', status: 'pending', access: { accessCode: 'synthetic-code' } };
beforeEach(() => jest.clearAllMocks());
test.each(['Playa del Carmen', 'Tulum'])('uses the %s cleaning scope and separately loads personal assignments', async city => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/mobile/service-jobs' ? { jobs: [job] } : [{ unit_id: 1, unit_name: 'Cleaning unit', city, hk_cleaning_id: 3, event_check_out: true, check_out: '2026-12-04', guest: 'Synthetic guest' }, { unit_id: 2, unit_name: 'Other city cleaning', city: city === 'Tulum' ? 'Playa del Carmen' : 'Tulum', hk_cleaning_id: 4, event_check_out: true, check_out: '2026-12-04' }] }));
  render(<ThemeProvider theme={theme}><MobileV2Cleanings access={{ ...access, normCity: city }} /></ThemeProvider>);
  expect(await screen.findByText('Deliver towels')).toBeInTheDocument();
  expect(screen.getByText('Job unit').closest('article')).toHaveTextContent(/Deliver towels.*Leave them on the shelf\..*Mantenimiento.*Pendiente/);
  expect(screen.getByRole('heading', { name: 'Mi agenda' })).toBeInTheDocument();
  expect(screen.getByText('Cleaning unit')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: /Playa del Carmen|Tulum/ })).toBeNull();
  expect(screen.queryByText('Other city cleaning')).toBeNull();
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('group', { name: 'Ciudad' })).toBeNull();
  expect(screen.getAllByText('0/1').length).toBeGreaterThan(0);
  expect(api.get).toHaveBeenCalledWith('/api/mobile/service-jobs', { signal: expect.anything(), params: { date: '2026-12-04' } });
  expect(api.get).toHaveBeenCalledWith('/api/bookings/check-activity', { signal: expect.anything(), params: { start: '2026-12-04', end: '2026-12-04', city } });
  fireEvent.click(screen.getByRole('button', { name: /Ver acceso de Job unit/ }));
  expect(await screen.findByText('synthetic-code')).toBeInTheDocument();
  const todayButton = screen.getByRole('button', { name: 'Volver a hoy' });
  expect(todayButton).toBeDisabled();
  const headerDate = screen.getByLabelText('Seleccionar fecha').closest('label').textContent;
  fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
  expect(screen.getByLabelText('Seleccionar fecha').closest('label')).toHaveTextContent(headerDate);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/mobile/service-jobs', { signal: expect.anything(), params: { date: '2026-12-05' } }));
  expect(todayButton).toBeEnabled();
  fireEvent.click(todayButton);
  expect(screen.getByLabelText('Seleccionar fecha')).toHaveValue('2026-12-04');
  expect(todayButton).toBeDisabled();
});

test('service loading failure leaves cleaning activity usable and offers refresh', async () => {
  api.get.mockImplementation((url) => url === '/api/mobile/service-jobs' ? Promise.reject(new Error('Unavailable')) : Promise.resolve({ data: [{ unit_id: 1, unit_name: 'Cleaning unit', city: 'Tulum', hk_cleaning_id: 3, event_check_out: true, check_out: '2026-12-04' }] }));
  render(<ThemeProvider theme={theme}><MobileV2Cleanings access={access} /></ThemeProvider>);
  expect(await screen.findByText(/No se pudieron actualizar los servicios/)).toBeInTheDocument();
  expect(screen.getByText('Cleaning unit')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar agenda' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(4));
});

test('shows the departure side of a turnover and omits arrivals and in-stay cleaning tasks', async () => {
  const date = '2026-12-04';
  const unit = { unit_id: 10, unit_name: 'Turnover unit', city: 'Tulum' };
  const rows = [
    { ...unit, id: 1, event_check_out: true, check_out: date, guest: 'Departing guest', hk_cleaning_id: 3, hk_status: 'done' },
    { ...unit, id: 2, event_check_in: true, check_in: date, guest: 'Incoming guest' },
    { ...unit, id: 5, unit_id: 13, unit_name: 'Standalone checkout', event_check_out: true, check_out: date, hk_cleaning_id: 5, hk_status: 'pending' },
    { ...unit, id: 3, unit_id: 11, unit_name: 'Arrival only', event_check_in: true, check_in: date },
    { ...unit, id: 4, unit_id: 12, unit_name: 'In-stay task', event_cleaning_only: true, service_date: date, hk_cleaning_id: 4, hk_cleaning_type: 'refresh' },
  ];
  api.get.mockImplementation(async url => ({ data: url === '/api/mobile/service-jobs' ? { jobs: [] } : rows }));
  render(<ThemeProvider theme={theme}><MobileV2Cleanings access={access} /></ThemeProvider>);
  expect(await screen.findByText(/Departing guest/)).toBeVisible();
  expect(screen.getByText('Limpiezas')).toHaveTextContent('1/2');
  expect(screen.getByRole('button', { name: /Otras salidas \(1\).*0\/1/ })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Ver acceso de Turnover unit' })).toBeVisible();
  expect(screen.queryByText('Incoming guest', { exact: false })).toBeNull();
  expect(screen.queryByText('Arrival only')).toBeNull();
  expect(screen.queryByText('In-stay task')).toBeNull();
});

test('keeps a standalone checkout visible with unit access until its cleaning is created', async () => {
  const departure = { id: 31, unit_id: 10, unit_name: 'Departure unit', city: 'Tulum',
    event_check_out: true, check_out: '2026-12-04', guest: 'Departing guest', access_code: 'fixture-key' };
  let rows = [departure];
  api.get.mockImplementation(async url => ({ data: url === '/api/mobile/service-jobs' ? { jobs: [] } : rows }));
  render(<ThemeProvider theme={theme}><MobileV2Cleanings access={access} /></ThemeProvider>);
  expect(await screen.findByText('Departing guest')).toBeVisible();
  expect(screen.getByText('Por crear')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Por crear' })).toBeNull();
  expect(screen.getByRole('button', { name: /Otras salidas \(1\).*0\/0/ })).toBeVisible();
  expect(screen.getByText('Limpiezas')).toHaveTextContent('0/0');
  fireEvent.click(screen.getByRole('button', { name: 'Ver acceso de Departure unit' }));
  expect(await screen.findByText('fixture-key')).toBeVisible();

  rows = [{ ...departure, hk_cleaning_id: 77, hk_status: 'pending' }];
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar agenda' }));
  expect(await screen.findByRole('button', { name: 'Pendiente' })).toBeEnabled();
  expect(screen.queryByText('Por crear')).toBeNull();
  expect(screen.getByRole('button', { name: /Otras salidas \(1\).*0\/1/ })).toBeVisible();
  expect(screen.getByText('Limpiezas')).toHaveTextContent('0/1');
});

test.each([
  ['done', 'Towels delivered.', true],
  ['done', '   ', false],
  ['pending', 'Draft note', false],
])('shows only completed, nonblank worker notes (%s, %j)', async (status, workerNotes, showNotes) => {
  api.get.mockImplementation(async url => ({ data: url === '/api/mobile/service-jobs'
    ? { jobs: [{ ...job, status, workerNotes }] } : [] }));
  render(<ThemeProvider theme={theme}><MobileV2Cleanings access={access} /></ThemeProvider>);
  const card = (await screen.findByText(job.unitName)).closest('article');
  expect(screen.getByText(job.instructions)).toHaveTextContent(/^Leave them on the shelf\.$/);
  if (showNotes) {
    expect(card).toHaveTextContent(/Leave them on the shelf\..*Notas.*Towels delivered\..*Mantenimiento.*Completado/);
  } else {
    expect(card).not.toHaveTextContent(/Notas|Draft note/);
  }
});
