import { MemoryRouter } from 'react-router-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import MonthSummaryCard, { currentMonth, summaryMetrics } from './MonthSummaryCard';
jest.mock('react-router-dom', () => {
  const { TextEncoder, TextDecoder } = require('util');
  Object.assign(globalThis, { TextEncoder, TextDecoder });
  return jest.requireActual('../../../node_modules/react-router');
}, { virtual: true });
jest.mock('../../api', () => ({ get: jest.fn() }));
const period = { label: currentMonth(), reservations: 8, guests: 19, grossEarnings: 12000, commissions: 2000, commissionsPlaya: 1200, commissionsTulum: 800, netResult: 1500, occupancy: { overall: 0.8, playa: 0.9, tulum: 0.7 }, status: { past: 3, ongoing: 2, upcoming: 3 } };
const mount = () => render(<ThemeProvider theme={theme}><MonthSummaryCard /></ThemeProvider>);
beforeEach(() => { api.get.mockReset(); api.get.mockResolvedValue({ data: { periods: { selected: period } } }); });
test('uses Cancun month at the UTC year boundary', () => {
  expect(currentMonth(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12');
});
test('uses existing city values, keeps company net, and distinguishes missing values from zero', () => {
  const values = summaryMetrics(period, 'playa');
  expect(values.filter(item => item.label !== 'Reservations / Guests').map(item => item.value)).toEqual(['—', '90%', '—', '$1,200', '$1,500']);
  expect(summaryMetrics({ commissions: 100, commissionsPlaya: 8 }, 'playa')[4].share).toBe('08%');
  expect(summaryMetrics({ commissions: 0, commissionsPlaya: 0 }, 'playa')[4].value).toBe('$0');
  const { container } = render(summaryMetrics({ guests: 0 }, 'all')[1].value);
  expect(container).toHaveTextContent('— / 0');
});
test('loads current month, displays paired counts and supports year navigation', async () => {
  mount();
  await screen.findByText('$12,000');
  expect(screen.getAllByText('Playa', { exact: true })).toHaveLength(4);
  expect(screen.getByText('8 / 19')).toBeInTheDocument();
  expect(screen.getByText('90%')).toBeInTheDocument();
  expect(screen.getByText('Playa (60%)')).toBeInTheDocument();
  expect(screen.getByText('$1,200')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reservations breakdown' })).not.toBeInTheDocument();
  expect(screen.getByText('8 / 19').querySelectorAll('svg')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /^(All|Playa del Carmen|Tulum)$/ })).not.toBeInTheDocument();
  expect(screen.getByText('70%')).toBeInTheDocument();
  expect(screen.getByText('$1,500')).toBeInTheDocument();
  const month = screen.getByRole('textbox', { name: 'Month' });
  fireEvent.change(month, { target: { value: 'December 2026' } });
  fireEvent.blur(month);
  await waitFor(() => expect(month).toHaveValue('December 2026'));
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/month-summary?yearMonth=2027-01'));
  expect(screen.queryByText('$12,000')).not.toBeInTheDocument();
  expect(screen.queryByTitle('Clear month filter')).not.toBeInTheDocument();
});
test('failed requests show placeholders and offer retry', async () => {
  api.get.mockRejectedValueOnce(new Error('offline'));
  mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar');
  expect(screen.queryByText('$0')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('$12,000')).toBeInTheDocument();
});

test('compact dashboard shows icon totals and city values with accessible metric names', async () => {
  render(<ThemeProvider theme={theme}><MonthSummaryCard compact /></ThemeProvider>);
  await screen.findByText('$1,200');
  for (const label of ['Active Units', 'Gross Income', 'Net Result']) {
    expect(screen.queryByRole('group', { name: label })).toBeNull();
  }
  for (const label of ['Reservations / Guests', 'Occupancy', 'Commissions']) {
    expect(screen.getByRole('group', { name: label })).toHaveAttribute('title', label);
    expect(screen.getByText(label)).toBeVisible();
  }
  expect(screen.getByText('Playa (60%)')).toBeVisible();
  expect(screen.getByText('$800')).toBeVisible();
});

test('calendar resets to the current Cancún month without opening the picker', async () => {
  mount();
  await screen.findByText('$12,000');
  const reset = screen.getByRole('button', { name: 'Go to current month' });
  expect(reset).toBeDisabled();
  fireEvent.click(reset);
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  expect(reset).toBeEnabled();
  fireEvent.click(reset);
  expect(reset).toBeDisabled();
  expect(screen.queryByRole('menu')).toBeNull();
  await screen.findByText('$12,000');
  expect(api.get).toHaveBeenLastCalledWith('/api/month-summary?yearMonth=' + currentMonth());
});

test('shows received ratings with a heading and no city split and clears them on month change', async () => {
  const airbnbRatings = { average: 4.8, count: 50, byStar: { 5: 44, 4: 4, 3: 1, 2: 0, 1: 1 } };
  api.get.mockResolvedValueOnce({ data: { periods: { selected: { ...period, airbnbRatings } } } });
  render(<ThemeProvider theme={theme}><MonthSummaryCard compact /></ThemeProvider>);
  const average = await screen.findByText('4.80');
  const card = screen.getByRole('group', { name: 'Airbnb Reviews' });
  expect(card).toHaveTextContent('Reviews');
  expect(card).not.toHaveTextContent(/Month avg|Playa|Tulum/);
  expect(card.previousElementSibling).toHaveAccessibleName('Reservations / Guests');
  expect(card.nextElementSibling).toHaveAccessibleName('Occupancy');
  expect(average.previousElementSibling.tagName).toBe('svg');
  expect(card).toHaveTextContent('50');
  expect(card.querySelector('a')).toBeNull();
  for (const [stars, count] of Object.entries(airbnbRatings.byStar)) {
    expect(screen.getByLabelText(stars + (stars === '1' ? ' star' : ' stars'))).toHaveTextContent(String(count));
  }
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(card).not.toHaveTextContent('4.80');
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

test('no received reviews displays zero counts and no average', async () => {
  const airbnbRatings = { average: null, count: 0, byStar: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } };
  api.get.mockResolvedValueOnce({ data: { periods: { selected: { ...period, airbnbRatings } } } });
  mount();
  await screen.findByText('$12,000');
  const card = screen.getByRole('group', { name: 'Airbnb Reviews' });
  expect(card).toHaveTextContent('—');
  expect(card).not.toHaveTextContent('0.00');
  expect(screen.getByLabelText('Review count')).toHaveTextContent('0');
});

test('each star field links to Reviews for the selected publication month with access', async () => {
  const airbnbRatings = { average: 3, count: 1, byStar: { 5: 0, 4: 0, 3: 1, 2: 0, 1: 0 } };
  api.get.mockImplementation(async url => ({
    data: { periods: { selected: { ...period, label: url.split('yearMonth=')[1], airbnbRatings } } },
  }));
  render(<ThemeProvider theme={theme}><MemoryRouter><MonthSummaryCard compact canOpenReviews /></MemoryRouter></ThemeProvider>);
  await screen.findByRole('link', { name: '3 stars' });
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  await screen.findByRole('link', { name: '3 stars' });
  const month = api.get.mock.calls[1][0].split('yearMonth=')[1];
  expect(month).not.toBe(currentMonth());
  for (const stars of [5, 4, 3, 2, 1]) {
    expect(screen.getByRole('link', { name: stars === 1 ? '1 star' : stars + ' stars' }))
      .toHaveAttribute('href', `/bookings-reviews?rating=${stars}&period=${month}`);
  }
});
