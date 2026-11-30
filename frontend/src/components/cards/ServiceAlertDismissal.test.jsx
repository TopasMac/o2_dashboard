import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api';
import DashboardAlertCenterCard from './DashboardAlertCenterCard';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
const key = 'service-payment:missing:internet:42:2026-11';
const service = { id: 'service-overdue-internet-42-202611', occurrenceKey: key, type: 'service-payment-overdue', service: 'Internet', unitId: 42, unitName: 'Synthetic Unit', yearMonth: '2026-11', deadline: 1 };

beforeEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/dashboard/alerts' ? { serviceAlerts: [service], reservationAlerts: [] } : { states: {} } }));
});

test('service alert X reports failed saves and only hides after a successful retry', async () => {
  render(<DashboardAlertCenterCard />);
  api.post.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(await screen.findByRole('button', { name: 'Dismiss alert' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar');
  expect(screen.getByRole('button', { name: 'Dismiss alert' })).toBeInTheDocument();
  const states = { [key]: { dismissedAt: '2026-11-30', readAt: null } };
  api.post.mockResolvedValue({ data: { states } });
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/dashboard/alerts' ? { serviceAlerts: [], reservationAlerts: [] } : { states } }));
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss alert' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Dismiss alert' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Pagos de Servicios (0)' })).toBeInTheDocument();
  expect(api.post).toHaveBeenLastCalledWith('/api/alert-states', { action: 'dismiss', keys: [key] });
});

test('offers a confirmed import without silently hiding legacy service alerts', async () => {
  localStorage.setItem('dashboard:dismissedAlerts', JSON.stringify([service.id]));
  render(<DashboardAlertCenterCard />);
  expect(await screen.findByRole('button', { name: 'Importar descartes de este navegador (1)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Dismiss alert' })).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
});
