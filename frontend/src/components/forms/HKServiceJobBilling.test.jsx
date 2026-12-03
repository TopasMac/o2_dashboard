import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import HKTransactionNewFormRHF from './HKTransactionNewFormRHF';
import { SERVICE_JOB_BILL_TO, serviceJobCostCentre } from '../../utils/serviceJobBilling';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
beforeEach(() => jest.clearAllMocks());

function setup(city, target, serviceJobAllocation = true) {
  const save = jest.fn().mockResolvedValue({ id: 9 });
  render(<LocalizationProvider dateAdapter={AdapterDayjs}>
    <HKTransactionNewFormRHF serviceJobAllocation={serviceJobAllocation} hideFileInputs showInlineActions
      unitOptions={[{ id: 1, unitName: 'Synthetic unit', city }]}
      categoryOptions={[{ id: 2, name: 'Mantenimiento', type: 'Gasto' }]}
      initialValues={{ unitId: 1, city, categoryId: 2, date: '2026-12-04', description: 'Synthetic service', allocationTarget: target, paid: 0, charged: 0 }}
      onSubmit={save} />
  </LocalizationProvider>);
  return save;
}

test.each([
  ['Playa del Carmen', 'Owners2', 'Owners2_Playa'],
  ['Tulum', 'Owners2', 'Owners2_Tulum'],
  ['Playa del Carmen', 'Housekeepers', 'HK_Playa'],
  ['Tulum', 'Housekeepers', 'HK_Tulum'],
  ['Tulum', 'Guest', 'HK_Tulum'],
  ['Playa del Carmen', 'Client', 'HK_Playa'],
])('initial %s / %s allocation derives %s and preserves zero amounts', async (city, target, centre) => {
  const save = setup(city, target);
  expect(screen.getByRole('combobox', { name: 'Charge to' })).toHaveTextContent(target);
  expect(screen.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent(centre);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ allocationTarget: target, costCentre: centre, paid: 0, charged: 0 });
});

test('shows all four charge choices and recalculates the centre after an override', async () => {
  const save = setup('Tulum', 'Guest');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Charge to' }));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Client', 'Guest', 'Housekeepers', 'Owners2']);
  fireEvent.click(screen.getByRole('option', { name: 'Owners2', exact: true }));
  expect(screen.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent('Owners2_Tulum');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ allocationTarget: 'Owners2', costCentre: 'Owners2_Tulum' });
});

test('ordinary HK forms keep their existing HK cost-centre behavior', () => {
  setup('Tulum', 'Owners2', false);
  expect(screen.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent('HK_Tulum');
});

test('all service-job creation defaults map to allocation targets', () => {
  expect(SERVICE_JOB_BILL_TO).toEqual({ CLIENT: 'Client', OWNERS2: 'Owners2', GUEST: 'Guest', HOUSEKEEPERS: 'Housekeepers' });
  expect(serviceJobCostCentre('Playa', 'Housekeepers')).toBe('HK_Playa');
});
