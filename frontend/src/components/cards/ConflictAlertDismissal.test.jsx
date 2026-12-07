import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api';
import DashboardAlertCenterCard from './DashboardAlertCenterCard';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
const key = `booking-conflict:42:date_mismatch:${'a'.repeat(32)}`;
const conflict = { id: 'booking-ical-conflict-42', occurrenceKey: key, type: 'booking-ical-conflict', bookingId: 42, unitName: 'Synthetic Unit', guestName: 'Owner stay', bookingSource: 'Private', conflictType: 'date_mismatch', bookingCheckIn: '2026-11-01', bookingCheckOut: '2026-11-05' };

beforeEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/dashboard/alerts' ? { serviceAlerts: [], reservationAlerts: [conflict] } : { states: {} } }));
});

test('conflict X waits for a shared save, reports failure and succeeds on retry', async () => {
  render(<DashboardAlertCenterCard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Conflictos de Reservas (1)' }));
  api.post.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss alert' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar');
  expect(screen.getByRole('button', { name: 'Dismiss alert' })).toBeInTheDocument();
  const states = { [key]: { dismissedAt: '2026-11-30', readAt: null } };
  api.post.mockResolvedValue({ data: { states } });
  api.get.mockResolvedValue({ data: { states } });
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss alert' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Dismiss alert' })).not.toBeInTheDocument());
  expect(api.post).toHaveBeenCalledWith('/api/alert-states', { action: 'dismiss', keys: [key] });
  expect(localStorage.getItem('dashboard:dismissedAlerts')).toBeNull();
});

test.each(['/dashboard', '/manager-dashboard'])('Airbnb conflict Open returns to %s', async (path) => {
  const previousPath = window.location.href;
  window.history.replaceState(null, '', path);
  try {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/dashboard/alerts'
      ? { serviceAlerts: [], reservationAlerts: [{ ...conflict, bookingSource: 'Airbnb' }] }
      : { states: {} } }));
    render(<DashboardAlertCenterCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conflictos de Reservas (1)' }));
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href', `/bookings-ical?bookingId=42&from=${encodeURIComponent(path)}`
    );
  } finally {
    window.history.replaceState(null, '', previousPath);
  }
});
