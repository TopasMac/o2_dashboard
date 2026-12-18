import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import MonthSummaryCard, { currentMonth, summaryMetrics } from './MonthSummaryCard';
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
  await screen.findByText('$12,000');
  for (const { label } of summaryMetrics(period, 'all')) {
    expect(screen.getByRole('group', { name: label })).toHaveAttribute('title', label);
    expect(screen.queryByText(label)).toBeNull();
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
