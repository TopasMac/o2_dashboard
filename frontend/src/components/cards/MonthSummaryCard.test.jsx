import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
  expect(values.map((item) => item.value)).toEqual(['—', '—', '—', '90%', '—', '$1,200', '$1,500']);
  expect(summaryMetrics({ guests: 0 }, 'all')[2].value).toBe('0');
  expect(summaryMetrics({}, 'all').every((item) => item.value === '—')).toBe(true);
});
test('loads current month, exposes server status counts and preserves city across year navigation', async () => {
  mount();
  await screen.findByText('$12,000');
  fireEvent.click(screen.getByRole('button', { name: 'Reservations breakdown' }));
  const dialog = screen.getByRole('dialog', { name: 'Reservation status breakdown' });
  expect(within(dialog).getByText('Completed')).toBeInTheDocument();
  expect(within(dialog).getByText('2')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close breakdown' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tulum' }));
  expect(screen.getByText('70%')).toBeInTheDocument();
  expect(screen.getByText('$1,500')).toBeInTheDocument();
  const month = screen.getByRole('textbox', { name: 'Month' });
  fireEvent.change(month, { target: { value: 'December 2026' } });
  fireEvent.blur(month);
  await waitFor(() => expect(month).toHaveValue('December 2026'));
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/month-summary?yearMonth=2027-01'));
  expect(screen.getByRole('button', { name: 'Tulum' })).toHaveAttribute('aria-pressed', 'true');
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
