import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import theme from '../theme';
import api from '../api';
import AirbnbReviews, { recentBookingMonths, reviewStats } from './AirbnbReviews';

jest.mock('react-router-dom', () => {
  const { TextEncoder, TextDecoder } = require('util');
  Object.assign(globalThis, { TextEncoder, TextDecoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../api', () => ({ get: jest.fn() }));

const items = [
  { id: '9900000000000000701', published: '2026-12-02', checkout: '2026-11-30', unit: 'Marina', guest: null, rating: 5 },
  { id: '9900000000000000702', published: '2026-12-01', checkout: null, unit: 'Vista', guest: 'Alex', rating: 3 },
  { id: '9900000000000000703', published: '2026-11-29', checkout: '2026-10-31', unit: 'Marina', guest: 'Dana', rating: 2 },
];

function mount(path = '/bookings-reviews', reviews = items) {
  localStorage.setItem('roles', JSON.stringify(['ROLE_ADMIN']));
  api.get.mockResolvedValue({ data: { items: reviews } });
  render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={[path]}>
    <AirbnbReviews />
  </MemoryRouter></ThemeProvider>);
}
afterEach(() => { localStorage.clear(); jest.resetAllMocks(); });
const metric = name => screen.getByRole('group', { name });
const choosePeriod = name => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Publication Period' }));
  fireEvent.click(screen.getByRole('option', { name }));
};

test('all reviews, monthly averages, checkout month and links preserve full Airbnb IDs', async () => {
  mount();
  await screen.findByText('Airbnb guest');
  expect(screen.getByRole('link', { name: 'Reviews' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByPlaceholderText('All units')).toBeInTheDocument();
  expect(screen.getByText('All time')).toBeInTheDocument();
  expect(metric('Average rating')).toHaveTextContent('3.33');
  expect(metric('Total reviews')).toHaveTextContent('3');
  const chart = screen.getByRole('region', { name: 'Monthly rating trend' });
  expect(chart).toHaveTextContent('2.001 reviewOct 2026');
  expect(chart).toHaveTextContent('5.001 reviewNov 2026');
  expect(chart).toHaveTextContent('3.001 reviewDec 2026');
  const row = within(screen.getByText('Airbnb guest').closest('tr'));
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Date', 'Unit', 'Rating', 'Review']);
  expect(row.getByText('Nov 2026').nextElementSibling).toHaveTextContent('02-12-2026');
  expect(row.getByText('Marina').nextElementSibling).toHaveTextContent('Airbnb guest');
  expect(screen.getByText('Alex').previousElementSibling).toHaveTextContent('Vista');
  expect(screen.getAllByText(/^\d{2}-\d{2}-\d{4}$/).map(cell => cell.textContent))
    .toEqual(['02-12-2026', '01-12-2026', '29-11-2026']);
  expect(row.getByRole('link')).toHaveAttribute('href', 'https://www.airbnb.com/progress/reviews/details/9900000000000000701');
  expect(row.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
  expect(within(screen.getByText('Alex').closest('tr')).getByText('Dec 2026')).toBeVisible();
});

test('publication month and unit filter the whole report and reset together', async () => {
  mount();
  await screen.findByText('Alex');
  choosePeriod('Dec 2026');
  expect(metric('Average rating')).toHaveTextContent('4.00');
  expect(screen.queryByText('Dana')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('All units'), { target: { value: 'Mari' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Marina' }));
  expect(metric('Total reviews')).toHaveTextContent('1');
  expect(metric('Average rating')).toHaveTextContent('5.00');
  expect(screen.queryByText('Alex')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(metric('Total reviews')).toHaveTextContent('3');
  expect(reviewStats(items).counts).toEqual([0, 1, 1, 0, 1]);
});

test('custom range includes both ends and handles empty or reversed ranges', async () => {
  mount();
  await screen.findByText('Alex');
  choosePeriod('Custom dates');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-02' } });
  expect(metric('Total reviews')).toHaveTextContent('2');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-01-01' } });
  expect(screen.getByRole('alert')).toHaveTextContent('end date');
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-02-01' } });
  expect(metric('Average rating')).toHaveTextContent('—');
  expect(screen.getByText('No reviews match these filters.')).toBeVisible();
});

test('failed fetch supports retry', async () => {
  api.get.mockRejectedValueOnce(new Error('offline'));
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await screen.findByText('Alex');
});

test('pagination does not change totals and filtering resets the page', async () => {
  const many = Array.from({ length: 26 }, (_, i) => ({
    ...items[i === 25 ? 2 : 0], id: String(i + 1), guest: 'Guest ' + (i + 1),
  }));
  api.get.mockResolvedValueOnce({ data: { items: many } });
  mount();
  await screen.findByText('Guest 1');
  expect(metric('Total reviews')).toHaveTextContent('26');
  expect(screen.queryByText('Guest 26')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getByText('Guest 26')).toBeInTheDocument();
  const card = within(screen.getByRole('region', { name: 'Average rating by unit' }));
  expect(card.getByText('Marina').closest('li')).toHaveTextContent('Marina264.88');
  expect(metric('Total reviews')).toHaveTextContent('26');
  choosePeriod('Dec 2026');
  await screen.findByText('Guest 1');
  expect(metric('Total reviews')).toHaveTextContent('25');
});

test('checkout month, rating and publication period combine independently and clear together', async () => {
  mount();
  await screen.findByText('Alex');
  expect(screen.getByRole('heading', { name: 'Airbnb Reviews' }).querySelector('svg')).toBeInTheDocument();
  const choose = (name, value) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name }));
    fireEvent.click(screen.getByRole('option', { name: value }));
  };
  choose('Publication Period', 'Dec 2026');
  choose('Booking Month', 'Nov 2026');
  expect(metric('Total reviews')).toHaveTextContent('1');
  expect(screen.getByText('Airbnb guest')).toBeVisible();
  choose('Rating', '3 stars');
  expect(metric('Total reviews')).toHaveTextContent('0');
  choose('Booking Month', 'Dec 2026');
  expect(metric('Average rating')).toHaveTextContent('3.00');
  expect(screen.getByText('Alex')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(metric('Total reviews')).toHaveTextContent('3');
  expect(screen.getByRole('button', { name: 'Clear Filters' })).toBeDisabled();
});

test('unit averages remain independent of the main publication filter', async () => {
  mount();
  await screen.findByText('Alex');
  const card = within(screen.getByRole('region', { name: 'Average rating by unit' }));
  expect(card.queryByRole('heading')).toBeNull();
  for (const label of ['Unit', 'Reviews', 'Average']) expect(card.getByText(label)).toBeVisible();
  expect(card.getAllByRole('listitem')[0]).toHaveTextContent('Marina23.50');
  expect(card.getAllByRole('listitem')[1]).toHaveTextContent('Vista13.00');
  choosePeriod('Dec 2026');
  expect(card.getByText('Marina').closest('li')).toHaveTextContent('Marina23.50');
});

test('unit list starts with highest average and sorts both ways without reordering reviews', async () => {
  api.get.mockResolvedValueOnce({ data: { items: [
    ...items, { ...items[1], id: '10004', guest: 'Jamie', unit: 'Bay', rating: 4 },
  ] } });
  mount();
  await screen.findByText('Jamie');
  const card = within(screen.getByRole('region', { name: 'Average rating by unit' }));
  const order = () => card.getAllByRole('listitem').map(row => row.firstChild.textContent);
  const sort = label => fireEvent.click(card.getByRole('button', { name: 'Sort ' + label }));
  expect(order()).toEqual(['Bay', 'Marina', 'Vista']);
  sort('Reviews highest to lowest');
  expect(order()).toEqual(['Marina', 'Bay', 'Vista']);
  sort('Reviews lowest to highest');
  expect(order()).toEqual(['Bay', 'Vista', 'Marina']);
  sort('Average highest to lowest');
  expect(order()).toEqual(['Bay', 'Marina', 'Vista']);
  sort('Average lowest to highest');
  expect(order()).toEqual(['Vista', 'Marina', 'Bay']);
  sort('Unit A to Z');
  expect(order()).toEqual(['Bay', 'Marina', 'Vista']);
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('02-12-2026');
});

test('unit month choices cross the year boundary and stop three months back', () => {
  expect(recentBookingMonths('2027-01')).toEqual(['2027-01', '2026-12', '2026-11', '2026-10']);
});

test('unit averages use checkout month independently of the main report and its reset', async () => {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Cancun', year: 'numeric', month: '2-digit' }).format(new Date());
  const [now, previous] = recentBookingMonths(today);
  api.get.mockResolvedValueOnce({ data: { items: [
    { ...items[0], checkout: previous + '-01' }, { ...items[1], published: previous + '-01' }, { ...items[2], checkout: now + '-01' },
  ] } });
  mount();
  await screen.findByText('Alex');
  const card = within(screen.getByRole('region', { name: 'Average rating by unit' }));
  const dropdown = card.getByRole('combobox');
  expect(dropdown).toHaveTextContent('All months');
  fireEvent.mouseDown(dropdown);
  const options = screen.getAllByRole('option');
  expect(options).toHaveLength(5);
  fireEvent.click(options[2]);
  expect(card.getByText('Marina').closest('li')).toHaveTextContent('Marina15.00');
  expect(card.getByText('Vista').closest('li')).toHaveTextContent('Vista13.00');
  expect(metric('Total reviews')).toHaveTextContent('3');
  choosePeriod('Dec 2026');
  expect(screen.queryByText('Dana')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(card.getByText('Marina').closest('li')).toHaveTextContent('Marina15.00');
});

test('equal averages favour more reviews and monthly counts use checkout dates', async () => {
  api.get.mockResolvedValueOnce({ data: { items: [
    { ...items[0], unit: 'Bay', rating: 4 },
    { ...items[0], id: '102', unit: 'Vista', rating: 3 },
    { ...items[0], id: '103', unit: 'Vista', rating: 5 },
    { ...items[0], id: '104', unit: 'Alpha', rating: 2, checkout: null },
  ] } });
  mount();
  await screen.findByText('3 reviews');
  const card = within(screen.getByRole('region', { name: 'Average rating by unit' }));
  expect(card.getAllByRole('listitem').map(row => row.firstChild.textContent)).toEqual(['Vista', 'Bay', 'Alpha']);
  const chart = screen.getByRole('region', { name: 'Monthly rating trend' });
  expect(chart).toHaveTextContent('4.003 reviewsNov 2026');
  expect(metric('Total reviews')).toHaveTextContent('4');
});

test('summary shares a card and distribution percentages follow filtered counts', async () => {
  mount();
  await screen.findByText('Alex');
  expect(metric('Average rating').parentElement).toBe(metric('Total reviews').parentElement);
  const distribution = within(screen.getByRole('region', { name: 'Rating distribution' }));
  const values = stars => distribution.getByText(stars + ' ★').parentElement;
  expect(values(5)).toHaveTextContent('5 ★133.3%');
  expect(values(4)).toHaveTextContent('4 ★00%');
  choosePeriod('Dec 2026');
  expect(values(5)).toHaveTextContent('5 ★150%');
  choosePeriod('Custom dates');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2030-01-01' } });
  expect(distribution.getAllByText('0%')).toHaveLength(5);
});

test('Month Summary links filter by stars and publication month until cleared', async () => {
  mount('/bookings-reviews?rating=3&period=2026-12', [
    ...items, { ...items[2], id: '704', rating: 3, guest: 'Sam' },
  ]);
  await screen.findByText('Alex');
  expect(metric('Total reviews')).toHaveTextContent('1');
  expect(screen.queryByText('Sam')).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Rating' })).toHaveTextContent('3 stars');
  expect(screen.getByRole('combobox', { name: 'Publication Period' })).toHaveTextContent('Dec 2026');
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(metric('Total reviews')).toHaveTextContent('4');
});
