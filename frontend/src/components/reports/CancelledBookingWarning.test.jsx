import React from 'react';
import { render, screen } from '@testing-library/react';
import CancelledBookingWarning from './CancelledBookingWarning';

test('no warning appears when there are no cancelled reservations with amounts', () => {
  render(<CancelledBookingWarning rows={[]} />);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('warning identifies retained amounts as reviewable rather than invalid', () => {
  render(<CancelledBookingWarning rows={[{ id: 1, unit_name: 'Synthetic unit', confirmation_code: 'TEST123', check_in: '2026-11-05', check_out: '2026-11-08', payout: 100, cleaning_fee: 0, commission_value: 20 }]} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Cancelled reservations with amounts: 1');
  expect(screen.getByText(/Retained cancellation fees may be valid/)).toBeInTheDocument();
  expect(screen.getByText('Synthetic unit · TEST123')).toBeInTheDocument();
  expect(screen.getByText('05-11-2026 – 08-11-2026')).toBeInTheDocument();
  expect(screen.getByText('Payout: $100.00 · Commission: $20.00')).toBeInTheDocument();
});
