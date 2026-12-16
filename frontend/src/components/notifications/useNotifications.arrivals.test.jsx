import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../../api';
import useNotifications from './useNotifications';
jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
let active;
let archived;
const item = (id, extras = {}) => ({ id, notification_type: 'review_received', read_at: null, ...extras });
const poll = async () => act(async () => { jest.advanceTimersByTime(10000); });

beforeEach(() => {
  jest.useFakeTimers(); active = [item(1)]; archived = [];
  api.get.mockReset(); api.post.mockReset();
  api.get.mockImplementation(async (_url, { params }) => ({ data: {
    items: active.slice((params.page - 1) * params.limit, params.page * params.limit), total: active.length,
    latest_id: Math.max(0, ...active.map((n) => n.id), ...archived.map((n) => n.id)), unread_count: active.filter((n) => !n.read_at).length,
  } }));
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test('baseline is silent; new arrivals queue once and dismissing leaves unread state unchanged', async () => {
  const { result } = renderHook(() => useNotifications(false, 'active'));
  await waitFor(() => expect(result.current.unreadCount).toBe(1));
  expect(result.current.arrivals).toEqual([]);
  active.unshift(item(2)); await poll();
  expect(result.current.arrivals.map((n) => n.id)).toEqual([2]);
  expect(result.current.unreadCount).toBe(2);
  await poll(); expect(result.current.arrivals).toHaveLength(1);
  act(() => result.current.dismissArrival()); await poll();
  expect(result.current.arrivals).toEqual([]);
  expect(active[0].read_at).toBeNull(); expect(api.post).not.toHaveBeenCalled();
});

test('restoring an archived old item and marking an old item unread do not replay banners', async () => {
  archived = [item(4)];
  const { result } = renderHook(() => useNotifications(false, 'active'));
  await waitFor(() => expect(result.current.unreadCount).toBe(1));
  active.unshift(archived.pop()); await poll();
  expect(result.current.arrivals).toEqual([]);
  active.unshift(item(5, { read_at: '2026-12-04T00:00:00Z' })); await poll();
  expect(result.current.arrivals).toEqual([]);
});

test('bursts spanning multiple pages are queued in arrival order without dropping events', async () => {
  const { result } = renderHook(() => useNotifications(false, 'active'));
  await waitFor(() => expect(result.current.unreadCount).toBe(1));
  active = Array.from({ length: 29 }, (_, i) => item(29 - i)); await poll();
  expect(result.current.arrivals.map((n) => n.id)).toEqual(Array.from({ length: 28 }, (_, i) => i + 2));
  expect(api.get).toHaveBeenCalledWith('/api/notifications', { params: { view: 'active', page: 2, limit: 25 } });
});

test('a failed initial request does not replay the existing inbox on recovery', async () => {
  api.get.mockRejectedValueOnce(new Error('Synthetic failure'));
  const { result } = renderHook(() => useNotifications(false, 'active'));
  await waitFor(() => expect(result.current.error).not.toBeNull()); await poll();
  expect(result.current.arrivals).toEqual([]);
  active.unshift(item(2)); await poll(); expect(result.current.arrivals).toHaveLength(1);
});

test('new inserts during paged detection cannot hide the end of the original burst', async () => {
  const { result } = renderHook(() => useNotifications(false, 'active'));
  await waitFor(() => expect(result.current.unreadCount).toBe(1));
  active = Array.from({ length: 29 }, (_, i) => item(29 - i));
  const baseGet = api.get.getMockImplementation();
  let inserted = false;
  api.get.mockImplementation(async (...args) => {
    if (args[1].params.page === 2 && !inserted) {
      inserted = true;
      active = [...Array.from({ length: 60 }, (_, i) => item(89 - i)), ...active];
    }
    return baseGet(...args);
  });
  await poll();
  expect(result.current.arrivals.map((n) => n.id)).toEqual(Array.from({ length: 28 }, (_, i) => i + 2));
  await poll();
  expect(result.current.arrivals.map((n) => n.id)).toEqual(Array.from({ length: 88 }, (_, i) => i + 2));
});

test('a net update refreshes the same loaded payment without queuing an arrival', async () => {
  active = [item(1, { notification_type: 'payment_received', payload: {} })];
  const { result } = renderHook(() => useNotifications(true, 'active'));
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  active[0] = { ...active[0], payload: { stripe_complete: true, net_amount: 0 } };
  await poll();
  expect(result.current.items[0].payload.net_amount).toBe(0);
  expect(result.current.arrivals).toEqual([]);
});

test('two open sessions synchronize reads and archives in both directions, including older pages', async () => {
  active = Array.from({ length: 27 }, (_, i) => item(27 - i));
  api.post.mockImplementation(async (_, { action, ids }) => {
    if (action === 'read') active = active.map(row => ids.includes(row.id) ? { ...row, read_at: '2026-12-16T00:00:00Z' } : row);
    if (action === 'archive') {
      archived.push(...active.filter(row => ids.includes(row.id)));
      active = active.filter(row => !ids.includes(row.id));
    }
  });
  const desktop = renderHook(() => useNotifications(true, 'active')).result;
  const mobile = renderHook(() => useNotifications(true, 'active')).result;
  await waitFor(() => expect(mobile.current.items).toHaveLength(25));
  await act(async () => { await desktop.current.loadMore(); await mobile.current.loadMore(); });
  const row = (session, id) => session.current.items.find(entry => entry.id === id);
  await act(async () => { await mobile.current.markRead([1]); });
  await poll();
  expect(row(desktop, 1).read_at).toBeTruthy();
  expect(desktop.current.unreadCount).toBe(26);
  await act(async () => { await desktop.current.markRead([27]); });
  await poll();
  expect(row(mobile, 27).read_at).toBeTruthy();
  await act(async () => { await mobile.current.changeArchive(1, 'archive'); });
  await poll();
  expect(row(desktop, 1)).toBeUndefined();
  expect(desktop.current.items).toHaveLength(26);
  expect(desktop.current.unreadCount).toBe(25);
  await act(async () => { await desktop.current.changeArchive(27, 'archive'); });
  await poll();
  expect(row(mobile, 27)).toBeUndefined();
  expect(mobile.current.total).toBe(25);
  expect(mobile.current.arrivals).toEqual([]);
  expect(api.post).toHaveBeenCalledTimes(4);
});
