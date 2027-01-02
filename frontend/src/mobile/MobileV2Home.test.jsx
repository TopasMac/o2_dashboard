import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import { AgendaEntry } from './AgendaEntries';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MobileV2Notifications from './MobileV2Notifications';
import MobileV2Payments from './MobileV2Payments';
import HomeTasks, { MobileTasksPage } from './HomeTasks';
import MobileV2Home from './MobileV2Home';
import api from '../api';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../pages/ServiceJobs', () => () => null);
jest.mock('../components/cards/DashboardQuickActions', () => () => null);
jest.mock('../api', () => ({ get: jest.fn(), put: jest.fn(), patch: jest.fn(), post: jest.fn() }));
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
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Home /></MemoryRouter></ThemeProvider>);
  const turnover = await screen.findByRole('button', { name: 'Cambios (1)' });
  expect(screen.getByRole('button', { name: 'Salidas (1)' })).toBeVisible();
  expect(turnover).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: 'Entradas (2)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Servicios (1)' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tulum' }));
  expect(screen.getByRole('button', { name: 'Entradas (1)' })).toBeInTheDocument();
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
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Home /></MemoryRouter></ThemeProvider>);
  await screen.findByRole('button', { name: 'Cambios (1)' });
  fireEvent.click(screen.getByRole('button', { name: 'Tulum' }));
  const todayButton = screen.getByRole('button', { name: 'Volver a hoy' });
  const header = screen.getByLabelText('Seleccionar fecha').closest('label');
  const todayLabel = header.textContent;
  expect(todayButton).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
  await screen.findByRole('button', { name: 'Cambios (0)' });
  expect(screen.getByLabelText('Seleccionar fecha')).toHaveValue('2026-12-07');
  expect(header).toHaveTextContent(todayLabel);
  expect(todayButton).toBeEnabled();
  fireEvent.click(todayButton);
  expect(todayButton).toBeDisabled();
  await screen.findByRole('button', { name: 'Cambios (1)' });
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
  const row = { source: 'Airbnb', guest: 'Synthetic Middle guest', guests: 3, notes: 'General only', hk_status: 'pending' };
  const item = { unitName: 'Test unit', row };
  const { rerender } = render(<AgendaEntry type="checkins" item={item} />);
  expect(screen.getByRole('img', { name: 'Airbnb' })).toBeVisible();
  expect(screen.getByText(/Synthetic guest · 3 pax/)).toBeVisible();
  expect(screen.getByText('Notas CheckIn:')).toBeVisible();
  expect(screen.queryByText('General only')).toBeNull();
  rerender(<AgendaEntry type="checkouts" item={item} />);
  expect(screen.getByText('Synthetic guest')).toBeVisible();
  expect(screen.getByText('Notas CheckOut:')).toBeVisible();
  expect(screen.getByText('Notas Limpieza:')).toBeVisible();
  expect(screen.queryByText('Sin asignar')).toBeNull();
  expect(screen.queryByText('Obs:')).toBeNull();
  rerender(<AgendaEntry type="checkouts" item={{ ...item, row: { ...row, source: 'Private', hk_status: 'done', cleaner_notes: 'Finished' } }} />);
  expect(screen.getByRole('img', { name: 'HausIn' })).toBeVisible();
  expect(screen.getByText('Obs:')).toBeVisible();
  expect(screen.getByText('Finished')).toBeVisible();
  const turnover = { ...item, checkIns: [{ bookingId: 1, row }], checkOuts: [{ bookingId: 2, row }] };
  rerender(<AgendaEntry type="turnovers" item={turnover} />);
  expect(screen.getAllByText(/Synthetic guest/)).toHaveLength(2);
  rerender(<AgendaEntry type="turnovers" item={turnover} openUnit={jest.fn()} />);
  expect(screen.getAllByText(/Synthetic Middle guest/)).toHaveLength(2);
});

test.each([false, true])('admin service notes follow the description and hide unfinished provider notes (agenda=%s)', work => {
  const job = { unitName: 'Test unit', description: 'Deliver towels', notes: 'Before noon',
    providerName: 'Ana', status: 'done', workerNotes: 'Left at reception' };
  const card = item => <AgendaEntry type="services" item={item} openUnit={work ? jest.fn() : undefined} />;
  const { rerender } = render(card(job));
  expect(screen.getByRole('article')).toHaveTextContent(/Deliver towels.*Notas: Before noon.*Obs: Left at reception.*Ana/);
  rerender(card({ ...job, status: 'pending' }));
  expect(screen.getByText('Notas:')).toBeVisible();
  expect(screen.queryByText(/Obs:|Left at reception/)).toBeNull();
  rerender(card({ ...job, notes: '  ', workerNotes: '  ' }));
  expect(screen.queryByText(/Notas:|Obs:/)).toBeNull();
});

test('Inicio shows the recorded completion hour in Cancún only for completed service jobs', () => {
  const job = { unitName: 'Test unit', categoryName: 'Maintenance', description: 'Fix lamp', providerName: 'Ana', status: 'done', doneAt: '2026-12-08T01:30:00Z' };
  const { rerender } = render(<AgendaEntry type="services" item={job} />);
  expect(screen.getByRole('heading')).toHaveTextContent('Test unit · Maintenance');
  expect(screen.getByText('Fix lamp')).toBeVisible();
  expect(screen.getByText(/Completada/).parentElement).toHaveTextContent(/^Ana · Completada · 20:30$/);
  rerender(<AgendaEntry type="services" item={{ ...job, status: 'pending' }} />);
  expect(screen.queryByText(/20:30/)).toBeNull();
  rerender(<AgendaEntry type="services" item={{ ...job, doneAt: null }} />);
  expect(screen.getByText(/Completada/)).toHaveTextContent(/Completada$/);
});

test('Pagos opens the same pending payments as the counter, overdue first', async () => {
  const payment = { type: 'service-payment-due-soon', yearMonth: '2026-12', deadline: 6, service: 'Internet' };
  const serviceAlerts = [
    { ...payment, id: '1', unitName: 'Villa', serviceProvider: 'Totalplay', amount: 660, serviceReference: '123', paymentReference: '09 00000 1064942690' },
    { ...payment, id: '2', unitName: 'Casa', service: 'Water', serviceReference: '00123', deadline: 2, type: 'service-payment-overdue' },
    { ...payment, id: '5', unitName: 'Sol', service: 'CFE', serviceReference: '001234567890', deadline: 7 },
    { ...payment, id: '6', unitName: 'Luna', service: 'HOA', amount: 500, deadline: 8 },
    { ...payment, id: '3', unitName: 'Later', deadline: 14 },
    { ...payment, id: '4', unitName: 'Hidden', occurrenceKey: 'dismissed' },
  ];
  api.get.mockImplementation(async url => ({ data: {
    '/api/bookings/check-activity': [], '/api/service-jobs/activity': { jobs: [] },
    '/api/dashboard/alerts': { serviceAlerts }, '/api/notifications': { unread_count: 4 },
    '/api/alert-states': { states: { dismissed: { dismissedAt: date } } },
  }[url] }));
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/m/v2']}><Routes>
    <Route path="/m/v2" element={<MobileV2Home />} />
    <Route path="/m/v2/payments" element={<MobileV2Payments />} />
  </Routes></MemoryRouter></ThemeProvider>);
  fireEvent.click(await screen.findByRole('link', { name: 'Pagos 4' }));
  const heading = await screen.findByText('· $660.00');
  expect(heading).toHaveTextContent('Villa · $660.00');
  expect(screen.queryByText(/Totalplay/)).toBeNull();
  expect(screen.getAllByText(/660\.00/)).toHaveLength(1);
  expect(within(heading).getByText('Villa', { selector: 'strong' })).toBeVisible();
  expect(screen.getByText('09 00000 106 494 2690')).toBeVisible();
  expect(screen.getByText('Hoy')).toHaveAttribute('datetime', '2026-12-06');
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  fireEvent.click(screen.getByRole('button', { name: 'Copiar referencia de pago de Villa' }));
  expect(writeText).toHaveBeenCalledWith('09000001064942690');
  expect(await screen.findByText('Copiada')).toBeVisible();
  delete navigator.clipboard;
  const items = screen.getAllByRole('listitem');
  expect(items).toHaveLength(4);
  expect(within(items[0]).getByText('Casa', { selector: 'strong' })).toBeVisible();
  expect(within(items[0]).getByTitle('Agua')).toBeInTheDocument();
  expect(items[0]).toHaveTextContent('Referencia: 00123');
  expect(items[1]).toHaveTextContent('Villa');
  expect(within(items[2]).getByText('Sol', { selector: 'strong' })).toBeVisible();
  expect(within(items[2]).getByText('001234567890')).toHaveClass('cfe-reference');
  expect(items[2]).not.toHaveTextContent('Referencia');
  expect(within(items[3]).getByText('Luna', { selector: 'strong' })).toBeVisible();
  expect(items[3]).toHaveTextContent('Monto:');
  const all = screen.getByRole('button', { name: 'All', pressed: true });
  for (const [name, unitName] of [['Internet', 'Villa'], ['CFE', 'Sol'], ['Agua', 'Casa'], ['HOA', 'Luna']]) {
    const filter = screen.getByRole('button', { name });
    fireEvent.click(filter);
    expect(filter).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('listitem')).toHaveTextContent(unitName);
    expect(screen.getByRole('heading', { name: 'Pagos (1)' })).toBeVisible();
  }
  fireEvent.click(all);
  expect(screen.getAllByRole('listitem')).toHaveLength(4);
  expect(screen.getByRole('heading', { name: 'Pagos (4)' })).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: 'Volver a Inicio' }));
  expect(await screen.findByRole('link', { name: 'Notificaciones 4' })).toBeVisible();
});

test('Notificaciones opens the active inbox without marking messages read', async () => {
  const unread = { id: 5, title: 'Cleaning completed', message: 'Villa', received_at: '2026-12-06T17:00:00Z' };
  const read = { ...unread, id: 4, message: 'Casa', read_at: unread.received_at };
  api.get.mockImplementation(async (url, options) => ({ data: {
    '/api/bookings/check-activity': [], '/api/service-jobs/activity': { jobs: [] },
    '/api/dashboard/alerts': { serviceAlerts: [] }, '/api/alert-states': { states: {} },
    '/api/notifications': { unread_count: 1, total: 2, items: options?.params?.page === 2 ? [read] : [unread] },
  }[url] }));
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/m/v2']}><Routes>
    <Route path="/m/v2" element={<MobileV2Home />} />
    <Route path="/m/v2/notifications" element={<MobileV2Notifications />} />
  </Routes></MemoryRouter></ThemeProvider>);
  fireEvent.click(await screen.findByRole('link', { name: 'Notificaciones 1' }));
  expect(await screen.findByText('Villa')).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Notificaciones (1)' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Ver más' }));
  expect(await screen.findByText('Casa')).toBeVisible();
  expect(screen.getAllByLabelText('Sin leer')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('link', { name: 'Volver a Inicio' }));
  expect(await screen.findByRole('link', { name: 'Notificaciones 1' })).toBeVisible();
});

test('tapping an inquiry summary leaves it unread until View inquiry opens the details', async () => {
  const item = { id: 77, notification_type: 'website_inquiry', title: 'General Inquiry', priority: 'high',
    message: 'Sample visitor', payload: { kind: 'message' }, received_at: '2027-01-02T12:00:00Z' };
  api.get.mockImplementation(async url => ({ data: url.endsWith('/inquiry')
    ? { name: item.message, email: 'test@example.com', kind: 'message', language: 'en', comments: 'Sample question' }
    : { items: [item], total: 1, unread_count: 1, high_count: 1 } }));
  api.post.mockResolvedValue({});
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  fireEvent.click(await screen.findByText(item.message));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'View inquiry' }));
  expect(await screen.findByText('Sample question')).toBeVisible();
  expect(api.post).toHaveBeenCalledWith('/api/notifications/state', { action: 'read', ids: [77] });
});

test('High finds priority notifications on later pages and All restores the inbox', async () => {
  const normal = { id: 2, title: 'Normal item', priority: 'normal', read_at: date };
  const high = { id: 1, title: 'Priority item', notification_type: 'review_published', priority: 'high', read_at: date };
  api.get.mockImplementation(async (_, { params }) => ({ data: {
    total: 2, high_count: 1, unread_count: 0, items: params.page === 1 ? [normal] : [high],
  } }));
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  expect(await screen.findByText('Normal item')).toBeVisible();
  const all = screen.getByRole('button', { name: 'All', pressed: true });
  fireEvent.click(screen.getByRole('button', { name: 'High (1)' }));
  expect(await screen.findByText('Priority item')).toBeVisible();
  expect(screen.queryByText('Normal item')).toBeNull();
  expect(within(screen.getByRole('listitem')).getByText('High')).toBeVisible();
  expect(screen.getByRole('button', { name: 'High (1)', pressed: true })).toBeVisible();
  fireEvent.click(all);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(within(screen.getByRole('list')).getAllByText('High')).toHaveLength(1);
  expect(api.post).not.toHaveBeenCalled();
});

test.each([
  ['2026-11-20', '14 - 20 Nov'],
  ['2026-12-01', '14 Nov - 01 Dec'],
])('New Booking shows guest, party size and stay through %s', async (checkOut, stay) => {
  const booking = {
    id: 1, notification_type: 'front_desk_booking', priority: 'high', message: 'Original summary',
    received_at: '2026-11-01T12:00:00Z',
    payload: { unit_name: 'Sunrise', guest_name: 'Ana Maria Lopez (3 pax)', guests: 3,
      check_in: '2026-11-14', check_out: checkOut },
  };
  api.get.mockResolvedValue({ data: { items: [booking], total: 1, unread_count: 1, high_count: 1 } });
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  expect(await screen.findByText('New Booking · Sunrise')).toBeVisible();
  expect(screen.getByText('Ana Lopez · 3 pax')).toBeVisible();
  expect(screen.getByText(stay)).toBeVisible();
  expect(screen.queryByText('Original summary')).toBeNull();
});

test('mobile notification actions match desktop except Stripe and reject unsafe links', async () => {
  api.post.mockResolvedValue({ data: {} });
  const items = ['review_received', 'reservation_change_requested', 'money_sent', 'review_published',
    'payment_received', 'front_desk_booking', 'cleaning_completed', 'unsafe'].map((type, id) => ({
    id: id + 1, notification_type: type, title: type, action_label: 'Details',
    action_url: type === 'unsafe' ? 'http://example.test/unsafe' : `https://example.test/${type}`,
    payload: { guest_name: 'Ana Lopez', unit_name: 'Villa', guests: 2, check_in: '2026-11-01', check_out: '2026-11-03', stripe_complete: true },
  }));
  api.get.mockResolvedValue({ data: { items, total: items.length, unread_count: 0 } });
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
    const list = within(await screen.findByRole('list'));
    const links = list.getAllByRole('link');
    expect(links.map(link => link.textContent)).toEqual(['Review', 'Review', 'View', 'View', 'Details']);
    expect(links.map(link => link.href)).toEqual([0, 1, 2, 3, 6].map(i => items[i].action_url));
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    links[0].addEventListener('click', event => event.preventDefault());
    fireEvent.click(links[0]);
    expect(await list.findByText('Texto de reseña copiado')).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('welcome Ana'));
    fireEvent.click(list.getByRole('button', { name: 'Copy' }));
    expect(await list.findByText('Copiado')).toBeVisible();
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('Ana Lopez (2 pax)'));
    links[2].addEventListener('click', event => event.preventDefault());
    fireEvent.click(links[2]);
    await waitFor(() => expect(list.getAllByLabelText('Sin leer')).toHaveLength(5));
    expect(api.post.mock.calls).toEqual([1, 6, 3].map(id =>
      ['/api/notifications/state', { action: 'read', ids: [id] }]));
  } finally {
    delete navigator.clipboard;
  }
});

test('Archive retries a failed request and refreshes active notifications and counts', async () => {
  let archived = false;
  const item = { id: 72, title: 'Synthetic booking', priority: 'high', action_url: 'https://example.test/booking' };
  api.get.mockImplementation(async () => ({ data: {
    items: archived ? [] : [item], total: archived ? 0 : 1,
    high_count: archived ? 0 : 1, unread_count: archived ? 0 : 1,
  } }));
  api.post.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async () => { archived = true; });
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  const archive = await screen.findByRole('button', { name: 'Archivar Synthetic booking' });
  expect(archive.parentElement).toContainElement(screen.getByRole('link', { name: 'Open' }));
  fireEvent.click(archive);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo archivar');
  expect(archive).toBeEnabled();
  fireEvent.click(archive);
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(api.post).toHaveBeenLastCalledWith('/api/notifications/state', { action: 'archive', ids: [72] });
  expect(await screen.findByText('No hay notificaciones activas.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'High (0)' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Notificaciones (0)' })).toBeVisible();
});

test('tapping an unread card retries a failed read and leaves the High count intact', async () => {
  let read = false;
  const item = { id: 31, title: 'Booking alert', message: 'Villa', priority: 'high' };
  api.get.mockImplementation(async () => ({ data: {
    items: [item], total: 1, high_count: 1, unread_count: read ? 0 : 1,
  } }));
  api.post.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async () => { read = true; });
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  fireEvent.click(await screen.findByText('Villa'));
  expect(await screen.findByRole('alert')).toHaveTextContent('marcar como leída');
  expect(screen.getByLabelText('Sin leer')).toBeVisible();
  fireEvent.click(screen.getByText('Booking alert'));
  expect(await screen.findByRole('heading', { name: 'Notificaciones (0)' })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByLabelText('Sin leer')).toBeNull();
  expect(screen.getByRole('button', { name: 'High (1)' })).toBeVisible();
  fireEvent.click(screen.getByRole('listitem'));
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(api.post).toHaveBeenLastCalledWith('/api/notifications/state', { action: 'read', ids: [31] });
});

test.each([1, 2, 3, 4, 5])('published review layout for %i stars', async rating => {
  const item = {
    id: 52, notification_type: 'review_published', message: 'Original review summary',
    received_at: '2026-12-16T02:00:00Z', action_url: 'https://example.test/review',
    payload: { rating, unit_name: 'Sunrise', guest_name: 'Ana Maria Lopez', check_in: '2026-11-14', check_out: '2026-12-01' },
  };
  api.get.mockResolvedValue({ data: { items: [item], total: 1, unread_count: 1 } });
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  const row = await screen.findByRole('listitem');
  expect(within(row).getByText('New Airbnb Review')).toBeVisible();
  expect(within(row).getByText(`${rating}-star · Sunrise`)).toBeVisible();
  expect(row).not.toHaveTextContent(/Original review summary|Maria|Lopez/);
  expect(within(row).getByText('15 Dec')).toHaveAttribute('datetime', item.received_at);
  if (rating <= 3) expect(row).not.toHaveTextContent(/Ana|14 Nov|01 Dec/);
  else expect(within(row).getByText('Ana · 14 Nov - 01 Dec')).toBeVisible();
  expect(within(row).getByRole('link', { name: 'View' })).toBeVisible();
});

test.each([
  ['14–20 Nov 2026', '14 - 20 Nov'],
  ['14 Nov – 1 Dec 2026', '14 Nov - 01 Dec'],
])('guest review shows first name, unit and stay for %s', async (dates, stay) => {
  const item = { id: 9, notification_type: 'review_received', title: 'Guest wrote a review',
    message: 'Ana Lopez has written you a review.', action_url: 'https://example.test/review',
    payload: { guest_name: 'Ana Lopez', unit_name: 'Sunrise', booking_dates: dates } };
  api.get.mockResolvedValue({ data: { items: [item], total: 1, unread_count: 1 } });
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  const row = await screen.findByRole('listitem');
  expect(within(row).getByText('Ana wrote a review')).toBeVisible();
  expect(within(row).getByText('Sunrise')).toBeVisible();
  expect(within(row).getByText(stay)).toBeVisible();
  expect(row).not.toHaveTextContent('Lopez');
  expect(within(row).getByRole('link', { name: 'Review' })).toBeVisible();
});

test.each([['14 Nov – 1 Dec 2026', '14 Nov - 01 Dec'], ['14–20 Nov', '14 - 20 Nov'], [null, null]])(
  'Money Sent shows the amount, first name, unit and available stay for %s', async (dates, stay) => {
    const item = { id: 73, notification_type: 'money_sent', title: 'Airbnb — Money Sent',
      message: 'Money sent to Ana Lopez.', action_url: 'https://example.test/payment',
      payload: { amount: 4815.5, guest_name: 'Ana Lopez', unit_name: 'Sunrise', booking_dates: dates } };
    api.get.mockResolvedValue({ data: { items: [item], total: 1, unread_count: 1 } });
    render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
    const row = await screen.findByRole('listitem');
    expect(within(row).getByText('$4.815,50 sent to Ana')).toBeVisible();
    const unit = within(row).getByText('Sunrise');
    if (stay) expect(unit.nextElementSibling).toHaveTextContent(stay);
    else expect(unit.nextElementSibling).toBeNull();
    expect(row).not.toHaveTextContent('Lopez');
    expect(within(row).getByRole('link', { name: 'View' })).toHaveAttribute('href', item.action_url);
  }
);

test('Inicio polls only the unread badge and picks up changes on return', async () => {
  jest.useFakeTimers();
  let unread = 4;
  api.get.mockImplementation(async url => ({ data: {
    '/api/bookings/check-activity': [], '/api/service-jobs/activity': { jobs: [] },
    '/api/dashboard/alerts': { serviceAlerts: [] }, '/api/alert-states': { states: {} },
    '/api/notifications': { unread_count: unread },
  }[url] }));
  const view = render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Home /></MemoryRouter></ThemeProvider>);
  try {
    expect(await screen.findByRole('link', { name: 'Notificaciones 4' })).toBeVisible();
    api.get.mockClear();
    unread = 3;
    await act(async () => { jest.advanceTimersByTime(10000); });
    expect(screen.getByRole('link', { name: 'Notificaciones 3' })).toBeVisible();
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/api/notifications']);
    api.get.mockClear();
    unread = 2;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.getByRole('link', { name: 'Notificaciones 2' })).toBeVisible();
    // The existing alert-state hook also refreshes when returning to the app.
    expect(api.get.mock.calls.map(([url]) => url).sort()).toEqual(['/api/admin/my-tasks', '/api/alert-states', '/api/notifications']);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

test('Inicio opens inclusive activity and completes a personal overdue task', async () => {
  const endpoint = '/api/admin/my-tasks';
  api.patch.mockResolvedValue({ data: {} });
  api.get.mockImplementation(async (url, { params } = {}) => ({ data: url === endpoint
    ? { business_date: date, counts: { today: 0, overdue: 1 }, items: params.view === 'open' ? [{ id: 42, title: 'Review quote', repeat_rule: 'weekly', status: 'waiting', due_date: '2026-12-05' }] : [], total: 1 }
    : { '/api/bookings/check-activity': rows, '/api/service-jobs/activity': { jobs: [] },
      '/api/dashboard/alerts': { serviceAlerts: [] }, '/api/notifications': { unread_count: 2 }, '/api/alert-states': { states: {} } }[url] }));
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Home /></MemoryRouter></ThemeProvider>);
  expect(screen.getByRole('heading', { name: 'Mis Tareas' }).querySelector('svg')).toBeVisible();
  const arrivals = await screen.findByRole('button', { name: 'Entradas (2)' });
  fireEvent.click(arrivals);
  expect(arrivals.closest('.agenda-controls')).toHaveClass('pinned');
  expect(screen.getByLabelText('Editar entrada de Arriving')).toBeVisible();
  fireEvent.click(arrivals);
  expect(arrivals.closest('.agenda-controls')).not.toHaveClass('pinned');
  expect(screen.queryByLabelText('Editar entrada de Arriving')).toBeNull();
  const empty = await screen.findByText('Sin tareas para hoy');
  expect(empty).toBeVisible();
  expect(within(empty).getByTestId('CheckCircleOutlineIcon')).toHaveAttribute('aria-hidden', 'true');
  fireEvent.click(await screen.findByText('Vencidas (1)'));
  const timing = await screen.findByRole('img', { name: 'En espera de respuesta' });
  expect(within(timing.parentElement).getByRole('img', { name: 'Tarea recurrente' })).toBeVisible();
  expect(within(timing.parentElement).getByText('5 dic')).toHaveAttribute('data-overdue', 'true');
  fireEvent.click(await screen.findByLabelText('Completar Review quote'));
  expect(empty).not.toBeInTheDocument();
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { status: 'completed' }));
  expect(await screen.findByText('Tarea completada')).toBeVisible();
});

test('Mis Tareas keeps both actions outside the scrolling list across views', async () => {
  const tasks = Array.from({ length: 101 }, (_, i) => ({ id: i + 1, title: 'Task ' + (i + 1) }));
  api.get.mockImplementation(async (url, { params } = {}) => {
    if (url === '/api/admin/my-tasks') {
      const { view, page, limit } = params;
      const list = view === 'today' ? tasks.slice(0, 5).map(task => ({ ...task, due_date: date })) : view === 'open' ? tasks.map(task => ({
        ...task, status: task.id === 100 ? 'waiting' : task.id === 1 ? 'in_progress' : 'pending',
        due_date: task.id === 100 ? null : task.id === 1 ? '2026-12-05' : task.id <= 6 ? date : '2026-12-07', priority: task.id === 101 ? 'high' : 'normal',
      })) : [];
      return { data: { business_date: date, counts: { today: 5, overdue: 0 }, total: list.length, items: list.slice((page - 1) * limit, page * limit) } };
    }
    return { data: { '/api/bookings/check-activity': [], '/api/service-jobs/activity': { jobs: [] },
      '/api/dashboard/alerts': { serviceAlerts: [] }, '/api/notifications': { unread_count: 0 }, '/api/alert-states': { states: {} } }[url] };
  });
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/m/v2']}><Routes>
    <Route path="/m/v2" element={<MobileV2Home />} />
    <Route path="/m/v2/tasks" element={<MobileTasksPage />} />
  </Routes></MemoryRouter></ThemeProvider>);
  const list = screen.getByRole('region', { name: 'Lista de tareas' });
  expect(await within(list).findByText('Task 5')).toBeVisible();
  expect(within(list).queryByRole('img', { name: 'En espera de respuesta' })).toBeNull();
  expect(within(list).queryByRole('img', { name: 'Tarea recurrente' })).toBeNull();
  expect(list.querySelector('time')).toHaveAttribute('datetime', date);
  expect(list).not.toContainElement(screen.getByText('Nueva Tarea'));
  const all = screen.getByText('Ver todas');
  expect(list).not.toContainElement(all);
  fireEvent.click(screen.getByText('Ongoing (1)'));
  expect(screen.getByText('Task 1')).toBeVisible();
  expect(screen.queryByText('Task 100')).toBeNull();
  fireEvent.click(all);
  expect(await screen.findByText('Task 101')).toBeVisible();
  expect(Array.from(screen.getByRole('region', { name: 'Lista de tareas' }).querySelectorAll('b'),
    node => node.textContent).slice(5, 8)).toEqual(['Task 6', 'Task 101', 'Task 7']);
  expect(screen.getByRole('heading', { level: 1, name: 'Mis Tareas' })).toBeVisible();
  expect(screen.getByText('Todas (100)')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Task 100')).toBeNull();
  fireEvent.click(screen.getByText('Ongoing (1)'));
  expect(screen.getByText('Task 1')).toBeVisible();
  expect(screen.queryByText('Task 100')).toBeNull();
  fireEvent.click(screen.getByText('Vencidas (1)'));
  expect(screen.getByText('Task 1')).toBeVisible();
  fireEvent.click(screen.getByText('Hoy (5)'));
  expect(screen.getByText('Task 5')).toBeVisible();
  expect(screen.queryByText('Task 1')).toBeNull();
  const back = screen.getByRole('link', { name: 'Regresar' });
  const scrollArea = screen.getByRole('region', { name: 'Lista de tareas' });
  expect(scrollArea).not.toContainElement(back);
  expect(back.parentElement).toContainElement(screen.getByRole('button', { name: 'Nueva Tarea' }));
  expect(scrollArea).not.toContainElement(screen.getByRole('group', { name: 'Filtrar tareas' }));
  expect(screen.getByLabelText('Volver a Inicio')).toHaveAttribute('href', '/m/v2');
  fireEvent.click(back);
  expect(await screen.findByText('Ver todas')).toBeVisible();
});


test('Hoy and Vencidas prioritize high tasks only within each action date', async () => {
  const rowsFor = (due_date, id) => [
    { id: id + 2, title: 'Newest', due_date },
    { id: id + 1, title: 'Urgent', due_date, priority: 'high' },
    { id, title: 'Older', due_date },
  ];
  const items = [{ id: 1, title: 'Earlier', due_date: '2026-12-04' },
    ...rowsFor('2026-12-05', 2), ...rowsFor(date, 5)];
  api.get.mockResolvedValue({ data: { business_date: date, items, total: items.length } });
  render(<MemoryRouter><HomeTasks version={0} /></MemoryRouter>);
  const order = () => screen.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'));
  await screen.findByText('Urgent');
  const expected = ['Completar Urgent', 'Completar Newest', 'Completar Older'];
  expect(order()).toEqual(expected);
  fireEvent.click(screen.getByText('Vencidas (4)'));
  await screen.findByText('Earlier');
  expect(order()).toEqual(['Completar Earlier', ...expected]);
});

test('an administrator can open both Cancun Gas actions on mobile', async () => {
  const base = 'https://www.cancungas.com/gas_ferozo/';
  const gas = { id: 41, title: 'Cancun Gas · New receipt', source: 'cancun_gas', notification_type: 'gas_receipt',
    message: 'Contract 10000000002', action_label: 'View receipt', action_url: base + 'recibo_buscar_vista_impresion.php?id=654321',
    payload: { payment_url: base + 'zona_clientes/welcome_correo.php?id_recibo=654321' } };
  api.get.mockResolvedValue({ data: { total: 1, unread_count: 1, items: [gas] } });
  render(<ThemeProvider theme={theme}><MemoryRouter><MobileV2Notifications /></MemoryRouter></ThemeProvider>);
  expect(await screen.findByText(gas.message)).toBeVisible();
  expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', gas.action_url);
  expect(screen.getByRole('link', { name: 'Pay receipt' })).toHaveAttribute('href', gas.payload.payment_url);
});
