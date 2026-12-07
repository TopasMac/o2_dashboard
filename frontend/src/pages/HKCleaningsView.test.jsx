import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import HKCleaningsView from './HKCleaningsView';
import api from '../api';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';

jest.mock('../api', () => ({ get: jest.fn() }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <div>{stickyHeader}{children}</div>);
jest.mock('../components/common/AppDrawer', () => ({ open, title }) => open ? <div>{title}</div> : null);
jest.mock('../components/forms/HKCleaningsEditFormRHF', () => () => null);
jest.mock('../components/forms/HKCleaningsNewFormRHF', () => () => null);
jest.mock('../components/forms/HKCleaningsTablePage/HKCleaningsRateForm', () => () => null);

const currentMonth = new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Cancun', year: 'numeric', month: '2-digit' }).format(new Date());

test('keeps cancelled cleanings visible and filters them despite their retained Reported state', async () => {
  api.get.mockImplementation(async (url) => ({ data: { ok: true, data: url === '/api/hk-cleanings' ? [
    { id: 42, unit_name: 'Cancelled Unit', unit_city: 'Tulum', checkout_date: currentMonth + '-23', status: 'cancelled', report_status: 'reported' },
    { id: 43, unit_name: 'Active Unit', unit_city: 'Tulum', checkout_date: currentMonth + '-23', status: 'done', report_status: 'reported' },
    { id: 44, checkout_date: currentMonth + '-23', status: 'pending' },
    { id: 45, checkout_date: currentMonth + '-23', status: 'done' },
  ] : [] } }));
  render(<ThemeProvider theme={theme}><HKCleaningsView /></ThemeProvider>);
  const row = (await screen.findByText('Cancelled Unit')).closest('tr');
  expect(screen.getByText('Pending')).toHaveStyle({ color: '#a16207' });
  expect(screen.getByText('Done')).toHaveStyle({ color: '#1e6f68' });
  expect(screen.getByText('Reported')).toHaveStyle({ color: '#1976d2' });
  expect(within(row).getByText('Cancelled')).toHaveStyle({ color: '#D9534F' });
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Status' }), { key: 'ArrowDown' });
  expect(screen.getAllByRole('option').at(-1)).toHaveTextContent('Cancelled');
  fireEvent.click(screen.getByRole('option', { name: 'Cancelled' }));
  expect(screen.getByText('Cancelled Unit')).toBeInTheDocument();
  expect(screen.queryByText('Active Unit')).not.toBeInTheDocument();
});

test('defaults to the current month, clears to all months, combines toolbar filters and opens the existing drawers', async () => {
  const rows = [
    { id: 1, unit_name: 'Coral', unit_city: 'Tulum', checkout_date: currentMonth + '-01', cleaning_type: 'extra', status: 'pending', bill_to: 'GUEST', charged_fee: 123.45 },
    { id: 2, unit_name: 'Coral', unit_city: 'Tulum', checkout_date: '2030-12-01', cleaning_type: 'checkout', status: 'pending' },
  ];
  api.get.mockImplementation(async url => ({ data: { ok: true, data: url === '/api/hk-cleanings' ? rows : [] } }));
  render(<ThemeProvider theme={theme}><HKCleaningsView /></ThemeProvider>);
  await screen.findByText('Showing 1 of 1');
  const typeCell = screen.getByText('Extra').closest('td');
  expect(within(typeCell).getByText('Guest')).toBeVisible();
  expect(screen.getByText('Charged 123,45').closest('td')).toHaveTextContent('Paid —');
  const month = screen.getByRole('textbox', { name: 'Month' });
  fireEvent.change(month, { target: { value: '2030-12' } });
  fireEvent.keyDown(month, { key: 'Enter' });
  expect(screen.getByText('01-12-2030')).toBeVisible();
  fireEvent.click(screen.getByTitle('Clear month filter'));
  expect(screen.getByText('Showing 2 of 2')).toBeVisible();
  expect(api.get).toHaveBeenCalledWith('/api/hk-cleanings', { params: { pageSize: 0, sort: 'checkout_date', dir: 'desc' } });
  expect(screen.getByRole('heading', { name: 'Cleanings Table' })).toBeVisible();
  expect(screen.getAllByRole('combobox')).toHaveLength(3);
  for (const [label, value] of [['Unit', 'Tulum'], ['Status', 'Pending'], ['Type', 'extra']]) {
    fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
    fireEvent.click(screen.getByRole('option', { name: value }));
  }
  expect(screen.getByText('Showing 1 of 2')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(screen.getByText('Showing 2 of 2')).toBeVisible();
  const actions = within(screen.getByRole('group', { name: 'Table actions' })).getAllByRole('button');
  expect(actions.map(button => button.textContent)).toEqual(['Units & Fees', '+ New Cleaning']);
  fireEvent.click(actions[0]);
  expect(await screen.findByText('Active Units & Fees')).toBeVisible();
  fireEvent.click(actions[1]);
  expect(screen.getByText('Add Cleaning')).toBeVisible();
});

test('shows charged minus paid only for reported rows and colors negative balances red', async () => {
  const statuses = ['reported', 'reported', 'reported', 'pending', 'done', 'needs_review', 'cancelled'];
  const rows = statuses.map((status, i) => ({
    id: i + 1, unit_name: `Unit ${i}`, unit_city: 'Tulum', checkout_date: currentMonth + '-01',
    status: status === 'cancelled' ? 'cancelled' : 'done', display_status: status,
    report_status: 'reported', charged_fee: 100, real_cleaning_cost: [125, 75, 100][i] ?? 120,
  }));
  api.get.mockResolvedValue({ data: { ok: true, data: rows } });
  render(<ThemeProvider theme={theme}><HKCleaningsView /></ThemeProvider>);
  await screen.findByText('Showing 7 of 7');
  const balanceIndex = screen.getAllByRole('columnheader').findIndex(cell => cell.textContent === 'Balance');
  rows.forEach((_, i) => {
    const row = screen.getByText(`Unit ${i}`).closest('tr');
    const balance = within(row).getAllByRole('cell')[balanceIndex];
    if (i >= 3) expect(balance.textContent.trim()).toBe('');
    else {
      const amount = within(balance).getByText(['-25,00', '25,00', '0,00'][i]);
      if (i === 0) expect(amount).toHaveStyle({ color: theme.hausin.colors.danger });
      else expect(amount).not.toHaveStyle({ color: theme.hausin.colors.danger });
    }
  });
});

test('renders every cleaning in the selected checkout month in a single table', async () => {
  const rows = Array.from({ length: 32 }, (_, i) => ({
    id: i + 1, unit_name: `Cleaning ${i + 1}`, checkout_date: i === 31 ? '2015-03-01' : '2015-02-15',
  }));
  api.get.mockResolvedValue({ data: { ok: true, data: rows } });
  render(<ThemeProvider theme={theme}><HKCleaningsView /></ThemeProvider>);
  const month = screen.getByRole('textbox', { name: 'Month' });
  fireEvent.change(month, { target: { value: '2015-02' } });
  fireEvent.keyDown(month, { key: 'Enter' });
  await screen.findByText('Showing 31 of 31');
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(32);
  expect(screen.getByText('Cleaning 31')).toBeInTheDocument();
  expect(screen.queryByText('Cleaning 32')).toBeNull();
  expect(screen.queryByRole('button', { name: /next page/i })).toBeNull();
});

test('sorts the selected month in either direction using the Reservation header', async () => {
  const rows = ['29', '12', '02'].map((day, id) => ({
    id: id + 1, unit_name: 'Coral', checkout_date: '2024-02-' + day,
  }));
  api.get.mockResolvedValue({ data: { ok: true, data: rows } });
  render(<ThemeProvider theme={theme}><HKCleaningsView /></ThemeProvider>);
  const month = screen.getByRole('textbox', { name: 'Month' });
  fireEvent.change(month, { target: { value: '2024-02' } });
  fireEvent.keyDown(month, { key: 'Enter' });
  await screen.findByText('Showing 3 of 3');
  const firstRow = () => within(screen.getByRole('table')).getAllByRole('row')[1];
  const header = screen.getByRole('columnheader', { name: /Reservation/ });
  expect(firstRow()).toHaveTextContent('29-02-2024');
  fireEvent.click(within(header).getByRole('button', { name: 'Earliest checkout first' }));
  expect(header).toHaveAttribute('aria-sort', 'ascending');
  expect(firstRow()).toHaveTextContent('02-02-2024');
  fireEvent.click(within(header).getByRole('button', { name: 'Latest checkout first' }));
  expect(header).toHaveAttribute('aria-sort', 'descending');
  expect(firstRow()).toHaveTextContent('29-02-2024');
});
