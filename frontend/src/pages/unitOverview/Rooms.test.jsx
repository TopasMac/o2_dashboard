import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import { Configuration } from './Rooms';

function mount(cooking = 'kitchen', condoParking) {
  const data = {
    source: { type: '1 Bdr' }, types: { studio: { name: 'Sleeping Area', sleep: true }, living: { name: 'Living Room', sleep: true }, pool: { name: 'Private Pool' }, jacuzzi: { name: 'Jacuzzi' }, dining: { name: 'Dining Room' }, dining_area: { name: 'Dining area' }, office_area: { name: 'Office area' }, office: { name: 'Office' }, bathroom: { name: 'Bathroom' }, half_bath: { name: 'Half Bathroom' }, bedroom: { name: 'Bedroom', repeatable: true, sleep: true } },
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
  fireEvent.click(screen.getByLabelText('Edit Property Layout'));
  return plan;
}

async function select(name, label) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }));
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

test('unit type updates bedrooms, bed quantities persist with unanswered fields', async () => {
  const plan = mount();
  expect(screen.queryByLabelText('Custom name')).toBeNull();
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
  expect(screen.queryByRole('combobox', { name: /Unit type/ })).toBeNull();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Add bed type/ }));
  expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Queen', 'Sofa bed']);
  fireEvent.click(screen.getByRole('option', { name: 'Queen' }));
  fireEvent.change(screen.getByLabelText('Queen'), { target: { value: '2' } });
  expect(screen.getByLabelText('Edit Property Layout')).toBeDisabled();
  fireEvent.click(screen.getByText('Save Rooms'));
  await screen.findByText('Rooms saved');
  expect(plan.save).toHaveBeenCalledWith([expect.objectContaining({ beds: { queen: 2 } })], plan.data.configuration.layout);
  plan.save.mockClear();
  fireEvent.click(screen.getByLabelText('Edit Property Layout'));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Unit type/ }));
  expect(screen.queryByRole('option', { name: '5 Bdr' })).toBeNull();
  fireEvent.click(await screen.findByRole('option', { name: '4 Bdr' }));
  expect(screen.getByText('Bedroom 4')).toBeVisible();
  expect(screen.getByLabelText('Edit Sleeping Arrangements')).toBeDisabled();
  expect(screen.queryByText('Verify Configuration')).toBeNull();
  fireEvent.click(screen.getByText('Save Layout'));
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  const [rooms, layout] = plan.save.mock.calls[0];
  expect(rooms.map(r => r.beds)).toEqual([{ queen: 2 }, {}, {}, {}]);
  expect(layout).toMatchObject({ bedroom: 4, office: null, pax: 4 });
  expect(plan.save.mock.calls[0]).toHaveLength(2);
});

test('Studio creates one Sleeping Area and accepts beds without a separate bedroom', async () => {
  const plan = mount();
  await select(/Unit type/, 'Studio');
  fireEvent.click(screen.getByText('Remove selected'));
  expect(screen.getByRole('group', { name: 'Sleeping Area' })).toBeVisible();
  expect(screen.queryByText('Bedroom 1')).toBeNull();
  fireEvent.click(screen.getByText('Save Layout'));
  await screen.findByText('Layout saved');
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
  await select(/Add bed type/, 'Queen');
  fireEvent.click(screen.getByText('Save Rooms'));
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
  fireEvent.click(screen.getByText('Remove selected'));
  fireEvent.click(screen.getByText('Save Layout'));
  await waitFor(() => expect(plan.save).toHaveBeenCalledWith(plan.data.rooms,plan.data.configuration.layout));
});

test('bathroom inputs validate whole counts and confirm room removal after typing', () => {
  mount();
  const baths = screen.getByRole('spinbutton', { name: 'Bathrooms' });
  const half = screen.getByRole('spinbutton', { name: 'Half-bathrooms' });
  fireEvent.change(half, { target: { value: '0.5' } });
  expect(screen.getByText('Save Layout')).toBeDisabled();
  fireEvent.change(half, { target: { value: '1' } });
  fireEvent.change(baths, { target: { value: '2' } });
  expect(half).toHaveValue(1);
  expect(baths).toHaveValue(2);
  fireEvent.change(baths, { target: { value: '' } });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.change(baths, { target: { value: '0' } });
  fireEvent.blur(baths);
  fireEvent.click(screen.getByText('Remove selected'));
  expect(baths).toHaveValue(0);
  expect(screen.queryByText('Bathroom 2')).toBeNull();
});

test('Kitchen offers only full kitchen and kitchenette', () => {
  mount(null);
  const kitchen = screen.getByRole('combobox', { name: /Kitchen/ });
  expect(kitchen).toHaveTextContent('Unknown');
  fireEvent.mouseDown(kitchen);
  expect(screen.getAllByRole('option').map(item => item.textContent)).toEqual(['Full kitchen', 'Kitchenette']);
});

test('office area can become a dedicated office without duplicating the space', async () => {
  const plan = mount();
  await select(/Office/, 'Office area');
  expect(screen.queryByText('Office area', { selector: 'strong' })).toBeNull();
  await select(/Office/, 'Office');
  fireEvent.click(screen.getByText('Save Layout'));
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  expect(plan.save.mock.calls[0][0].map(room => room.type)).toEqual(['bedroom','office']);
});

test('dining area can become a dining room without changing the office', async () => {
  const plan = mount();
  await select(/Office/, 'Office area');
  await select(/Dining/, 'Dining area');
  expect(screen.queryByText('Dining area', { selector: 'strong' })).toBeNull();
  await select(/Dining/, 'Dining room');
  fireEvent.click(screen.getByText('Save Layout'));
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  expect(plan.save.mock.calls[0][0].map(room => room.type)).toEqual(['bedroom','office_area','dining']);
});

test('private pool switches between Yes and Jacuzzi as a single space', async () => {
  const plan = mount();
  await select(/Private pool/, 'Yes');
  expect(screen.queryByText('Private Pool', { selector: 'strong' })).toBeNull();
  await select(/Private pool/, 'Jacuzzi');
  fireEvent.click(screen.getByText('Save Layout'));
  await waitFor(() => expect(plan.save).toHaveBeenCalled());
  const [rooms, layout] = plan.save.mock.calls[0];
  expect(rooms.map(room => room.type)).toEqual(['bedroom','jacuzzi']);
  expect(layout.pool).toBe(2);
});

test('layout confirmation disappears after three seconds', async () => {
  jest.useFakeTimers();
  try {
    mount();
    fireEvent.click(screen.getByText('Save Layout'));
    expect(await screen.findByText('Layout saved')).toBeVisible();
    act(() => { jest.advanceTimersByTime(3000); });
    expect(screen.queryByText('Layout saved')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('canceling a room edit leaves the saved layout and room unchanged', async () => {
  const plan = mount();
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
  expect(screen.queryByText('Primary')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
  await select(/Add bed type/, 'Queen');
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByText('Cancel'));
  confirm.mockRestore();
  expect(screen.getByText('1 Bdr')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
  expect(screen.queryByLabelText('Queen')).toBeNull();
  expect(plan.save).not.toHaveBeenCalled();
});

test('sleeping arrangements exclude bathrooms in both view and edit modes', async () => {
  mount();
  fireEvent.change(screen.getByLabelText('Bathrooms'), { target: { value: '1' } });
  expect(screen.getByText('1 bedroom · 0 beds assigned')).toBeVisible();
  expect(screen.getByText('Bedroom 1')).toBeVisible();
  expect(screen.queryByText('Bathroom')).toBeNull();
  fireEvent.click(screen.getByText('Save Layout'));
  await screen.findByText('Layout saved');
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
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
  fireEvent.click(screen.getByText('Save Layout'));
  await screen.findByText('Layout saved');
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
  const living = screen.getByRole('group', { name: 'Living Room' });
  fireEvent.mouseDown(within(living).getByRole('combobox', { name: /Add bed type/ }));
  expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Sofa bed']);
  fireEvent.click(await screen.findByRole('option', { name: 'Sofa bed' }));
  fireEvent.click(screen.getByText('Save Rooms'));
  await screen.findByText('Rooms saved');
  expect(plan.save.mock.calls[1][0]).toMatchObject([
    { type: 'bedroom', beds: [] }, { type: 'living', beds: { sofa_bed: 1 } },
  ]);
  expect(screen.getByText('1 bedroom · 1 bed assigned')).toBeVisible();
});

test('assigned beds use a compact add button for extra types', async () => {
  const plan = mount();
  fireEvent.click(screen.getByLabelText('Edit Sleeping Arrangements'));
  await select(/Add bed type/, 'Queen');
  expect(screen.queryByRole('combobox', { name: /Add bed type/ })).toBeNull();
  fireEvent.click(screen.getByLabelText('Add another bed type'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Sofa bed' }));
  fireEvent.click(screen.getByText('Save Rooms'));
  await screen.findByText('Rooms saved');
  expect(plan.save.mock.calls[0][0][0].beds).toEqual({ queen: 1, sofa_bed: 1 });
});

test('assigned parking saves a unit answer without adding rooms', async () => {
  const plan = mount('kitchen', 'assigned');
  await select('Parking', 'Yes');
  fireEvent.click(screen.getByText('Save Layout'));
  expect(await screen.findByText('Layout saved')).toBeVisible();
  expect(plan.save).toHaveBeenCalledWith(plan.data.rooms, expect.objectContaining({ parking: 1 }));
});

test.each(['firstCome', 'none'])('parking is inherited for %s', mode => {
  mount('kitchen', mode);
  expect(screen.queryByRole('combobox', { name: 'Parking' })).toBeNull();
});
