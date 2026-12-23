import { renew, signOut } from './deviceSession';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('deviceSession', 'abc');
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ token: 'new' }) });
});

test('background renewal does not report activity and concurrent callers share a request', async () => {
  await Promise.all([renew(), renew()]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0][1].body).active).toBe(false);
  expect(localStorage.getItem('token')).toBe('new');
});

test('logout clears credentials and requests revocation', async () => {
  localStorage.setItem('token', 'old');
  await signOut();
  expect(localStorage.getItem('token')).toBeNull();
  expect(localStorage.getItem('deviceSession')).toBeNull();
  expect(fetch.mock.calls[0][0]).toMatch(/logout$/);
});

test('a late renewal cannot sign a logged-out user back in', async () => {
  const pending = renew(true);
  await signOut();
  await pending;
  expect(localStorage.getItem('token')).toBeNull();
});

test('an offline failure preserves the existing login', async () => {
  fetch.mockRejectedValueOnce(new Error('offline'));
  await expect(renew()).rejects.toThrow('offline');
  expect(localStorage.getItem('deviceSession')).toBe('abc');
});
