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
  ['Playa del Carmen', 'Owners2', 'HK_Playa'],
  ['Tulum', 'Owners2', 'HK_Tulum'],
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

test('shows all four charge choices and keeps the HK centre after an override', async () => {
  const save = setup('Tulum', 'Guest');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Charge to' }));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Client', 'Guest', 'Housekeepers', 'Owners2']);
  fireEvent.click(screen.getByRole('option', { name: 'Owners2', exact: true }));
  expect(screen.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent('HK_Tulum');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ allocationTarget: 'Owners2', costCentre: 'HK_Tulum' });
});

test('ordinary HK forms keep their existing HK cost-centre behavior', () => {
  setup('Tulum', 'Owners2', false);
  expect(screen.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent('HK_Tulum');
});

test('all service-job creation defaults map to allocation targets', () => {
  expect(SERVICE_JOB_BILL_TO).toEqual({ CLIENT: 'Client', OWNERS2: 'Owners2', GUEST: 'Guest', HOUSEKEEPERS: 'Housekeepers' });
  expect(serviceJobCostCentre('Playa', 'Housekeepers')).toBe('HK_Playa');
});

test.each([
  ['General', 'General', 'HK_General'],
  ['Playa', 'Playa del Carmen', 'HK_Playa'],
  ['Tulum', 'Tulum', 'HK_Tulum'],
])('HK transaction assigns Housekeepers expenses to %s', async (label, city, costCentre) => {
  const save = jest.fn().mockResolvedValue({ id: 9 });
  render(<LocalizationProvider dateAdapter={AdapterDayjs}>
    <HKTransactionNewFormRHF lockHousekeepersTarget hideFileInputs showInlineActions
      unitOptions={[{ id: 1, unitName: 'Synthetic unit', city: 'Tulum' }, { id: 8, unitName: 'Housekeepers' }]}
      categoryOptions={[{ id: 2, name: 'Mantenimiento', type: 'Gasto' }]}
      initialValues={{ unitId: 1, categoryId: 2, date: '2026-12-04', description: 'Expense', paid: 10 }}
      onSubmit={save} />
  </LocalizationProvider>);
  const field = name => screen.getByRole('combobox', { name });
  fireEvent.mouseDown(field('Unit'));
  fireEvent.click(await screen.findByRole('option', { name: 'Housekeepers' }));
  expect(field('City')).toHaveTextContent('General');
  fireEvent.mouseDown(field('City'));
  expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['General', 'Playa', 'Tulum']);
  fireEvent.click(screen.getByRole('option', { name: label }));
  expect(field('Allocation Target')).toHaveTextContent('Housekeepers');
  expect(field('Allocation Target')).toHaveAttribute('aria-disabled', 'true');
  expect(field('Cost Centre')).toHaveAttribute('aria-disabled', 'true');
  expect(field('Cost Centre')).toHaveTextContent(costCentre);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ unitId: 8, city, costCentre, allocationTarget: 'Housekeepers' });
});
