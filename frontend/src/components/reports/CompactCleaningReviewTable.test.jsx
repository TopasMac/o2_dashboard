import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import CompactCleaningReviewTable from './CompactCleaningReviewTable';

test('shows payer and one-line financial summary with signed difference colors', () => {
  const row = { id: 1, unit_name: 'Synthetic unit', service_date: '2026-12-04', cleaning_type: 'checkout', bill_to: 'OWNERS2', charged_cost: '100', cleaning_cost: '20', laundry_cost: '10', status: 'pending' };
  const { rerender } = render(<CompactCleaningReviewTable rows={[row]} saving={false} onSave={jest.fn()} />);
  expect(screen.getByText('O2')).toBeInTheDocument();
  expect(screen.getByText('Charged: $100.00')).toBeInTheDocument();
  expect(screen.getByText('Paid: $30.00')).toBeInTheDocument();
  expect(screen.getByText('Diff: $70.00')).toHaveStyle({ color: '#1E6F68' });
  expect(screen.getByText('Charged: $100.00').parentElement).toBe(screen.getByText('Diff: $70.00').parentElement);
  expect(screen.queryByText('Charged $100.00')).toBeNull();
  rerender(<CompactCleaningReviewTable rows={[{ ...row, charged_cost: '10', bill_to: 'CLIENT' }]} saving={false} onSave={jest.fn()} />);
  expect(screen.getByText('Client')).toBeInTheDocument();
  expect(screen.getByText('Diff: -$20.00')).toHaveStyle({ color: '#D9534F' });
});


test('zero amounts clear on focus without reporting; blur restores an untouched zero', () => {
  const row = { id: 1, service_date: '2026-12-04', cleaning_type: 'checkout', charged_cost: '100', cleaning_cost: '0.00', laundry_cost: '0', status: 'pending' };
  render(<CompactCleaningReviewTable rows={[row]} saving={false} onSave={jest.fn()} />);
  const paid = screen.getByLabelText('Paid for HK-1');
  const laundry = screen.getByLabelText('Laundry for HK-1');
  for (const input of [paid, laundry]) {
    fireEvent.focus(input);
    expect(input).toHaveValue(null);
    expect(screen.getByRole('combobox', { name: 'Status for HK-1' })).toHaveTextContent('Pending');
    fireEvent.blur(input);
    expect(input).toHaveValue(0);
  }
  fireEvent.focus(paid);
  fireEvent.change(paid, { target: { value: '25' } });
  fireEvent.blur(paid);
  fireEvent.focus(paid);
  expect(paid).toHaveValue(25);
});
