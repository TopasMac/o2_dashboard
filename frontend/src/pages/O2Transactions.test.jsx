import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import O2Transactions from './O2Transactions';

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ search: '' }), useNavigate: () => jest.fn(),
}), { virtual: true });
jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn() }, BACKEND_BASE: '' }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <div>{stickyHeader}{children}</div>);
jest.mock('../components/common/AppDrawer', () => ({ children, open }) => open ? <div>{children}</div> : null);
jest.mock('../components/forms/EditO2TransactionForm', () => () => <div>Edit transaction form</div>);
jest.mock('../components/forms/NewO2TransactionForm', () => () => <div>New transaction form</div>);

test('filters all months using the toolbar filters and preserves the transaction actions', async () => {
  const transactions = Array.from({ length: 26 }, (_, index) => ({
    id: index + 1, transactionCode: `TX-${index + 1}`, date: '2026-01-01',
    categoryName: 'Utilities', type: 'Gasto', description: 'Internet',
  }));
  transactions.push(
    { id: 27, transactionCode: 'FUTURE', date: '2099-12-31', categoryName: 'Utilities', type: 'Ingreso', description: 'Water', documentUrl: '/sample.pdf' },
    { id: 28, transactionCode: 'OTHER', date: '2026-01-01', categoryName: 'Supplies', description: 'Water' },
    { id: 29, private: true, categoryName: 'Private category', description: 'Private description' },
  );
  api.get.mockResolvedValue({ data: { member: transactions } });
  render(<ThemeProvider theme={theme}><O2Transactions /></ThemeProvider>);
  await screen.findByText('Showing 1–25 of 28');
  expect(screen.getByRole('heading', { name: 'HausIn Transactions' })).toBeVisible();
  expect(screen.queryByLabelText('Month')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  const category = screen.getByRole('combobox', { name: 'Category' });
  fireEvent.keyDown(category, { key: 'ArrowDown' });
  expect(screen.queryByRole('option', { name: 'Private category' })).toBeNull();
  fireEvent.click(screen.getByRole('option', { name: 'Utilities' }));
  expect(screen.getByText('Showing 1–25 of 27')).toBeVisible();
  expect(screen.getAllByRole('combobox').map(input => input.getAttribute('aria-label')))
    .toEqual(['Category', 'Type', 'Description']);
  const type = screen.getByRole('combobox', { name: 'Type' });
  fireEvent.keyDown(type, { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: 'Ingreso' }));
  expect(screen.getByText('Showing 1–1 of 1')).toBeVisible();
  const description = screen.getByRole('combobox', { name: 'Description' });
  fireEvent.change(description, { target: { value: 'wat' } });
  fireEvent.click(screen.getByRole('option', { name: 'Water' }));
  expect(screen.getByText('Showing 1–1 of 1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open document' }));
  expect(screen.getByTitle('Document preview')).toHaveAttribute('src', '/sample.pdf');
  fireEvent.click(screen.getByRole('button', { name: 'FUTURE' }));
  expect(screen.getByText('Edit transaction form')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(screen.getByText('Showing 1–25 of 28')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '+ New Transaction' }));
  expect(screen.getByText('New transaction form')).toBeInTheDocument();
});

test('shows the unit after the shuttle description and on its own for a blank description', async () => {
  api.get.mockResolvedValue({ data: { member: [
    { id: 1, description: 'Dee Return flight', shuttleUnitName: 'IT_001' },
    { id: 2, description: '', shuttleUnitName: 'IT_002' },
    { id: 3, description: 'Office supplies' },
  ] } });
  render(<ThemeProvider theme={theme}><O2Transactions /></ThemeProvider>);
  expect(await screen.findByText('Dee Return flight · IT_001')).toBeVisible();
  expect(screen.getByText('IT_002')).toBeVisible();
  expect(screen.getByText('Office supplies')).toBeVisible();
});

test('shows income and expense types beneath their formatted amounts', async () => {
  api.get.mockResolvedValue({ data: { member: [
    { id: 1, type: 'Ingreso', amount: 1200, categoryName: 'Shuttle', costCentre: 'Owners2_Playa' },
    { id: 2, type: 'Gasto', amount: 75 },
  ] } });
  render(<ThemeProvider theme={theme}><O2Transactions /></ThemeProvider>);
  const income = await screen.findByText('1.200,00');
  expect(screen.getByText('Shuttle').nextElementSibling).toHaveTextContent('Playa');
  expect(screen.queryByRole('columnheader', { name: 'Cost Centre' })).toBeNull();
  expect(income.nextElementSibling).toHaveTextContent('Ingreso');
  expect(income).toHaveStyle({ color: theme.hausin.colors.primaryTeal });
  expect(screen.getByText('75,00').nextElementSibling).toHaveTextContent('Gasto');
  expect(screen.queryByRole('columnheader', { name: 'Type' })).toBeNull();
});

test('opens an attached AWS bill in a new tab without opening the document drawer', async () => {
  const documentUrl = 'https://console.aws.amazon.com/billing/home#/bills?year=2026&month=12';
  api.get.mockResolvedValue({ data: { member: [
    { id: 1, transactionCode: 'BILL', description: 'AWS', documentUrl },
  ] } });
  render(<ThemeProvider theme={theme}><O2Transactions /></ThemeProvider>);
  const link = await screen.findByRole('link', { name: 'Open AWS bill' });
  expect(link).toHaveAttribute('href', documentUrl);
  expect(link).toHaveAttribute('target', '_blank');
  fireEvent.click(link);
  expect(screen.queryByTitle('Document preview')).toBeNull();
  expect(screen.queryByText('Edit transaction form')).toBeNull();
});
