import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { clearLogin } from '../deviceSession';
import { Photo } from './photoLibrary';
import { acquirePhoto, clearPhotoCache } from './photoCache';

const original = { fetch: global.fetch, observer: window.IntersectionObserver,
  create: URL.createObjectURL, revoke: URL.revokeObjectURL };
const response = { ok: true, blob: async () => new Blob(['synthetic']) };
const token = (seconds = 600) => 'test.' + btoa(JSON.stringify({ exp: Date.now() / 1000 + seconds })) + '.sample';
const unit = '/api/admin/property-photos/unit/11/a';
const condo = '/api/admin/property-photos/condo/12/b';

beforeEach(() => {
  localStorage.setItem('token', token());
  global.fetch = jest.fn().mockResolvedValue(response);
  URL.createObjectURL = jest.fn(() => 'blob:test');
  URL.revokeObjectURL = jest.fn();
});
afterEach(() => {
  cleanup();
  clearPhotoCache();
  localStorage.clear();
  jest.useRealTimers();
  global.fetch = original.fetch;
  window.IntersectionObserver = original.observer;
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

test.each([unit, condo])('waits for visibility and reuses only the requested variant at %s', async path => {
  let observe;
  const disconnect = jest.fn();
  window.IntersectionObserver = jest.fn(callback => {
    observe = isIntersecting => act(async () => callback([{ isIntersecting }]));
    return { observe: jest.fn(), disconnect };
  });
  const view = render(<Photo path={path} alt="View" />);
  expect(fetch).not.toHaveBeenCalled();
  await observe(true);
  expect(screen.getByRole('img')).toBeVisible();
  expect(fetch.mock.calls[0][0]).toBe(path + '/thumbnail');
  await observe(false);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
  await observe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
  view.rerender(<Photo path={path} alt="View" preview />);
  await screen.findByRole('img');
  expect(fetch.mock.calls[1][0]).toBe(path + '/preview');
  view.unmount();
  expect(disconnect).toHaveBeenCalled();
});

test('shares pending requests, releases the final consumer and retries after cancellation', async () => {
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { unmount: unmountA } = render(<Photo path={condo} />);
  const { unmount: unmountB } = render(<Photo path={condo} />);
  const signal = fetch.mock.calls[0][1].signal;
  expect(fetch).toHaveBeenCalledTimes(1);
  unmountA();
  expect(signal.aborted).toBe(false);
  unmountB();
  expect(signal.aborted).toBe(true);
  await act(async () => finish(response));
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  render(<Photo path={condo} alt="Pool" />);
  await screen.findByRole('img');
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('a failed response is retried and logout drops images and cached bytes', async () => {
  fetch.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
  const view = render(<Photo path={unit} alt="Bed" />);
  await screen.findByText('Preview unavailable');
  view.unmount();
  const { unmount: unmountSecond } = render(<Photo path={unit} alt="Bed" />);
  await screen.findByRole('img');
  const previous = localStorage.getItem('token');
  act(() => clearLogin());
  expect(screen.queryByRole('img')).toBeNull();
  unmountSecond();
  localStorage.setItem('token', previous);
  render(<Photo path={unit} alt="Bed" />);
  await screen.findByRole('img');
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('evicts by size, time, token changes and expiry', async () => {
  jest.useFakeTimers();
  const load = jest.fn(async () => ({ size: 18 * 1024 * 1024 }));
  const read = key => acquirePhoto(key, load).result;
  await read(unit);
  await read(condo);
  await read(unit);
  expect(load).toHaveBeenCalledTimes(3);
  jest.advanceTimersByTime(180001);
  await read(unit);
  expect(load).toHaveBeenCalledTimes(4);
  localStorage.setItem('token', token(1));
  await read(unit);
  await read(unit);
  expect(load).toHaveBeenCalledTimes(5);
  jest.advanceTimersByTime(1100);
  await read(unit);
  expect(load).toHaveBeenCalledTimes(6);
});

test('a slow thumbnail retries under a renewed token for the same device session', async () => {
  localStorage.setItem('deviceSession', 'synthetic-session');
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<Photo path={unit} alt="Bedroom" />);
  const renewed = token(900);
  localStorage.setItem('token', renewed);
  await act(async () => finish(response));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer ' + renewed);
  expect(await screen.findByRole('img')).toBeVisible();
});

test('a different device session cannot reuse an in-flight photo', async () => {
  localStorage.setItem('deviceSession', 'previous');
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<Photo path={unit} alt="Bedroom" />);
  localStorage.setItem('deviceSession', 'next');
  localStorage.setItem('token', token(900));
  await act(async () => finish(response));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});
