import { waitFor } from '@testing-library/react';
import api from '../api';
import { coverLayer, saveCoverLayer } from './unitOverview/airbnbCover';
import { draftSession, readDraft, writeDraft, remote } from './ListingDraftStore';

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

test('development writes drafts and artwork locally without server requests', () => {
  expect(remote).toBe(false);
  const key = 'hausin:listing:v1:listing-42';
  writeDraft(key, '{"title":"Local"}');
  saveCoverLayer(42, 'art');
  expect(readDraft(key)).toBe('{"title":"Local"}');
  expect(coverLayer(42)).toBe('art');
  saveCoverLayer(42, null);
  expect(coverLayer(42)).toBeUndefined();
  expect(api.patch).not.toHaveBeenCalled();
  localStorage.removeItem(key);
});
