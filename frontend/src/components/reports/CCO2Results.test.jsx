import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import CCO2Results from './CCO2Results';

jest.mock('../forms/BookingEditDialog', () => () => null);

test('drills into independent groups and refreshes amounts while retaining expansion', () => {
  const onEdit = jest.fn();
  const onAdd = jest.fn();
  const tx = { id: 9, type: 'Ingreso', category_name: 'Shuttle', cost_centre: 'Depot', description: 'Transfer', amount: 10 };
  const report = {
    commissionByCityUnits: [{ city: 'Tulum', units: [{ unit_id: 20, unit_name: 'Synthetic unit', amount: 80 }] },
      { city: 'Playa', units: [{ unit_id: 21, amount: 20 }] }],
    transactions: [tx, ...[50, 20, 15, 10, 4, 1].map((amount, i) => ({ type: 'Gasto', id: i + 1, category_name: 'Category ' + i, amount, description: 'Expense ' + i }))],
  };
  const view = () => <ThemeProvider theme={theme}><CCO2Results report={{ ...report }} month="2026-11" onEdit={onEdit} onAdd={onAdd} /></ThemeProvider>;
  const { rerender } = render(view());
  const button = name => screen.getByRole('button', { name });
  expect(screen.queryByText('Transfer')).toBeNull();
  fireEvent.click(button(/^Commissions/));
  expect(button(/^Tulum/)).toHaveAccessibleName(/80\.0%.*\$80\.00/);
  expect(button(/^Playa del Carmen/)).toHaveAccessibleName(/20\.0%.*\$20\.00/);
  fireEvent.click(button(/^Tulum/));
  fireEvent.click(button(/^Shuttle/));
  fireEvent.click(button(/^Depot/));
  fireEvent.click(button('Edit transaction 9'));
  expect(onEdit).toHaveBeenCalledWith(tx);
  expect(screen.getByText('Synthetic unit')).toBeVisible();
  fireEvent.click(button('Add transaction'));
  expect(onAdd).toHaveBeenCalled();
  const chart = within(screen.getByRole('region', { name: 'Expense distribution' }));
  expect(chart.getByText(/50.0%/)).toBeVisible();
  expect(chart.queryByText('Category 5')).toBeNull();
  fireEvent.click(button('Show all categories'));
  expect(chart.getByText('Category 5')).toBeVisible();
  fireEvent.click(button('Show less'));
  tx.amount = 30;
  rerender(view());
  expect(button(/^Shuttle/)).toHaveTextContent('$30.00');
  expect(screen.getByText('Transfer')).toBeVisible();
});
