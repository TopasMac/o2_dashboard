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

test('filters all months using both suggestions and preserves the transaction actions', async () => {
  const transactions = Array.from({ length: 26 }, (_, index) => ({
    id: index + 1, transactionCode: `TX-${index + 1}`, date: '2026-01-01',
    categoryName: 'Utilities', description: 'Internet',
  }));
  transactions.push(
    { id: 27, transactionCode: 'FUTURE', date: '2099-12-31', categoryName: 'Utilities', description: 'Water', documentUrl: '/sample.pdf' },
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
