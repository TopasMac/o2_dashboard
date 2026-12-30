import userEvent from '@testing-library/user-event';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import { Configuration } from './Rooms';

function mount(cooking = 'kitchen', condoParking) {
  const data = {
    source: { type: '1 Bdr' }, types: { kitchen: { name: 'Kitchen' }, kitchenette: { name: 'Kitchenette' }, studio: { name: 'Sleeping Area', sleep: true }, living: { name: 'Living Room', sleep: true }, pool: { name: 'Private Pool' }, jacuzzi: { name: 'Jacuzzi' }, dining: { name: 'Dining Room' }, dining_area: { name: 'Dining area' }, office_area: { name: 'Office area' }, office: { name: 'Office' }, bathroom: { name: 'Bathroom' }, half_bath: { name: 'Half Bathroom' }, bedroom: { name: 'Bedroom', repeatable: true, sleep: true } },
    bedTypes: { crib: 'Crib', air_mattress: 'Air mattress', queen: 'Queen', sofa_bed: 'Sofa bed' }, revision: 0,
    rooms: [{ type: 'bedroom', customName: '', beds: [] }],
    configuration: { layout: {
      bedroom: 1, bathroom: 0, half_bath: 0, living: 0, dining: 0, pool: 0, rooftop: 0,
      laundry: 0, office: null, cooking, outdoor: 'none', pax: 4,
    } },
  };
  const plan = { data, save: jest.fn(async (rooms,layout) => ({ rooms, configuration: { layout } })) };
  function Harness() {
    const [dirty, setDirty] = React.useState(false);
    return <Configuration condoParking={condoParking} unitParking="No" plan={plan} dirty={dirty} setDirty={setDirty} setBusy={jest.fn()} onSaved={jest.fn()} />;
  }
  render(<ThemeProvider theme={theme}><Harness /></ThemeProvider>);
  return plan;
}

async function addBed(label) {
  userEvent.click(screen.getByRole('button', { name: 'Add bed type' }));
  const item = await screen.findByRole('menuitem', { name: label });
  await act(async () => { userEvent.click(item); });
}

async function select(name, label) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }));
  const option = await screen.findByRole('option', { name: label });
  await act(async () => { fireEvent.click(option); });
}

test('unit type updates bedrooms, bed quantities persist with unanswered fields', async () => {
  const plan = mount();
  expect(screen.queryByLabelText('Custom name')).toBeNull();
  userEvent.click(screen.getByText('Bedroom 1'));
  expect(screen.queryByText('Save Rooms')).toBeNull();
  userEvent.click(screen.getByRole('button', { name: 'Add bed type' }));
  expect(screen.getAllByRole('menuitem').map(option => option.textContent)).toEqual(['Queen', 'Sofa bed']);
  await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: 'Queen' })); });
  fireEvent.change(screen.getByLabelText('Queen'), { target: { value: '2' } });
  await act(async () => { fireEvent.blur(screen.getByLabelText('Queen')); });
  await screen.findByText('Rooms saved');
  expect(plan.save).toHaveBeenCalledWith([expect.objectContaining({ beds: { queen: 2 } })], plan.data.configuration.layout);
  plan.save.mockClear();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Unit type/ }));
  expect(screen.queryByRole('option', { name: '5 Bdr' })).toBeNull();
  fireEvent.click(await screen.findByRole('option', { name: '4 Bdr' }));
  expect(await screen.findByText('Bedroom 4')).toBeVisible();
  expect(screen.queryByText('Save Layout')).toBeNull();
  expect(screen.queryByText(/Review the suggestions/)).toBeNull();
  expect(screen.queryByText('Verify Configuration')).toBeNull();
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  const [rooms, layout] = plan.save.mock.calls[0];
  expect(rooms.map(r => r.beds)).toEqual([{ queen: 2 }, {}, {}, {}]);
  expect(layout).toMatchObject({ bedroom: 4, office: null, pax: 4 });
  expect(plan.save.mock.calls[0]).toHaveLength(2);
});

test('Studio creates one Sleeping Area and accepts beds without a separate bedroom', async () => {
  const plan = mount();
  await select(/Unit type/, 'Studio');
  await act(async () => { fireEvent.click(screen.getByText('Remove selected')); });
  expect(await screen.findByRole('group', { name: 'Sleeping Area' })).toBeVisible();
  expect(screen.queryByText('Bedroom 1')).toBeNull();
  await screen.findByText('Layout saved');
  fireEvent.click(screen.getByText('Sleeping Area'));
  await addBed('Queen');
  await screen.findByText('Rooms saved');
  expect(plan.save).toHaveBeenLastCalledWith([expect.objectContaining({ type: 'studio', beds: { queen: 1 } })],
    expect.objectContaining({ bedroom: 0 }));
});

test('reducing bedrooms requires choosing which room to remove', async () => {
  const plan = mount();
  expect(screen.queryByLabelText('Bedrooms')).toBeNull();
  await select(/Unit type/, '2 Bdr');
  await select(/Unit type/, '1 Bdr');
  expect(screen.getByText('Remove selected')).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Bedroom 2 ·/));
  await act(async () => { fireEvent.click(screen.getByText('Remove selected')); });
  await waitFor(() => expect(plan.save).toHaveBeenCalledWith(plan.data.rooms,plan.data.configuration.layout));
});

test('bathroom counts save on blur and require confirmation to remove rooms', async () => {
  const plan = mount();
  const baths = screen.getByRole('spinbutton', { name: 'Bathrooms' });
  fireEvent.change(baths, { target: { value: '0.5' } });
  fireEvent.blur(baths);
  expect(screen.getByRole('alert')).toHaveTextContent('whole number');
  expect(plan.save).not.toHaveBeenCalled();
  fireEvent.change(baths, { target: { value: '2' } });
  fireEvent.blur(baths);
  await screen.findByText('Layout saved');
  fireEvent.change(baths, { target: { value: '0' } });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.blur(baths);
  expect(plan.save).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.click(screen.getByText('Remove selected')); });
  await waitFor(() => expect(baths).toHaveValue(0));
  expect(plan.save).toHaveBeenCalledTimes(2);
});

test('Kitchen distinguishes No from a missing answer', () => {
  mount(null);
  const kitchen = screen.getByRole('combobox', { name: /Kitchen/ });
  expect(kitchen).toHaveTextContent('Missing');
  fireEvent.mouseDown(kitchen);
  expect(screen.getAllByRole('option').map(item => item.textContent)).toEqual(['No', 'Full kitchen', 'Kitchenette']);
});

test('office area can become a dedicated office without duplicating the space', async () => {
  const plan = mount();
  await select(/Office/, 'Office area');
  expect(screen.queryByText('Office area', { selector: 'strong' })).toBeNull();
  await select(/Office/, 'Office');
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  expect(plan.save.mock.calls.at(-1)[0].map(room => room.type)).toEqual(['bedroom','office']);
});

test('dining area can become a dining room without changing the office', async () => {
  const plan = mount();
  await select(/Office/, 'Office area');
  await select(/Dining/, 'Dining area');
  expect(screen.queryByText('Dining area', { selector: 'strong' })).toBeNull();
  await select(/Dining/, 'Dining room');
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  expect(plan.save.mock.calls.at(-1)[0].map(room => room.type)).toEqual(['bedroom','office_area','dining']);
});

test('private pool switches between Yes and Jacuzzi as a single space', async () => {
  const plan = mount();
  await select(/Private pool/, 'Yes');
  expect(screen.queryByText('Private Pool', { selector: 'strong' })).toBeNull();
  await select(/Private pool/, 'Jacuzzi');
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  const [rooms, layout] = plan.save.mock.calls.at(-1);
  expect(rooms.map(room => room.type)).toEqual(['bedroom','jacuzzi']);
  expect(layout.pool).toBe(2);
});

test('layout confirmation disappears after three seconds', async () => {
  jest.useFakeTimers();
  try {
    mount();
    await select('Dining', 'Breakfast bar');
    expect(await screen.findByText('Layout saved')).toBeVisible();
    act(() => { jest.advanceTimersByTime(3000); });
    expect(screen.queryByText('Layout saved')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('edits one bedroom at a time, validates counts and saves removals', async () => {
  const plan = mount();
  await select('Unit type', '2 Bdr');
  userEvent.click(screen.getByText('Bedroom 1'));
  await addBed('Queen');
  const qty = screen.getByLabelText('Queen');
  fireEvent.change(qty, { target: { value: '0' } });
  fireEvent.blur(qty);
  expect(screen.getByRole('alert')).toHaveTextContent('whole number');
  expect(qty).toHaveValue(1);
  fireEvent.click(screen.getByText('Bedroom 2'));
  expect(screen.getByText('1 × Queen')).toBeVisible();
  await addBed('Sofa bed');
  expect(plan.save.mock.calls.at(-1)[0].map(r => r.beds)).toEqual([{ queen: 1 }, { sofa_bed: 1 }]);
  await act(async () => { fireEvent.click(screen.getByLabelText('Remove Sofa bed')); });
  expect(plan.save.mock.calls.at(-1)[0].map(r => r.beds)).toEqual([{ queen: 1 }, {}]);
  fireEvent.click(screen.getByText('Property Layout'));
  expect(screen.queryByRole('button', { name: 'Add bed type' })).toBeNull();
});

test('sleeping arrangements exclude bathrooms in both view and edit modes', async () => {
  mount();
  fireEvent.change(screen.getByLabelText('Bathrooms'), { target: { value: '1' } });
  fireEvent.blur(screen.getByLabelText('Bathrooms'));
  expect(screen.getByText('1 bedroom · 0 beds assigned')).toBeVisible();
  expect(screen.getByText('Bedroom 1')).toBeVisible();
  expect(screen.queryByText('Bathroom')).toBeNull();
  await screen.findByText('Layout saved');
  userEvent.click(screen.getByText('Bedroom 1'));
  expect(screen.queryByLabelText('Custom name')).toBeNull();
  expect(screen.getByText('Bedroom 1')).toBeVisible();
  expect(screen.queryByText('Show other rooms & areas')).toBeNull();
  expect(screen.queryByText('Bathroom')).toBeNull();
});

test('a configured living room is visible before adding a sofa bed', async () => {
  const plan = mount();
  expect(screen.queryByText('Living Room')).toBeNull();
  await select(/Living room/, 'Yes');
  expect(screen.getByText('Living Room')).toBeVisible();
  await screen.findByText('Layout saved');
  fireEvent.click(screen.getByText('Living Room'));
  const living = screen.getByRole('group', { name: 'Living Room' });
  userEvent.click(within(living).getByRole('button', { name: 'Add bed type' }));
  expect(screen.getAllByRole('menuitem').map(option => option.textContent)).toEqual(['Sofa bed']);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Sofa bed' }));
  await screen.findByText('Rooms saved');
  expect(plan.save.mock.calls[1][0]).toMatchObject([
    { type: 'bedroom', beds: [] }, { type: 'living', beds: { sofa_bed: 1 } },
  ]);
  expect(screen.getByText('1 bedroom · 1 bed assigned')).toBeVisible();
});

test('assigned beds use a compact add button for extra types', async () => {
  const plan = mount();
  userEvent.click(screen.getByText('Bedroom 1'));
  await addBed('Queen');
  expect(screen.queryByRole('button', { name: 'Add bed type' })).toBeNull();
  fireEvent.click(screen.getByLabelText('Add another bed type'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Sofa bed' }));
  await screen.findByText('Rooms saved');
  expect(plan.save.mock.calls.at(-1)[0][0].beds).toEqual({ queen: 1, sofa_bed: 1 });
});

test('assigned parking saves a unit answer without adding rooms', async () => {
  const plan = mount('kitchen', 'assigned');
  await select('Parking', 'Yes');
  expect(await screen.findByText('Layout saved')).toBeVisible();
  expect(plan.save).toHaveBeenCalledWith(plan.data.rooms, expect.objectContaining({ parking: 1 }));
});

test.each(['firstCome', 'none'])('parking is inherited for %s', mode => {
  mount('kitchen', mode);
  expect(screen.queryByRole('combobox', { name: 'Parking' })).toBeNull();
});

test('breakfast bars use the dining area and seats are independent of capacity', async () => {
  const plan = mount();
  expect(screen.queryByLabelText('Dining seats')).toBeNull();
  await select(/Dining/, 'Breakfast bar');
  const seats = screen.getByLabelText('Dining seats');
  expect(seats).toHaveAttribute('placeholder', 'Missing');
  for (const value of ['0', '-1', '1.5', '1000']) {
    fireEvent.change(seats, { target: { value } });
    expect(seats).toHaveAttribute('aria-invalid', 'true');
  }
  fireEvent.change(seats, { target: { value: '2' } });
  await act(async () => { fireEvent.blur(seats); });
  await waitFor(() => expect(plan.save).toHaveBeenCalledTimes(2));
  expect(plan.save.mock.calls[0][0].map(room => room.type)).toEqual(['bedroom', 'dining_area']);
  expect(plan.save.mock.calls[1][1]).toMatchObject({ dining: 3, dining_seats: 2, pax: 4 });
});

test('failed automatic saves retain the persisted value and allow retry', async () => {
  const plan = mount();
  plan.save.mockRejectedValueOnce(new Error('Could not save layout'));
  await select('Dining', 'Dining room');
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save layout');
  expect(screen.getByRole('combobox', { name: 'Dining' })).toHaveTextContent('No');
  await select('Dining', 'Dining area');
  const seats = screen.getByLabelText('Dining seats');
  act(() => seats.focus());
  fireEvent.change(seats, { target: { value: '6' } });
  await act(async () => { fireEvent.keyDown(seats, { key: 'Enter' }); });
  expect(plan.save.mock.calls.at(-1)[1].dining_seats).toBe(6);
  await select('Dining', 'No');
  await act(async () => { fireEvent.click(screen.getByText('Remove selected')); });
  expect(screen.queryByLabelText('Dining seats')).toBeNull();
  expect(plan.save.mock.calls.at(-1)[1].dining_seats).toBeNull();
});

test.each(['Full kitchen', 'Kitchenette'])('No removes %s only after confirmation', async label => {
  const plan = mount(null);
  await select('Kitchen', label);
  await select('Kitchen', 'No');
  expect(plan.save).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.click(screen.getByText('Remove selected')); });
  expect(plan.save).toHaveBeenLastCalledWith(plan.data.rooms, expect.objectContaining({ cooking: 'none' }));
  expect(screen.getByRole('combobox', { name: 'Kitchen' })).toHaveTextContent('No');
});

test('failed bed edits keep the previous quantity and allow retry on Enter', async () => {
  const plan = mount();
  userEvent.click(screen.getByText('Bedroom 1'));
  await addBed('Queen');
  const input = screen.getByLabelText('Queen');
  plan.save.mockRejectedValueOnce(new Error('Bed save failed'));
  fireEvent.change(input, { target: { value: '3' } });
  await act(async () => { fireEvent.blur(input); });
  expect(screen.getByRole('alert')).toHaveTextContent('Bed save failed');
  expect(input).toHaveValue(1);
  act(() => input.focus());
  fireEvent.change(input, { target: { value: '2' } });
  await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
  expect(input).toHaveValue(2);
  expect(plan.save.mock.calls.at(-1)[0][0].beds).toEqual({ queen: 2 });
});
