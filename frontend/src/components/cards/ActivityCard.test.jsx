/* eslint-disable testing-library/no-node-access -- jsdom requires direct access to open the native disclosure. */
import React from 'react';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import api from '../../api';
import ActivityCard from './ActivityCard';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';

const render = (element) => rtlRender(<ThemeProvider theme={theme}>{element}</ThemeProvider>);
beforeEach(() => jest.clearAllMocks());

jest.mock('../../api', () => ({ get: jest.fn(), put: jest.fn() }));

jest.mock('../forms/BookingEditFormRHF', () => ({ formId, initialValues, onSubmit }) => (
  <form id={formId} onSubmit={(event) => {
    event.preventDefault();
    onSubmit(initialValues);
  }}>
    <p>{initialValues.checkInNotes}</p>
  </form>
));

test('counts scheduled jobs and extra cleanings together for the selected city and day', async () => {
  api.get.mockImplementation(async (url, { params }) => {
    const day = new Date(params.start + 'T12:00:00Z');
    day.setUTCDate(day.getUTCDate() + 1);
    const scheduledDate = day.toISOString().slice(0, 10);

    if (url === '/api/bookings/check-activity') {
      return { data: [{
        city: 'Tulum', unit_name: 'Cleaning unit', service_date: scheduledDate,
        event_cleaning_only: true, hk_cleaning_id: 1,
      }] };
    }
    expect(url).toBe('/api/service-jobs/activity');
    return { data: { jobs: [
      {
        id: 1, city: 'Tulum', scheduledDate, unitName: 'Job unit', status: 'done',
        categoryId: 23, categoryName: 'Shuttle', description: 'Airport pickup', notes: 'Use the side entrance', providerName: 'Shuttle Services',
      },
      { id: 3, city: 'Tulum', scheduledDate, unitName: 'Unassigned unit', categoryName: 'Blancos_extra', providerName: null },
      { id: 2, city: 'Tulum', scheduledDate: params.end, description: 'Later job' },
    ] } };
  });

  render(<ActivityCard showServiceJobs />);
  const tulum = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  const section = within(tulum).getByText('Servicios').closest('details');
  expect(section).not.toHaveAttribute('open');
  expect(within(section).getByText('(3)')).toBeInTheDocument();
  section.open = true;
  expect(within(section).getByTestId('AirportShuttleIcon')).toBeVisible();
  expect(within(section).getByRole('link', { name: /Done.*Job unit/ })).toHaveAttribute('href', '/service-jobs?job=1');
  for (const text of ['Cleaning unit', 'Job unit', 'Done', 'Shuttle · Shuttle Services', 'Blancos Extra', 'Airport pickup', /Use the side entrance/]) {
    expect(within(section).getByText(text)).toBeVisible();
  }
  expect(screen.queryByText('Later job')).not.toBeInTheDocument();
});

test('opens and saves the selected check-in on the dashboard', async () => {
  const booking = { id: 42, unitId: 7, checkInNotes: 'Use the front desk', isPaid: true };
  api.put.mockResolvedValue({});
  api.get.mockImplementation(async (url, options) => {
    if (url === '/api/bookings/42') return { data: booking };
    if (url === '/api/units/options') return { data: [{ id: 7, unit_name: 'Test unit' }] };
    const { params } = options;
    expect(url).toBe('/api/bookings/check-activity');
    const day = new Date(params.start + 'T12:00:00Z');
    day.setUTCDate(day.getUTCDate() + 1);
    const date = day.toISOString().slice(0, 10);
    return { data: [{
      id: 42, city: 'Tulum', unit_name: 'Test unit', guest: 'Test Guest',
      check_in: date, check_out: date, event_check_in: true, event_check_out: true,
    }] };
  });

  render(<ActivityCard />);
  const tulum = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  const checkIn = within(tulum).getByText('CheckIn').closest('details');
  const checkOut = within(tulum).getByText('CheckOut').closest('details');
  checkIn.open = true;
  checkOut.open = true;
  expect(within(checkOut).getByText('Test unit')).toBeVisible();
  fireEvent.click(within(checkIn).getByRole('button', { name: 'Editar reserva de Test unit, Test Guest' }));

  const dialog = await screen.findByRole('dialog', { name: 'Editar reserva · Test unit' });
  expect(await within(dialog).findByText('Use the front desk')).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/bookings/42', booking, expect.any(Object)));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(await screen.findByRole('heading', { name: /Actividad hoy/ })).toBeVisible();
});

test('edits checkout and cleaning instructions together and retries only the failed update', async () => {
  api.get.mockImplementation(async (url, { params }) => {
    expect(url).toBe('/api/bookings/check-activity');
    const day = new Date(params.start + 'T12:00:00Z');
    day.setUTCDate(day.getUTCDate() + 1);
    return { data: [{
      id: 42, city: 'Tulum', unit_name: 'Test unit', guest: 'Test Guest',
      check_out: day.toISOString().slice(0, 10), event_check_out: true,
      hk_cleaning_id: 73, check_out_notes: 'Leave keys', cleaning_notes: 'Check towels', cleaner_notes: 'Housekeeper report',
    }] };
  });
  api.put.mockClear()
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce({ response: { data: { error: 'Cleaning update failed' } } })
    .mockResolvedValueOnce({});

  render(<ActivityCard />);
  const tulum = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  const checkout = within(tulum).getByText('CheckOut').closest('details');
  checkout.open = true;
  fireEvent.click(within(checkout).getByRole('button', { name: /Actualizar limpieza/ }));

  const dialog = await screen.findByRole('dialog', { name: /Actualizar limpieza/ });
  expect(within(dialog).getByText('Test unit')).toBeVisible();
  expect(within(dialog).getByText('Test Guest')).toBeVisible();
  const checkoutNotes = within(dialog).getByRole('textbox', { name: 'Notas Checkout' });
  const cleaningNotes = within(dialog).getByRole('textbox', { name: 'Notas Limpieza' });
  expect(checkoutNotes).toHaveValue('Leave keys');
  expect(cleaningNotes).toHaveValue('Check towels');
  expect(within(dialog).getByText('Housekeeper report')).toBeVisible();
  expect(within(dialog).getAllByRole('textbox')).toHaveLength(2);
  fireEvent.change(checkoutNotes, { target: { value: 'Return keys' } });
  fireEvent.change(cleaningNotes, { target: { value: 'Replace towels' } });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Cleaning update failed');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.put.mock.calls).toEqual([
    ['/api/bookings/42', { checkOutNotes: 'Return keys' }],
    ['/api/hk-cleanings/73', { notes: 'Replace towels' }],
    ['/api/hk-cleanings/73', { notes: 'Replace towels' }],
  ]);
});

test('owner stay cleaning is normal checkout activity rather than an extra service', async () => {
  api.get.mockImplementation(async (url, { params }) => {
    if (url === '/api/service-jobs/activity') return { data: { jobs: [] } };
    const day = new Date(params.start + 'T12:00:00Z');
    day.setUTCDate(day.getUTCDate() + 1);
    return { data: [{
      id: 42, city: 'Tulum', unit_name: 'Owner checkout unit', guest: 'Client stay',
      guest_type: 'owner', check_out: day.toISOString().slice(0, 10), event_check_out: true,
      hk_cleaning_id: 73, hk_cleaning_type: 'owner',
    }] };
  });
  render(<ActivityCard showServiceJobs />);
  const city = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  const checkout = within(city).getByText('CheckOut').closest('details');
  expect(within(checkout).getByText('Owner checkout unit')).toBeInTheDocument();
  const services = within(city).getByText('Servicios').closest('details');
  expect(within(services).queryByText('Owner checkout unit')).toBeNull();
});


function mockCheckout(status = 'pending', cleaningId = 73, completion = {}) {
  api.get.mockImplementation(async (url, { params }) => {
    const day = new Date(params.start + 'T12:00:00Z');
    day.setUTCDate(day.getUTCDate() + 1);
    return { data: [{
      id: 42, city: 'Tulum', unit_name: 'Test unit', guest: 'Test Guest',
      check_out: day.toISOString().slice(0, 10), event_check_out: true,
      hk_cleaning_id: cleaningId, hk_status: status, ...completion,
      cleaning_notes: 'Instructions', cleaner_notes: 'Worker report',
    }] };
  });
}

async function openCheckout() {
  const city = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  const section = within(city).getByText('CheckOut').closest('details');
  section.open = true;
  fireEvent.click(within(section).getByRole('button', { name: /Actualizar limpieza/ }));
  return screen.findByRole('dialog', { name: 'Actualizar limpieza' });
}

async function selectStatus(dialog, label) {
  fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Estado de limpieza' }));
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

test.each([
  ['pending', 'Pendiente', 'Completada', 'done'],
  ['done', 'Completada', 'Pendiente', 'pending'],
])('shows %s and saves an explicit status change', async (initial, badge, next, status) => {
  mockCheckout(initial);
  api.put.mockResolvedValue({ data: { ok: true } });
  render(<ActivityCard />);
  const dialog = await openCheckout();
  expect(within(dialog).getByRole('combobox')).toHaveTextContent(badge);
  expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await selectStatus(dialog, next);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.put.mock.calls).toEqual([['/api/hk-cleanings/73', { status }]]);
  expect(api.get.mock.calls.filter(([url]) => url === '/api/bookings/check-activity')).toHaveLength(2);
});

test('a cancelled cleaning is hidden while the booking checkout stays visible', async () => {
  mockCheckout('cancelled');
  render(<ActivityCard />);
  const city = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  within(city).getByText('CheckOut').closest('details').open = true;
  expect(within(city).getByText('Test unit')).toBeVisible();
  expect(within(city).queryByRole('button', { name: /Actualizar limpieza/ })).toBeNull();
  expect(within(city).queryByText('Notas Limpieza:')).toBeNull();
});

test('checkout card body no longer opens the editor and missing cleanings have no editable status', async () => {
  mockCheckout('pending', null);
  render(<ActivityCard />);
  const city = (await screen.findByRole('heading', { name: 'Tulum' })).parentElement;
  within(city).getByText('CheckOut').closest('details').open = true;
  fireEvent.click(within(city).getByText('Test unit'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(within(city).getByRole('button', { name: /Actualizar limpieza/ })).toBeDisabled();
  expect(within(city).getByText('Sin limpieza')).toBeVisible();
});

test('cancellation requires confirmation and Cancel discards unsaved notes and status', async () => {
  mockCheckout();
  api.put.mockResolvedValue({ data: { ok: true } });
  render(<ActivityCard />);
  const dialog = await openCheckout();
  await selectStatus(dialog, 'Cancelada');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  const confirm = await screen.findByRole('dialog', { name: /¿Cancelar limpieza/ });
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole('button', { name: 'Volver' }));
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.put).not.toHaveBeenCalled();
  const reopened = await openCheckout();
  await selectStatus(reopened, 'Cancelada');
  fireEvent.click(within(reopened).getByRole('button', { name: 'Guardar' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: /¿Cancelar limpieza/ })).getByRole('button', { name: 'Confirmar' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/hk-cleanings/73', { status: 'cancelled' }));
});

test('retains failed status edits for retry and never writes housekeeper notes', async () => {
  mockCheckout();
  api.put.mockRejectedValueOnce({ response: { data: { error: 'Not allowed' } } }).mockResolvedValueOnce({ data: { ok: true } });
  render(<ActivityCard />);
  const dialog = await openCheckout();
  await selectStatus(dialog, 'Completada');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Notas Limpieza' }), { target: { value: 'New instructions' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Not allowed');
  expect(within(dialog).getByRole('combobox')).toHaveTextContent('Completada');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.put.mock.calls).toEqual([
    ['/api/hk-cleanings/73', { notes: 'New instructions', status: 'done' }],
    ['/api/hk-cleanings/73', { notes: 'New instructions', status: 'done' }],
  ]);
});


test('shows completion side-effect warnings without repeating the saved status', async () => {
  mockCheckout();
  api.put.mockResolvedValue({ data: { ok: true, warning: 'Status set to done, but transaction could not be created' } });
  render(<ActivityCard />);
  const dialog = await openCheckout();
  await selectStatus(dialog, 'Completada');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('transaction could not be created');
  expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(api.get.mock.calls.filter(([url]) => url === '/api/bookings/check-activity')).toHaveLength(2);
});


test.each([
  [{ hk_done_at: '2026-12-03T19:20:00Z', hk_done_by: { name: 'Jovita', isAdmin: false } }, '03-12-2026, 14:20 (Jovita)'],
  [{ hk_done_at: '2026-12-03T20:30:00Z', hk_done_by: { name: 'Private admin name', isAdmin: true } }, '03-12-2026, 15:30 (Admin)'],
  [{}, '-'],
])('shows recorded completion with the Service Jobs presentation rules', async (completion, expected) => {
  mockCheckout('done', 73, completion);
  render(<ActivityCard />);
  const dialog = await openCheckout();
  expect(within(dialog).getByRole('group', { name: 'Registro de finalización' })).toHaveTextContent(expected);
  expect(within(dialog).queryByText(/Private admin name/)).not.toBeInTheDocument();
});


test('shows the assumed cleaner separately from the user who recorded completion', async () => {
  mockCheckout('done', 73, {
    hk_performed_by: { id: 8, name: 'Rosario' },
    hk_done_at: '2026-12-03T19:20:00Z', hk_done_by: { name: 'Test admin', isAdmin: true },
  });
  render(<ActivityCard />);
  const dialog = await openCheckout();
  expect(within(dialog).getByText('Limpieza realizada por:')).toBeVisible();
  expect(within(dialog).getByText(/Rosario/)).toBeVisible();
  expect(within(dialog).getByText('03-12-2026, 14:20 (Admin)')).toBeVisible();
});

test('returns Agenda to today from another selected day', async () => {
  api.get.mockResolvedValue({ data: [] });
  render(<ActivityCard homepage />);
  const next = screen.getByRole('button', { name: 'Día siguiente' });
  await waitFor(() => expect(next).toBeEnabled());
  const today = screen.getByRole('button', { pressed: true }).textContent;
  fireEvent.click(next);
  const returnToToday = screen.getByRole('button', { name: 'Ir a hoy' });
  await waitFor(() => expect(returnToToday).toBeEnabled());
  fireEvent.click(returnToToday);
  expect(screen.getByRole('button', { pressed: true })).toHaveTextContent(today);
  await waitFor(() => expect(next).toBeEnabled());
  expect(returnToToday).toBeDisabled();
});

test('shows the vacancy badge beside the arrival unit only for seven or more days without a same-day checkout', async () => {
  api.get.mockImplementation(async (_, { params }) => {
    const date = new Date(params.start + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.toISOString().slice(0, 10);
    const arrivals = [7, 6, null, 10].map((gap, i) => ({
      id: i + 1, unit_id: i + 1, unit_name: 'Unit ' + i, city: 'Tulum',
      event_check_in: true, check_in: day, days_since_last_checkout: gap,
    }));
    return { data: [...arrivals, { id: 5, unit_id: 4, unit_name: 'Unit 3', city: 'Tulum', event_check_out: true, check_out: day }] };
  });
  render(<ActivityCard />);
  const badge = await screen.findByText('7 días');
  expect(badge.parentElement).toHaveTextContent('Unit 0');
  expect(screen.queryByText('6 días')).toBeNull();
  expect(screen.queryByText('10 días')).toBeNull();
});

test('My Day collapses empty sections independently in both cities', async () => {
  api.get.mockResolvedValue({ data: [] });
  render(<ActivityCard homepage startDate="2026-12-17" selectedDate="2026-12-18" />);
  for (const name of ['Playa del Carmen', 'Tulum']) {
    const city = within((await screen.findByText(name)).parentElement);
    for (const title of ['Cambios', 'CheckIn', 'CheckOut', 'Servicios']) {
      expect(city.getByText(title).closest('details')).not.toHaveAttribute('open');
    }
  }
});

test('My Day reuses the five-day Agenda window until its bounds change', async () => {
  api.get.mockImplementation(async url => ({ data: url.includes('service-jobs') ? { jobs: [] } : [] }));
  const agenda = (startDate, selectedDate) => <ThemeProvider theme={theme}>
    <ActivityCard homepage showServiceJobs startDate={startDate} selectedDate={selectedDate} />
  </ThemeProvider>;
  const { rerender } = rtlRender(agenda('2026-12-30', '2026-12-31'));
  const header = await screen.findByRole('heading', { name: /Agenda.*Cambios/ });
  for (const label of ['Cambios', 'Entradas', 'Salidas', 'Servicios']) {
    expect(within(header).getByText(label)).toBeVisible();
  }
  expect(api.get).toHaveBeenCalledWith('/api/bookings/check-activity', { params: { start: '2026-12-30', end: '2027-01-03' } });
  rerender(agenda('2026-12-30', '2027-01-03'));
  expect(api.get).toHaveBeenCalledTimes(2);
  rerender(agenda('2027-01-03', '2027-01-04'));
  await screen.findByRole('heading', { name: /Agenda.*Cambios/ });
  expect(api.get).toHaveBeenCalledTimes(4);
});

test('My Day uses a compact cleaning control and identifies both checkout notes', async () => {
  api.get.mockResolvedValue({ data: [{ id: 1, city: 'Tulum', unit_name: 'Test_101',
    event_check_out: true, check_out: '2026-12-18', hk_cleaning_id: 2, hk_status: 'pending',
    check_out_notes: 'Return key', cleaning_notes: 'Laundry' }] });
  render(<ActivityCard homepage startDate="2026-12-17" selectedDate="2026-12-18" />);
  const city = (await screen.findByText('Tulum')).parentElement;
  const checkout = within(city).getByText('CheckOut').closest('details');
  expect(checkout).toHaveAttribute('open');
  const status = within(checkout).getByRole('button', { name: /Actualizar limpieza.*Pendiente/ });
  expect(status).toHaveAttribute('title', 'Pendiente');
  expect(status).not.toHaveTextContent('Pendiente');
  expect(within(checkout).getByText('CheckOut:')).toBeVisible();
  expect(within(checkout).getByText('Limpieza:')).toBeVisible();
  fireEvent.click(status);
  expect(await screen.findByRole('dialog', { name: 'Actualizar limpieza' })).toBeVisible();
});

test('My Day check-in pairs first and last name with compact checkout details', async () => {
  api.get.mockResolvedValue({ data: [{ id: 1, city: 'Tulum', unit_name: 'Test_101',
    event_check_in: true, check_in: '2026-12-17', check_out: '2026-12-20', guest: 'Rita Maria Reyes' }] });
  render(<ActivityCard homepage startDate="2026-12-17" selectedDate="2026-12-17" />);
  const city = (await screen.findByText('Tulum')).parentElement;
  const arrivals = within(city).getByText('CheckIn').closest('details');
  expect(arrivals).toHaveAttribute('open');
  const card = within(arrivals).getByRole('button', { name: /Rita Reyes/ });
  expect(card).toHaveTextContent('Rita Reyes · 20/Dec (3n)');
  expect(within(card).getByTitle('Check-out')).toBeVisible();
});

test('My Day service status icons link to their jobs and retain accessible labels', async () => {
  api.get.mockImplementation(async url => ({ data: url.includes('service-jobs') ? {
    jobs: ['pending', 'done'].map((status, id) => ({
      id: id + 1, city: 'Tulum', scheduledDate: '2026-12-18', unitName: 'Test_101', status,
      categoryName: 'Blancos_extra', providerName: 'Provider', description: 'Extra linen', notes: 'Bring towels',
    })),
  } : [] }));
  render(<ActivityCard homepage showServiceJobs startDate="2026-12-17" selectedDate="2026-12-18" />);
  const city = (await screen.findByText('Tulum')).parentElement;
  const services = within(city).getByText('Servicios').closest('details');
  services.open = true;
  expect(within(services).getAllByLabelText('Notas')).toHaveLength(2);
  expect(within(services).queryByText('Notas:')).toBeNull();
  expect(within(services).getAllByText('Bring towels')).toHaveLength(2);
  ['Pending', 'Done'].forEach((label, index) => {
    const link = within(services).getByRole('link', { name: label + ' — ver servicio de Test_101' });
    expect(link).toHaveAttribute('href', '/service-jobs?job=' + (index + 1));
    expect(link).toHaveAttribute('title', label);
    expect(link).not.toHaveTextContent(label);
  });
});


test('My Day groups same-unit turnovers once per city and retains both actions', async () => {
  const day = '2026-12-18';
  const arrival = { city: 'Tulum', event_check_in: true, check_in: day, check_out: '2026-12-22',
    guest: 'New Middle Guest', check_in_notes: 'Arrival note', unit_id: 7, unit_name: 'Villa', days_since_last_checkout: 12 };
  const departure = { city: 'Tulum', event_check_out: true, check_out: day, guest: 'Old Middle Guest', check_out_notes: 'Departure note',
    unit_id: 7, unit_name: 'Villa', hk_cleaning_id: 12, hk_status: 'pending' };
  api.get.mockResolvedValue({ data: [
    { ...arrival, id: 1 }, { ...departure, id: 2 },
    { ...arrival, id: 3, unit_id: 8, unit_name: 'Solo arrival' },
    { ...departure, id: 4, unit_id: 9, unit_name: 'Solo departure' },
    { ...arrival, id: 5, city: 'Playa del Carmen' },
  ] });
  render(<ActivityCard homepage startDate="2026-12-17" selectedDate={day} />);
  const city = within((await screen.findByText('Tulum')).parentElement);
  const changes = city.getByText('Cambios').closest('details');
  expect(changes).toHaveAttribute('open');
  expect(within(changes).getByText('Villa')).toBeVisible();
  expect(within(changes).getByText('Salida').parentElement).toHaveTextContent('Salida Old Guest');
  expect(within(changes).getByText('Entrada').parentElement).toHaveTextContent('Entrada New Guest · 22/Dec (4n)');
  expect(changes).toHaveTextContent(/Old Guest.*Departure note.*New Guest.*Arrival note/);
  expect(within(changes).getAllByLabelText('Notas')).toHaveLength(2);
  expect(within(changes).getByRole('button', { name: /Actualizar limpieza de Villa/ })).toBeVisible();
  expect(within(changes).getByRole('button', { name: /Editar reserva de Villa/ })).toBeVisible();
  expect(city.getAllByText('Villa')).toHaveLength(1);
  expect(city.getByText('Solo arrival')).toBeVisible();
  expect(city.getByText('Solo departure')).toBeVisible();
  expect(within((await screen.findByText('Playa del Carmen')).parentElement).getByText('Villa')).toBeVisible();
});

test('Agenda resets section defaults on date change after manual expansion', async () => {
  api.get.mockResolvedValue({ data: [{ id: 7, city: 'Tulum', unit_name: 'Villa',
    event_check_in: true, check_in: '2026-12-19', check_out: '2026-12-21' }] });
  const agenda = day => <ThemeProvider theme={theme}>
    <ActivityCard homepage startDate="2026-12-17" selectedDate={day} />
  </ThemeProvider>;
  const { rerender } = rtlRender(agenda('2026-12-17'));
  const section = title => within(screen.getByText('Tulum').parentElement).getByText(title).closest('details');
  await screen.findByText('Tulum');
  section('CheckOut').open = true;
  rerender(agenda('2026-12-19'));
  expect(section('CheckOut')).not.toHaveAttribute('open');
  expect(section('CheckIn')).toHaveAttribute('open');
  rerender(agenda('2026-12-18'));
  expect(section('CheckIn')).not.toHaveAttribute('open');
});

test('Agenda omits missing and whitespace-only notes from bookings and service jobs', async () => {
  const day = '2026-12-18';
  api.get.mockImplementation(async url => ({ data: url.includes('service-jobs') ? {
    jobs: [{ id: 1, city: 'Tulum', scheduledDate: day, unitName: 'Service', status: 'pending', notes: '  ' }],
  } : [
    { id: 1, city: 'Tulum', unit_name: 'Arrival', event_check_in: true, check_in: day, notes: '  ' },
    { id: 2, city: 'Tulum', unit_name: 'Departure', event_check_out: true, check_out: day, cleaning_notes: '  ' },
  ] }));
  render(<ActivityCard homepage showServiceJobs startDate="2026-12-17" selectedDate={day} />);
  const city = within((await screen.findByText('Tulum')).parentElement);
  expect(city.getByText('Arrival')).toBeVisible();
  expect(city.getByText('Departure')).toBeVisible();
  expect(city.queryByLabelText('Notas')).toBeNull();
});

test('Agenda shows the shuttle unit route, guest phone, relevant time and internal status', async () => {
  const base = { categoryId: 23, categoryName: 'Shuttle', scheduledDate: '2027-01-12', status: 'pending', unitName: 'Unit A' };
  const details = '👤 Carla (1 pax) ; 📱 555 ; ✈️ UX63 ; 🕐 15:39';
  api.get.mockImplementation(async url => ({ data: url === '/api/service-jobs/activity' ? { jobs: [
    { ...base, id: 1, city: 'Playa del Carmen', googleMaps: 'https://example.org/map', notes: details + '\nStatus: Testing\n💰: 1400\n🔄 Llegada' },
    { ...base, id: 2, city: 'Tulum', notes: details.replace('555', '+52 555') + '\n⏰ Recogida: 10:30\n💰: 1400\n🔄 Salida\nStatus: Confirmado' },
  ] } : [] }));
  render(<ActivityCard homepage showServiceJobs selectedDate="2027-01-12" startDate="2027-01-11" />);
  const arrival = await screen.findByText('Airport - Unit A');
  const departure = screen.getByText('Unit A - Airport');
  arrival.closest('details').open = true;
  departure.closest('details').open = true;
  for (const text of ['Carla (1 pax) · 555', 'Carla (1 pax) · +52 555', '15:39 · Status: Testing', '10:30 · Status: Confirmado']) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(screen.queryByText(/👤|📱|🕐|⏰|1400/)).not.toBeInTheDocument();
  expect(screen.getAllByTestId('AirportShuttleIcon')).toHaveLength(2);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    const copy = heading => fireEvent.click(within(heading.closest('details')).getByRole('button', { name: 'Copy WhatsApp message' }));
    copy(arrival);
    expect(writeText).toHaveBeenNthCalledWith(1, [
      '🚐 *Aeropuerto -> Playa*', '📅 12-01-2027', '✈️ UX63', '🕐 15:39',
      '👤 Carla (1 pax)', '📱 555', '🚪 Unit A', '📍 https://example.org/map',
    ].join('\n'));
    expect(await screen.findByText('WhatsApp message copied.')).toBeVisible();
    copy(departure);
    expect(writeText).toHaveBeenNthCalledWith(2, [
      '🚐 *Tulum -> Aeropuerto*', '📅 12-01-2027', '⏰ Recogida: 10:30',
      '👤 Carla (1 pax)', '📱 +52 555', '🚪 Unit A', '✈️ UX63 ; 🕐 15:39',
    ].join('\n'));
    expect(await screen.findByText(/Copied without a map link/)).toBeVisible();
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete navigator.clipboard;
  }
});
