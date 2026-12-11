import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CancelledBookingWarning from './CancelledBookingWarning';

import api from '../../api';
jest.mock('../../api', () => ({ put: jest.fn() }));

jest.mock('../forms/BookingEditDialog', () => ({ item, onSaved }) => <button onClick={onSaved}>Save booking {item.id}</button>);

test('no warning appears when there are no cancelled reservations with amounts', () => {
  const onSaved = jest.fn();
  render(<CancelledBookingWarning onSaved={onSaved} rows={[]} />);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('warning counts reviewed reservations and opens the selected booking', async () => {
  const onSaved = jest.fn();
  const view = checked => <CancelledBookingWarning onSaved={onSaved} rows={[{ id: 1, cancellation_commission_checked: checked, unit_name: 'Synthetic unit', confirmation_code: 'TEST123', guest_name: 'Test Guest', check_in: '2026-11-05', check_out: '2026-11-08', payout: 100, cleaning_fee: 0, commission_value: 20 }]} />;
  const { rerender } = render(view(false));
  expect(screen.getByRole('alert')).toHaveTextContent('Cancelled reservations with amounts: 1');
  expect(screen.getByText('0 checked · 1 unchecked')).toBeInTheDocument();
  expect(screen.getByText('Synthetic unit').tagName).toBe('STRONG');
  expect(screen.getByRole('alert')).toHaveTextContent('Synthetic unit · Test Guest');
  expect(screen.getByText('05-11-2026 → 08-11-2026')).toBeInTheDocument();
  expect(screen.getByRole('alert')).not.toHaveTextContent('TEST123');
  fireEvent.click(screen.getByText('Review reservations'));
  fireEvent.click(screen.getByRole('button', { name: 'Unchecked · include commission in Financial Results' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(api.put).toHaveBeenCalledWith('/api/reports/o2/cancelled-reservations/1/commission', { checked: true });
  rerender(view(true));
  expect(screen.getByText('1 checked · 0 unchecked')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { pressed: true }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(api.put).toHaveBeenLastCalledWith('/api/reports/o2/cancelled-reservations/1/commission', { checked: false });
  rerender(view(false));
  expect(screen.getByText('0 checked · 1 unchecked')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit booking' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save booking 1' }));
  expect(onSaved).toHaveBeenCalledTimes(3);
});
