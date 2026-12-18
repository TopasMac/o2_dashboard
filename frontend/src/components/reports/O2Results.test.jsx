import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import ConsolidatedResults from './ConsolidatedResults';
import O2Results from './O2Results';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('../forms/AllocationDialog', () => ({ LinkedAllocationDialog: () => null }));
jest.mock('../../api', () => ({ get: jest.fn() }));
jest.mock('../layout/PageScaffold', () => ({ children }) => <main>{children}</main>);
jest.mock('../common/AppDrawer', () => ({ open, children }) => open ? children : null);
jest.mock('../forms/NewO2TransactionForm', () => ({ onSaved }) => <button onClick={onSaved}>Save new expense</button>);
jest.mock('../forms/EditO2TransactionForm', () => ({ id, onSaved }) => <button onClick={onSaved}>Save transaction {id}</button>);
jest.mock('../forms/BookingEditDialog', () => () => null);

test('both transaction form save callbacks reload the selected month and retain expanded expenses', async () => {
  let amount = 20;
  api.get.mockImplementation(async () => ({ data: { data: { transactions: [
    { id: 42, type: 'Gasto', category_name: 'Software', description: 'AWS', amount },
  ] } } }));
  render(<ThemeProvider theme={theme}><O2Results /></ThemeProvider>);
  expect(screen.getByRole('tab', { name: 'Consolidated' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'HausIn' }));
  const warning = await screen.findByRole('button', { name: /^Software expenses/ });
  fireEvent.click(warning);
  expect(screen.getAllByText('Missing expense')).toHaveLength(4);
  const group = screen.getByRole('button', { name: /^Software \$/ });
  const ownersCalls = () => api.get.mock.calls.map(([, { params }]) => params).filter(p => p.scope === 'owners2');
  const params = ownersCalls()[0];
  fireEvent.click(group);
  fireEvent.click(screen.getByRole('button', { name: 'Edit transaction 42' }));
  amount = 25;
  fireEvent.click(screen.getByRole('button', { name: 'Save transaction 42' }));
  await waitFor(() => expect(group).toHaveTextContent('$25.00'));
  fireEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
  amount = 30;
  fireEvent.click(screen.getByRole('button', { name: 'Save new expense' }));
  await waitFor(() => expect(group).toHaveTextContent('$30.00'));
  expect(group).toHaveAttribute('aria-expanded', 'true');
  expect(ownersCalls()).toEqual([params, params, params]);
});

test('Consolidated displays the booking month average above the review count', async () => {
  api.get.mockResolvedValue({ data: { commercial: {
    airbnbRatings: { average: 4.8, count: 15 }, occupancy: {}, gross: {}, arrivals: {},
  } } });
  render(<ThemeProvider theme={theme}><ConsolidatedResults month="2025-01" /></ThemeProvider>);
  const card = screen.getByRole('group', { name: 'Airbnb Rating' });
  await waitFor(() => expect(card).toHaveTextContent('Airbnb Rating4.80Reviews15'));
  expect(card).not.toHaveTextContent('Review rate');
});
