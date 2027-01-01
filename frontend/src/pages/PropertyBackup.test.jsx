import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PropertyBackup from './PropertyBackup';
import { request } from './photoLibrary';

jest.mock('./photoLibrary', () => ({ api: '/photos', request: jest.fn() }));

const preview = {
  name: 'Example', date: '2026-12-30T00:00:00Z', ticket: 'preview', expires: 123,
  current: { Rooms: 1 }, after: { Rooms: 2 }, archive: 1, local: {},
};
const upload = () => fireEvent.change(screen.getByLabelText('Choose Full Backup ZIP'),
  { target: { files: [new File(['test'], 'backup.zip')] } });

beforeEach(() => { request.mockReset(); localStorage.clear(); });

test.each(['unit', 'condo'])('%s requires a preview and an explicit confirmation', async type => {
  const reload = jest.fn();
  request.mockResolvedValueOnce({ json: async () => preview }).mockResolvedValueOnce({ json: async () => ({ restored: true, rooms: {} }) });
  render(<PropertyBackup id={9} type={type} reload={reload} />);
  upload();
  const button = await screen.findByText('Confirm restore');
  expect(button).toBeDisabled();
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
  request.mockResolvedValue({ json: async () => preview });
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
