import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../api';
import useAlerts from './useAlerts';
import { legacyServiceKeys, legacyConflictKeys } from './useAlertStates';

jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn() }));

const key = 'service-payment:missing:internet:42:2026-11';
const service = { id: 'service-overdue-internet-42-202611', occurrenceKey: key, type: 'service-payment-overdue', service: 'Internet', unitId: 42, yearMonth: '2026-11' };
const conflictKey = `booking-conflict:10:date_mismatch:${'a'.repeat(32)}`;
const conflict = { id: 'booking-ical-conflict-10', type: 'booking-ical-conflict', occurrenceKey: conflictKey, bookingSource: 'Private', conflictType: 'date_mismatch' };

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

test('legacy service dismissals require confirmation; unpaid reservations retain their current behavior', async () => {
  const unpaid = { id: 'booking-unpaid-10', type: 'booking-unpaid' };
  localStorage.setItem('dashboard:dismissedAlerts', JSON.stringify(['service-due-soon-internet-42-202611', unpaid.id]));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  const { result } = renderHook(() => useAlerts({ serverAlerts: [service, unpaid] }));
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

test('conflict legacy import is explicit and acknowledges only the current evidence', async () => {
  localStorage.setItem('dashboard:dismissedAlerts', JSON.stringify([conflict.id, 'booking-ical-conflict-99']));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  const { result } = renderHook(() => useAlerts({ serverAlerts: [conflict] }));
  await waitFor(() => expect(result.current.legacyDismissalCount).toBe(1));
  expect(result.current.alerts).toEqual([conflict]);
  expect(legacyConflictKeys([conflict])).toEqual([conflictKey]);
  expect(legacyConflictKeys([{ ...conflict, conflictType: 'overlap' }])).toEqual([]);
  expect(legacyConflictKeys([{ ...conflict, icalCheckIn: '2026-11-02' }])).toEqual([]);
  await act(async () => { await result.current.importLegacyDismissals(); });
  expect(api.post).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  const states = { [conflictKey]: { dismissedAt: '2026-11-30', readAt: null } };
  api.post.mockResolvedValue({ data: { states } });
  api.get.mockResolvedValue({ data: { states } });
  await act(async () => { await result.current.importLegacyDismissals(); });
  await waitFor(() => expect(result.current.alerts).toEqual([]));
  expect(api.post).toHaveBeenCalledWith('/api/alert-states', { action: 'dismiss', keys: [conflictKey] });
  expect(localStorage.getItem('dashboard:dismissedAlerts')).toContain(conflict.id);
  confirm.mockRestore();
});

test('conflict database dismissal survives a browser-storage reset; changed evidence appears again', async () => {
  const states = { [conflictKey]: { dismissedAt: '2026-11-30', readAt: null } };
  api.get.mockResolvedValue({ data: { states } });
  const { result, rerender } = renderHook(({ serverAlerts }) => useAlerts({ serverAlerts }), { initialProps: { serverAlerts: [conflict] } });
  await waitFor(() => expect(result.current.alerts).toEqual([]));
  const changed = { ...conflict, occurrenceKey: conflictKey.replace('a'.repeat(32), 'b'.repeat(32)) };
  rerender({ serverAlerts: [changed] });
  expect(result.current.alerts).toEqual([changed]);
  rerender({ serverAlerts: [] });
  expect(result.current.alerts).toEqual([]);
});

test.each(['history', 'tab'])('rechecks unpaid reservations on return via %s without dismissing other alerts', async mode => {
  const unpaid = { id: 'booking-unpaid-10', type: 'booking-unpaid' };
  let paid = false;
  const dashboard = '/api/dashboard/alerts';
  api.get.mockImplementation(async url => ({ data: url === dashboard
    ? { reservationAlerts: paid ? [conflict] : [unpaid, conflict], serviceAlerts: [service] }
    : { states: {} } }));
  const { result, unmount } = renderHook(() => useAlerts());
  await waitFor(() => expect(result.current.alerts).toEqual([service, unpaid, conflict]));
  paid = true;
  const resume = () => mode === 'history'
    ? window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    : document.dispatchEvent(new Event('visibilitychange'));
  await act(async () => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    resume();
  });
  expect(result.current.alerts).toEqual([service, conflict]);
  expect(api.post).not.toHaveBeenCalled();
  unmount();
  resume();
  expect(api.get.mock.calls.filter(([url]) => url === dashboard)).toHaveLength(2);
});

test('a pre-navigation response cannot restore a resolved unpaid alert', async () => {
  let finishOld;
  const oldResponse = new Promise(resolve => { finishOld = resolve; });
  let requests = 0;
  api.get.mockImplementation(async url => {
    if (url !== '/api/dashboard/alerts') return { data: { states: {} } };
    if (++requests === 1) return oldResponse;
    return { data: { reservationAlerts: [conflict] } };
  });
  const { result } = renderHook(() => useAlerts());
  await act(async () => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  expect(requests).toBe(2);
  expect(result.current.alerts).toEqual([conflict]);
  await act(async () => {
    finishOld({ data: { reservationAlerts: [{ id: 'booking-unpaid-10', type: 'booking-unpaid' }] } });
  });
  expect(result.current.alerts).toEqual([conflict]);
});
