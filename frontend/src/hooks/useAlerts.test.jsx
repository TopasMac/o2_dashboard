import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../api';
import useAlerts from './useAlerts';
import { legacyServiceKeys } from './useAlertStates';

jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn() }));

const key = 'service-payment:missing:internet:42:2026-11';
const service = { id: 'service-overdue-internet-42-202611', occurrenceKey: key, type: 'service-payment-overdue', service: 'Internet', unitId: 42, yearMonth: '2026-11' };
const conflict = { id: 'booking-ical-conflict-10', type: 'booking-ical-conflict' };

beforeEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
  api.get.mockResolvedValue({ data: { states: {} } });
});

test('loads database dismissals without browser storage and keeps read-only alerts visible', async () => {
  api.get.mockResolvedValue({ data: { states: { [key]: { dismissedAt: '2026-11-29', readAt: null } } } });
  const { result, unmount } = renderHook(() => useAlerts({ serverAlerts: [service, conflict] }));
  await waitFor(() => expect(result.current.alerts).toEqual([conflict]));
  unmount();
  api.get.mockResolvedValue({ data: { states: { [key]: { readAt: '2026-11-29', dismissedAt: null } } } });
  const { result: readResult } = renderHook(() => useAlerts({ serverAlerts: [service] }));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(readResult.current.alerts).toEqual([service]);
});

test('a failed dismissal remains visible and succeeds on retry without writing legacy storage', async () => {
  const { result } = renderHook(() => useAlerts({ serverAlerts: [service] }));
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  api.post.mockRejectedValueOnce(new Error('offline'));
  await act(async () => { expect(await result.current.dismissAlert(service.id)).toBe(false); });
  expect(result.current.alerts).toEqual([service]);
  expect(result.current.stateError).toMatch(/No se pudo guardar/);
  expect(localStorage.getItem('dashboard:dismissedAlerts')).toBeNull();
  const states = { [key]: { dismissedAt: '2026-11-29', readAt: null } };
  api.post.mockResolvedValueOnce({ data: { states } });
  api.get.mockResolvedValue({ data: { states } });
  await act(async () => { expect(await result.current.dismissAlert(service.id)).toBe(true); });
  await waitFor(() => expect(result.current.alerts).toEqual([]));
  expect(api.post).toHaveBeenLastCalledWith('/api/alert-states', { action: 'dismiss', keys: [key] });
});

test('legacy service dismissals require confirmation; conflicts retain their current behavior', async () => {
  localStorage.setItem('dashboard:dismissedAlerts', JSON.stringify(['service-due-soon-internet-42-202611', conflict.id]));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  const { result } = renderHook(() => useAlerts({ serverAlerts: [service, conflict] }));
  await waitFor(() => expect(result.current.legacyDismissalCount).toBe(1));
  expect(result.current.alerts).toEqual([service]);
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => { await result.current.importLegacyDismissals(); });
  expect(api.post).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  const states = { [key]: { dismissedAt: '2026-11-29', readAt: null } };
  api.post.mockResolvedValue({ data: { states } });
  api.get.mockResolvedValue({ data: { states } });
  await act(async () => { await result.current.importLegacyDismissals(); });
  await waitFor(() => expect(result.current.legacyDismissalCount).toBe(0));
  expect(result.current.alerts).toEqual([]);
  confirm.mockRestore();
});

test('a new month is visible and resolving the source condition removes the alert', async () => {
  api.get.mockResolvedValue({ data: { states: { [key]: { dismissedAt: '2026-11-29' } } } });
  const next = { ...service, id: 'service-overdue-internet-42-202612', occurrenceKey: key.replace('2026-11', '2026-12') };
  const { result, rerender } = renderHook(({ serverAlerts }) => useAlerts({ serverAlerts }), { initialProps: { serverAlerts: [service, next] } });
  await waitFor(() => expect(result.current.alerts).toEqual([next]));
  rerender({ serverAlerts: [] });
  expect(result.current.alerts).toEqual([]);
});

test('legacy parsing rejects corrupt entries and does not import unrelated dismissals', () => {
  localStorage.setItem('dashboard:dismissedAlerts', JSON.stringify([null, 3, conflict.id, 'service-overdue-internet-42-202613', 'cfe-missing-9-2026-11']));
  expect(legacyServiceKeys([])).toEqual(['service-payment:missing:cfe:9:2026-11']);
  localStorage.setItem('dashboard:dismissedAlerts', '{bad');
  expect(legacyServiceKeys([])).toEqual([]);
});
