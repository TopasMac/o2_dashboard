import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import api from '../../api';
import HKTransactionNewFormRHF from './HKTransactionNewFormRHF';

jest.mock('../../api', () => ({ get: jest.fn() }));

const input = name => screen.getByRole('textbox', { name });
const enter = (name, value) => fireEvent.change(input(name), { target: { value } });
const select = (name, option) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

function setup() {
  api.get.mockReset().mockResolvedValue({ data: { charged: 125 } });
  const save = jest.fn().mockResolvedValue({ id: 9 });
  render(<LocalizationProvider dateAdapter={AdapterDayjs}>
    <HKTransactionNewFormRHF lockHousekeepersTarget hideFileInputs showInlineActions
      unitOptions={[{ id: 1, unitName: 'Synthetic unit', city: 'Tulum' }, { id: 8, unitName: 'Housekeepers' }]}
      categoryOptions={[{ id: 2, name: 'Mantenimiento', type: 'Gasto' }]}
      initialValues={{ date: '2026-12-04', description: 'Synthetic expense' }}
      onSave={save} />
  </LocalizationProvider>);
  select('Unit', 'Synthetic unit');
  select('Category', 'Mantenimiento');
  return async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    return save.mock.calls[0][0];
  };
}

async function calculate() {
  enter('Paid', '100');
  await waitFor(() => expect(input('Charged')).toHaveValue('125,00'));
}

test('switching to Housekeepers clears client markup from the submitted expense', async () => {
  const submit = setup();
  await calculate();
  select('Unit', 'Housekeepers');
  expect(await submit()).toMatchObject({
    unitId: 8, allocationTarget: 'Housekeepers', city: 'General', costCentre: 'HK_General',
    paid: 100, charged: null,
  });
});

test.each(['42', '0', '125'])('preserves a manual Charged amount of %s', async value => {
  const submit = setup();
  await calculate();
  enter('Charged', value);
  select('Unit', 'Housekeepers');
  expect(await submit()).toMatchObject({ paid: 100, charged: Number(value) });
});

test('a pending client calculation cannot refill Charged after switching', async () => {
  const submit = setup();
  let resolve;
  api.get.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  enter('Paid', '100');
  expect(api.get).toHaveBeenCalledWith('/api/markup/calc', { params: { amount: 100 } });
  select('Unit', 'Housekeepers');
  await act(async () => { resolve({ data: { charged: 125 } }); });
  expect(input('Charged')).toHaveValue('');
  expect(await submit()).toMatchObject({ paid: 100, charged: null });
});

test('Paid changes skip markup for Housekeepers and recalculate on returning to a client', async () => {
  const submit = setup();
  await calculate();
  select('Unit', 'Housekeepers');
  enter('Paid', '200');
  expect(input('Charged')).toHaveValue('');
  expect(api.get).toHaveBeenCalledTimes(1);
  api.get.mockResolvedValueOnce({ data: { charged: 250 } });
  select('Unit', 'Synthetic unit');
  await waitFor(() => expect(input('Charged')).toHaveValue('250,00'));
  expect(api.get).toHaveBeenLastCalledWith('/api/markup/calc', { params: { amount: 200 } });
  expect(await submit()).toMatchObject({
    unitId: 1, allocationTarget: 'Client', city: 'Tulum', costCentre: 'HK_Tulum',
    paid: 200, charged: 250,
  });
});

test('a new Paid amount is submitted without markup for Housekeepers in Playa', async () => {
  const submit = setup();
  await calculate();
  select('Unit', 'Housekeepers');
  select('City', 'Playa');
  enter('Paid', '180');
  expect(await submit()).toMatchObject({
    allocationTarget: 'Housekeepers', city: 'Playa del Carmen', costCentre: 'HK_Playa',
    paid: 180, charged: null,
  });
  expect(api.get).toHaveBeenCalledTimes(1);
});

test('a manual zero takes precedence over a pending client response', async () => {
  const submit = setup();
  let resolve;
  api.get.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  enter('Paid', '100');
  enter('Charged', '0');
  await act(async () => { resolve({ data: { charged: 125 } }); });
  expect(input('Charged')).toHaveValue('0');
  select('Unit', 'Housekeepers');
  select('City', 'Tulum');
  expect(await submit()).toMatchObject({ paid: 100, charged: 0, city: 'Tulum', costCentre: 'HK_Tulum' });
});
