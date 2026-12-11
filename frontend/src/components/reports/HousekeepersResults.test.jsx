import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import HousekeepersResults from './HousekeepersResults';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('../forms/HKTransactionEditFormRHF', () => ({ initialValues, onSave }) =>
  <button onClick={() => onSave({ id: initialValues.id, paid: 7 })}>Save existing HK transaction</button>);
jest.mock('../forms/HKTransactionNewFormRHF', () => ({ onSave, onSubmitComplete }) =>
  <button onClick={async () => { await onSave({ paid: 6 }); onSubmitComplete(); }}>Save new HK transaction</button>);
jest.mock('../forms/AllocationDialog', () => ({ LinkedAllocationDialog: () => null }));
jest.mock('./CleaningReviewDrawer', () => ({ review }) => <div role="dialog">{review.kind} {review.id}</div>);

test('uses independent category grouping, includes unspecified parties and reviews the selected warning', () => {
  const rows = [
    { source: 'transaction', id: 1, category: 'Maintenance', cost_centre: 'HK_Tulum', allocation_target: 'Owners2', paid: 7, charged: 9, description: 'Repair' },
    { source: 'transaction', id: 2, category: 'Maintenance', cost_centre: 'HK_Tulum', paid: 0, charged: 1 },
    { source: 'payroll', id: 1, category: 'HR', cost_centre: 'HK_General', paid: 10, charged: 0 },
  ];
  const report = { financialLines: rows, summary: { charged: 10, paid: 7, hr_amount: 10 },
    jobWarnings: [{ id: 4, date: '2026-11-09', status: 'done', description: 'Example service' }] };
  render(<ThemeProvider theme={theme}><HousekeepersResults month="2026-11" report={report} /></ThemeProvider>);
  const table = within(screen.getByRole('table', { name: 'Housekeepers financial breakdown' }));
  expect(screen.getByText('-70.0% margin')).toBeVisible();
  fireEvent.click(table.getByRole('button', { name: 'Maintenance' }));
  fireEvent.click(table.getByRole('button', { name: 'HR' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'Breakdown by for Maintenance' })).getByText('Billed to'));
  expect(table.getByText('HK_General')).toBeVisible();
  expect(table.getByText('Unspecified')).toBeVisible();
  fireEvent.click(table.getByText('HausIn'));
  expect(table.getByText('Repair')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Service Jobs/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Review all (1)' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Review Service Jobs (1)');
});

test('zero charges show an undefined margin and panels without outstanding work omit financial checks', () => {
  render(<ThemeProvider theme={theme}><HousekeepersResults month="2026-11" report={{}} /></ThemeProvider>);
  expect(screen.getByText('— margin')).toBeVisible();
  expect(screen.queryByText('Financial checks')).toBeNull();
});

test('standalone creation and editing use the HK endpoints and refresh without collapsing the category', async () => {
  const onSaved = jest.fn();
  const row = { id: 12, source: 'transaction', category: 'Repair', paid: 5, charged: 9 };
  api.get.mockImplementation(async url => ({ data: url.endsWith('/form-options') ? { units: [], categories: [] } : { id: 12, date: '2026-11-01' } }));
  api.put.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { id: 13 } });
  render(<ThemeProvider theme={theme}><HousekeepersResults month="2026-11" report={{ financialLines: [row] }} onSaved={onSaved} /></ThemeProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Repair' }));
  fireEvent.click(screen.getByRole('button', { name: 'Transactions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit transaction 12' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save existing HK transaction' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(api.put).toHaveBeenCalledWith('/api/hk-transactions/12', { id: 12, paid: 7 });
  fireEvent.click(await screen.findByRole('button', { name: 'Add transaction' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save new HK transaction' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(api.post).toHaveBeenCalledWith('/api/hk-transactions', { paid: 6 });
  expect(await screen.findByRole('button', { name: 'Edit transaction 12' })).toBeVisible();
});

test('Cleaning Results header sums both city results', () => {
  const summary = { playa_cleanings: { result: 6398 }, tulum_cleanings: { result: 302 } };
  render(<ThemeProvider theme={theme}><HousekeepersResults month="2026-11" report={{ summary }} /></ThemeProvider>);
  expect(screen.getByRole('heading', { name: /Cleaning Results/ })).toHaveTextContent('$6,700.00');
});
