import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { matchRoom, matchDescription } from './importRooms';
import ChatGPTImport from './ChatGPTImport';
import { request } from '../photoLibrary';

jest.mock('../photoLibrary', () => ({ api: '/photos', request: jest.fn() }));

test('reviews both languages, skips duplicates and preselects the saved room ID', async () => {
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
  fireEvent.change(screen.getByDisplayValue('Cama'), { target: { value: 'Dormitorio' } });
  fireEvent.click(screen.getByText('Import 1 photo'));
  await screen.findByText('Imported 1 photo');
  expect(refresh).toHaveBeenCalledTimes(1);
  const reader = new FileReader();
  const body = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[1][1].body);
  });
  expect(JSON.parse(body.split('\n')[0])).toEqual({ action: 'import', digest: 'abc',
    selected: { 0: { caption: 'Bed', alt: 'White bed', captionEs: 'Dormitorio', altEs: 'Cama blanca', roomId: 4 } } });
});

test('room descriptions can be imported independently when photos already exist', async () => {
  const area = { name: 'Main bedroom', description: 'Bedroom', descriptionEs: 'Habitación' };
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
  const photo = { filename: 'pool.jpg', room: 'rooftop pool', caption: 'Pool', alt: 'Pool', captionEs: 'Alberca', altEs: 'Alberca' };
  const area = { name: 'Rooftop Pool', description: 'Shared', descriptionEs: 'Compartida' };
  request.mockResolvedValueOnce({ json: async () => ({ digest: 'xyz', areas: [area],
    photos: [photo, { ...photo, filename: 'other.jpg', room: 'Pool' }] }) })
    .mockResolvedValueOnce({ json: async () => ({ imported: 2 }) });
  render(<ChatGPTImport condo={{ id: 7, name: 'Garden' }} plan={{ options: [{ id: area.name, name: area.name }] }} refresh={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose ChatGPT ZIP'), { target: { files: [new File(['zip'], 'condo.zip')] } });
  expect(await screen.findByRole('combobox')).toHaveTextContent(area.name);
  fireEvent.click(screen.getByRole('tab', { name: 'Photos (2)' }));
  expect(screen.getAllByRole('combobox')[1]).toHaveTextContent('Unassigned');
  fireEvent.click(screen.getByText('Import 2 photos · 1 description'));
  await screen.findByText(/Imported 2 photos/);
  expect(request.mock.calls.map(call => call[0])).toEqual(['/photos/condo/7/import', '/photos/condo/7/import']);
  const reader = new FileReader();
  const raw = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[1][1].body);
  });
  const header = JSON.parse(raw.split('\n')[0]);
  expect(header.areas[0].key).toBe(area.name);
  expect(header.selected[0].division).toBe(area.name);
  expect(header.selected[1].division).toBeNull();
});
