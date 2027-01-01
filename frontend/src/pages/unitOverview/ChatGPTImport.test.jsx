import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { matchRoom, matchDescription } from './importRooms';
import ChatGPTImport from './ChatGPTImport';
import { request } from '../photoLibrary';

jest.mock('../photoLibrary', () => ({ api: '/photos', request: jest.fn() }));

test('reviews English only, skips duplicates and preselects the saved room ID', async () => {
  const refresh = jest.fn();
  const photo = { filename: 'a.jpg', enhanced: 'data:image/jpeg;base64,AA==', caption: 'Bed', alt: 'White bed', captionEs: 'Cama', altEs: 'Cama blanca', room: 'Bedroom 2' };
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'abc', photos: [photo, { ...photo, filename: 'b.jpg', duplicate: true }] }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 1 }) });
  render(<ChatGPTImport unit={{ id: 1 }} plan={{ options: [{ id: 4, name: 'Bedroom 2' }] }} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'unit.zip')] } });
  await screen.findByText('Duplicate photo · skipped');
  expect(screen.getByText('Final photo')).toBeVisible();
  expect(screen.queryByText('Source')).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByDisplayValue('Cama')).toBeNull();
  fireEvent.click(screen.getByText('Import 1 photo'));
  await screen.findByText('Imported 1 photo');
  expect(refresh).toHaveBeenCalledTimes(1);
  const reader = new FileReader();
  const body = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[1][1].body);
  });
  expect(JSON.parse(body.split('\n')[0])).toEqual({ action: 'import', digest: 'abc',
    selected: { 0: { caption: 'Bed', alt: 'White bed', roomId: 4 } } });
});

test('room descriptions can be imported independently when photos already exist', async () => {
  const area = { name: 'Main bedroom', description: 'Bedroom' };
  request.mockClear();
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'abc', areas: [area],
    photos: [{ filename: 'existing.jpg', duplicate: true, caption: '', captionEs: '', alt: '', altEs: '' }] }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 0 }) });
  render(<ChatGPTImport unit={{ id: 1 }} plan={{ options: [{ id: 4, name: 'Bedroom 1' }] }} refresh={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'unit.zip')] } });
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Main bedroom/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Bedroom 1' }));
  fireEvent.click(screen.getByText('Import 0 photos · 1 description'));
  await screen.findByText('Imported 0 photos · 1 room description');
  const reader = new FileReader();
  const body = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[1][1].body);
  });
  expect(JSON.parse(body.split('\n')[0])).toEqual({ action: 'import', digest: 'abc', selected: {}, areas: [{ ...area, key: 4 }] });
});

test('unique matches ignore whitespace and case but never guess, collapse numbers or reuse a description target', () => {
  const rooms = [{ name: 'Bedroom 1', id: 4 }, { name: 'Bedroom 2', id: 5 }];
  expect(matchRoom(' bedroom  2 ', rooms)).toBe(5);
  expect(matchRoom('Bedroom', rooms)).toBeNull();
  expect(matchRoom(null, rooms)).toBeNull();
  expect(matchRoom('Bedroom 1', [...rooms, { name: 'BEDROOM 1', id: 6 }])).toBeNull();
  expect(matchDescription('Bedroom 1', rooms, [{ name: 'Bedroom 1' }, { name: 'bedroom 1' }])).toBe('');
});

test('both tabs retain overrides and show overwrite warnings until the description is skipped', async () => {
  request.mockClear();
  const area = { name: 'Living Room', description: 'Sofa', descriptionEs: 'Sofá' };
  const photo = { filename: 'a.jpg', room: 'Living Room', caption: 'Seat', alt: 'Seat', captionEs: 'Silla', altEs: 'Silla' };
  request.mockResolvedValueOnce({ json: async () => ({ photos: [photo], areas: [area], digest: 'abc' }) });
  render(<ChatGPTImport unit={{ id: 1 }} plan={{ options: [{ id: 8, name: 'Living Room' }] }}
    areas={[{ key: 8, description: 'Existing text' }]} refresh={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'unit.zip')] } });
  expect(await screen.findByText('Import 1 photo · 1 description')).toBeEnabled();
  expect(screen.getByText(/Import will replace 1/)).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: 'Skip description' }));
  expect(screen.queryByText(/Import will replace/)).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Photos (1)' }));
  expect(screen.getByRole('combobox')).toHaveTextContent('Living Room');
  fireEvent.mouseDown(screen.getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: 'Unassigned' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Rooms & Areas (1)' }));
  expect(screen.getByRole('combobox')).toHaveTextContent('Skip description');
  fireEvent.click(screen.getByRole('tab', { name: 'Photos (1)' }));
  expect(screen.getByRole('combobox')).not.toHaveTextContent('Living Room');
  fireEvent.click(screen.getByText('Cancel'));
  expect(request).toHaveBeenCalledTimes(1);
});

test('condo imports match active amenities and leave unknown areas unassigned', async () => {
  request.mockClear();
  const refresh = jest.fn();
  const amenityProfile = { revision: 3, amenities: { exterior: true } };
  const photo = { filename: 'pool.jpg', room: 'rooftop pool', caption: 'Pool', alt: 'Pool' };
  const area = { name: 'Rooftop Pool', description: 'Shared' };
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'xyz', areas: [area],
    photos: [photo, { ...photo, filename: 'other.jpg', room: 'Pool' }, { ...photo, filename: 'garden.jpg', room: 'Exterior' }] }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 3, amenityProfile }) });
  render(<ChatGPTImport condo={{ id: 7, name: 'Garden' }} plan={{ options: [{ id: area.name, name: area.name }] }} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'condo.zip')] } });
  expect(await screen.findByRole('combobox')).toHaveTextContent(area.name);
  fireEvent.click(screen.getByRole('tab', { name: 'Photos (3)' }));
  expect(screen.getAllByRole('combobox')[1]).toHaveTextContent('Unassigned');
  expect(screen.getAllByRole('combobox')[2]).toHaveTextContent('Exterior');
  expect(screen.getByText(/will check Exterior/)).toBeVisible();
  fireEvent.click(screen.getByText('Import 3 photos · 1 description'));
  await screen.findByText(/Imported 3 photos/);
  expect(request.mock.calls.map(call => call[0])).toEqual(['/photos/condo/7/import', '/photos/condo/7/import']);
  const reader = new FileReader();
  const raw = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[1][1].body);
  });
  const header = JSON.parse(raw.split('\n')[0]);
  expect(refresh).toHaveBeenCalledWith(amenityProfile);
  expect(header.selected[2].division).toBe('Exterior');
  expect(header.areas[0].key).toBe(area.name);
  expect(header.selected[0].division).toBe(area.name);
  expect(header.selected[1].division).toBeNull();
});

test('ordered condo ZIP queue saves approved text separately and confirms archive for new photos', async () => {
  const key = 'hausin:listing:v1:condo-2';
  localStorage.setItem(key, JSON.stringify({ neighborhoodNotes: 'Original' }));
  request.mockReset();
  const photo = { filename: 'pool.jpg', caption: 'Water', captionEs: 'Agua', alt: 'Pool', altEs: 'Alberca',
    room: 'Pool', recommendation: { decision: 'archive', reason: 'Similar angle', order: 1 } };
  for (const response of [
    { digest: 'a', approvedCondo: true, neighborhoodOutput: 'Park nearby', guestAccess: 'Pool', otherThingsToNote: 'Near the beach', photos: [] },
    { digest: 'b', revision: 'r1', approvedCondo: true, photos: [photo] }, { imported: 1 },
  ]) request.mockResolvedValueOnce({ json: async () => response });
  render(<ChatGPTImport condo={{ id: 2, name: 'Garden' }} plan={{ options: [{ id: 'Pool', name: 'Pool' }] }} refresh={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['2'], '02.zip'), new File(['1'], '01.zip')] } });
  await screen.findByText(/01.zip/);
  fireEvent.click(await screen.findByText('Import condo content'));
  await screen.findByText(/Archive on import/);
  expect(JSON.parse(localStorage.getItem(key))).toEqual({ neighborhoodNotes: 'Original', neighborhoodOutput: 'Park nearby', otherThingsToNote: 'Near the beach', access: { en: 'Pool' } });
  localStorage.removeItem(key);
  fireEvent.click(screen.getByText('Import 1 photo'));
  await screen.findByText('Imported 1 photo');
  const reader = new FileReader();
  const body = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[2][1].body);
  });
  expect(JSON.parse(body.split('\n')[0]).selected[0]).toMatchObject({ archive: true, division: 'Pool' });
});

test('existing condo changes require confirmation without adding any files', async () => {
  const refresh = jest.fn();
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'abc', photos: [], approvedCondo: true,
    changes: [{ id: 'a', action: 'Move', filename: 'a.jpg', from: 'Other', room: 'Gym', text: {} }] }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 0, updated: 1 }) });
  render(<ChatGPTImport condo={{ id: 2, name: 'Garden' }} plan={{ options: [] }} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'update.zip')] } });
  const button = await screen.findByText('Import 1 update');
  expect(button).toBeDisabled();
  const confirm = screen.getByLabelText('Apply these changes to existing condo photos');
  expect(button.parentElement).toContainElement(confirm);
  fireEvent.click(confirm);
  fireEvent.click(button);
  await screen.findByText(/Updated 1/);
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('reviewed unit decisions follow allocations and send explicit archive confirmation', async () => {
  const photos = ['airbnb', 'keep', 'archive'].map((disposition, i) => ({
    filename: i + '.jpg', caption: 'Seat', alt: 'Chair', disposition, room: i === 1 ? null : i ? 'Other' : 'Bedroom 1',
  }));
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'abc', photos }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 3 }) });
  render(<ChatGPTImport unit={{ id: 1 }} plan={{ options: [{ id: 5, name: 'Bedroom 1' }] }} refresh={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'unit.zip')] } });
  expect(await screen.findByText('Label Airbnb')).toBeVisible();
  expect(screen.getByText('Keep active without a label')).toBeVisible();
  expect(screen.getByText('Archive on import')).toBeVisible();
  fireEvent.click(screen.getByText('Import 3 photos'));
  await screen.findByText('Imported 3 photos');
  const reader = new FileReader();
  const raw = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls.at(-1)[1].body);
  });
  expect(JSON.parse(raw.split('\n')[0]).selected).toMatchObject({
    0: { disposition: 'airbnb', roomId: 5 }, 1: { disposition: 'keep', roomId: null },
    2: { disposition: 'archive', roomId: 'other', archive: true },
  });
});

test('a combined ZIP saves copy and reusable branding only after the photo import succeeds', async () => {
  const commit = jest.fn(() => true);
  const prepare = jest.fn(() => commit);
  const listing = { title: 'Pool views' };
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'abc', listing, photos: [],
    gallery: { shared: ['one'], coverLayer: 'overlay' } }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 0 }) });
  render(<ChatGPTImport unit={{ id: 43 }} plan={{ options: [] }} refresh={jest.fn()} prepareListing={prepare} />);
  fireEvent.change(screen.getByLabelText('Import listing ZIP'), { target: { files: [new File(['zip'], 'unit.zip')] } });
  await screen.findByText(/Includes listing copy/);
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Import 0 photos'));
  await screen.findByText('Airbnb photo order saved');
  expect(prepare).toHaveBeenCalledWith(listing, true);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('hausin:airbnb:cover:v1:43')).toBe('overlay');
  localStorage.removeItem('hausin:airbnb:cover:v1:43');
});

test('existing unit changes require confirmation and preserve branding', async () => {
  const refresh = jest.fn();
  const key = 'hausin:airbnb:cover:v1:12';
  localStorage.setItem(key, 'overlay');
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'abc', revision: 'one', photos: [],
    changes: [{ id: 'old', filename: 'old.jpg', action: 'Archive', from: 'Bedroom', room: 'Bedroom', text: {} }],
    gallery: { update: true, shared: [] } }) }).mockResolvedValueOnce({ json: async () => ({ updated: 1 }) });
  render(<ChatGPTImport unit={{ id: 12 }} plan={{ options: [] }} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'update.zip')] } });
  const confirm = await screen.findByLabelText('Apply these changes to existing unit photos');
  const button = screen.getByText('Import 1 update');
  expect(button).toBeDisabled();
  expect(button.parentElement).toContainElement(confirm);
  fireEvent.click(confirm);
  fireEvent.click(button);
  await screen.findByText(/Airbnb photo order saved/);
  expect(localStorage.getItem(key)).toBe('overlay');
  localStorage.removeItem(key);
});

function reviewedFile() {
  const comment = 'hausin-batches-v1:' + JSON.stringify([[30, 10, 'a'.repeat(64)], [70, 10, 'b'.repeat(64)]]);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, 2, true);
  end.setUint32(16, 80, true);
  end.setUint16(20, comment.length, true);
  return new File([new Uint8Array(80), end.buffer, comment], 'review.zip');
}

test.each(['unit', 'condo'])('%s presents two batches as one review and commits once', async type => {
  request.mockClear();
  const refresh = jest.fn();
  const props = { [type]: { id: 42, name: 'Test' } };
  for (const [index, key] of ['a', 'b'].entries()) {
    request.mockResolvedValueOnce({ json: async () => ({
      digest: key.repeat(64), context: 'same', batch: { number: index + 1, total: 2 },
      photos: [{ filename: key + '.jpg', caption: 'Chair', alt: 'A chair', room: 'Other' }],
    }) });
  }
  request.mockResolvedValueOnce({ json: async () => ({ session: 'ticket' }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 2 }) });
  render(<ChatGPTImport {...props} plan={{ options: [] }} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [reviewedFile()] } });
  const submit = await screen.findByText('Import 2 photos');
  expect(request).toHaveBeenCalledTimes(2);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await screen.findByText('Imported 2 photos');
  expect(refresh).toHaveBeenCalledTimes(1);
  const headers = await Promise.all(request.mock.calls.map(([, { body }]) => new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(JSON.parse(reader.result.split('\n')[0]));
    reader.readAsText(body);
  })));
  expect(headers.map(h => h.action)).toEqual(['preview', 'preview', 'stage', 'import']);
  expect(headers[3].session).toBe('ticket');
  expect(Object.keys(headers[3].selected)).toEqual(['0', '1']);
});

test('a changed second batch never exposes a partial import', async () => {
  request.mockClear();
  for (const number of [1, 2]) request.mockResolvedValueOnce({ json: async () => ({
    digest: 'a'.repeat(64), context: 'same', batch: { number, total: 2 }, photos: [],
  }) });
  render(<ChatGPTImport unit={{ id: 1 }} plan={{ options: [] }} refresh={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [reviewedFile()] } });
  await screen.findByText(/Incomplete or mismatched import/);
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Import 0 photos')).toBeDisabled();
});
