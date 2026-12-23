import { renew, signOut } from './deviceSession';

beforeEach(() => {
  jest.spyOn(window, 'alert').mockImplementation(() => {});
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem('deviceSession', 'abc');
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ token: 'new' }) });
});

afterEach(() => jest.restoreAllMocks());

test('background renewal does not report activity and concurrent callers share a request', async () => {
  await Promise.all([renew(), renew()]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body).active).toBe(false);
  expect(localStorage.getItem('token')).toBe('new');
});

test('logout clears credentials and requests revocation', async () => {
  fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ revoked: true }) });
  localStorage.setItem('token', 'old');
  await signOut();
  expect(localStorage.getItem('token')).toBeNull();
  expect(localStorage.getItem('deviceSession')).toBeNull();
  expect(window.alert).not.toHaveBeenCalled();
  expect(fetch.mock.calls[0][0]).toMatch(/logout$/);
});

test('a late renewal cannot sign a logged-out user back in', async () => {
  let finish;
  fetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ revoked: true }) });
  const pending = renew(true);
  await signOut();
  finish({ ok: true, json: async () => ({ token: 'late' }) });
  expect(await pending).toBe(false);
  expect(localStorage.getItem('token')).toBeNull();
});

test('an offline failure preserves the existing login', async () => {
  fetch.mockRejectedValueOnce(new Error('offline'));
  await expect(renew()).rejects.toThrow('offline');
  expect(localStorage.getItem('deviceSession')).toBe('abc');
});

test.each(['401', 'network', 'unconfirmed 200'])('warns and clears credentials on %s', async failure => {
  localStorage.setItem('token', 'old');
  sessionStorage.setItem('token', 'old');
  if (failure === 'network') fetch.mockRejectedValueOnce(new Error('offline'));
  else fetch.mockResolvedValueOnce({ ok: failure !== '401', status: failure === '401' ? 401 : 200, json: async () => ({}) });
  await signOut();
  expect(localStorage.getItem('token')).toBeNull();
  expect(localStorage.getItem('deviceSession')).toBeNull();
  expect(sessionStorage.getItem('token')).toBeNull();
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('Server logout could not be confirmed'));
});

test('ordinary logout stays local and silent', async () => {
  localStorage.removeItem('deviceSession');
  localStorage.setItem('token', 'old');
  await signOut();
  expect(localStorage.getItem('token')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(window.alert).not.toHaveBeenCalled();
});
