import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import PropertyPhotos from './PropertyPhotos';

jest.mock('../components/layout/PageScaffold', () => ({ children }) => <div>{children}</div>);

const root = '/api/admin/property-photos';
const owners = { unit: [{ id: 1, name: 'Test Suite', condoId: 2 }], condo: [{ id: 2, name: 'Test Plaza' }] };
const originalFetch = global.fetch;

beforeEach(() => {
  URL.createObjectURL = jest.fn(() => 'blob:private');
  URL.revokeObjectURL = jest.fn();
  let active = [];
  global.fetch = jest.fn(async (path, options) => {
    let data = { active, archive: [] };
    if (path.endsWith('/rooms')) data = { revision: 1, rooms: [{ id: 7, name: 'Garden Suite' }] };
    if (path === root) data = owners;
    if (path === root + '/condo/2') data = { ...data, revision: 'r1', enabledAmenities: { Gym: true },
      amenityNotes: { Gym: '09:00 to 21:00' }, notes: 'Private' };
    if (options.method === 'POST') {
      data = { id: 'a', revision: 'r2' };
      active = [{ id: 'a', cover: true, size: 200, division: '', alt: '', caption: '', labels: [] }];
    }
    if (options.method === 'PATCH') active = [{ ...active[0], ...JSON.parse(options.body), division: 'Garden Suite' }];
    return { ok: true, json: async () => data, blob: async () => new Blob() };
  });
});

afterEach(() => { global.fetch = originalFetch; });

async function openUnit() {
  render(<PropertyPhotos />);
  fireEvent.mouseDown(screen.getByLabelText('Choose a unit'));
  fireEvent.click(await screen.findByText('Test Suite'));
  await screen.findByText('No photos yet');
}

test('unit links to its shared condo gallery', async () => {
  await openUnit();
  fireEvent.click(screen.getByText(/Common areas/));
  await screen.findByText('Upload the first photos for Test Plaza.');
  expect(fetch).toHaveBeenCalledWith(root + '/condo/2', expect.anything());
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByText('Download condo brief'));
    const reader = new FileReader();
    const raw = await new Promise(resolve => {
      reader.onload = () => resolve(reader.result);
      reader.readAsText(URL.createObjectURL.mock.calls[0][0]);
    });
    expect(JSON.parse(raw)).toEqual({ condo: 'Test Plaza', condoId: 2,
      enabledAmenities: { Gym: true, Other: true }, amenityNotes: { Gym: '09:00 to 21:00' } });
  } finally { click.mockRestore(); }
});

test('shared batch uploads advance the revision after each accepted photo', async () => {
  await openUnit();
  fireEvent.click(screen.getByText(/Common areas/));
  await screen.findByText('Upload the first photos for Test Plaza.');
  fireEvent.change(screen.getByLabelText('Upload photos'), {
    target: { files: ['one','two'].map(name => new File([name], name + '.png', { type: 'image/png' })) },
  });
  await screen.findByText(/added to Test Plaza/);
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST').map(([path]) => path))
    .toEqual([root + '/condo/2?revision=r1', root + '/condo/2?revision=r2']);
});

test('admin can keep an unlabelled image then add a room, alt text and both labels without publishing', async () => {
  await openUnit();
  fireEvent.change(screen.getByLabelText('Upload photos'), {
    target: { files: [new File(['image'], 'test.png', { type: 'image/png' })] },
  });
  fireEvent.click(await screen.findByLabelText('Open photo 1'));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Room or area/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Garden Suite' }));
  fireEvent.change(screen.getByLabelText('Alt text'), { target: { value: 'Blue bed beside a garden window' } });
  fireEvent.click(screen.getByLabelText('HausIn'));
  fireEvent.click(screen.getByLabelText('Airbnb'));
  fireEvent.click(screen.getByText('Save changes'));
  expect(await screen.findByText('Garden Suite')).toBeInTheDocument();
  const edit = fetch.mock.calls.find(([, options]) => options.method === 'PATCH');
  expect(JSON.parse(edit[1].body)).toEqual({
    action: 'edit', alt: 'Blue bed beside a garden window', division: '', roomId: 7,
    caption: '', labels: ['HausIn', 'Airbnb'],
  });
  expect(fetch.mock.calls.every(([path]) => path.startsWith(root))).toBe(true);
});
