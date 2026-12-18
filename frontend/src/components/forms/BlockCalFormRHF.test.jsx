import React from 'react';
import { render, screen } from '@testing-library/react';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import BlockCalFormRHF from './BlockCalFormRHF';

jest.mock('../../api', () => ({ get: jest.fn().mockResolvedValue({ data: [] }) }));
jest.mock('../../hooks/useUnitCalendarAvailability', () => () => ({ hardConflicts: [], softWarnings: [] }));

test('dashboard hold hides the booking date and pairs charges before payment details', async () => {
  render(<LocalizationProvider dateAdapter={AdapterDayjs}>
    <BlockCalFormRHF dashboard unitOptions={[{ value: 1, label: 'Test unit' }]} />
  </LocalizationProvider>);
  const payout = await screen.findByLabelText('Payout');
  expect(screen.queryByLabelText('Date')).toBeNull();
  expect(payout.closest('[data-row]')).toContainElement(screen.getByLabelText('Cleaning Fee'));
  expect(screen.getByLabelText('Commission %').closest('[data-row]')).toContainElement(screen.getByText('Payment Method', { selector: 'label' }));
});
