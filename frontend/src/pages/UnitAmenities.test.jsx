import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import UnitAmenities from './UnitAmenities';
import { minimum, roomRequirements, roomLabels } from './unitAmenities/minimum';

jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('../components/layout/PageScaffold', () => ({ stickyHeader, children }) => <>{stickyHeader}{children}</>);

const rule = { rooms: ['bedroom','living'], types: [], basis: 'bed', beds: { king: 2, queen: 2, double: 2, single: 1 } };
const view = { type: '3 Bdr', layout: { bedroom: 3, living: 1 }, pax: 9,
  rooms: ['bedroom:1','bedroom:2','bedroom:3','living:1'],
  beds: { 'bedroom:1': { king: 1 }, 'bedroom:2': { queen: 1 }, 'bedroom:3': { double: 1, single: 2 } } };

test('counts assigned sizes independently from capacity and filters applicable rooms and types', () => {
  expect(minimum(rule, view)).toBe(8);
  expect(minimum({ ...rule, beds: { single: 3 } }, view)).toBe(6);
  expect(minimum({ ...rule, basis: 'guest', qty: 2 }, view)).toBe(18);
  expect(minimum({ ...rule, basis: 'room', qty: 1 }, view)).toBe(4);
  expect(minimum({ ...rule, basis: 'unit', qty: 1 }, view)).toBe(1);
  expect(minimum({ ...rule, types: ['Studio'] }, view)).toBeNull();
  expect(minimum(rule, { ...view, beds: {} })).toBe('Check beds');
  expect(minimum({ ...rule, basis: 'guest' }, { ...view, pax: null })).toBe('Check capacity');
  expect(minimum({ ...rule, rooms: ['kitchen'] }, view)).toBe('Check rooms');
  expect(minimum({ ...rule, rooms: ['kitchen'] }, { ...view, layout: { cooking: 'none' } })).toBeNull();
});

test('guest thresholds include lower bound and an open final range', () => {
  const ranges = [{ from: 1, qty: 1 }, { from: 3, qty: 2 }];
  expect([1,2,3,99].map(pax => minimum({ ...rule, basis: 'range', ranges }, { ...view, pax }))).toEqual([1,1,2,2]);
});

const category = { id: 12, en: 'Bedding', es: 'Ropa de cama', active: true, kind: 'category' };
const item = { id: 15, revision: 4, en: 'Pillow', es: 'Almohada', active: true, kind: 'item', category_id: 12, settings: rule };
function open(rows) {
  const data = { rows, rooms: { bedroom: 'Bedroom', living: 'Living room', dining: 'Dining room', dining_area: 'Dining area' }, types: ['Studio'], beds: Object.keys(rule.beds), units: [{ id: 7, name: 'Test unit' }] };
  api.get.mockImplementation(async url => ({ data: url.endsWith('/layout/7') ? view : data }));
  render(<ThemeProvider theme={theme}><UnitAmenities /></ThemeProvider>);
}
test('empty catalog starts with bilingual category creation', async () => {
  open([]);
  await screen.findByText(/reactivate a category/);
  expect(screen.getByRole('button', { name: '+ Add Item' })).toBeDisabled();
  expect(screen.getAllByText('+ Add')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: '+ Add Category' }));
  fireEvent.change(screen.getByLabelText(/English name/), { target: { value: category.en } });
  fireEvent.change(screen.getByLabelText(/Spanish name/), { target: { value: category.es } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/unit-amenities', expect.objectContaining({ en: category.en, es: category.es })));
});
test('Items and Categories filter independently and open the matching category drawer', async () => {
  open([category, item]);
  await screen.findByText(item.es);
  expect(screen.getByText(category.es)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search categories'), { target: { value: 'kitchen' } });
  expect(screen.queryByText(category.es)).toBeNull();
  expect(screen.getByText(item.es)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search categories'), { target: { value: 'ropa' } });
  fireEvent.change(screen.getByLabelText('Search English or Spanish'), { target: { value: 'fork' } });
  expect(screen.queryByText(item.es)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Bedding category, Active' }));
  expect(screen.getByLabelText(/English name/)).toHaveValue(category.en);
});
test('category rows toggle the item filter and the edit icon leaves the selection intact', async () => {
  open([category, item, { ...category, id: 13, en: 'Laundry', es: 'Lavandería' },
    { ...item, id: 16, category_id: 13, en: 'Iron', es: 'Plancha' }]);
  const bedding = await screen.findByText(category.es);
  const items = within(screen.getByRole('region', { name: 'Items' }));
  expect(items.queryByLabelText('Category')).toBeNull();
  const categories = within(screen.getByRole('region', { name: 'Categories' }));
  expect(screen.getByText('Iron')).toBeInTheDocument();
  fireEvent.click(bedding);
  expect(screen.queryByText('Iron')).toBeNull();
  expect(screen.getByText('Pillow')).toBeInTheDocument();
  expect(screen.queryByLabelText(/English name/)).toBeNull();
  const selected = categories.getByRole('row', { selected: true });
  fireEvent.keyDown(selected, { key: 'Enter' });
  expect(screen.getByText('Iron')).toBeInTheDocument();
  fireEvent.click(bedding);
  fireEvent.click(items.getByRole('button', { name: 'Reset' }));
  expect(categories.queryByRole('row', { selected: true })).toBeNull();
  expect(screen.getByText('Iron')).toBeInTheDocument();
  fireEvent.click(bedding);
  fireEvent.click(categories.getByRole('button', { name: 'Edit Laundry category, Active' }));
  expect(screen.getByLabelText(/English name/)).toHaveValue('Laundry');
  expect(selected).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByText('Iron')).toBeNull();
});
test('Categories stacks both languages in the Category name column', async () => {
  open([category, item, { ...item, id: 16, active: false },
    { ...category, id: 13, active: false, en: 'Laundry', es: 'Lavandería' }]);
  const categories = within(screen.getByRole('region', { name: 'Categories' }));
  const cell = await categories.findByRole('cell', { name: /Bedding \(1\) Ropa de cama/ });
  expect(screen.getByRole('columnheader', { name: 'Category name' })).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: /^(English|Spanish)$/ })).toBeNull();
  expect(categories.queryByRole('columnheader', { name: 'Active items' })).toBeNull();
  expect(cell).toHaveTextContent('Bedding (1)Ropa de cama');
  expect(within(cell).getByRole('button', { name: 'Edit Bedding category, Active' })).toBeInTheDocument();
  expect(categories.queryByRole('columnheader', { name: 'Status' })).toBeNull();
  fireEvent.mouseDown(categories.getByLabelText('Status'));
  fireEvent.click(await screen.findByRole('option', { name: 'Archived' }));
  const archived = categories.getByRole('cell', { name: /Laundry \(0\) Lavandería/ });
  expect(within(archived).getByRole('button', { name: 'Edit Laundry category, Archived' })).toBeInTheDocument();
  expect(categories.queryByText('Bedding (1)')).toBeNull();
});
test('Items shows status in the name cell and retains the archive filter', async () => {
  open([category, item, { ...item, id: 16, active: false, en: 'Blanket', es: 'Cobija' }]);
  const items = within(screen.getByRole('region', { name: 'Items' }));
  const active = await items.findByRole('cell', { name: /Pillow Almohada/ });
  expect(within(active).getByRole('img', { name: 'Active' })).toBeInTheDocument();
  expect(items.queryByRole('columnheader', { name: 'Status' })).toBeNull();
  fireEvent.mouseDown(items.getByLabelText('Status'));
  fireEvent.click(await screen.findByRole('option', { name: 'Archived' }));
  const archived = items.getByRole('cell', { name: /Blanket Cobija/ });
  expect(within(archived).getByRole('img', { name: 'Archived' })).toBeInTheDocument();
  expect(items.queryByText('Pillow')).toBeNull();
});
test('editing an item keeps its ID, revision and bed settings', async () => {
  const savedRule = { ...rule, types: ['Studio'] };
  open([category, { ...item, settings: savedRule }]);
  const row = await screen.findByText('Almohada');
  expect(screen.getByRole('columnheader', { name: 'Item name' })).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: /^(English|Spanish)$/ })).toBeNull();
  expect(screen.getByRole('cell', { name: /Pillow Almohada/ })).toHaveTextContent('PillowAlmohada');
  expect(screen.queryByRole('columnheader', { name: 'Quantity rule' })).toBeNull();
  expect(screen.getByRole('cell', { name: /Bedding 2 × King/ })).toHaveTextContent('Bedding2 × King · 2 × Queen · 2 × Double · 1 × Single');
  expect(screen.queryByText(/unit types/i)).toBeNull();
  fireEvent.click(row);
  expect(screen.queryByLabelText(/unit types/i)).toBeNull();
  fireEvent.change(screen.getByLabelText(/English name/), { target: { value: 'Bed pillow' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/15',
    expect.objectContaining({ revision: 4, en: 'Bed pillow', settings: expect.objectContaining(savedRule) })));
});
test('preview calculates active items only', async () => {
  open([category,item,{ ...item, id: 16, active: false, en: 'Archived pillow' }]);
  await screen.findByText('Almohada');
  fireEvent.click(screen.getByText('Preview'));
  expect(screen.getByLabelText('Category')).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByLabelText('Select unit'));
  fireEvent.click(await screen.findByText('Test unit'));
  expect(await screen.findByText('8')).toBeVisible();
  expect(screen.queryByText('Archived pillow')).toBeNull();
});

test('creates a whole-unit item with an existing category', async () => {
  open([category]);
  await waitFor(() => expect(screen.getByRole('button', { name: '+ Add Item' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '+ Add Item' }));
  fireEvent.change(screen.getByLabelText(/English name/), { target: { value: 'Iron' } });
  fireEvent.change(screen.getByLabelText(/Spanish name/), { target: { value: 'Plancha' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Category/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Bedding' }));
  fireEvent.change(screen.getByLabelText(/Minimum per unit/), { target: { value: '1' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/unit-amenities',
    expect.objectContaining({ category_id: 12, settings: expect.objectContaining({ basis: 'unit', qty: 1 }) })));
});

test('per guest adds extras once, applies the floor, and preserves missing capacity', () => {
  const guest = { ...rule, basis: 'guest', qty: 2, additional: 1, minimumTotal: 6 };
  expect([1,2,3,6,null].map(pax => minimum(guest, { ...view, pax }))).toEqual([6,6,7,13,'Check capacity']);
  expect(minimum({ ...guest, classification: 'optional' }, view)).toBe(0);
});

test('ranges can switch from zero to a positive minimum at a threshold', () => {
  const ranged = { ...rule, basis: 'range', ranges: [{ from: 1, qty: 0 }, { from: 5, qty: 1 }] };
  expect([1,4,5,6].map(pax => minimum(ranged, { ...view, pax }))).toEqual([0,0,1,1]);
});

test('optional quantities are reference only in Preview', async () => {
  open([category,{ ...item, settings: { ...rule, classification: 'optional' } }]);
  await screen.findByText('Almohada');
  fireEvent.click(screen.getByText('Preview'));
  fireEvent.mouseDown(screen.getByLabelText('Select unit'));
  fireEvent.click(await screen.findByText('Test unit'));
  expect(await screen.findByText(/Reference: 8/)).toBeVisible();
  expect(screen.getByText('0')).toBeVisible();
  fireEvent.mouseDown(screen.getByLabelText('Classification'));
  fireEvent.click(await screen.findByRole('option', { name: 'Essential' }));
  expect(screen.queryByText('Almohada')).toBeNull();
});

test('editor saves per-guest inputs and classification together', async () => {
  open([category,{ ...item, settings: { ...rule, basis: 'guest', qty: 2 } }]);
  fireEvent.click(await screen.findByText('Almohada'));
  fireEvent.change(screen.getByLabelText(/Additional quantity/), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText(/Minimum total/), { target: { value: '6' } });
  fireEvent.mouseDown(screen.getAllByLabelText('Classification').pop());
  fireEvent.click(await screen.findByRole('option', { name: 'Optional' }));
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/15',
    expect.objectContaining({ settings: expect.objectContaining({ classification: 'optional', qty: 2, additional: 3, minimumTotal: 6 }) })));
});

const hangers = { ...rule, rooms: ['bedroom','studio'], basis: 'room', qty: 8 };

test('sleeping area gets eight hangers, and fixed or guest quantities remain shared', () => {
  const studio = { ...view, rooms: ['studio:1'], layout: { bedroom: 0 }, beds: { 'studio:1': { king: 1 } } };
  expect(roomRequirements(hangers, studio)).toEqual([['studio:1',8]]);
  expect(roomLabels(studio, { studio: 'Sleeping area' })['studio:1']).toBe('Sleeping area');
  expect(roomRequirements({ ...hangers, basis: 'guest', qty: 1 }, view)).toEqual([['shared',9]]);
  expect(roomRequirements({ ...hangers, basis: 'unit', qty: 1 }, view)).toEqual([['shared',1]]);
  expect(roomRequirements(rule, { ...view, beds: {} })).toEqual([['review','Check beds']]);
  expect(roomRequirements(rule, view)).toEqual([['bedroom:1',2],['bedroom:2',2],['bedroom:3',4]]);
});

test('Preview switches between totals and individual bedroom checklists', async () => {
  open([category,item,{ ...item, id: 99, en: 'Clothes hanger', es: 'Gancho para ropa', settings: hangers }]);
  await screen.findByText('Almohada');
  fireEvent.click(screen.getByText('Preview'));
  fireEvent.mouseDown(screen.getByLabelText('Select unit'));
  fireEvent.click(await screen.findByText('Test unit'));
  expect(await screen.findByText('24')).toBeVisible();
  fireEvent.click(screen.getByText('By room'));
  expect(screen.getAllByText('Clothes hanger')).toHaveLength(3);
  expect(screen.getAllByText('8')).toHaveLength(3);
  fireEvent.mouseDown(screen.getByLabelText('Room'));
  fireEvent.click(await screen.findByRole('option', { name: 'Bedroom 3' }));
  expect(screen.getAllByText('Clothes hanger')).toHaveLength(1);
  expect(screen.getByText('8')).toBeVisible();
  expect(screen.getByText('4')).toBeVisible();
  fireEvent.click(screen.getByText('Unit totals'));
  expect(screen.getByText('24')).toBeVisible();
});

const blackout = { id: 15, kind: 'group', en: 'Blackout', es: 'Oscurecimiento', active: true, revision: 1,
  settings: { ...hangers, qty: 1 } };
const curtains = { ...item, en: 'Curtains', es: 'Cortinas', group_id: 15 };
const blinds = { ...item, id: 16, en: 'Blinds', es: 'Persianas', group_id: 15 };

test('one shared requirement per bedroom, including when searching by a single alternative', async () => {
  open([category,blackout,curtains,blinds,{ ...blinds, id: 17, en: 'Old', active: false }]);
  await screen.findByText('Curtains');
  fireEvent.click(screen.getByText('Preview'));
  fireEvent.mouseDown(screen.getByLabelText('Select unit'));
  fireEvent.click(await screen.findByText('Test unit'));
  expect(await screen.findByText('Blackout — Curtains or Blinds')).toBeVisible();
  expect(screen.getByText('3')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Search English or Spanish'), { target: { value: 'persianas' } });
  fireEvent.click(screen.getByText('By room'));
  expect(screen.getAllByText('Blackout — Curtains or Blinds')).toHaveLength(3);
  expect(screen.getAllByText('1')).toHaveLength(3);
  expect(screen.queryByText('Living room')).toBeNull();
  fireEvent.mouseDown(screen.getByLabelText('Room'));
  fireEvent.click(await screen.findByRole('option', { name: 'Bedroom 2' }));
  expect(screen.getAllByText('Oscurecimiento — Cortinas o Persianas')).toHaveLength(1);
});

test('group drawer saves the shared rule even when an item has the same ID', async () => {
  open([category,curtains,blackout]);
  await screen.findByText('Curtains');
  fireEvent.click(screen.getByText('Alternative groups'));
  fireEvent.click(screen.getByText('Blackout'));
  fireEvent.change(screen.getByLabelText(/Minimum per room/), { target: { value: '2' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/groups/15',
    expect.objectContaining({ settings: expect.objectContaining({ basis: 'room', qty: 2 }) })));
});

test('linking an item uses group requirements and preserves the existing standalone rule', async () => {
  open([category,item,blackout]);
  fireEvent.click(await screen.findByText('Almohada'));
  fireEvent.mouseDown(screen.getByLabelText('Alternative group'));
  fireEvent.click(await screen.findByRole('option', { name: 'Blackout' }));
  expect(screen.queryByLabelText('Calculate by')).toBeNull();
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/15',
    expect.objectContaining({ group_id: 15, settings: rule })));
});

const placemat = { basis: 'dining_seat', qty: 1, rooms: ['dining','dining_area'], types: [] };
test.each([[1,'dining:1'],[2,'dining_area:1'],[3,'dining_area:1']])('dining layout %i uses actual seats once', (dining,key) => {
  const unit = { ...view, rooms: [key], layout: { dining, dining_seats: 4 } };
  expect(minimum(placemat, unit)).toBe(4);
  expect(roomRequirements({ ...placemat, qty: 2 }, unit)).toEqual([[key,8]]);
  expect(minimum(placemat, { ...unit, layout: { dining } })).toBe('Check dining seats');
});
test('dining layout 3 labels the breakfast bar', () => {
  const unit = { ...view, rooms: ['dining_area:1'], layout: { dining: 3, dining_seats: 4 } };
  expect(roomLabels(unit, {})['dining_area:1']).toBe('Breakfast bar');
});
test('exclude no dining, flag unknown layout, and respect dining type scope', () => {
  expect(minimum(placemat, { ...view, layout: { dining: 0 } })).toBeNull();
  expect(minimum(placemat, view)).toBe('Check rooms');
  expect(minimum({ ...placemat, rooms: ['dining'] }, { ...view, layout: { dining: 3, dining_seats: 2 } })).toBeNull();
});
test('switching to per dining seat selects both dining spaces in the editor', async () => {
  open([category,item]);
  fireEvent.click(await screen.findByText('Almohada'));
  fireEvent.mouseDown(screen.getByLabelText('Calculate by'));
  fireEvent.click(await screen.findByRole('option', { name: 'Per dining seat' }));
  fireEvent.change(screen.getByLabelText(/Minimum per dining seat/), { target: { value: '1' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/15',
    expect.objectContaining({ settings: expect.objectContaining(placemat) })));
});
