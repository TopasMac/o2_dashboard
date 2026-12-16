import { refreshAfterLogin, startAppRefresh } from './appRefresh';

const page = (js, css = 'aaaa', stamp = '1001') =>
  (stamp === null ? '' : `<meta name="hausin-build" content="${stamp}">`) +
  `<script defer src="/static/js/main.${js}.js"></script><link rel="stylesheet" href="/static/css/main.${css}.css">`;
const originalFetch = window.fetch;
const originalBuildTime = process.env.REACT_APP_BUILD_TIME;
const replace = jest.fn();

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  localStorage.setItem('token', 'synthetic');
  process.env.REACT_APP_BUILD_TIME = '1000';
  document.body.innerHTML = page('1234', 'aaaa', '1000');
  window.fetch = jest.fn();
  replace.mockClear();
});
afterEach(() => {
  if (originalBuildTime === undefined) delete process.env.REACT_APP_BUILD_TIME;
  else process.env.REACT_APP_BUILD_TIME = originalBuildTime;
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
  stop = startAppRefresh({ replace });
  resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
  const url = new URL(replace.mock.calls[0][0]);
  expect(url.pathname).toBe('/index.html');
  expect(url.search).not.toContain('unit');
  stop();
  window.history.replaceState(null, '', url.href);
  stop = startAppRefresh({ replace });
  expect(window.location.href).toBe(window.location.origin + '/m/v2/units?q=a%20b#unit');
  expect(localStorage.getItem('token')).toBe('synthetic');
  resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
});

test.each(['visibilitychange', 'pageshow'])('a saved session checks again on %s', async event => {
  window.fetch.mockResolvedValueOnce({ ok: true, text: async () => page('1234') }).mockResolvedValue(response());
  stop = startAppRefresh({ replace });
  await settle();
  expect(replace).not.toHaveBeenCalled();
  if (event === 'pageshow') window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  else resume();
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
});

test.each(['<form><input></form>', '<div role="dialog"></div>', '<div class="MuiModal-root"></div>'])('protects open editors during an in-flight check: %s', async editor => {
  window.fetch.mockResolvedValue(response());
  stop = startAppRefresh({ replace });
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
  stop = startAppRefresh({ replace });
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

test('rechecks a CloudFront hit with a distinct URL and accepts a revalidated newer build', async () => {
  window.fetch.mockResolvedValueOnce(response('Hit from cloudfront')).mockResolvedValueOnce(response());
  expect(await refreshAfterLogin('/', replace)).toBe(true);
  expect(window.fetch).toHaveBeenCalledTimes(2);
  expect(window.fetch.mock.calls[0][0]).not.toBe(window.fetch.mock.calls[1][0]);
});

test('hidden pages and unauthenticated sessions never trigger a reload', async () => {
  window.fetch.mockResolvedValue(response());
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    stop = startAppRefresh({ replace });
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
    stop = startAppRefresh({ replace });
    await settle();
    expect(replace).not.toHaveBeenCalled();
    resume();
    await settle();
    expect(replace).toHaveBeenCalledTimes(1);
  } finally {
    host.mockRestore();
  }
});

test.each([null, '1000', '999', 'invalid'])('does not activate staged files or an older index (%s)', async stamp => {
  window.fetch.mockResolvedValue({ ok: true, text: async () => page('abcd', 'aaaa', stamp) });
  expect(await refreshAfterLogin('/', replace)).toBe(false);
  window.fetch.mockResolvedValue({ ok: true, text: async () => page('abcd') });
  expect(await refreshAfterLogin('/', replace)).toBe(true);
});

test('resumes automatically when the editor closes without another foreground event', async () => {
  window.fetch.mockResolvedValue(response());
  stop = startAppRefresh({ replace });
  document.body.insertAdjacentHTML('beforeend', '<form><textarea>Draft</textarea></form>');
  await settle();
  expect(replace).not.toHaveBeenCalled();
  document.querySelector('form').remove();
  await new Promise(resolve => setTimeout(resolve, 1300));
  expect(replace).toHaveBeenCalledTimes(1);
});

test('waits for overlapping mobile writes to settle even without a visible form', async () => {
  const axios = require('axios').default;
  const finish = [];
  const client = axios.create({ adapter: config => new Promise(resolve => finish.push(() => resolve({ config }))) });
  window.fetch.mockResolvedValue(response());
  stop = startAppRefresh({ replace, client, getAdapter: axios.getAdapter });
  const first = client.post('/one');
  const second = client.patch('/two');
  await settle();
  finish[0]();
  await first;
  await new Promise(resolve => setTimeout(resolve, 1100));
  expect(replace).not.toHaveBeenCalled();
  finish[1]();
  await second;
  await new Promise(resolve => setTimeout(resolve, 1100));
  expect(replace).toHaveBeenCalledTimes(1);
});

test('offline launch recovers on reconnect without a login', async () => {
  window.fetch.mockRejectedValueOnce(new Error('network')).mockResolvedValue(response());
  stop = startAppRefresh({ replace });
  await settle();
  expect(replace).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('online'));
  await settle();
  expect(replace).toHaveBeenCalledTimes(1);
});

test.each([
  ['newer', '1001', '5678', true],
  ['stale', '999', '5678', false],
  ['same timestamp with different assets', '1000', '5678', false],
  ['identical', '1000', '1234', false],
  ['unchanged assets', '1001', '1234', false],
  ['missing timestamp', null, '5678', false],
  ['malformed', '1e4', '5678', false],
])('consecutive CloudFront hits with %s index', async (_, stamp, hash, eligible) => {
  const host = jest.spyOn(require('../mobile/mobileRoutes'), 'isMobileHost').mockReturnValue(true);
  try {
    window.fetch.mockResolvedValue({
      ...response('Hit from cloudfront'),
      text: async () => page(hash, 'aaaa', stamp),
    });
    expect(await refreshAfterLogin('/cleanings', replace)).toBe(eligible);
    expect(window.fetch).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenCalledTimes(eligible ? 1 : 0);
    expect(localStorage.getItem('token')).toBe('synthetic');
  } finally {
    host.mockRestore();
  }
});
