import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import UnitAmenities from './UnitAmenities';
import { catalogRows } from './unitAmenities/alternatives';
import { quantity, minimum, roomRequirements, roomLabels } from './unitAmenities/minimum';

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
function open(rows, costs) {
  const data = { rows, rooms: { bedroom: 'Bedroom', living: 'Living room', dining: 'Dining room', dining_area: 'Dining area' }, types: ['Studio'], beds: Object.keys(rule.beds) };
  api.get.mockImplementation(async url => ({ data: url.endsWith('/costs') ? costs : data }));
  render(<ThemeProvider theme={theme}><UnitAmenities /></ThemeProvider>);
}
test('the Unit Amenities heading shows the active view when switching sections', async () => {
  open([category, item]);
  await screen.findByText('Pillow');
  const heading = () => within(screen.getByRole('heading', { name: /Unit Amenities/ }));
  expect(heading().getByRole('button', { name: 'Items & Categories', pressed: true })).toBeInTheDocument();
  expect(screen.queryByText('Preview')).toBeNull();
  expect(heading().queryByRole('button', { name: 'Alternative groups' })).toBeNull();
  expect(heading().queryByRole('button', { name: 'Sets' })).toBeNull();
  expect(heading().getByRole('button', { name: 'Costs', pressed: false })).toBeVisible();
});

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
  fireEvent.mouseDown(screen.getByLabelText('Procurement type'));
  fireEvent.click(await screen.findByRole('option', { name: 'Standard' }));
  fireEvent.change(screen.getByLabelText(/English name/), { target: { value: 'Bed pillow' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/15',
    expect.objectContaining({ revision: 4, en: 'Bed pillow', procurement: 'standard', settings: expect.objectContaining(savedRule) })));
});
test('requirements exclude archived items', () => {
  expect(catalogRows([category, item, { ...item, id: 16, active: false }], 'requirements')).toEqual([item]);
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
    expect.objectContaining({ category_id: 12, procurement: 'on_request', settings: expect.objectContaining({ basis: 'unit', qty: 1 }) })));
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

test('optional quantities remain available for reference without a minimum', () => {
  const optional = { ...rule, classification: 'optional' };
  expect(quantity(optional, view)).toBe(8);
  expect(minimum(optional, view)).toBe(0);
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

test('hanger totals match the individual bedroom requirements', () => {
  expect(minimum(hangers, view)).toBe(24);
  expect(roomRequirements(hangers, view)).toEqual([['bedroom:1', 8], ['bedroom:2', 8], ['bedroom:3', 8]]);
});

const blackout = { id: 15, kind: 'group', en: 'Blackout', es: 'Oscurecimiento', active: true, revision: 1,
  settings: { ...hangers, qty: 1 } };
const curtains = { ...item, en: 'Curtains', es: 'Cortinas', group_id: 15 };
const blinds = { ...item, id: 16, en: 'Blinds', es: 'Persianas', group_id: 15 };

test('active alternatives share one requirement per bedroom', () => {
  const rows = catalogRows([category, blackout, curtains, blinds, { ...blinds, id: 17, active: false }], 'requirements');
  expect(rows).toEqual([{ ...blackout, members: [curtains, blinds] }]);
  expect(minimum(rows[0].settings, view)).toBe(3);
  expect(roomRequirements(rows[0].settings, view)).toEqual([['bedroom:1', 1], ['bedroom:2', 1], ['bedroom:3', 1]]);
});

test('grouped items explain the fixed shared rule without editable controls', async () => {
  open([category,curtains,blackout]);
  fireEvent.click(await screen.findByText('Curtains'));
  expect(screen.queryByLabelText('Alternative group')).toBeNull();
  expect(screen.getByText(/Any combination of active alternatives/)).toHaveTextContent('Blackout');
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

async function showAvailableOptions() {
  fireEvent.mouseDown(screen.getByLabelText('Status'));
  const choices = await screen.findAllByRole('option');
  expect(choices.map(choice => choice.textContent)).toEqual(['All', 'Current', 'Available options']);
  fireEvent.click(choices[2]);
  await waitFor(() => expect(screen.queryByRole('listbox', { hidden: true })).toBeNull());
}

test('Costs displays four complete sheet sets and prices each set once', async () => {
  const sets = Object.fromEntries(['King','Queen','Double','Single'].map((size, i) => [86+i, { size, flat: 90+i }]));
  const sheets = Array.from({ length: 9 }, (_, i) => ({ ...item, id: 85+i, procurement: 'standard', en: 'Component '+i }));
  open([category, ...sheets], { sets, rows: [] });
  await screen.findByText('Component 0');
  fireEvent.click(screen.getByText('Costs'));
  await showAvailableOptions();
  await screen.findByText('Sheets · King');
  expect(screen.getByRole('columnheader', { name: 'Item' })).toBeVisible();
  expect(screen.queryByRole('columnheader', { name: 'Size' })).toBeNull();
  expect(screen.getByRole('columnheader', { name: 'Cost' })).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Sale price' })).toBeVisible();
  expect(screen.getAllByText(/^Sheets · /)).toHaveLength(4);
  expect(screen.getByText(/^Sábanas · Matrimonial/)).toBeVisible();
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
    'Item', 'Format', 'Cost', 'Sale price', 'Provider', 'Procurement', 'Last review',
  ]);
  expect(screen.getByRole('cell', { name: /Set · Whole 1 × fitted, 1 × flat, 1 × pillowcase/ })).toBeVisible();
  expect(screen.getAllByText('1 × fitted, 1 × flat, 2 × pillowcases')).toHaveLength(3);
  expect(screen.getByText('1 × fitted, 1 × flat, 1 × pillowcase')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Item, brand or provider'), { target: { value: 'Queen' } });
  expect(screen.getAllByText(/^Sheets · /)).toHaveLength(1);
  expect(screen.queryByText(/NaN/)).toBeNull();
  expect(screen.queryByText(/Component/)).toBeNull();
  fireEvent.click(screen.getByText('Sheets · Queen'));
  expect(screen.getByLabelText(/Provider/)).toHaveValue('');
  expect(screen.getByLabelText(/Website/)).toHaveValue('');
  enterPrice(/Provider/, 'Shop');
  enterPrice(/^Brand/, 'Example');
  expect(screen.getByLabelText(/Sets per package/)).toHaveValue(1);
  fireEvent.change(screen.getByLabelText(/Purchase price/), { target: { value: '650.25' } });
  expect(screen.getByLabelText(/Cost per set/)).toHaveValue('$650.25');
  fireEvent.change(screen.getByLabelText(/Package selling price/), { target: { value: '700' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/unit-amenities/costs',
    expect.objectContaining({ item_id: 87, brand: 'Example', provider: 'Shop', package_qty: 1, purchase_cents: 65025, package_selling_cents: 70000, active: true })));
});

test('Costs uses individual prices for bulk products and shows older prices on demand', async () => {
  const ref = { id: 1, item_id: 15, provider: 'Test shop', brand: 'Sample', active: true, purchase_cents: 30000,
    package_qty: 12, selling_cents: 3000, reviewed_on: '2027-03-19', revision: 1 };
  open([category, { ...item, procurement: 'on_request' }], { sets: {}, rows: [ref, { ...ref, active: false, id: 2, provider: 'Old shop' }] });
  await screen.findByText('Pillow');
  fireEvent.click(screen.getByText('Costs'));
  expect(screen.getByLabelText('Procurement type')).toHaveTextContent('Standard');
  expect(screen.queryByText('Test shop')).toBeNull();
  fireEvent.mouseDown(screen.getByLabelText('Procurement type'));
  fireEvent.click(await screen.findByRole('option', { name: 'On request' }));
  await screen.findByText('Test shop');
  expect(screen.getByText('Sample · Current')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Item, brand or provider'), { target: { value: 'sample' } });
  expect(screen.getByText('19-03-2027')).toBeVisible();
  expect(screen.getByText('Pillow')).toBeVisible();
  expect(screen.getByText('$25.00')).toBeInTheDocument();
  expect(screen.getByText('$30.00')).toBeInTheDocument();
  expect(screen.queryByText('Old shop')).toBeNull();
  fireEvent.mouseDown(screen.getByLabelText('Status'));
  fireEvent.click(await screen.findByRole('option', { name: 'All' }));
  expect(screen.getByText('Old shop')).toBeInTheDocument();
});

const towels = [category, { ...item, id: 136, en: 'Bath towel', es: 'Toalla de baño', procurement: 'standard' },
  { ...item, id: 138, en: 'Hand towel', es: 'Toalla de mano', procurement: 'standard' }];
const enterPrice = (label, value, i = 0) => fireEvent.change(screen.getAllByLabelText(label)[i], { target: { value } });

test('one towel purchase covers four usable pieces and requires exact cost allocation', async () => {
  open(towels, { sets: {}, rows: [] });
  await screen.findByText('Bath towel');
  fireEvent.click(screen.getByText('Costs'));
  await showAvailableOptions();
  fireEvent.click(await screen.findByText('Towels'));
  expect(screen.getByLabelText(/Website/)).toHaveValue('');
  enterPrice(/Provider/, 'Shop');
  expect(screen.getByText('1 × Bath towel · 1 × Hand towel')).toBeVisible();
  fireEvent.mouseDown(screen.getByText('As a set'));
  fireEvent.click(await screen.findByRole('option', { name: 'Individually' }));
  enterPrice(/Purchase price/, '536.01');
  enterPrice(/Allocated cost/, '400');
  enterPrice(/Allocated cost/, '136', 1);
  expect(screen.getByText('$0.01 left to allocate')).toBeInTheDocument();
  expect(screen.getByText('Save')).toBeDisabled();
  enterPrice(/Allocated cost/, '136.01', 1);
  enterPrice(/Selling price per item/, '225');
  enterPrice(/Selling price per item/, '80', 1);
  expect(screen.getByText('Unit cost $200.00')).toBeVisible();
  expect(screen.getByText('Fully allocated')).toBeVisible();
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/unit-amenities/costs', expect.objectContaining({
    purchase_cents: 53601, format: 'set', unit: 'each', package_qty: 2,
    parts: [{ item_id: 136, qty: 1, allocated_cents: 40000, selling_cents: 22500 },
      { item_id: 138, qty: 1, allocated_cents: 13601, selling_cents: 8000 }],
  })));
});

test('a whole towel set can be priced alongside current individual towels', async () => {
  const rows = [136, 138].map(id => ({ id, item_id: id, active: true, unit: 'each', provider: 'Shop',
    purchase_cents: 10000, selling_cents: 12500, package_qty: 1, reviewed_on: '2027-01-01' }));
  open(towels, { sets: {}, rows });
  await screen.findByText('Bath towel');
  fireEvent.click(screen.getByText('Costs'));
  await showAvailableOptions();
  const name = await screen.findByText('Towels');
  expect(screen.queryByText(/LANE LINEN/)).toBeNull();
  expect(screen.getByText('Set · Whole')).toBeInTheDocument();
  expect(screen.getByText('1 × bath, 1 × hand')).toBeVisible();
  expect(screen.queryByText(/face towel/i)).toBeNull();
  fireEvent.click(name);
  expect(screen.getByText('As a set')).toBeInTheDocument();
  expect(screen.queryByText(/Saving will move/)).toBeNull();
  expect(screen.getByLabelText(/^Brand/)).toHaveValue('');
  enterPrice(/Provider/, 'Shop');
  expect(screen.queryByLabelText(/Allocated cost/)).toBeNull();
  enterPrice(/Purchase price/, '536.01');
  expect(screen.getByLabelText(/Sets per package/)).toHaveValue(2);
  expect(screen.getByLabelText(/Cost per set/)).toHaveValue('$268.01');
  expect(screen.getByLabelText(/Selling price per set/)).toHaveValue('$268.01');
  enterPrice(/Package selling price/, '600');
  expect(screen.getByLabelText(/Selling price per set/)).toHaveValue('$300.00');
  expect(screen.getByLabelText(/Selling price per set/)).toHaveAttribute('readonly');
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/unit-amenities/costs', expect.objectContaining({
    package_selling_cents: 60000, package_qty: 2, set_name: 'Towels', format: 'set', unit: 'set', parts: [{ item_id: 136, qty: 1 }, { item_id: 138, qty: 1 }],
  })));
});

test('new purchases switch between individual, multipack and mixed set fields', async () => {
  open(towels, { sets: {}, rows: [] });
  await screen.findByText('Bath towel');
  fireEvent.click(screen.getByText('Costs'));
  await showAvailableOptions();
  await screen.findByText('Towels');
  fireEvent.click(screen.getByText('+ Add'));
  expect(screen.getByText('Individual')).toBeVisible();
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Purchase format/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Multipack' }));
  enterPrice(/Items per package/, '12');
  enterPrice(/Purchase price/, '300');
  expect(screen.getByLabelText(/Unit cost/)).toHaveValue('$25.00');
  enterPrice(/Package selling price/, '360');
  expect(screen.getByLabelText(/Selling price per item/)).toHaveValue('$30.00');
  enterPrice(/Items per package/, '6');
  expect(screen.getByLabelText(/Selling price per item/)).toHaveValue('$60.00');
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Purchase format/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Set' }));
  expect(screen.getByText('Save')).toBeDisabled();
  expect(screen.queryByLabelText(/Set name/)).toBeNull();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Set/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Towels' }));
  expect(screen.getByText('As a set')).toBeVisible();
  expect(screen.getByText('1 × Bath towel · 1 × Hand towel')).toBeVisible();
});

test.each([[null, 360], [36001, 360.01]])('multipack editor recovers package total %s and preserves rounded price', async (total, expected) => {
  const ref = { id: 2, item_id: 15, provider: 'Pack shop', active: true, purchase_cents: 30000, format: 'multipack',
    unit: 'each', package_qty: 12, package_selling_cents: total, selling_cents: 3000, reviewed_on: '2027-01-01', revision: 1 };
  open([category, { ...item, procurement: 'standard' }], { sets: {}, rows: [ref] });
  await screen.findByText('Pillow');
  fireEvent.click(screen.getByText('Costs'));
  fireEvent.click(await screen.findByText('Pack shop'));
  expect(screen.getByLabelText(/Package selling price/)).toHaveValue(expected);
  expect(screen.getByLabelText(/Selling price per item/)).toHaveValue('$30.00');
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/admin/unit-amenities/costs/2',
    expect.objectContaining({ package_selling_cents: total ?? 36000, package_qty: 12 })));
});

const currentCost = { id: 9, item_id: 15, provider: 'Main shop', active: true, format: 'multipack',
  purchase_cents: 30000, package_qty: 12, selling_cents: 3000, reviewed_on: '2027-01-01', revision: 1 };

test('adding a second option copies the product without changing current pricing', async () => {
  open([category, { ...item, procurement: 'standard' }], { sets: {}, rows: [currentCost] });
  await screen.findByText('Pillow');
  fireEvent.click(screen.getByText('Costs'));
  fireEvent.click(await screen.findByText('Main shop'));
  fireEvent.click(screen.getByText('+ Add second option'));
  expect(screen.getByText('Second option')).toBeVisible();
  expect(screen.getByLabelText(/Items per package/)).toHaveValue(12);
  expect(screen.getByLabelText(/Provider/)).toHaveValue('');
  expect(screen.getByLabelText(/Purchase price/)).toHaveValue(null);
  expect(screen.getByLabelText(/Package selling price/)).toHaveValue(null);
  fireEvent.change(screen.getByLabelText(/Provider/), { target: { value: 'Backup shop' } });
  enterPrice(/Purchase price/, '360');
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/admin/unit-amenities/costs',
    expect.objectContaining({ provider: 'Backup shop', active: false, second_option: true, item_id: 15, package_qty: 12 })));
});

test('available options groups the current and second supplier, with a direct backup link and status filter', async () => {
  const backup = { ...currentCost, id: 10, provider: 'Other shop', active: false, second_option: true, website: 'https://example.com/other' };
  open([category, { ...item, procurement: 'standard' }], { sets: {}, rows: [backup, currentCost] });
  await screen.findByText('Pillow');
  fireEvent.click(screen.getByText('Costs'));
  await screen.findByText('Main shop');
  expect(screen.getByLabelText('Status')).toHaveTextContent('Current');
  expect(screen.queryByText(/Other shop/)).toBeNull();
  await showAvailableOptions();
  expect(screen.getByRole('button', { name: 'No website for Main shop' })).toBeDisabled();
  expect(screen.getByText('Other shop')).toBeVisible();
  const link = screen.getByRole('link', { name: 'Open website for Other shop' });
  expect(link).toHaveAttribute('href', backup.website);
  expect(link).toHaveAttribute('target', '_blank');
  expect(screen.getByText('Current').compareDocumentPosition(screen.getByText('Second option')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.mouseDown(screen.getByLabelText('Procurement type'));
  fireEvent.click(await screen.findByRole('option', { name: 'On request' }));
  await waitFor(() => expect(screen.queryByRole('listbox', { hidden: true })).toBeNull());
  expect(screen.queryByText('Main shop')).toBeNull();
  fireEvent.click(screen.getByText('Reset'));
  expect(screen.getByLabelText('Procurement type')).toHaveTextContent('Standard');
  expect(screen.getByLabelText('Status')).toHaveTextContent('Current');
  expect(screen.getByText('Main shop')).toBeInTheDocument();
  expect(screen.queryByText(/Other shop/)).toBeNull();
});

test('Costs only offers active catalog items and cannot save an unmatched name', async () => {
  open([category, item, { ...item, id: 16, en: 'Old pillow', active: false }], { sets: {}, rows: [] });
  await screen.findByText('Pillow');
  fireEvent.click(screen.getByText('Costs'));
  await waitFor(() => expect(screen.getByText('+ Add')).toBeEnabled());
  fireEvent.click(screen.getByText('+ Add'));
  const input = await screen.findByRole('combobox', { name: /^Item/ });
  fireEvent.focus(input);
  fireEvent.mouseDown(input);
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['Pillow']);
  fireEvent.change(input, { target: { value: 'Unknown product' } });
  expect(await screen.findByText(/No matching active item/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('Add cost lists only the five complete sets and switches contents without supplier suggestions', async () => {
  const sets = Object.fromEntries(['King','Queen','Double','Single'].map((size,i) => [86+i,{size,flat:90+i}]));
  const sheets = Array.from({length:9}, (_,i) => ({ ...item, id:85+i, procurement:'standard', en:'Component '+i }));
  open([...towels, ...sheets], { sets, rows: [] });
  await screen.findByText('Bath towel');
  fireEvent.click(screen.getByText('Costs'));
  await waitFor(() => expect(screen.getByText('+ Add')).toBeEnabled());
  fireEvent.click(screen.getByText('+ Add'));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Item/ }));
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['Bath towel','Hand towel']);
  fireEvent.click(screen.getByRole('option', { name: 'Bath towel' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Purchase format/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Set' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Set/ }));
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(
    ['Towels','Sheets · King','Sheets · Queen','Sheets · Double','Sheets · Single']);
  fireEvent.click(screen.getByRole('option', { name: 'Towels' }));
  expect(screen.getByLabelText(/Sets per package/)).toHaveValue(2);
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Set$/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Sheets · Single' }));
  expect(screen.getByText(/one pillowcase/)).toBeVisible();
  expect(screen.getByLabelText(/Sets per package/)).toHaveValue(1);
  expect(screen.queryByText(/LANE LINEN|Amazon|As a set/)).toBeNull();
  expect(screen.getByLabelText(/Website/)).toHaveValue('');
  expect(screen.getByLabelText(/Provider/)).toHaveValue('');
});
