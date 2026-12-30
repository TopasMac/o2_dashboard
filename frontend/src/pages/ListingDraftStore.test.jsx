import { waitFor } from '@testing-library/react';
import api from '../api';
import { draftSession } from './ListingDraftStore';

jest.mock('../api', () => ({ patch: jest.fn() }));

test('saves consecutive edits in revision order without losing the newer text', async () => {
  const notify = jest.fn();
  api.patch.mockResolvedValueOnce({ data: { revision: 5 } }).mockResolvedValueOnce({ data: { revision: 6 } });
  const store = draftSession('/drafts', { 'listing-1': { revision: 4, value: {} } }, notify);
  store.write('listing-1', { title: 'First' });
  store.write('listing-1', { title: 'Second' });
  expect(store.pending()).toBe(true);
  await waitFor(() => expect(store.pending()).toBe(false));
  expect(api.patch).toHaveBeenLastCalledWith('/drafts', { scope: 'listing-1', revision: 5, value: { title: 'Second' } });
  expect(store.read('listing-1').title).toBe('Second');
  expect(store.pending()).toBe(false);
});

test('keeps unsaved data on failure and rejects a stale retry', async () => {
  const notify = jest.fn();
  api.patch.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce({ response: { status: 409 } });
  const store = draftSession('/drafts', {}, notify);
  store.write('condo-7', { neighborhoodNotes: 'Local edit' });
  await waitFor(() => expect(notify).toHaveBeenLastCalledWith('failed'));
  await store.flush();
  expect(notify).toHaveBeenLastCalledWith('conflict');
  expect(store.pending()).toBe(true);
  expect(store.read('condo-7').neighborhoodNotes).toBe('Local edit');
});
