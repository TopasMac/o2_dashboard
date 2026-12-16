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
  await screen.findAllByRole('article', { name: rows[0].notification_type === 'review_received' ? 'Synthetic Guest 1 wrote a review' : rows[0].title });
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
    return { data: { items: data.slice((params.page - 1) * params.limit, params.page * params.limit), total: data.length, high_count: data.filter(r => r.priority === 'high').length, unread_count: rows.filter((r) => !r.read_at).length } };
  });
  api.post.mockImplementation(async (_url, { action, ids }) => {
    if (action === 'read') [...rows, ...archived].forEach((r) => { if (ids.includes(r.id)) r.read_at = '2026-12-04T06:01:00Z'; });
    if (action === 'archive') { archived.push(...rows.filter((r) => ids.includes(r.id))); rows = rows.filter((r) => !ids.includes(r.id)); }
    if (action === 'restore') { rows.push(...archived.filter((r) => ids.includes(r.id))); archived = archived.filter((r) => !ids.includes(r.id)); }
    return { data: { status: 'updated' } };
  });
});
afterEach(() => { delete global.IntersectionObserver; });

test('bell starts with unread rows and keeps displayed rows open after marking them read', async () => {
  rows[2].read_at = '2026-12-04T06:01:00Z';
  show();
  await screen.findByRole('button', { name: 'Notifications, 2 unread' });
  expect(api.post).not.toHaveBeenCalled();
  await open();
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expose([1, 2]);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/notifications/state', { action: 'read', ids: [1, 2] }));
  await screen.findByRole('button', { name: 'Notifications', hidden: true });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.queryByLabelText('Unread')).not.toBeInTheDocument();
});

test('archiving removes the active row without resolving the business action', async () => {
  show(); await open();
  const row = screen.getAllByRole('article')[0];
  const link = within(row).getByRole('link', { name: 'Review' });
  expect(link).toHaveAttribute('target', '_blank'); expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Archive notification 1' }));
  await waitFor(() => expect(screen.queryByText('Synthetic_1 · 1–3 Dec')).not.toBeInTheDocument());
  expect(api.post.mock.calls.map((call) => call[1].action)).toEqual(['archive']);
});

test('failed archive preserves the notification and allows retry', async () => {
  show(); await open();
  api.post.mockRejectedValueOnce(new Error('Synthetic failure'));
  fireEvent.click(screen.getByRole('button', { name: 'Archive notification 1' }));
  await screen.findByRole('alert');
  expect(screen.getByText('Synthetic_1 · 1–3 Dec')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Archive notification 1' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Archive notification 1' }));
  await waitFor(() => expect(screen.queryByText('Synthetic_1 · 1–3 Dec')).not.toBeInTheDocument());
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
  const list = screen.getByRole('region', { name: 'Active notifications' });
  Object.defineProperties(list, { scrollHeight: { value: 1000 }, scrollTop: { value: 850, writable: true }, clientHeight: { value: 100 } });
  fireEvent.scroll(list);
  await screen.findByText('Synthetic_27 · 1–3 Dec');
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

test('compact header has no tabs; Escape returns focus to the bell', async () => {
  show(); await open();
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Close notifications' }), { key: 'Escape' });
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
  expect(screen.getByText('4 Dec')).toBeInTheDocument();
  expect(screen.getByText('Synthetic · 11–15 Nov')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', rows[0].action_url);
  expect(screen.queryByText('Write review')).not.toBeInTheDocument();
  expect(screen.queryByText(/Resolve|Complete/)).not.toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
});

test('received review uses guest title, short date and compact actions without retention copy', async () => {
  show(); await open();
  const row = screen.getAllByRole('article')[0];
  expect(within(row).getByRole('heading', { name: 'Synthetic Guest 1 wrote a review' })).toBeInTheDocument();
  expect(within(row).getByText('4 Dec')).toBeInTheDocument();
  expect(within(row).queryByText(/2026/)).not.toBeInTheDocument();
  expect(within(row).getByRole('link', { name: 'Review' })).toHaveAttribute('href', rows[0].action_url);
  expect(within(row).getByRole('button', { name: 'Archive notification 1' })).toHaveTextContent('');
  expect(screen.queryByText(/Auto-archive after/)).not.toBeInTheDocument();
});

test.each([false, true])('Review copies the shared guest draft; clipboard failure=%s leaves the link usable', async (fails) => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockImplementation(() => fails ? Promise.reject(new Error('Denied')) : Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    show(); await open();
    const row = screen.getAllByRole('article')[0];
    const link = within(row).getByRole('link', { name: 'Review' });
    fireEvent.click(link);
    await within(row).findByRole('status');
    expect(writeText).toHaveBeenCalledWith('It was a pleasure to welcome Synthetic. Communication was always easy, and the apartment was left in great condition. We would happily host again!');
    expect(link).toHaveAttribute('href', rows[0].action_url);
    expect(link).toHaveAttribute('target', '_blank');
    expect(api.post).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete navigator.clipboard;
  }
});

test('new-arrival banner cannot intercept the first outside click while the panel is open', async () => {
  const get = api.get.getMockImplementation();
  let count = 0;
  api.get.mockImplementation(async (...args) => {
    const response = await get(...args);
    return { data: { ...response.data, latest_id: count++ === 0 ? 0 : 3 } };
  });
  show();
  await screen.findByRole('button', { name: 'Notifications, 3 unread' });
  await open();
  await waitFor(() => expect(document.querySelector('[aria-label="New notification"]')).toBeInTheDocument());
  expect(document.querySelector('[aria-label="New notification"]')).not.toBeVisible();
  fireEvent.click(document.querySelector('.MuiBackdrop-root'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('status', { name: 'New notification' })).toBeVisible();
});

test('homepage feed and bell share archive state without a second polling hook', async () => {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const view = render(<ThemeProvider theme={theme}><NotificationBell inlineTarget={target} /></ThemeProvider>);
  try {
    await within(target).findByRole('article', { name: 'Synthetic Guest 1 wrote a review' });
    // jsdom has no visible geometry: merely loading the homepage list must not mark it read.
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(target).getByRole('button', { name: 'Archive notification 1' }));
    await waitFor(() => expect(within(target).queryByRole('article', { name: 'Synthetic Guest 1 wrote a review' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('article', { name: 'Synthetic Guest 2 wrote a review' });
    expect(within(dialog).queryByRole('article', { name: 'Synthetic Guest 1 wrote a review' })).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/api/notifications/state', { action: 'archive', ids: [1] });
  } finally { view.unmount(); target.remove(); }
});

test.each(['18 Oct – 02 Nov 2026', null])('money sent shows MXN metadata and details link; stay=%s', async (stay) => {
  rows = [{ ...example(81), notification_type: 'money_sent', title: 'Airbnb — Money Sent', action_label: 'View details',
    action_url: 'https://www.airbnb.com/resolutions/CLA-SYNTHETIC01',
    payload: { guest_name: 'Synthetic Guest', unit_name: 'Synthetic_Unit', amount: 4815.5, booking_dates: stay, listing_name: 'Retained listing' } }];
  show(); fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  await screen.findByText('$4.815,50 sent to Synthetic');
  expect(screen.getByText(stay ? 'Synthetic_Unit · 18 Oct – 02 Nov' : 'Synthetic_Unit')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', rows[0].action_url);
  expect(screen.getByTestId('notification-icon-money_sent')).toBeInTheDocument();
  expect(screen.queryByText(/Resolve|Complete/)).not.toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
});

test('Money Sent renders in homepage and bell through one controller and shares archive state', async () => {
  rows = [{ ...example(81), notification_type: 'money_sent', title: 'Airbnb — Money Sent', action_label: 'View details',
    action_url: 'https://www.airbnb.com/resolutions/CLA-SYNTHETIC01',
    payload: { guest_name: 'Synthetic Guest', unit_name: 'Synthetic_Unit', amount: 4815.5, booking_dates: null } }];
  const target = document.createElement('div'); document.body.appendChild(target);
  const view = render(<ThemeProvider theme={theme}><NotificationBell inlineTarget={target} /></ThemeProvider>);
  try {
    await within(target).findByText('$4.815,50 sent to Synthetic');
    expect(within(target).getByText('Synthetic_Unit')).toBeInTheDocument();
    expect(within(target).getByRole('link', { name: 'View' })).toHaveAttribute('href', rows[0].action_url);
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('$4.815,50 sent to Synthetic');
    expect(within(dialog).getByRole('link', { name: 'View' })).toHaveAttribute('href', rows[0].action_url);
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive notification 81' }));
    await within(dialog).findByText('No unread notifications');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close notifications' }));
    await within(target).findByText('No active notifications');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/api/notifications/state', { action: 'archive', ids: [81] });
  } finally { view.unmount(); target.remove(); }
});

test('High counts read messages beyond the first page and excludes archived messages', async () => {
  rows = Array.from({ length: 26 }, (_, index) => example(index + 1, {
    priority: index === 25 ? 'high' : 'normal', read_at: '2026-12-04T06:01:00Z',
  }));
  const target = document.createElement('div');
  const header = document.createElement('div');
  document.body.append(header, target);
  const view = render(<ThemeProvider theme={theme}><NotificationBell inlineTarget={target} inlineHeaderTarget={header} /></ThemeProvider>);
  try {
    fireEvent.click(await within(header).findByRole('button', { name: 'High (1)' }));
    await within(target).findByRole('article', { name: 'Synthetic Guest 26 wrote a review' });
    expect(within(target).getAllByRole('article')).toHaveLength(1);
    fireEvent.click(within(target).getByRole('button', { name: 'Archive notification 26' }));
    await within(header).findByRole('button', { name: 'High (0)' });
    await within(target).findByText('No high-priority notifications');
    fireEvent.click(within(header).getByRole('button', { name: 'All' }));
    await within(target).findByRole('article', { name: 'Synthetic Guest 1 wrote a review' });
  } finally { view.unmount(); target.remove(); header.remove(); }
});
