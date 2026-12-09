import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import api from '../api';
import { buildMonthGrid } from '../mobile/calendarModel';
import theme from '../theme';
import BookingsTimeline from './BookingsTimeline';
import TimelineUnitCalendar, { countAvailableNights, countMonthlyReservations } from './TimelineUnitCalendar';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../api', () => ({ get: jest.fn(), put: jest.fn() }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <>{stickyHeader}{children}</>);

test('selecting a unit opens its scoped calendar with nine selectable months', async () => {
  const period = new Date().toISOString().slice(0, 7);
  const unit = { id: 9, unit_name: 'IT_001', city: 'Tulum' };
  api.get.mockImplementation(async (url, config) => {
    if (url === '/api/units/options') return { data: [unit] };
    return { data: config ? [] : [{ ...unit, unit_id: 9, source: 'Private', guest_name: 'Reserva Propietario', payout: 900, check_in: period + '-03', check_out: period + '-09' }] };
  });
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}><MemoryRouter initialEntries={['/bookings-timeline']}>
    <Routes>
      <Route path="/bookings-timeline" element={<BookingsTimeline />} />
      <Route path="/bookings-timeline/unit/:unitId" element={<TimelineUnitCalendar />} />
    </Routes>
  </MemoryRouter></LocalizationProvider></ThemeProvider>);
  const cell = await screen.findByRole('link', { name: /IT_001.*Tulum/ });
  expect(screen.getByText('Propietario • 6n')).toHaveClass('bt-bar-text');
  expect(cell).toHaveClass('bt-resource-cell');
  fireEvent.click(within(cell).getByText('Tulum'));
  expect(await screen.findByRole('heading', { name: 'IT_001' })).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: /Back to timeline/ }));
  const search = screen.getByRole('combobox', { name: /search listings/i });
  fireEvent.change(search, { target: { value: 'IT_' } });
  fireEvent.click(await screen.findByRole('option', { name: 'IT_001' }));
  expect(await screen.findByRole('heading', { name: 'IT_001' })).toBeVisible();
  expect(api.get).toHaveBeenCalledWith('/api/bookings-timeline', { params: {
    unitId: '9', start: expect.any(String), end: expect.any(String),
  } });
  const month = screen.getByRole('combobox', { name: /month/i });
  for (const [index, button] of [[0, 'Previous month'], [8, 'Next month']]) {
    const options = within(month).getAllByRole('option');
    expect(options).toHaveLength(9);
    fireEvent.change(month, { target: { value: options[index].value } });
    expect(screen.getByRole('button', { name: button })).toBeDisabled();
  }
});

test('turnover entries, editor and unit switching use the selected month and booking', async () => {
  const units = [{ id: 9, unit_name: 'IT_001', city: 'Tulum' }, { id: 12, unit_name: 'Other', city: 'Tulum' }];
  const today = require('../mobile/calendarModel').getTodayYmd();
  const period = today.slice(0, 7);
  const dates = (from, to) => ({ check_in: period + '-' + from, check_out: period + '-' + to });
  const rows = [
    { id: 11, source: 'Airbnb', guest_name: 'Example guest', guests: 2, ...dates('01','09'), payout: 0 },
    { id: 12, source: 'Hold', guest_name: 'Second guest', ...dates('09','16'), hold_policy: '24h' },
    { id: 14, source: 'Private', guest_name: 'Reserva Propietario', ...dates('20','25'), payout: 900 },
    { id: 13, source: 'Block', guest_name: 'Maintenance', ...dates('12','14') },
  ];
  api.get.mockImplementation(async (url, config) => {
    if (url === '/api/units/options') return { data: units };
    if (url === '/api/occupancy-watch') return { data: { data: [{ unitId: 9, bookedDays: 8, occupancyPercent: 26 }] } };
    return { data: config?.params.unitId === '9' ? rows : [] };
  });
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}><MemoryRouter initialEntries={['/bookings-timeline/unit/9']}>
    <Routes><Route path="/bookings-timeline/unit/:unitId" element={<TimelineUnitCalendar />} /></Routes>
  </MemoryRouter></LocalizationProvider></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button', { name: period + '-09' }));
  const choices = screen.getByRole('complementary');
  expect(within(choices).getByRole('progressbar')).toHaveAttribute('value', '26');
  for (const label of ['New reservation', 'New Hold', 'New Block']) {
    expect(within(choices).getByRole('button', { name: label })).toBeVisible();
  }
  expect(within(choices).getAllByRole('term').map(term => term.textContent)).toEqual(['Reservations', 'Occupied', 'Available', 'Occupancy']);
  expect(within(choices).getAllByRole('definition')[0]).toHaveTextContent(/^2$/);
  expect(within(choices).queryByRole('button', { name: 'Example guest' })).toBeNull();
  expect(screen.getAllByText('Propietario • 5n')).toHaveLength(1);
  const bars = screen.getAllByRole('button', { name: 'Example guest' });
  expect(bars.length).toBeGreaterThan(1);
  expect(screen.getAllByText('Example • 8n • $0,00')).toHaveLength(1);
  fireEvent.click(bars[bars.length - 1]);
  expect(screen.getByRole('heading', { name: 'Example guest · 2 guests' })).toBeVisible();
  expect(within(choices).getByRole('img', { name: 'Airbnb' })).toBeVisible();
  expect(within(choices).queryByRole('button', { name: /Hold – Second/ })).toBeNull();
  expect(within(choices).queryByText('Guest name')).toBeNull();
  expect(document.querySelector('.uc-day[aria-pressed="true"]')).toBeNull();
  expect(screen.getByText('$0,00')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: period + '-09' }));
  fireEvent.click(screen.getAllByRole('button', { name: /Hold – Second/ })[0]);
  expect(screen.getByRole('heading', { name: 'Hold details' })).toBeVisible();
  expect(screen.getByText('24h')).toBeVisible();
  expect(within(choices).queryByRole('button', { name: 'New reservation' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: period + '-16' }));
  expect(screen.queryByRole('heading', { name: 'Hold details' })).toBeNull();
  for (const name of ['New reservation', 'New Hold', 'New Block']) {
    expect(within(choices).getByRole('button', { name })).toBeEnabled();
  }
  fireEvent.click(screen.getAllByRole('button', { name: 'Block – Maintenance' })[0]);
  expect(screen.getByRole('heading', { name: 'Block details' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(await screen.findByText('Edit block')).toBeVisible();
  api.put.mockImplementation(async (url, payload) => {
    expect(url).toBe('/api/soft-reservations/13');
    Object.assign(rows.find(row => row.id === 13), { notes: payload.notes });
    return { data: {} };
  });
  fireEvent.change(screen.getByRole('textbox', { name: /notes/i }), { target: { value: 'Updated fixture notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await within(choices).findByText('Updated fixture notes')).toBeVisible();
  const month = screen.getByRole('combobox', { name: 'Month' });
  expect(screen.getByRole('button', { name: today })).toHaveAttribute('aria-current', 'date');
  fireEvent.change(screen.getByRole('combobox', { name: 'Unit' }), { target: { value: 'Other' } });
  fireEvent.click(await screen.findByRole('option', { name: /Other/ }));
  expect(await screen.findByRole('button', { name: today })).toHaveAttribute('aria-pressed', 'true');
  const next = month.options[3].value;
  fireEvent.change(month, { target: { value: next } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Unit' }), { target: { value: 'IT_001' } });
  fireEvent.click(await screen.findByRole('option', { name: /IT_001/ }));
  expect(await screen.findByRole('heading', { name: 'IT_001' })).toBeVisible();
  expect(month).toHaveValue(next);
  expect(screen.queryByText('Block details')).toBeNull();
  fireEvent.change(month, { target: { value: period } });
  expect(await screen.findByRole('button', { name: today })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  expect(month).toHaveValue(period);
});


test('counts distinct reservations with a night in December across year and month boundaries', () => {
  const stay = (id, checkIn, checkOut, overrides = {}) => ({ id, checkIn, checkOut, status: 'Upcoming', ...overrides });
  const bookings = [
    stay(1, '2026-10-29', '2027-01-02'),
    stay('1', '2026-10-29', '2027-01-02'),
    stay(2, '2026-11-30', '2026-12-02'),
    stay(3, '2026-12-31', '2027-01-01'),
    stay(4, '2026-11-29', '2026-12-01'),
    stay(5, '2027-01-01', '2027-01-03'),
    stay(6, '2026-12-08', '2026-12-08'),
    stay(7, '2026-12-07', '2026-12-09', { isHold: true }),
    stay(8, '2026-12-07', '2026-12-09', { isBlock: true }),
    stay(9, '2026-12-07', '2026-12-09', { status: 'Cancelled' }),
    stay(10, '2026-12-07', '2026-12-09', { status: ' CANCELED ' }),
  ];
  expect(countMonthlyReservations(bookings, '2026-12')).toBe(3);
  expect(countMonthlyReservations(bookings, '2027-01')).toBe(2);
  expect(countMonthlyReservations(bookings, '2027-02')).toBe(0);
});


test('available nights subtracts the union of reservations and blocks and ignores active holds', () => {
  const february = buildMonthGrid(2028, 1);
  const stay = (checkIn, checkOut, extra = {}) => ({ checkIn, checkOut, status: 'Upcoming', ...extra });
  const entries = [
    stay('2028-01-29', '2028-02-03'),
    stay('2028-02-02', '2028-02-05', { isBlock: true }),
    stay('2028-02-03', '2028-02-05', { isBlock: true }),
    stay('2028-02-05', '2028-02-20', { isHold: true, status: 'Active' }),
    stay('2028-02-07', '2028-02-09', { isBlock: true, status: 'Cancelled' }),
    stay('2028-02-10', '2028-02-14', { status: 'Canceled' }),
    stay('2028-02-29', '2028-03-04'),
  ];
  expect(countAvailableNights([], february)).toBe(29);
  expect(countAvailableNights(entries, february)).toBe(24);
  expect(countAvailableNights([stay('2028-02-01', '2028-03-01')], february)).toBe(0);
});
