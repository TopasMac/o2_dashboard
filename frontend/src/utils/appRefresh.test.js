import { refreshAfterLogin, startAppRefresh } from './appRefresh';

const page = (js, css = 'aaaa') =>
  `<script defer src="/static/js/main.${js}.js"></script><link rel="stylesheet" href="/static/css/main.${css}.css">`;
const originalFetch = window.fetch;
const replace = jest.fn();

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  localStorage.setItem('token', 'synthetic');
  document.body.innerHTML = page('1234');
  window.fetch = jest.fn();
  replace.mockClear();
});
afterEach(() => {
  window.fetch = originalFetch;
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  jest.useRealTimers();
});

test.each([page('5678'), page('1234', 'bbbb')])('refreshes changed assets and restores the exact destination', async html => {
  window.fetch.mockResolvedValue({ ok: true, text: async () => html });
  const target = '/cleanings?day=2&filter=a%20b#details';
  expect(await refreshAfterLogin(target, replace)).toBe(true);
  expect(window.fetch).toHaveBeenCalledWith(expect.stringMatching(/^\/index\.html\?/), expect.objectContaining({ cache: 'no-store', mode: 'same-origin' }));
  expect(replace).toHaveBeenCalledTimes(1);
  const url = new URL(replace.mock.calls[0][0], window.location.origin);
  expect(url.origin).toBe(window.location.origin);
  expect(url.searchParams.has('_hausinRefresh')).toBe(true);
  window.history.replaceState(null, '', url.href);
  startAppRefresh()();
  expect(window.location.href).toBe(window.location.origin + target);
});

test.each([page('1234'), '<html>Offline</html>', null])('keeps normal navigation on unchanged or unavailable release', async html => {
  window.fetch.mockResolvedValue({ ok: !!html, text: async () => html });
  expect(await refreshAfterLogin('/', replace)).toBe(false);
  expect(replace).not.toHaveBeenCalled();
});

test('times out without blocking login', async () => {
  jest.useFakeTimers();
  window.fetch.mockImplementation((_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('timeout')));
  }));
  const result = refreshAfterLogin('/', replace);
  jest.advanceTimersByTime(3000);
  expect(await result).toBe(false);
  expect(replace).not.toHaveBeenCalled();
});

test('never navigates to another origin', async () => {
  window.fetch.mockResolvedValue({ ok: true, text: async () => page('5678') });
  expect(await refreshAfterLogin('//example.org', replace)).toBe(false);
  expect(replace).not.toHaveBeenCalled();
});

const response = (cache = 'RefreshHit from cloudfront') => ({
  ok: true, headers: { get: () => cache }, text: async () => page('5678'),
});
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const resume = () => document.dispatchEvent(new Event('visibilitychange'));
let stop;
beforeEach(() => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  window.history.replaceState(null, '', '/m/v2/units?q=a%20b#unit');
});
afterEach(() => {
  stop?.();
  delete navigator.standalone;
  localStorage.clear();
  sessionStorage.clear();
});

test('authenticated launch restores the session and route, even if the edge returns old HTML again', async () => {
  window.fetch.mockResolvedValue(response());
  stop = startAppRefresh(replace);
  resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
  const url = new URL(replace.mock.calls[0][0]);
  expect(url.pathname).toBe('/index.html');
  expect(url.search).not.toContain('unit');
  stop();
  window.history.replaceState(null, '', url.href);
  stop = startAppRefresh(replace);
  expect(window.location.href).toBe(window.location.origin + '/m/v2/units?q=a%20b#unit');
  expect(localStorage.getItem('token')).toBe('synthetic');
  resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
});

test.each(['visibilitychange', 'pageshow'])('a saved session checks again on %s', async event => {
  window.fetch.mockResolvedValueOnce({ ok: true, text: async () => page('1234') }).mockResolvedValue(response());
  stop = startAppRefresh(replace);
  await settle();
  expect(replace).not.toHaveBeenCalled();
  if (event === 'pageshow') window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  else resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
});

test.each(['<form><input></form>', '<div role="dialog"></div>', '<div class="MuiModal-root"></div>'])('protects open editors during an in-flight check: %s', async editor => {
  window.fetch.mockResolvedValue(response());
  stop = startAppRefresh(replace);
  document.body.insertAdjacentHTML('beforeend', editor);
  await settle();
  expect(replace).not.toHaveBeenCalled();
  document.body.lastElementChild.remove();
  resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
});

test.each(['navigation', 'logout', 'edit'])('abandons a pending refresh on %s', async change => {
  window.fetch.mockResolvedValue(response());
  stop = startAppRefresh(replace);
  if (change === 'navigation') window.history.replaceState(null, '', '/m/v2/calendar');
  if (change === 'logout') localStorage.removeItem('token');
  if (change === 'edit') {
    const input = document.createElement('textarea');
    document.body.appendChild(input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
  }
  await settle();
  expect(replace).not.toHaveBeenCalled();
});

test.each(['RefreshHit from cloudfront', 'Hit from cloudfront'])('rechecks a CloudFront hit and accepts only fresh evidence: %s', async next => {
  window.fetch.mockResolvedValueOnce(response('Hit from cloudfront')).mockResolvedValueOnce(response(next));
  const result = refreshAfterLogin('/', replace);
  expect(await result).toBe(next.startsWith('RefreshHit'));
  expect(window.fetch).toHaveBeenCalledTimes(2);
  expect(window.fetch.mock.calls[0][0]).not.toBe(window.fetch.mock.calls[1][0]);
});

test('hidden pages and unauthenticated sessions never trigger a reload', async () => {
  window.fetch.mockResolvedValue(response());
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    stop = startAppRefresh(replace);
    expect(window.fetch).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    localStorage.clear();
    resume();
    await settle();
    expect(window.fetch).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  } finally {
    hidden.mockRestore();
  }
});

test('dedicated mobile host checks without standalone mode and rejects missing edge evidence', async () => {
  delete navigator.standalone;
  const host = jest.spyOn(require('../mobile/mobileRoutes'), 'isMobileHost').mockReturnValue(true);
  try {
    window.history.replaceState(null, '', '/payments');
    window.fetch.mockResolvedValueOnce({ ok: true, text: async () => page('5678') })
      .mockResolvedValueOnce(response('Miss from cloudfront'));
    stop = startAppRefresh(replace);
    await settle();
    expect(replace).not.toHaveBeenCalled();
    resume();
    await settle();
    expect(replace).toHaveBeenCalledTimes(1);
  } finally {
    host.mockRestore();
  }
});
