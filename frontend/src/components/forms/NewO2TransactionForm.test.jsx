import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import NewO2TransactionForm from './NewO2TransactionForm';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('../../api', () => ({ get: async () => ({ data: [
  { id: 55, name: 'Mixed', type: 'Both', allowO2: true },
  { id: 22, name: 'Cash Advance', type: 'Gasto', allowO2: true },
] }) }));

test('dashboard labels and category-dependent transaction fields', async () => {
  render(<NewO2TransactionForm formId="homepage-o2-form" />);
  await screen.findByRole('option', { name: 'Mixed' });
  for (const label of ['Date', 'Centre', 'Category', 'Type', 'Description', 'Amount', 'Notes']) {
    expect(screen.getByLabelText(label)).toBeVisible();
  }
  expect(screen.getByText('No file chosen')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Attach file', { selector: 'input' }), { target: { files: [new File(['test'], 'receipt.pdf')] } });
  expect(screen.getByText('receipt.pdf')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: '55' } });
  expect(screen.getByLabelText('Paid')).toBeVisible();
  expect(screen.getByLabelText('Charged')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Centre'), { target: { value: 'Housekeepers' } });
  expect(screen.getByLabelText('Category')).toHaveValue('22');
  expect(screen.getByLabelText('Type')).toHaveValue('Gasto');
});
