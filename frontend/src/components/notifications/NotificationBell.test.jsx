import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import NotificationBell, { notificationActionUrl } from './NotificationBell';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));

const example = (id, extras = {}) => ({ id, notification_type: 'review_received', title: 'Guest wrote a review',
  payload: { guest_name: `Synthetic Guest ${id}`, unit_name: `Synthetic_${id}`, booking_dates: '1–3 Dec' },
  message: 'Synthetic review event', action_url: `https://www.airbnb.com/hosting/reviews/${id}/edit`,
  action_label: 'Write review', received_at: '2026-12-04T06:00:00Z', read_at: null, archived_at: null, ...extras });
let rows;
let archived;
let observers;
function show() { return render(<ThemeProvider theme={theme}><NotificationBell /></ThemeProvider>); }
async function open() {
  const bell = screen.getByRole('button', { name: /^Notifications/ });
  bell.focus();
  fireEvent.click(bell);
  await screen.findByText('Synthetic Guest 1 · Synthetic_1 · 1–3 Dec');
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading notifications' })).not.toBeInTheDocument());
}
function expose(ids) {
  const obs = [...observers].reverse().find((o) => !o.disconnected && o.elements.size);
  expect(obs).toBeTruthy();
  act(() => obs.callback([...obs.elements].map((target) => ({ target, isIntersecting: ids.includes(Number(target.dataset.notificationId)), intersectionRatio: ids.includes(Number(target.dataset.notificationId)) ? 1 : 0 }))));
}

beforeEach(() => {
  rows = [example(1), example(2), example(3)]; archived = []; observers = [];
  global.IntersectionObserver = class {
    constructor(callback, options) { this.callback = callback; this.options = options; this.elements = new Set(); observers.push(this); }
    observe(el) { this.elements.add(el); }
    disconnect() { this.disconnected = true; }
  };
  api.get.mockReset(); api.post.mockReset();
  api.get.mockImplementation(async (_url, { params }) => {
    const data = params.view === 'archived' ? archived : rows;
    return { data: { items: data.slice((params.page - 1) * params.limit, params.page * params.limit), total: data.length, unread_count: rows.filter((r) => !r.read_at).length } };
  });
  api.post.mockImplementation(async (_url, { action, ids }) => {
    if (action === 'read') [...rows, ...archived].forEach((r) => { if (ids.includes(r.id)) r.read_at = '2026-12-04T06:01:00Z'; });
    if (action === 'archive') { archived.push(...rows.filter((r) => ids.includes(r.id))); rows = rows.filter((r) => !ids.includes(r.id)); }
    if (action === 'restore') { rows.push(...archived.filter((r) => ids.includes(r.id))); archived = archived.filter((r) => !ids.includes(r.id)); }
    return { data: { status: 'updated' } };
  });
});
afterEach(() => { delete global.IntersectionObserver; });

test('closed bell shows count; opening/fetching does not blanket-read the page, only visible rows are saved', async () => {
  show();
  await screen.findByRole('button', { name: 'Notifications, 3 unread' });
  expect(api.post).not.toHaveBeenCalled();
  await open();
  expect(api.post).not.toHaveBeenCalled();
  expose([1, 2]);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/notifications/state', { action: 'read', ids: [1, 2] }));
  await screen.findByLabelText('Notifications, 1 unread');
  expect(screen.getAllByRole('article')).toHaveLength(3);
  expect(screen.getAllByLabelText('Unread')).toHaveLength(1);
  expose([3]);
  await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/api/notifications/state', { action: 'read', ids: [3] }));
  expect(screen.queryByText('Mark as read')).not.toBeInTheDocument();
});

test('archive and restore retain the action link in Archived and never resolve the business action', async () => {
  show(); await open();
  const row = screen.getAllByRole('article')[0];
  const link = within(row).getByRole('link', { name: 'Write review' });
  expect(link).toHaveAttribute('target', '_blank'); expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Archive notification 1' }));
  await waitFor(() => expect(screen.queryByText('Synthetic Guest 1 · Synthetic_1 · 1–3 Dec')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name: 'Archived' }));
  await screen.findByText('Synthetic Guest 1 · Synthetic_1 · 1–3 Dec');
  expect(screen.getByRole('link', { name: 'Write review' })).toHaveAttribute('href', example(1).action_url);
  fireEvent.click(screen.getByRole('button', { name: 'Restore notification 1' }));
  await screen.findByText('No archived notifications');
  expect(api.post.mock.calls.map((call) => call[1].action)).toEqual(['archive', 'restore']);
});

test('failed archive preserves the notification and allows retry', async () => {
  show(); await open();
  api.post.mockRejectedValueOnce(new Error('Synthetic failure'));
  fireEvent.click(screen.getByRole('button', { name: 'Archive notification 1' }));
  await screen.findByRole('alert');
  expect(screen.getByText('Synthetic Guest 1 · Synthetic_1 · 1–3 Dec')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Archive notification 1' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Archive notification 1' }));
  await waitFor(() => expect(screen.queryByText('Synthetic Guest 1 · Synthetic_1 · 1–3 Dec')).not.toBeInTheDocument());
});

test('failed read retains unread state and stops automatic retries until Retry', async () => {
  show(); await open(); api.post.mockRejectedValueOnce(new Error('Synthetic failure'));
  expose([1]); await screen.findByRole('alert');
  expect(screen.getAllByLabelText('Unread')).toHaveLength(3);
  expect(api.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expose([1]);
  await waitFor(() => expect(screen.getAllByLabelText('Unread')).toHaveLength(2));
});

test('scrolling loads subsequent pages without reading hidden rows', async () => {
  rows = Array.from({ length: 27 }, (_, i) => example(i + 1));
  show(); await open(); expect(screen.getAllByRole('article')).toHaveLength(25);
  const list = screen.getByRole('tabpanel');
  Object.defineProperties(list, { scrollHeight: { value: 1000 }, scrollTop: { value: 850, writable: true }, clientHeight: { value: 100 } });
  fireEvent.scroll(list);
  await screen.findByText('Synthetic Guest 27 · Synthetic_27 · 1–3 Dec');
  expect(screen.getAllByRole('article')).toHaveLength(27);
  expect(api.post).not.toHaveBeenCalled();
});

test('unknown types have a fallback icon and unsafe links are not rendered', async () => {
  rows = [example(1, { notification_type: 'future_event', action_url: 'javascript:alert(1)' }), example(2, { notification_type: 'service_job_completed' })];
  show(); await open();
  expect(screen.getByTestId('notification-icon-default')).toBeInTheDocument();
  expect(screen.getByTestId('notification-icon-service_job_completed')).toBeInTheDocument();
  expect(within(screen.getAllByRole('article')[0]).queryByRole('link')).not.toBeInTheDocument();
  expect(notificationActionUrl('https://user:pass@example.com')).toBeNull();
});

test('older list responses cannot replace a newer tab selection', async () => {
  let complete;
  api.get.mockImplementation(async (_url, { params }) => {
    if (params.limit === 1) return { data: { unread_count: 3 } };
    if (params.view === 'active') return new Promise((resolve) => { complete = resolve; });
    return { data: { items: [], total: 0, unread_count: 3 } };
  });
  show(); fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  await waitFor(() => expect(complete).toBeDefined());
  fireEvent.click(screen.getByRole('tab', { name: 'Archived' }));
  await screen.findByText('No archived notifications');
  await act(async () => complete({ data: { items: [example(1)], total: 1, unread_count: 1 } }));
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});

test('hidden browser tabs do not mark rows read; visibility restores observation', async () => {
  show(); await open();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  expose([1]);
  expect(api.post).not.toHaveBeenCalled();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading notifications' })).not.toBeInTheDocument());
  expose([1]);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/notifications/state', { action: 'read', ids: [1] }));
});

test('tabs support keyboard navigation and Escape returns focus to the bell', async () => {
  show(); await open();
  const active = screen.getByRole('tab', { name: 'Active' });
  fireEvent.keyDown(active, { key: 'ArrowRight' });
  await screen.findByText('No archived notifications');
  expect(screen.getByRole('tab', { name: 'Archived' })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Archived' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('button', { name: /^Notifications/ })).toHaveFocus());
});

test.each([['normal', null], ['high', 'High'], ['critical', 'Critical']])('uses the agreed priority label for %s', async (priority, label) => {
  rows = [example(1, { priority })];
  show(); await open();
  const row = screen.getByRole('article');
  if (label) expect(within(row).getByText(label)).toBeInTheDocument();
  else {
    expect(within(row).queryByText('High')).not.toBeInTheDocument();
    expect(within(row).queryByText('Critical')).not.toBeInTheDocument();
  }
  expect(within(row).queryByText('Warning')).not.toBeInTheDocument();
});

test('published reviews show stars, stay/publication dates and a view-only Airbnb link', async () => {
  rows = [{ ...example(71), notification_type: 'review_published', title: 'New Airbnb Review', action_label: 'View review',
    message: 'Synthetic Review Guest left a 4-star review.', action_url: 'https://www.airbnb.com/progress/reviews/details/9900000000000000701',
    payload: { rating: 4, unit_id: null, unit_name: 'Synthetic_Review_Unit', guest_name: 'Synthetic Review Guest', review_date: '2026-11-29', check_in: '2026-11-11', check_out: '2026-11-15' } }];
  show(); fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  await screen.findByText('Synthetic_Review_Unit');
  expect(screen.getByRole('img', { name: '4 out of 5 stars' })).toBeInTheDocument();
  expect(screen.getByText('29 Nov 2026')).toBeInTheDocument();
  expect(screen.getByText('Stay: 11–15 Nov 2026')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View review' })).toHaveAttribute('href', rows[0].action_url);
  expect(screen.queryByText('Write review')).not.toBeInTheDocument();
  expect(screen.queryByText(/Resolve|Complete/)).not.toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
});
