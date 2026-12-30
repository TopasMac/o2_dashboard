import React from 'react';
// Keep MUI on the test React runtime. Only the draft store selects production persistence.
import '@mui/material';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useBlocker } from 'react-router-dom';
import api from '../api';
import { request } from './photoLibrary';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../api', () => ({ get: jest.fn(), patch: jest.fn() }));
jest.mock('./photoLibrary', () => ({ api: '/photos', request: jest.fn() }));

const mode = process.env.NODE_ENV;
process.env.NODE_ENV = 'production';
const { ListingDraftStore, writeDraft, readDraft, requireSavedDrafts, remote } = require('./ListingDraftStore');
process.env.NODE_ENV = mode;
const ChatGPTImport = require('./unitOverview/ChatGPTImport').default;
const CondoContent = require('./CondoContent').default;
const key = 'hausin:listing:v1:listing-1';
const reply = revision => ({ data: { revision } });
function delay() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  api.patch.mockReturnValueOnce(promise);
  return revision => act(async () => { resolve(reply(revision)); });
}
async function mount(children, type = 'unit') {
  expect(remote).toBe(true);
  api.get.mockResolvedValue({ data: {} });
  const router = createMemoryRouter([
    { path: '/', element: <ListingDraftStore type={type} id={1} useRouteGuard={useBlocker}>{children}</ListingDraftStore> },
    { path: '*', element: <p>Destination</p> },
  ]);
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(screen.queryByText(/Loading listing/)).toBeNull());
  return router;
}
const leaving = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
beforeEach(() => jest.resetAllMocks());

test('Guest access success waits for server acknowledgement', async () => {
  const finish = delay();
  await mount(<CondoContent id={1} gallery={{ active: [], areas: [] }} suggestion="Shared gym" />, 'condo');
  fireEvent.click(await screen.findByText('Save guest access'));
  expect(screen.queryByText('Guest access saved')).toBeNull();
  expect(screen.getByText('Saving…')).toBeVisible();
  expect(requireSavedDrafts).toThrow(/before exporting/);
  await finish(1);
  expect(await screen.findByText('Guest access saved')).toBeVisible();
  expect(requireSavedDrafts).not.toThrow();
});

test.each(['/units/2', '/condos/9', '/dashboard'])('blocks %s and unload until rapid saves finish', async path => {
  const first = delay(), second = delay();
  const router = await mount(<p>Editor</p>);
  act(() => { writeDraft(key, '{"title":"A"}'); writeDraft(key, '{"title":"B"}'); });
  expect(leaving()).toBe(true);
  await act(async () => { await router.navigate(path); });
  expect(router.state.location.pathname).toBe('/');
  await first(1);
  expect(JSON.parse(readDraft(key)).title).toBe('B');
  expect(api.patch.mock.calls[1][1].revision).toBe(1);
  expect(leaving()).toBe(true);
  await second(2);
  expect(leaving()).toBe(false);
  await act(async () => { await router.navigate(path); });
  expect(await screen.findByText('Destination')).toBeVisible();
});

test('conflicting saves retain the edit and block navigation without overwriting', async () => {
  api.patch.mockRejectedValueOnce({ response: { status: 409 } });
  const router = await mount(<p>Editor</p>);
  act(() => { writeDraft(key, '{"title":"Mine"}'); });
  await screen.findByText(/Another admin/);
  await act(async () => { await router.navigate('/condos/3'); });
  expect(router.state.location.pathname).toBe('/');
  expect(leaving()).toBe(true);
  expect(JSON.parse(readDraft(key)).title).toBe('Mine');
  expect(screen.getByLabelText('Unsaved edits').value).toContain('Mine');
  expect(screen.queryByText('Retry')).toBeNull();
  expect(api.patch).toHaveBeenCalledTimes(1);
});

test.each(['listing', 'cover'])('retry a failed %s write without resubmitting photos', async fail => {
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'a', listing: { title: 'Test' },
    gallery: { shared: [], coverLayer: 'art' }, photos: [] }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 1 }) });
  if (fail === 'cover') api.patch.mockResolvedValueOnce(reply(1));
  api.patch.mockRejectedValueOnce(new Error('offline'));
  const done = delay();
  if (fail === 'listing') api.patch.mockResolvedValueOnce(reply(1));
  const router = await mount(<ChatGPTImport unit={{ id: 1 }} plan={{ options: [] }} refresh={jest.fn()}
    prepareListing={data => () => writeDraft(key, JSON.stringify(data)) || true} />);
  fireEvent.change(screen.getByLabelText('Import listing ZIP'), { target: { files: [new File(['zip'], 'test.zip')] } });
  fireEvent.click(await screen.findByText('Import 0 photos'));
  await screen.findByText(/Photos imported/);
  expect(screen.queryByText('Airbnb photo order saved')).toBeNull();
  await act(async () => { await router.navigate('/units/2'); });
  expect(router.state.location.pathname).toBe('/');
  expect(leaving()).toBe(true);
  fireEvent.click(screen.getByText('Retry'));
  expect(screen.queryByText('Airbnb photo order saved')).toBeNull();
  await done(1);
  await screen.findByText('Airbnb photo order saved');
  expect(request).toHaveBeenCalledTimes(2);
  expect(api.patch.mock.calls.map(([, row]) => row.scope)).toEqual(fail === 'cover'
    ? ['listing-1', 'cover-1', 'cover-1'] : ['listing-1', 'listing-1', 'cover-1']);
  expect(leaving()).toBe(false);
});

test('failed condo save keeps the text and retries the same revision before navigation', async () => {
  api.patch.mockRejectedValueOnce(new Error('offline'));
  const finish = delay();
  const router = await mount(<CondoContent id={1} gallery={{ active: [], areas: [] }} suggestion="Shared pool" />, 'condo');
  fireEvent.click(await screen.findByText('Save guest access'));
  const retry = await screen.findByText('Retry');
  expect(screen.getByLabelText('Unsaved edits').value).toContain('Shared pool');
  expect(screen.queryByText('Guest access saved')).toBeNull();
  await act(async () => { await router.navigate('/condos/4'); });
  expect(router.state.location.pathname).toBe('/');
  fireEvent.click(retry);
  expect(api.patch.mock.calls[1]).toEqual(api.patch.mock.calls[0]);
  expect(leaving()).toBe(true);
  await finish(1);
  expect(await screen.findByText('Guest access saved')).toBeVisible();
  expect(leaving()).toBe(false);
  await act(async () => { await router.navigate('/units/2'); });
  expect(router.state.location.pathname).toBe('/units/2');
});
