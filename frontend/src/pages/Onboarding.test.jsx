import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import Onboarding from './Onboarding';
import setAdjustments from './onboarding/__fixtures__/setAdjustments.json';
import { simulationRooms } from './onboarding/simulation';
import { renderSimulation } from './onboarding/simulationPdf';
import { blankAssessment, changeLayout, essentials, missingDetails } from './onboarding/assessment';

jest.mock('./onboarding/simulationPdf', () => ({ renderSimulation: jest.fn() }));
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() }));
jest.mock('../components/layout/PageScaffoldTable', () => ({ stickyHeader, children }) => <>{stickyHeader}{children}</>);

const rule = { basis: 'unit', qty: 1, types: [], rooms: [], classification: 'essential' };
const item = (id, en, settings) => ({ id, en, es: 'ES ' + en, category_id: 1, kind: 'item', active: true, settings: { ...rule, ...settings } });
const catalog = {
  rooms: { bedroom: 'Bedroom', studio: 'Sleeping area', bathroom: 'Bathroom', half_bath: 'Half bathroom', living: 'Living room' },
  rows: [
    { id: 1, kind: 'category', active: true, en: 'Basics', es: 'Básicos' },
    item(2, 'Hangers', { basis: 'room', rooms: ['studio','bedroom'], qty: 8 }),
    item(3, 'Pillow', { basis: 'bed', rooms: ['studio','bedroom'], beds: { queen: 2, single: 1, sofa_bed: 0 } }),
    item(4, 'Placemat', { basis: 'dining_seat', rooms: ['dining','dining_area'] }),
    item(5, 'Hand towels', { basis: 'room', rooms: ['bathroom','half_bath'], qty: 2 }),
    item(6, 'Bath rug', { basis: 'room', rooms: ['bathroom'], qty: 2 }),
    item(7, 'Glasses', { basis: 'guest', minimumTotal: 4, additional: 2 }),
    item(8, 'Fan', { classification: 'optional' }),
    { ...item(9, 'Archived', {}), active: false },
    { ...item(1, 'Shades', { basis: 'room', rooms: ['studio','bedroom','living'] }), kind: 'group' },
    { ...item(10, 'Blinds', {}), group_id: 1 },
    { ...item(11, 'Curtains', {}), group_id: 1 },
  ],
};
const contact = { client_name: 'Test Client', email: 'test@example.com', phone: '+52 000 000 0000' };
const draft = { name: 'Test home', layout: { ...blankAssessment.layout, bedroom: 2, pax: 6, bathroom: 2, half_bath: 1,
  dining: 3, dining_seats: 4, living: 1, cooking: 'kitchen' },
  beds: { 'bedroom:1': { queen: 1 }, 'bedroom:2': { single: 2 }, 'living:1': { sofa_bed: 1 } } };

test('only applicable essentials count, alternatives share a minimum and allocated totals reconcile', () => {
  const totals = essentials(draft, catalog, false);
  expect(Object.fromEntries(totals.map(r => [r.en, r.count]))).toEqual({
    Hangers: 16, Pillow: 4, Placemat: 4, 'Hand towels': 6, 'Bath rug': 4, Glasses: 8, 'Blinds or Curtains': 3,
  });
  const allocated = essentials(draft, catalog, true);
  for (const row of totals) {
    expect(allocated.filter(r => r.en === row.en).reduce((sum, r) => sum + r.count, 0)).toBe(row.count);
  }
  expect(allocated.find(r => r.en === 'Placemat').location).toBe('Breakfast bar');
  expect(allocated.filter(r => r.en === 'Hangers').map(r => r.location)).toEqual(['Bedroom 1','Bedroom 2']);
});

test('removing rooms drops obsolete beds and seats', () => {
  const studio = changeLayout(changeLayout(changeLayout(draft, 'bedroom', 0), 'living', 0), 'dining', 0);
  expect(studio.beds).toEqual({});
  expect(studio.layout.dining_seats).toBeNull();
  expect(missingDetails(studio)).toEqual(['beds in sleeping area']);
  expect(missingDetails({ ...studio, beds: { 'studio:1': { queen: 1 } } })).toEqual([]);
  expect(missingDetails(changeLayout(draft, 'dining_seats', null))).toEqual(['dining seats']);
});

function open(rows = []) {
  api.get.mockImplementation(async url => ({ data: url === '/api/admin/onboarding' ? rows : catalog }));
  render(<ThemeProvider theme={theme}><Onboarding /></ThemeProvider>);
}
async function choose(label, name) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole('option', { name }));
}
async function addRequestedItem(query, name) {
  const input = screen.getByLabelText('Add On request item');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: query } });
  fireEvent.click(await screen.findByRole('option', { name }));
  expect(input).toHaveValue('');
  expect(screen.queryByRole('listbox')).toBeNull();
}
const fill = (label, value) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
async function addBed(name, another = false) {
  fireEvent.click(screen.getByRole('button', { name: another ? 'Add another bed type' : 'Add bed type' }));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}
const start = async () => {
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('+ New Onboarding'));
};

beforeEach(() => jest.clearAllMocks());
test('a studio can preview without a name, a saved unit or any write', async () => {
  open();
  await start();
  fireEvent.click(screen.getByText('Generate essentials'));
  expect(screen.getByRole('alert')).toHaveTextContent(/unit type/);
  await choose('Unit type', 'Studio');
  fill('Guest capacity', '2');
  fill('Bathrooms', '1');
  await choose('Kitchen', 'Kitchenette');
  await choose('Living room', 'No');
  await choose('Dining', 'No');
  await addBed('Queen');
  fireEvent.click(screen.getByText('Generate essentials'));
  await screen.findByText('Hangers');
  expect(screen.queryByText('Placemat')).toBeNull();
  expect(screen.queryByText('Fan')).toBeNull();
  fireEvent.click(screen.getByText('By room'));
  expect(screen.getAllByText('Sleeping area').length).toBeGreaterThan(0);
  fill('Property reference', 'Studio draft');
  fireEvent.click(screen.getByText('Edit layout'));
  expect(screen.getByLabelText('Property reference')).toHaveValue('Studio draft');
  expect(screen.getByLabelText('Queen')).toHaveValue(1);
  expect(api.post).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
}, 15000);

test('save a partial draft and resume by property reference', async () => {
  api.post.mockResolvedValue({ data: { id: 6, revision: 1 } });
  api.put.mockResolvedValue({ data: { id: 6, revision: 2 } });
  open();
  await start();
  fill('Property reference', 'Future home');
  fireEvent.click(screen.getByText('Save draft'));
  const entry = await screen.findByText('Future home');
  expect(api.post).toHaveBeenCalledWith('/api/admin/onboarding', { ...blankAssessment, name: 'Future home' });
  fireEvent.click(entry);
  fill('Guest capacity', '4');
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Save draft'));
  await screen.findByText('4');
  expect(api.put).toHaveBeenCalledWith('/api/admin/onboarding/6', expect.objectContaining({ revision: 1 }));
});

test('prospect exclusions follow stable IDs and never change onboarding minimums', () => {
  const excluded = [64, 66, 85, 86, 87, 88, 89, 90, 91, 92, 93, 126, 127, 128, 136, 137, 138, 139];
  const supplies = excluded.map(id => item(id, 'Supply ' + id, {}));
  const source = { rows: [catalog.rows[0], ...supplies, item(67, 'Sponge holder', {}), item(69, 'Shakers', {}),
    item(94, 'Duvet cover', {}), item(113, 'Safe', { rooms: ['bedroom'], classification: 'optional' }),
    item(180, 'Beach toys', { classification: 'optional', qty: 2 })], rooms: catalog.rooms };
  const rooms = simulationRooms({ ...draft, layout: { ...draft.layout, dining: 0, dining_seats: null } }, source, 'en');
  expect(rooms.flatMap(room => room.essential.map(r => r.name))).toEqual(['Duvet cover','Shakers','Sponge holder']);
  expect(rooms.flatMap(room => room.optional.map(r => [r.name,r.count]))).toEqual([['Beach toys',2],['Safe',1]]);
  expect(essentials(draft, source, false)).toHaveLength(excluded.length + 3);
});

test('simulation uses translated room names, alternative choices and quantities', () => {
  const source = { rows: catalog.rows.map(r => r.id === 7 ? { ...r, settings: { ...r.settings, rooms: ['kitchen'] } } : r) };
  const rooms = simulationRooms(draft, source, 'es');
  const bedroom = rooms.find(r => r.title === 'Recámara 2');
  expect(bedroom.essential).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'ES Blinds o ES Curtains', count: 1 }),
    expect.objectContaining({ name: 'ES Hangers', count: 8 }),
  ]));
  expect(rooms.find(r => r.title === 'Cocina').essential[0].count).toBe(8);
  expect(rooms.find(r => r.title === 'Barra desayunadora').essential[0].count).toBe(4);
  expect(rooms.find(r => r.title === 'Medio baño').essential).toHaveLength(1);
  expect(rooms.flatMap(r => r.essential).some(i => i.name.includes('Archived'))).toBe(false);
});

test('preview is read-only and generating a new simulation saves and downloads in the selected language', async () => {
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:test');
  URL.revokeObjectURL = jest.fn();
  try {
    renderSimulation.mockResolvedValue(new Blob(['test'], { type: 'application/pdf' }));
    open();
    await screen.findByText(/Start a new onboarding/);
    fireEvent.click(screen.getByText('Simulations'));
    fireEvent.click(screen.getByText('+ New Simulation'));
    for (const action of ['Preview PDF', 'Generate PDF']) {
      fireEvent.click(screen.getByText(action));
      const alert = screen.getByRole('alert');
      for (const label of ['property reference', 'client name', 'email', 'phone', 'half bathrooms',
        'outdoor space', 'private pool', 'private rooftop', 'laundry machine', 'office']) {
        expect(alert).toHaveTextContent(label);
      }
    }
    expect(renderSimulation).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    fill('Property reference', 'New prospect');
    fill('Client name', contact.client_name);
    fill('Email', contact.email);
    fill('Phone', contact.phone);
    await choose('PDF language', 'Español');
    await choose('Unit type', 'Studio');
    fill('Guest capacity', '2');
    fill('Bathrooms', '1');
    await choose('Kitchen', 'Kitchenette');
    await choose('Living room', 'No');
    await choose('Dining', 'No');
    fill('Half-bathrooms', '0');
    for (const label of ['Outdoor space', 'Private pool', 'Private rooftop', 'Laundry Machine', 'Office']) {
      await choose(label, 'No');
    }
    fireEvent.click(screen.getByText('Generate PDF'));
    expect(screen.getByRole('alert')).toHaveTextContent('beds in sleeping area');
    expect(renderSimulation).not.toHaveBeenCalled();
    await addBed('King');
    await addBed('Single', true);
    fill('Single', '2');
    fireEvent.click(screen.getByLabelText('Add another bed type'));
    expect(screen.queryByRole('menuitem', { name: 'Sofa bed' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByText(/Save assessment|Save draft/)).toBeNull();
    fireEvent.click(screen.getByText('Preview PDF'));
    expect(await screen.findByTitle('Owner guide PDF')).toHaveAttribute('src', 'blob:test#navpanes=0&view=FitH');
    expect(renderSimulation).toHaveBeenCalledWith(expect.objectContaining({
      name: 'New prospect', client_name: contact.client_name,
    }), catalog, 'es');
    expect(renderSimulation.mock.calls[0][0]).not.toHaveProperty('email');
    expect(renderSimulation.mock.calls[0][0]).not.toHaveProperty('phone');
    expect(screen.getByText('Generate PDF')).toBeEnabled();
    fireEvent.click(screen.getByText('Edit simulation'));
    expect(screen.getByLabelText('King')).toHaveValue(1);
    expect(screen.getByLabelText('Single')).toHaveValue(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();

    api.post.mockResolvedValueOnce({ data: { id: 9, revision: 1 } });
    const download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByText('Generate PDF'));
    await screen.findByText('New prospect');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][1].pdf_base64).toBe(btoa('test'));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.instances[0].download).toBe('HausIn-equipamiento.pdf');
  } finally {
    jest.restoreAllMocks();
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
}, 15000);

test('simulation records are separate, editable and keep their language', async () => {
  api.put.mockResolvedValue({ data: { id: 6, revision: 2 } });
  api.post.mockResolvedValue({ data: { id: 6, revision: 1, updated_at: '2027-01-02T01:00:00Z' } });
  open([{ ...draft, id: 3, simulation_language: null }]);
  await screen.findByText('Test home');
  fireEvent.click(screen.getByText('Simulations'));
  expect(screen.queryByText('Test home')).toBeNull();
  fireEvent.click(screen.getByText('+ New Simulation'));
  fill('Property reference', 'Prospect');
  fill('Client name', 'Test Client');
  fill('Email', 'test@example.com');
  fill('Phone', '+52 000 000 0000');
  await choose('PDF language', 'Español');
  fill('Guest capacity', '4');
  fireEvent.click(screen.getByText('Save simulation'));
  const entry = await screen.findByText('Prospect');
  expect(api.post).toHaveBeenCalledWith('/api/admin/onboarding', expect.objectContaining({ simulation_language: 'es' }));
  expect(screen.getByText('01/01/2027')).toBeInTheDocument();
  expect(screen.getByText('Test Client · Esp')).toBeInTheDocument();
  expect(screen.getByText('test@example.com')).toBeInTheDocument();
  expect(screen.getByText('+52 000 000 0000')).toBeInTheDocument();
  fill('Search property, client or contact', 'EXAMPLE.COM');
  expect(entry).toBeInTheDocument();
  fireEvent.click(entry);
  expect(screen.getByLabelText('Client name')).toHaveValue('Test Client');
  expect(screen.getByLabelText('Phone')).toHaveValue('+52 000 000 0000');
  expect(screen.getByLabelText('Guest capacity')).toHaveValue(4);
  expect(screen.getByLabelText('PDF language')).toHaveTextContent('Español');
  await choose('PDF language', 'English');
  fireEvent.click(screen.getByText('Save changes'));
  await screen.findByText('Prospect');
  expect(api.put).toHaveBeenCalledWith('/api/admin/onboarding/6', expect.objectContaining({ revision: 1, simulation_language: 'en' }));
  fireEvent.click(screen.getByText('Onboarding'));
  expect(screen.getByText('Test home')).toBeInTheDocument();
  expect(screen.queryByText('Prospect')).toBeNull();
}, 15000);

test('simulation omits legacy sofa beds from counts and keeps the sofa choice', () => {
  const settings = { rooms: ['living'], basis: 'room' };
  const source = { rows: [...catalog.rows,
    { ...item(21, 'Seating', settings), kind: 'group' },
    { ...item(141, 'Sofa', settings), group_id: 21 },
    { ...item(142, 'Sofa bed', settings), group_id: 21 },
  ] };
  const rooms = simulationRooms({ ...draft, beds: { ...draft.beds,
    'bedroom:1': { queen: 1, single: 2, sofa_bed: 1 } } }, source, 'en');
  const bedroom = rooms.find(room => room.title === 'Bedroom 1');
  expect(bedroom.details).toBe('1 × Queen bed · 2 × Single bed');
  expect(bedroom.essential).toContainEqual(expect.objectContaining({ name: 'Pillow', count: 4 }));
  const living = rooms.find(room => room.title === 'Living room');
  expect(living.details).toBe('');
  expect(living.essential).toContainEqual(expect.objectContaining({ name: 'Sofa', count: 1 }));
  expect(JSON.stringify(rooms)).not.toContain('Sofa bed');
});

test('generate from preview saves the existing revision before downloading the previewed file', async () => {
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:preview');
  URL.revokeObjectURL = jest.fn();
  const download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    open([{ ...draft, ...contact, simulation_language: 'en', id: 4, revision: 3 }]);
    await screen.findByText(/Start a new onboarding/);
    fireEvent.click(screen.getByText('Simulations'));
    fireEvent.click(screen.getByText('Test home'));
    fill('Property reference', 'Updated prospect');
    renderSimulation.mockRejectedValueOnce(new Error('Render error'));
    fireEvent.click(screen.getByText('Generate PDF'));
    await screen.findByText(/Could not generate the PDF/);
    expect(api.put).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    renderSimulation.mockClear().mockResolvedValue(new Blob(['guide']));
    fireEvent.click(screen.getByText('Preview PDF'));
    await screen.findByTitle('Owner guide PDF');
    expect(api.put).not.toHaveBeenCalled();
    api.put.mockRejectedValueOnce({ response: { data: { error: 'Save failed' } } });
    fireEvent.click(screen.getByText('Generate PDF'));
    await screen.findByText('Save failed');
    expect(download).not.toHaveBeenCalled();
    api.put.mockResolvedValueOnce({ data: { id: 4, revision: 4 } });
    fireEvent.click(screen.getByText('Generate PDF'));
    await screen.findByText('Updated prospect');
    expect(api.put).toHaveBeenLastCalledWith('/api/admin/onboarding/4', expect.objectContaining({ revision: 3 }));
    expect(api.post).not.toHaveBeenCalled();
    expect(renderSimulation).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.instances[0].download).toBe('HausIn-equipment.pdf');
  } finally {
    download.mockRestore();
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});

test('room and area sections count common items once and localize security and access', () => {
  const source = { rows: [
    { id: 181, kind: 'category', en: 'Cleaning equipment', es: 'Equipo de limpieza' },
    { ...item(186, 'Plunger', {}), category_id: 181 },
    { ...item(189, 'First aid kit', {}), category_id: 188 },
    { ...item(194, 'Lockbox', {}), category_id: 193 },
    { ...item(195, 'Access card', { classification: 'optional' }), category_id: 193 },
    item(113, 'Safe', { rooms: ['bedroom'], classification: 'optional' }),
    item(134, 'Hair dryer', { rooms: ['bathroom'] }),
    item(197, 'Entrance doormat', {}),
  ] };
  const noDining = { ...draft, layout: { ...draft.layout, dining: 0, dining_seats: null } };
  const rooms = simulationRooms(noDining, source, 'en');
  expect(rooms.map(r => r.title)).toEqual(['Full bathroom 1', 'Entrance', 'Cleaning equipment', 'Security and Access']);
  expect(rooms[0].essential[0]).toMatchObject({ name: 'Hair dryer', count: 1 });
  const security = rooms[3];
  expect(security.essential.map(i => i.name)).toEqual(['First aid kit', 'Lockbox']);
  expect(security.optional.map(i => i.name)).toEqual(['Access card', 'Safe']);
  expect(simulationRooms(noDining, source, 'es').map(r => r.title)).toEqual([
    'Baño completo 1', 'Entrada', 'Equipo de limpieza', 'Seguridad y acceso',
  ]);
});

test('mixed bed sizes are summarized once per room and guide labels are localized', () => {
  const sized = (id, bed) => item(id, 'Sized item', { basis: 'bed', beds: { [bed]: 1 } });
  const source = { rows: [catalog.rows[0], sized(76, 'king'), sized(79, 'single'),
    sized(81, 'king'), sized(84, 'single'), sized(94, 'king'), sized(97, 'single'),
    ...[38, 116, 119].map(id => item(id, 'Original', { basis: 'room', rooms: ['bedroom'] })),
    { ...item(11, 'Window', { basis: 'room', rooms: ['bedroom'] }), kind: 'group' },
    ...[104, 103].map(id => ({ ...item(id, 'Original', {}), group_id: 11 })),
  ] };
  const input = { ...draft, beds: { 'bedroom:1': { king: 1 }, 'bedroom:2': { king: 1, single: 2 } } };
  const bedrooms = simulationRooms(input, source, 'en');
  const first = bedrooms.find(room => room.title === 'Bedroom 1');
  const second = bedrooms.find(room => room.title === 'Bedroom 2');
  expect(first.details).toBe('King bed');
  expect(second.details).toBe('1 × King bed · 2 × Single bed');
  expect(Object.fromEntries(second.essential.map(i => [i.name, i.count]))).toEqual({
    Duvet: 3, 'Duvet cover': 3, 'Mattress protector': 3, 'TV with remote control': 1,
    'A/C with remote control': 1, 'Curtains or Blackout': 1, 'Corkscrew & bottle opener': 1,
  });
  const spanish = simulationRooms(input, source, 'es').find(room => room.title === 'Recámara 2');
  expect(spanish.essential.map(i => i.name)).toEqual(expect.arrayContaining([
    'Edredón', 'Protector de colchón', 'Funda de edredón', 'TV con control remoto',
    'A/C con control remoto', 'Cortinas o Blackout', 'Sacacorchos y destapador',
  ]));
});

test('breakfast bar stools follow configured seats and streaming labels stay short', () => {
  const source = { rows: [...catalog.rows, item(151, 'Streaming device with remote control',
    { basis: 'room', rooms: ['living'], classification: 'optional' })] };
  const rooms = simulationRooms(draft, source, 'en');
  expect(rooms.find(r => r.title === 'Breakfast bar').essential.map(i => [i.name, i.count]))
    .toEqual([['Bar stool', 4], ['Placemat', 4]]);
  expect(rooms.find(r => r.title === 'Living room').optional[0].name).toBe('Streaming device');
  const spanish = simulationRooms({ ...draft, layout: { ...draft.layout, dining_seats: 2 } }, source, 'es');
  expect(spanish.find(r => r.title === 'Barra desayunadora').essential[0]).toMatchObject({ name: 'Banco para barra', count: 2 });
  expect(spanish.find(r => r.title === 'Sala').optional[0].name).toBe('Dispositivo de streaming');
  const dining = simulationRooms({ ...draft, layout: { ...draft.layout, dining: 1 } }, source, 'en');
  expect(dining.flatMap(r => r.essential.map(i => i.name))).not.toContain('Bar stool');
});

test('PDF readiness requires contacts, dining seats when applicable and a bed in every bedroom', () => {
  const full = { ...draft, ...contact, simulation_language: 'es' };
  expect(missingDetails(full)).toEqual([]);
  expect(missingDetails({ ...full, email: 'invalid', client_name: ' ', phone: '  ' }))
    .toEqual(['client name', 'valid email', 'phone']);
  expect(missingDetails({ ...full, beds: { 'bedroom:1': { king: 1 }, 'bedroom:2': { sofa_bed: 1 } } }))
    .toEqual(['beds in bedroom 2']);
  expect(missingDetails(changeLayout(full, 'dining_seats', null))).toEqual(['dining seats']);
  expect(missingDetails(changeLayout(full, 'dining', 0))).toEqual([]);
});

test('saved PDF can be previewed and downloaded without editing or regenerating', async () => {
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:saved');
  URL.revokeObjectURL = jest.fn();
  try {
    const guide = { ...draft, ...contact, simulation_language: 'en', id: 7, revision: 3, pdf_revision: 3 };
    open([{ ...guide, id: 8, cost_source_id: 7, cost_simulation: true, pdf_revision: 2, email: 'cost@example.com' }, guide]);
    await screen.findByText(/Start a new onboarding/);
    fireEvent.click(screen.getByText('Simulations'));
    api.get.mockResolvedValueOnce({ data: new Blob(['stored'], { type: 'application/pdf' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Preview Equipment Guide PDF for Test home' }));
    expect(await screen.findByTitle('Saved owner guide')).toHaveAttribute('src', 'blob:saved#navpanes=0&view=FitH');
    expect(screen.getByText('Download PDF')).toHaveAttribute('href', 'blob:saved');
    expect(screen.queryByLabelText('Property reference')).toBeNull();
    expect(api.get).toHaveBeenLastCalledWith('/api/admin/onboarding/7/pdf', expect.objectContaining({ responseType: 'blob' }));
    expect(renderSimulation).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Close'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:saved');
    expect(screen.getAllByText('Test home')).toHaveLength(1);
    expect(screen.getByText('Equipment Guide')).toBeVisible();
    expect(screen.getByText('Onboarding Cost')).toBeVisible();
    fill('Search property, client or contact', 'cost@example.com');
    api.get.mockResolvedValueOnce({ data: new Blob(['estimate'], { type: 'application/pdf' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Preview previous Onboarding Cost PDF for Test home' }));
    await screen.findByTitle('Saved onboarding cost');
    expect(api.get).toHaveBeenLastCalledWith('/api/admin/onboarding/8/pdf', expect.objectContaining({ responseType: 'blob' }));
    expect(screen.getByText('Download PDF')).toHaveAttribute('download', 'HausIn-cost-8.pdf');
    expect(screen.queryByLabelText('Property reference')).toBeNull();
    fireEvent.click(screen.getByText('Close'));
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  } finally {
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});

test('saving complete edits replaces a guide while incomplete drafts keep the previous PDF', async () => {
  open([{ ...draft, ...contact, simulation_language: 'en', id: 7, revision: 3, pdf_revision: 3 }]);
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  fill('Phone', '');
  api.put.mockResolvedValueOnce({ data: { id: 7, revision: 4 } });
  fireEvent.click(screen.getByText('Save changes'));
  await screen.findByRole('button', { name: 'Preview previous Equipment Guide PDF for Test home' });
  expect(api.put.mock.calls[0][1].pdf_base64).toBeUndefined();
  fireEvent.click(screen.getByText('Test home'));
  fill('Phone', '123');
  fill('Property reference', 'Revised home');
  renderSimulation.mockResolvedValueOnce(new Blob(['replacement']));
  api.put.mockResolvedValueOnce({ data: { id: 7, revision: 5, pdf_revision: 5 } });
  fireEvent.click(screen.getByText('Save changes'));
  await screen.findByText('Revised home');
  expect(api.put).toHaveBeenLastCalledWith('/api/admin/onboarding/7',
    expect.objectContaining({ pdf_base64: btoa('replacement'), revision: 4 }));
  expect(screen.getByRole('button', { name: 'Preview Equipment Guide PDF for Revised home' })).toBeInTheDocument();
});

test('deleting a saved simulation requires confirmation and keeps the form on conflict', async () => {
  open([{ ...draft, id: 1 }, { ...draft, name: 'Saved prospect', id: 8, simulation_language: 'es', revision: 3, pdf_revision: 3 }]);
  fireEvent.click(await screen.findByText('Test home'));
  expect(screen.queryByText('Delete')).toBeNull();
  fireEvent.click(screen.getByText('Close'));
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Saved prospect'));
  fill('Property reference', 'Unsaved edit');
  fireEvent.click(screen.getByText('Delete'));
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Saved prospect');
  fireEvent.click(screen.getByText('Cancel'));
  expect(api.delete).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Property reference')).toHaveValue('Unsaved edit');
  api.delete.mockRejectedValueOnce({ response: { data: { error: 'Simulation changed' } } });
  fireEvent.click(screen.getByText('Delete'));
  fireEvent.click(screen.getByText('Delete permanently'));
  await screen.findByText('Simulation changed');
  expect(screen.getByLabelText('Property reference')).toHaveValue('Unsaved edit');
  api.delete.mockResolvedValueOnce({ status: 204 });
  fireEvent.click(screen.getByText('Delete'));
  fireEvent.click(screen.getByText('Delete permanently'));
  await screen.findByText(/Start a new simulation/);
  expect(api.delete).toHaveBeenCalledWith('/api/admin/onboarding/8', { params: { revision: 3 } });
  expect(screen.queryByText('Saved prospect')).toBeNull();
  fireEvent.click(screen.getByText('Onboarding'));
  expect(screen.getByText('Test home')).toBeInTheDocument();
});

test('simulation table groups client, language, property and layout without a status column', async () => {
  open([
    { ...draft, id: 1, name: 'Sumatra', client_name: 'Pedro', simulation_language: 'en' },
    { ...draft, id: 2, name: 'Example studio', client_name: 'Ana', simulation_language: 'es',
      layout: { ...draft.layout, bedroom: 0, pax: 1, bathroom: 1, half_bath: 0 } },
  ]);
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  const client = screen.getByRole('cell', { name: /Pedro · Eng/ });
  expect(client).toHaveTextContent('Sumatra');
  const home = within(screen.getByRole('row', { name: /Pedro · Eng/ }));
  expect(home.getByText('2 Bdr · 6 guests')).toBeInTheDocument();
  expect(screen.queryByText('Rooms')).toBeNull();
  expect(home.getByText('2 Full · 1 Half')).toBeInTheDocument();
  const studio = within(screen.getByRole('row', { name: /Ana · Esp/ }));
  expect(studio.getByText('Studio · 1 guest')).toBeInTheDocument();
  expect(studio.getAllByRole('cell')).toHaveLength(7);
  expect(studio.getByText('1 Full')).toBeInTheDocument();
  expect(screen.queryByText('Layout status')).toBeNull();
  expect(screen.queryByText('PDF language')).toBeNull();
  expect(screen.queryByRole('button', { name: /Preview Equipment Guide PDF for/ })).toBeNull();
});

test('onboarding saves King pillowcases for a room with single beds independently of other rooms', async () => {
  const linen = item(85, 'Pillowcase', { basis: 'bed', rooms: ['bedroom'], beds: { queen: 4, single: 2 } });
  api.get.mockImplementation(async url => ({ data: url === '/api/admin/onboarding'
    ? [{ ...draft, id: 98, revision: 1 }] : { ...catalog, rows: [...catalog.rows, linen] } }));
  api.put.mockResolvedValue({ data: { id: 98, revision: 2 } });
  render(<ThemeProvider theme={theme}><Onboarding /></ThemeProvider>);
  fireEvent.click(await screen.findByText('Test home'));
  fireEvent.click(screen.getByText('Generate essentials'));
  fireEvent.click(await screen.findByText('By room'));
  expect(screen.getAllByText('Standard')).toHaveLength(2);
  fireEvent.mouseDown(screen.getAllByText('Standard')[1]);
  fireEvent.click(await screen.findByRole('option', { name: 'King' }));
  fireEvent.click(screen.getByText('Save assessment'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/onboarding/98',
    expect.objectContaining({ pillow_sizes: { 'bedroom:2': 'king' } })));
});

test('copy a guide into a separate cost simulation and save its own PDF', async () => {
  const original = { ...contact, ...draft, id: 7, revision: 3, pdf_revision: 3, simulation_language: 'es' };
  open([original]);
  const prices = { sets: {}, rows: [{ item_id: 6, active: true, unit: 'each', selling_cents: 15000 }] };
  api.get.mockImplementation(async url => ({ data: url.endsWith('/costs') ? prices
    : { rows: [{ ...catalog.rows.find(row => row.id === 6), procurement: 'standard' }] } }));
  api.post.mockResolvedValue({ data: { id: 8, revision: 1, pdf_revision: 1 } });
  renderSimulation.mockResolvedValue(new Blob(['estimate']));
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:estimate');
  URL.revokeObjectURL = jest.fn();
  const download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    await screen.findByText(/Start a new onboarding/);
    fireEvent.click(screen.getByText('Simulations'));
    fireEvent.click(screen.getByText('+ Onboarding Cost'));
    await choose('Copy configuration from', /Test Client · Test home/);
    expect(screen.getByLabelText('Email')).toHaveValue(contact.email);
    fill('Professional photography (MXN)', '125.50');
    fireEvent.click(screen.getByText('Generate PDF'));
    await waitFor(() => expect(download).toHaveBeenCalled());
    const payload = api.post.mock.calls[0][1];
    expect(payload).toMatchObject({ ...contact, layout: draft.layout, simulation_language: 'es',
      cost_simulation: true, photography_cents: 12550, pdf_base64: expect.any(String) });
    expect(payload.beds).toEqual({ 'bedroom:1': { queen: 1 }, 'bedroom:2': { single: 2 } });
    expect(payload).not.toHaveProperty('id');
    expect(api.put).not.toHaveBeenCalled();
    expect(renderSimulation.mock.calls[0][3].total).toBe(72550);
    expect(screen.getAllByText('Test Client · Esp')).toHaveLength(1);
  } finally {
    download.mockRestore();
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});

test('copying a registered unit keeps the layout private to the new estimate and omits sofa beds', async () => {
  open();
  await screen.findByText(/Start a new onboarding/);
  api.get.mockImplementation(async url => ({ data: url.endsWith('/layout/24') ?
    { ...draft, state: 'configured', layout: { ...draft.layout, parking: 1 } } : { rows: [], sets: {}, units: [{ id: 24, name: 'Registered unit' }] } }));
  api.post.mockResolvedValue({ data: { id: 9, revision: 1 } });
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('+ Onboarding Cost'));
  fireEvent.mouseDown(screen.getByLabelText('Copy configuration from'));
  const unit = await screen.findByRole('option', { name: /Unit · Registered unit/ });
  await act(async () => { unit.click(); });
  await screen.findByDisplayValue('Registered unit');
  fireEvent.click(screen.getByText('Save simulation'));
  await waitFor(() => expect(api.post).toHaveBeenCalled());
  expect(api.post.mock.calls[0][1]).toEqual({
    name: 'Registered unit', layout: draft.layout, beds: { 'bedroom:1': { queen: 1 }, 'bedroom:2': { single: 2 } },
    simulation_language: 'en', cost_simulation: true, photography_cents: null,
  });
});

test('a saved guide opens its own cost report for creation and later editing', async () => {
  const guide = { ...contact, ...draft, id: 12, revision: 1, simulation_language: 'es' };
  open([guide, { ...guide, name: 'Other', id: 13, cost_simulation: true, cost_source_id: 10 }]);
  api.post.mockResolvedValue({ data: { id: 14, revision: 1 } });
  api.put.mockResolvedValue({ data: { id: 14, revision: 2 } });
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  fireEvent.click(screen.getByText('Create Onboarding Cost'));
  expect(screen.getByLabelText('Property reference')).toHaveValue('Test home');
  expect(screen.getByLabelText('Client name')).toHaveValue('Test Client');
  expect(screen.queryByLabelText('Copy configuration from')).toBeNull();
  fill('Professional photography (MXN)', '1250');
  fireEvent.click(screen.getByText('Save simulation'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.post.mock.calls[0][1]).toMatchObject({ cost_source_id: 12, cost_simulation: true,
    simulation_language: 'es', photography_cents: 125000, layout: draft.layout });
  fireEvent.click(screen.getByText('Test home'));
  fireEvent.click(screen.getByText('Edit Onboarding Cost'));
  expect(await screen.findByLabelText('Professional photography (MXN)')).toHaveValue('1250');
  fill('Professional photography (MXN)', '0');
  fireEvent.click(screen.getByText('Save changes'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/onboarding/14',
    expect.objectContaining({ photography_cents: 0, cost_source_id: 12 })));
  expect(api.post).toHaveBeenCalledTimes(1);
});

test('only core layout fields and beds are needed for a cost simulation with client details', async () => {
  open();
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('+ Onboarding Cost'));
  await screen.findByLabelText('Unit type');
  for (const label of ['Unit type', 'Guest capacity', 'Bathrooms']) expect(screen.getByLabelText(label)).toBeVisible();
  for (const label of ['Half-bathrooms', 'Kitchen', 'Dining', 'Outdoor space', 'Office', 'Living room']) {
    expect(screen.queryByLabelText(label)).toBeNull();
  }
  const record = { ...contact, ...draft, simulation_language: 'en', cost_simulation: true,
    layout: { bedroom: 2, pax: 4, bathroom: 1, dining: 1, dining_seats: null } };
  expect(missingDetails(record)).toEqual([]);
  expect(missingDetails({ ...record, beds: {} })).toEqual(['beds in bedroom 1', 'beds in bedroom 2']);
});

test('plus creates an equipment guide from a cost and reopens each draft in the same row', async () => {
  open([{ ...draft, ...contact, id: 31, revision: 1, simulation_language: 'es', cost_simulation: true, photography_cents: 70000 }]);
  api.post.mockResolvedValue({ data: { id: 32, revision: 1 } });
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  const plus = type => fireEvent.click(screen.getByRole('button', { name: 'Create ' + type + ' PDF for Test home' }));
  plus('Equipment Guide');
  expect(screen.getByLabelText('Client name')).toHaveValue('Test Client');
  expect(screen.getByLabelText('Kitchen')).toBeVisible();
  expect(screen.queryByLabelText('Professional photography (MXN)')).toBeNull();
  fireEvent.click(screen.getByText('Save simulation'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.post.mock.calls[0][1]).toMatchObject({ cost_source_id: 31, cost_simulation: false, simulation_language: 'es' });
  expect(screen.getAllByText('Test home')).toHaveLength(1);
  plus('Equipment Guide');
  expect(screen.getByText('Save changes')).toBeVisible();
  expect(screen.getByText('Edit Onboarding Cost')).toBeVisible();
  fireEvent.click(screen.getByText('Close'));
  plus('Onboarding Cost');
  expect(await screen.findByLabelText('Professional photography (MXN)')).toHaveValue('700');
  expect(screen.getByText('Save changes')).toBeVisible();
});

test('cost plus starts a linked estimate without opening the guide editor', async () => {
  open([{ ...draft, ...contact, id: 42, revision: 1, simulation_language: 'en', pdf_revision: 1 }]);
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByRole('button', { name: 'Create Onboarding Cost PDF for Test home' }));
  expect(await screen.findByLabelText('Professional photography (MXN)')).toHaveValue('');
  expect(screen.getByLabelText('Client name')).toHaveValue('Test Client');
  expect(screen.queryByLabelText('Copy configuration from')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

test('select On request items, adjust quantities, save, reopen and remove', async () => {
  const cost = { ...draft, ...contact, simulation_language: 'en', id: 31, revision: 1, cost_simulation: true };
  open([cost]);
  await screen.findByText(/Start a new onboarding/);
  const options = [item(220, 'Blender'), item(222, 'Blender jar'), item(223, 'Blender lid'), item(221, 'Pillow', { basis: 'bed', beds: { queen: 2, single: 1 } })]
    .map(i => ({ ...i, procurement: 'on_request' }));
  api.get.mockImplementation(async url => ({ data: url.endsWith('/costs')
    ? { sets: {}, rows: [{ active: true, unit: 'each', item_id: 221, selling_cents: 35000 },
      { active: true, unit: 'each', item_id: 220, selling_cents: 95050 },
      { active: false, second_option: true, unit: 'each', item_id: 223, selling_cents: 5000 }] } : { rows: options } }));
  api.put.mockResolvedValue({ data: { id: 31, revision: 2 } });
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  fireEvent.click(screen.getByText('+ Add item'));
  const search = screen.getByLabelText('Add On request item');
  fireEvent.mouseDown(search);
  fireEvent.focus(search);
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(search, { target: { value: '   ' } });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(search, { target: { value: 'blend' } });
  const matches = await screen.findAllByRole('option');
  expect(matches).toHaveLength(1);
  expect(matches[0]).toHaveTextContent('Blender · ES Blender');
  fireEvent.click(matches[0]);
  fill('Quantity for Blender', '2');
  await addRequestedItem('pill', /Pillow/);
  const table = within(screen.getByRole('table', { name: 'On request' }));
  expect(table.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Item', 'Qty', 'Unit price', 'Amount']);
  expect(table.getByLabelText('Quantity for Pillow')).toHaveValue(4);
  expect(table.getByText('$350.00')).toBeVisible();
  expect(table.getByText('$1,400.00')).toBeVisible();
  expect(table.getByText('$1,901.00')).toBeVisible();
  expect(table.getAllByRole('row').at(-1)).toHaveTextContent('Subtotal$3,301.00 MXN');
  fireEvent.click(screen.getByText('Save changes'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.put.mock.calls[0][1].requested_items).toEqual([{ item_id: 220, qty: 2 }, { item_id: 221, qty: 4 }]);
  fireEvent.click(screen.getByText('Test home'));
  expect(await screen.findByText('$950.50')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Remove Blender'));
  fireEvent.click(screen.getByLabelText('Remove Pillow'));
  fireEvent.click(screen.getByText('Save changes'));
  await waitFor(() => expect(api.put.mock.calls[1][1].requested_items).toEqual([]));
});

test('cost form calculates standard supplies before contacts and refreshes counts without changing the draft prices', async () => {
  open([{ ...draft, id: 45, cost_simulation: true, simulation_language: 'en', photography_cents: 260000 }]);
  await screen.findByText(/Start a new onboarding/);
  const standard = { ...item(137, 'Beach towel', { basis: 'guest', qty: 2 }), procurement: 'standard', es: 'Toalla de playa' };
  api.get.mockImplementation(async url => ({ data: url.endsWith('/costs')
    ? { sets: {}, rows: [{ item_id: 137, unit: 'each', selling_cents: 24000, active: true },
      { item_id: 53, unit: 'each', selling_cents: 95050, active: true }] }
    : { rows: [standard, { ...item(53, 'Blender'), es: 'Licuadora', procurement: 'on_request' }] } }));
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  const supplies = within(await screen.findByRole('table', { name: 'Standard' }));
  expect(supplies.getByText('Beach towel')).toBeVisible();
  expect(supplies.getByText('$240.00')).toBeVisible();
  expect(supplies.getByText('$2,880.00')).toBeVisible();
  const summaryRegion = screen.getByRole('region', { name: 'Cost summary' });
  const photography = screen.getByLabelText('Professional photography (MXN)');
  expect(photography).toHaveAccessibleDescription(/Leave blank for a pending quote/);
  const standardTable = screen.getByRole('table', { name: 'Standard' });
  expect(photography.compareDocumentPosition(standardTable)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(standardTable.compareDocumentPosition(screen.getByText('+ Add item'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.getByText('+ Add item').compareDocumentPosition(summaryRegion)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  const summary = within(summaryRegion);
  expect(summary.getByText('$5,480.00')).toBeVisible();
  expect(supplies.queryByText('Blender')).toBeNull();
  expect(supplies.getByRole('spinbutton')).toHaveValue(12);
  fill('Guest capacity', '2');
  expect(supplies.getByText('$960.00')).toBeVisible();
  expect(supplies.getAllByRole('row').at(-1)).toHaveTextContent('Subtotal$960.00 MXN');
  expect(summary.getByText('$3,560.00')).toBeVisible();
  fireEvent.click(screen.getByText('+ Add item'));
  await addRequestedItem('licua', /Blender · Licuadora/);
  const requested = within(screen.getByRole('table', { name: 'On request' }));
  expect(requested.getByText('Blender')).toBeVisible();
  expect(requested.queryByText(/Licuadora/)).toBeNull();
  fill('Quantity for Blender', '');
  expect(summary.getByText('Check quantities and prices')).toBeVisible();
  expect(summary.queryByText('$3,560.00')).toBeNull();
  fill('Quantity for Blender', '1');
  expect(summary.getByText('$4,510.50')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Quantity for Blender'), { target: { value: '2' } });
  expect(summary.getByText('$5,461.00')).toBeVisible();
  fill('Professional photography (MXN)', '');
  expect(summary.getByText('Pending quote')).toBeVisible();
  expect(summary.getByText('Estimated total excluding photography (MXN)')).toBeVisible();
  expect(summary.getByText('$2,861.00')).toBeVisible();
  fill('Professional photography (MXN)', '0');
  expect(summary.getByText('Estimated total (MXN)')).toBeVisible();
  expect(summary.getByText('$2,861.00')).toBeVisible();
  fill('Professional photography (MXN)', '100');
  await choose('PDF language', 'Español');
  expect(requested.getByText('Licuadora')).toBeVisible();
  expect(requested.queryByText(/Blender/)).toBeNull();
  expect(requested.getByLabelText('Quantity for Licuadora')).toHaveValue(2);
  fireEvent.click(screen.getByLabelText('Remove Licuadora'));
  expect(summary.getByText('$1,060.00')).toBeVisible();
  await addRequestedItem('blend', /Blender · Licuadora/);
  expect(screen.getByLabelText('Quantity for Licuadora')).toHaveValue(1);
  expect(supplies.getByText('Toalla de playa')).toBeVisible();
  expect(api.put).not.toHaveBeenCalled();
});

function openCostFixture(rows, prices, language, pdf_revision = null) {
  open([{ ...draft, ...contact, id: 61, revision: 1, pdf_revision, cost_simulation: true, simulation_language: language, photography_cents: 12550 }]);
  api.get.mockImplementation(async url => ({ data: url.endsWith('/costs') ? { sets: {}, rows: prices } : { rows } }));
}
const standardItem = (id, name, qty = 1) => ({ ...item(id, name, { qty }), procurement: 'standard' });
const setPrice = (id, selling_cents) => ({ item_id: id, active: true, selling_cents, unit: 'set', set_name: 'Set ' + id,
  parts: [{ item_id: id, qty: 1 }, { item_id: 33, qty: 1 }] });
const costRows = [standardItem(31, 'A'), standardItem(32, 'B'), standardItem(33, 'C', 2)];
const costPrices = [setPrice(31, 10000), setPrice(32, 15000)];

test.each(['en', 'es'])('live quote agrees with the %s PDF including overlapping sets and photography', async language => {
  openCostFixture(costRows, costPrices, language);
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  const summary = within(await screen.findByRole('region', { name: 'Cost summary' }));
  expect(await summary.findByText('$375.50')).toBeVisible();
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:estimate');
  URL.revokeObjectURL = jest.fn();
  try {
    renderSimulation.mockResolvedValueOnce(new Blob(['quote']));
    fireEvent.click(screen.getByText('Preview PDF'));
    await screen.findByTitle('Owner guide PDF');
    expect(renderSimulation.mock.calls[0].slice(2)).toEqual([language, expect.objectContaining({ total: 37550, fee: 12550 })]);
    api.get.mockResolvedValueOnce({ data: { rows: [...costRows.slice(0, 2), standardItem(33, 'C', 3)] } });
    fireEvent.click(screen.getByText('Generate PDF'));
    await waitFor(() => expect(screen.queryByTitle('Owner guide PDF')).toBeNull());
    expect(screen.getAllByText(/Overlapping sets/).length).toBeGreaterThan(0);
    expect(api.put).not.toHaveBeenCalled();
  } finally {
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});

test.each([
  [[...costRows.slice(0, 2), standardItem(33, 'C', 3)], /Overlapping sets/],
  [catalog.rows.filter(r => r.kind === 'group' || r.group_id).map(r => ({ ...r, procurement: 'standard' })), /Multiple Standard alternatives/],
])('ambiguous configuration blocks live totals and PDF generation %#', async (rows, pattern) => {
  openCostFixture(rows, costPrices, 'en');
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  expect(await screen.findByText(pattern)).toBeVisible();
  expect(screen.getByRole('region', { name: 'Cost summary' })).toHaveTextContent('Estimated total (MXN)—');
  fireEvent.click(screen.getByText('Generate PDF'));
  await waitFor(() => expect(screen.getAllByText(pattern)).toHaveLength(2));
  expect(renderSimulation).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
});

test('changed selling prices require review of the refreshed total before issuing the PDF', async () => {
  openCostFixture(costRows, costPrices, 'en');
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  const summary = within(await screen.findByRole('region', { name: 'Cost summary' }));
  expect(await summary.findByText('$375.50')).toBeVisible();
  api.get.mockResolvedValueOnce({ data: { rows: costRows } })
    .mockResolvedValueOnce({ data: { sets: {}, rows: [costPrices[0], setPrice(32, 17000)] } });
  fireEvent.click(screen.getByText('Generate PDF'));
  expect(await screen.findByText(/Costs changed/)).toBeVisible();
  expect(summary.getByText('$395.50')).toBeVisible();
  expect(renderSimulation).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
});

describe('cost loading recovery', () => {
  async function failedLoad(action, language, endpoint, persistent = false) {
    open([{ ...draft, ...contact, id: 62, revision: 2, cost_simulation: true, simulation_language: language,
      pdf_revision: action === 'Save changes' ? 2 : null, requested_items: [{ item_id: 40, qty: 3 }] }]);
    await screen.findByText(/Start a new onboarding/);
    const rows = [standardItem(39, 'Towel', 2), { ...item(40, 'Fan'), procurement: 'on_request' }];
    const prices = [39, 40].map((item_id, i) => ({ item_id, active: true, unit: 'each', selling_cents: i ? 5000 : 10000 }));
    let failed = false;
    api.get.mockClear().mockImplementation(async url => {
      const costs = url.endsWith('/costs');
      if (costs === (endpoint === 'prices') && (!failed || persistent)) {
        failed = true;
        throw new Error('Offline');
      }
      return { data: costs ? { sets: {}, rows: prices } : { rows } };
    });
    fireEvent.click(screen.getByText('Simulations'));
    fireEvent.click(screen.getByText('Test home'));
    await screen.findByText('Retry');
    fill('Professional photography (MXN)', '125.50');
    fill('Client name', 'Updated client');
    fill('Guest capacity', '7');
    fireEvent.click(screen.getByText(action));
  }

  test.each([
    ['Generate PDF', 'en', 'prices'],
    ['Preview PDF', 'es', 'catalog'],
    ['Save changes', 'es', 'prices'],
    ['Retry', 'en', 'catalog'],
  ])('%s restores the visible %s quote after a failed %s request before issuing a PDF', async (action, language, endpoint) => {
    await failedLoad(action, language, endpoint);
    if (action !== 'Retry') await screen.findByText(/Costs changed/);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Cost summary' })).toHaveTextContent('$475.50'));
    expect(screen.queryByText('Retry')).toBeNull();
    const standard = within(screen.getByRole('table', { name: 'Standard' }));
    expect(standard.getByText('$100.00')).toBeVisible();
    expect(standard.getByText('$200.00 MXN')).toBeVisible();
    const requested = within(screen.getByRole('table', { name: 'On request' }));
    expect(requested.getByRole('spinbutton')).toHaveValue(3);
    expect(requested.getByText('$50.00')).toBeVisible();
    expect(requested.getByText('$150.00 MXN')).toBeVisible();
    expect(screen.getByLabelText('Professional photography (MXN)')).toHaveValue('125.50');
    expect(screen.getByLabelText('Client name')).toHaveValue('Updated client');
    expect(screen.getByLabelText('Guest capacity')).toHaveValue(7);
    expect(api.get).toHaveBeenCalledTimes(4);
    expect(renderSimulation).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();

    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:recovered');
    URL.revokeObjectURL = jest.fn();
    const download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      renderSimulation.mockResolvedValueOnce(new Blob(['estimate']));
      api.put.mockResolvedValueOnce({ data: { id: 62, revision: 3, pdf_revision: 3 } });
      fireEvent.click(screen.getByText(action === 'Retry' ? 'Generate PDF' : action));
      if (action === 'Preview PDF') {
        await screen.findByTitle('Owner guide PDF');
        expect(api.put).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText('Edit simulation'));
      } else {
        await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
        expect(api.put.mock.calls[0][1].pdf_base64).toBeTruthy();
      }
      const [record, , lang, quote] = renderSimulation.mock.calls[0];
      expect(lang).toBe(language);
      expect(quote.total).toBe(47550);
      expect(record).toMatchObject({ ...contact, client_name: 'Updated client', name: draft.name,
        layout: { ...draft.layout, pax: 7 }, beds: { 'bedroom:1': { queen: 1 }, 'bedroom:2': { single: 2 } },
        photography_cents: 12550, requested_items: [{ item_id: 40, qty: 3 }] });
    } finally {
      download.mockRestore();
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
    }
  });

  test('pending recovery cannot start concurrent PDF requests or replace a saved report', async () => {
    open([{ ...draft, ...contact, id: 63, revision: 2, cost_simulation: true, simulation_language: 'en', pdf_revision: 2 }]);
    await screen.findByText(/Start a new onboarding/);
    let resolvePrices;
    const pending = new Promise(resolve => { resolvePrices = resolve; });
    api.get.mockClear().mockImplementation(url => url.endsWith('/costs') ? pending : Promise.resolve({ data: { rows: costRows } }));
    fireEvent.click(screen.getByText('Simulations'));
    fireEvent.click(screen.getByText('Test home'));
    for (const label of ['Preview PDF', 'Generate PDF', 'Save changes']) expect(screen.getByText(label)).toBeDisabled();
    expect(api.get).toHaveBeenCalledTimes(2);
    await act(async () => resolvePrices({ data: { sets: {}, rows: costPrices } }));
    expect(screen.getByRole('table', { name: 'Standard' })).toBeVisible();
    expect(screen.getByText('Save changes')).toBeEnabled();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.put).not.toHaveBeenCalled();
  });

  test('persistent failures keep Retry available without generating or replacing a PDF', async () => {
    await failedLoad('Save changes', 'en', 'prices', true);
    await screen.findByText(/Could not generate the PDF/);
    expect(screen.getByText(/Could not load units and prices/)).toBeVisible();
    fireEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText('Retry')).toBeVisible();
    expect(api.get).toHaveBeenCalledTimes(6);
    expect(renderSimulation).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });
});

test('Standard edits persist per estimate and zero quantities stay editable with no charge', async () => {
  const rows = [{ ...standardItem(137, 'Beach towel'), settings: { ...rule, basis: 'guest', qty: 2 } },
    standardItem(66, 'Kitchen towel', 2)];
  const prices = rows.map(r => ({ item_id: r.id, unit: 'each', active: true, selling_cents: 10000 }));
  openCostFixture(rows, prices, 'en');
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  await screen.findByRole('table', { name: 'Standard' });
  const summary = within(screen.getByRole('region', { name: 'Cost summary' }));
  expect(summary.getByText('$1,525.50')).toBeVisible();
  fill('Quantity for Beach towel', '');
  expect(summary.queryByText('$1,525.50')).toBeNull();
  fireEvent.click(screen.getByText('Generate PDF'));
  expect(renderSimulation).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
  fill('Quantity for Beach towel', '3');
  fill('Quantity for Kitchen towel', '0');
  expect(screen.getByLabelText('Quantity for Kitchen towel')).toHaveValue(0);
  expect(within(screen.getByRole('table', { name: 'Standard' })).getByText('$0.00')).toBeVisible();
  expect(screen.queryByLabelText('Remove Kitchen towel')).toBeNull();
  expect(summary.getByText('$425.50')).toBeVisible();
  fill('Guest capacity', '4');
  expect(screen.getByLabelText('Quantity for Beach towel')).toHaveValue(3);
  api.put.mockResolvedValueOnce({ data: { id: 61, revision: 2 } });
  fireEvent.click(screen.getByText('Save changes'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.put.mock.calls[0][1].standard_adjustments).toEqual([
    { item_id: 137, unit: 'each', qty: 3 }, { item_id: 66, unit: 'each', qty: 0 },
  ]);
  fireEvent.click(screen.getByText('Test home'));
  expect(await screen.findByLabelText('Quantity for Beach towel')).toHaveValue(3);
  expect(screen.getByLabelText('Quantity for Kitchen towel')).toHaveValue(0);
  fill('Quantity for Kitchen towel', '2');
  expect(screen.getByLabelText('Quantity for Kitchen towel')).toHaveValue(2);
  fireEvent.click(screen.getByLabelText('Reset quantity for Beach towel'));
  expect(screen.getByLabelText('Quantity for Beach towel')).toHaveValue(8);
  fill('Quantity for Kitchen towel', '0');
  fill('Quantity for Beach towel', '0');
  expect(screen.getByText('$0.00 MXN')).toBeVisible();
  fireEvent.click(screen.getByText('Reset Standard'));
  expect(screen.getByText('$1,000.00 MXN')).toBeVisible();
});

test.each(['Preview PDF', 'Generate PDF', 'Save changes'])('%s requires a current whole towel set', async action => {
  const rows = [standardItem(136, 'Bath towel'), standardItem(138, 'Hand towel')];
  const singles = rows.map(row => ({ item_id: row.id, active: true, selling_cents: 10000, unit: 'each' }));
  openCostFixture(rows, singles, 'en', action === 'Save changes' ? 1 : null);
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  expect(await screen.findByText(/Towels.*Costs/)).toBeVisible();
  fireEvent.click(screen.getByText(action));
  await waitFor(() => expect(screen.getAllByText(/Towels.*Costs/)).toHaveLength(2));
  expect(renderSimulation).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

test('mixed procurement saves the same set references accepted by the onboarding endpoint', async () => {
  const rows = [
    { ...item(86, 'King fitted'), procurement: 'on_request' }, standardItem(90, 'King flat', 2),
    { ...item(136, 'Bath'), procurement: 'on_request' }, standardItem(138, 'Hand', 2),
  ];
  const costs = { sets: { 86: { size: 'King', flat: 90 } }, rows: [
    { item_id: 86, active: true, unit: 'set', selling_cents: 78000 },
    { item_id: 136, active: true, unit: 'set', selling_cents: 30000,
      parts: [{ item_id: 136, qty: 1 }, { item_id: 138, qty: 1 }] },
  ] };
  open([{ ...draft, ...contact, id: 61, revision: 1, cost_simulation: true, simulation_language: 'en',
    beds: { 'bedroom:1': { king: 1 }, 'bedroom:2': { single: 1 } } }]);
  api.get.mockImplementation(async url => ({ data: url.endsWith('/costs') ? costs : { rows } }));
  await screen.findByText(/Start a new onboarding/);
  fireEvent.click(screen.getByText('Simulations'));
  fireEvent.click(screen.getByText('Test home'));
  expect(await screen.findByLabelText('Quantity for Sheet set · King')).toHaveValue(2);
  fill('Quantity for Sheet set · King', '3');
  fill('Quantity for Towel set', '0');
  api.put.mockResolvedValueOnce({ data: { id: 61, revision: 2 } });
  fireEvent.click(screen.getByText('Save changes'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.put.mock.calls[0][1].standard_adjustments).toEqual(setAdjustments);
  fireEvent.click(screen.getByText('Test home'));
  expect(await screen.findByLabelText('Quantity for Sheet set · King')).toHaveValue(3);
  expect(screen.getByLabelText('Quantity for Towel set')).toHaveValue(0);
  fireEvent.click(screen.getByText('Reset Standard'));
  expect(screen.getByLabelText('Quantity for Sheet set · King')).toHaveValue(2);
  expect(screen.getByLabelText('Quantity for Towel set')).toHaveValue(12);
});
