import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PropertyBackup from './PropertyBackup';
import { request } from './photoLibrary';

jest.mock('./photoLibrary', () => ({ api: '/photos', request: jest.fn() }));

const preview = {
  name: 'Example', date: '2026-12-30T00:00:00Z', ticket: 'preview', expires: 123,
  current: { Rooms: 1 }, after: { Rooms: 2 }, archive: 1, reactivate: 2, layout: 'retain', local: {},
};
const upload = () => fireEvent.change(screen.getByLabelText('Choose Full Backup ZIP'),
  { target: { files: [new File(['test'], 'backup.zip')] } });

beforeEach(() => { request.mockReset(); localStorage.clear(); });

test.each(['unit', 'condo'])('%s requires a preview and an explicit confirmation', async type => {
  const reload = jest.fn();
  request.mockResolvedValueOnce({ json: async () => JSON.parse(JSON.stringify(preview)) }).mockResolvedValueOnce({ json: async () => ({ restored: true, rooms: {} }) });
  render(<PropertyBackup id={9} type={type} reload={reload} />);
  upload();
  const button = await screen.findByText('Confirm restore');
  expect(button).toBeDisabled();
  expect(screen.getByText('Moving to Archived: 1')).toBeVisible();
  expect(screen.getByText('Returning to active photos: 2')).toBeVisible();
  expect(screen.getByText(/No photos will be permanently deleted/)).toBeVisible();
  expect(screen.getByRole('checkbox', { name: /apply the changes shown/ })).not.toBeChecked();
  expect(Boolean(screen.queryByText(/backup has no saved layout/))).toBe(type === 'unit');
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][0]).toBe('/photos/' + type + '/9/restore');
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(button);
  await screen.findByText('Reload dashboard');
  const reader = new FileReader();
  const body = await new Promise(resolve => {
    reader.onload = () => resolve(reader.result);
    reader.readAsText(request.mock.calls[1][1].body);
  });
  expect(JSON.parse(body.split('\n')[0])).toMatchObject({ mode: 'restore', ticket: 'preview', expires: 123 });
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText('Reload dashboard'));
  expect(reload).toHaveBeenCalledTimes(1);
});

test('cancel and a stale local draft never send a restore', async () => {
  request.mockResolvedValue({ json: async () => JSON.parse(JSON.stringify(preview)) });
  render(<PropertyBackup id={3} type="unit" />);
  upload();
  fireEvent.click(await screen.findByText('Cancel'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(request).toHaveBeenCalledTimes(1);
  upload();
  fireEvent.click(await screen.findByRole('checkbox'));
  localStorage.setItem('hausin:listing:v1:unit-3', '{}');
  fireEvent.click(screen.getByText('Confirm restore'));
  await screen.findByText(/Listing changed/);
  expect(request).toHaveBeenCalledTimes(2);
});

test('export uses the destination picker and only includes the current property drafts', async () => {
  localStorage.setItem('hausin:listing:v1:unit-3', '{"wifi":"yes"}');
  localStorage.setItem('hausin:listing:v1:unit-30', 'Unrelated');
  localStorage.setItem('token', 'Private');
  window.showSaveFilePicker = jest.fn(async () => ({ createWritable: async () => 'file' }));
  const pipeTo = jest.fn();
  request.mockResolvedValue({ body: { pipeTo } });
  render(<PropertyBackup id={3} type="unit" />);
  fireEvent.click(screen.getByText('Download Full Backup'));
  await waitFor(() => expect(pipeTo).toHaveBeenCalledWith('file'));
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('/photos/unit/3/backup');
  expect(options.body).toContain('wifi');
  expect(options.body).not.toMatch(/Private|Unrelated/);
  delete window.showSaveFilePicker;
});

test('read-only previews disable downloads and restore', () => {
  render(<PropertyBackup id={9} type="condo" disabled />);
  expect(screen.getByText('Download Full Backup')).toBeDisabled();
  expect(screen.getByLabelText('Choose Full Backup ZIP')).toBeDisabled();
});

test.each([
  ['automatic', /Rooms will still be suggested/],
  ['replace', /layout and beds from the backup/],
  ['unchanged', /layout and beds will stay the same/],
])('explains the %s layout outcome', async (layout, message) => {
  request.mockResolvedValueOnce({ json: async () => ({ ...preview, layout }) });
  render(<PropertyBackup id={9} type="unit" />);
  upload();
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByText('Confirm restore')).toBeDisabled();
});
