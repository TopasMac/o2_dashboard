import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import theme from '../theme';
import api from '../api';
import HKTransactions from './HKTransactions';
import O2Transactions from './O2Transactions';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useLocation: () => ({ search: '' }), useNavigate: () => mockNavigate }), { virtual: true });
jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn(), delete: jest.fn() }, BACKEND_BASE: '' }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <div>{stickyHeader}{children}</div>);

beforeEach(() => jest.clearAllMocks());

test.each([
  ['HK', HKTransactions, '/api/hk-transactions', 11, 'labour'],
  ['Paired O2', O2Transactions, '/api/o2transactions', 11, 'labour'],
  ['O2', O2Transactions, '/api/o2transactions', 'shuttle-11', 'shuttle'],
])('%s transaction opens, edits and deletes its original allocation', async (_, Page, listPath, allocationId, lineType) => {
  const shuttle = lineType === 'shuttle';
  const category = shuttle ? { id: 23, name: 'Shuttle' } : { id: 2, name: 'Mantenimiento' };
  const unit = { id: 7, city: 'Tulum', name: 'Synthetic unit' };
  let line = { id: allocationId, lineType, transactionCode: 'TEST-TX', date: '2026-12-10', categoryId: category.id,
    allocationTarget: listPath === '/api/o2transactions' && !shuttle ? 'Owners2' : 'Client', paid: '50.00', charged: '75.00', description: 'From allocation', notes: 'Test' };
  api.get.mockImplementation(async path => {
    if (path === '/api/service-jobs/5') return { data: { job: { id: 5, unit, category, description: 'Test job', allocations: [line] } } };
    if (path === '/api/service-jobs/options') return { data: { allocationCategories: [category] } };
    if (path === listPath) {
      const rows = line ? [{ ...line, id: listPath === '/api/o2transactions' ? 99 : 11, serviceJobId: 5, allocationId, unitLabel: unit.name, category }] : [];
      return { data: listPath === '/api/o2transactions' ? { member: rows } : rows };
    }
    return { data: {} };
  });
  api.put.mockImplementation(async (_, values) => ({ data: { allocation: (line = { ...line, ...values }) } }));
  api.delete.mockImplementation(async () => { line = null; });
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}><Page /></LocalizationProvider></ThemeProvider>);
  const code = await screen.findByRole('button', { name: 'TEST-TX' });
  expect(code).toHaveAccessibleDescription('Service job allocation');
  expect(code.lastElementChild.tagName.toLowerCase()).toBe('svg');
  fireEvent.click(code);
  let description = await screen.findByRole('textbox', { name: 'Description' });
  expect(description).toHaveValue('From allocation');
  fireEvent.change(description, { target: { value: 'Revised' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.put).toHaveBeenCalledWith('/api/service-jobs/5/allocations', expect.objectContaining({ allocationId, description: 'Revised' }));
  fireEvent.click(screen.getByRole('button', { name: 'TEST-TX' }));
  description = await screen.findByRole('textbox', { name: 'Description' });
  expect(description).toHaveValue('Revised');
  fireEvent.click(screen.getByRole('button', { name: 'Delete', exact: true }));
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete allocation?' })).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByText('TEST-TX')).not.toBeInTheDocument());
  expect(api.delete).toHaveBeenCalledWith(`/api/service-jobs/5/allocations/${allocationId}`);
});

test('a standalone linked expense opens the matching HK editor', async () => {
  api.get.mockImplementation(async path => ({ data: path === '/api/o2transactions' ? {
    member: [{ id: 72, transactionCode: 'O2PAIR', hkTransactionId: 15, categoryName: 'Servicios Externos' }],
  } : {} }));
  render(<ThemeProvider theme={theme}><O2Transactions /></ThemeProvider>);
  const code = await screen.findByRole('button', { name: 'O2PAIR' });
  expect(code).toHaveAccessibleDescription('Linked HK transaction');
  fireEvent.click(code);
  expect(mockNavigate).toHaveBeenCalledWith('/hk-transactions?editId=15');
});
