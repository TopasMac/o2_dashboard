import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import HKTransactions from './HKTransactions';

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ search: '' }), useNavigate: () => jest.fn(),
}), { virtual: true });
jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn() }, BACKEND_BASE: '' }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <div>{stickyHeader}{children}</div>);
jest.mock('../components/common/AppDrawer', () => ({ children, open }) => open ? <div>{children}</div> : null);
jest.mock('../components/forms/HKTransactionEditFormRHF', () => () => <div>Edit transaction form</div>);
jest.mock('../components/forms/HKTransactionNewFormRHF', () => () => <div>New transaction form</div>);

jest.mock('../components/forms/MarkUpCalculatorFormRHF', () => () => <div>Markup calculator</div>);

test('searches historical HK transactions and opens the existing transaction actions', async () => {
  const rows = [
    { id: 1, transactionCode: 'HK-1', date: '2020-05-01', unitLabel: 'Coral', unitStatus: 'Inactive',
      city: 'Tulum', category: { name: 'Cleaning' }, description: 'Linen' },
    { id: 2, transactionCode: 'HK-2', date: '2020-05-02', unitLabel: 'Coral', unitStatus: 'Inactive',
      city: 'Tulum', category: { name: 'Cleaning' }, description: 'Soap' },
    { id: 3, transactionCode: 'HK-3', unitStatus: 'Alor' },
  ];
  api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('form-options') ? {} : rows }));
  render(<ThemeProvider theme={theme}><HKTransactions /></ThemeProvider>);
  await screen.findByText('Showing 1–2 of 2');
  expect(screen.getByRole('heading', { name: 'Housekeepers Transactions' })).toBeVisible();
  expect(screen.queryByLabelText('Month')).toBeNull();
  for (const [label, search, selected] of [
    ['Unit', 'tul', 'Tulum'], ['Category', 'cle', 'Cleaning'], ['Description', 'lin', 'Linen'],
  ]) {
    fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value: search } });
    fireEvent.click(screen.getByRole('option', { name: selected }));
  }
  expect(screen.getByText('Showing 1–1 of 1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'HK-1' }));
  expect(screen.getByText('Edit transaction form')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(screen.getByText('Showing 1–2 of 2')).toBeVisible();
  const actions = within(screen.getByRole('group', { name: 'Table actions' })).getAllByRole('button');
  expect(actions.map(button => button.textContent)).toEqual(['Markup', '+ New Transaction']);
  fireEvent.click(actions[0]);
  expect(screen.getByText('Markup calculator')).toBeVisible();
  fireEvent.click(actions[1]);
  expect(screen.getByText('New transaction form')).toBeVisible();
});

test('shows charged and paid together and marks only negative balances red', async () => {
  const amounts = [
    ['100.75', '125.25', '-24,50'],
    ['150', '25', '125,00'],
    ['20', '20', '0,00'],
    [null, '10', '-10,00'],
    [null, null, '—'],
  ];
  const rows = amounts.map(([charged, paid], i) => ({
    id: i + 1, transactionCode: `TX-${i}`, charged, paid,
  }));
  api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('form-options') ? {} : rows }));
  render(<ThemeProvider theme={theme}><HKTransactions /></ThemeProvider>);
  await screen.findByText('Showing 1–5 of 5');
  const firstRow = screen.getByText('TX-0').closest('tr');
  const amountsCell = within(firstRow).getByText('Paid 125,25').closest('td');
  expect(within(amountsCell).getByText('Charged 100,75')).toBeVisible();
  amounts.forEach(([, , expected], i) => {
    const row = screen.getByText(`TX-${i}`).closest('tr');
    const balance = within(row).getByText(expected);
    if (expected.startsWith('-')) expect(balance).toHaveStyle({ color: theme.hausin.colors.danger });
    else expect(balance).not.toHaveStyle({ color: theme.hausin.colors.danger });
  });
});

test('lists fixed cost centres alphabetically and groups current and legacy allocations', async () => {
  const targets = ['Owners2', 'HausIn', 'Unit', 'Housekeepers_Playa'];
  const rows = targets.map((allocationTarget, i) => ({
    id: i + 1, transactionCode: `HK-${i}`, allocationTarget, costCentre: 'HK_Tulum',
  }));
  api.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('form-options') ? {} : rows }));
  render(<ThemeProvider theme={theme}><HKTransactions /></ThemeProvider>);
  await screen.findByText('Showing 1–4 of 4');
  const filter = screen.getByRole('combobox', { name: 'Cost Centre' });
  fireEvent.keyDown(filter, { key: 'ArrowDown' });
  expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Client', 'Guest', 'HausIn', 'Housekeepers']);
  fireEvent.click(screen.getByRole('option', { name: 'HausIn' }));
  expect(screen.getByText('Showing 1–2 of 2')).toBeVisible();
  expect(screen.getByText('HK-0')).toBeVisible();
  expect(screen.getByText('HK-1')).toBeVisible();
});
