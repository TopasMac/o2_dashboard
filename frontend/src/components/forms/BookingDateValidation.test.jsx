import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../api';
import BookingEditFormRHF from './BookingEditFormRHF';
import BookingNewFormRHF from './BookingNewFormRHF';

jest.mock('../../api', () => ({ get: jest.fn().mockResolvedValue({ data: [] }) }));
jest.mock('../../hooks/useUnitCalendarAvailability', () => () => ({
  hardConflicts: [], softWarnings: [], calendarLoading: false, calendarError: '',
  shouldDisableCalendarDate: () => false,
}));
// Exercise the real RHF wrapper and schemas, with a deterministic picker input.
jest.mock('@mui/x-date-pickers', () => ({ DatePicker: ({ label, value, onChange, minDate, slotProps }) => (
  <div>
    <input aria-label={label} value={value?.isValid() ? value.format('YYYY-MM-DD') : ''}
      min={minDate?.format('YYYY-MM-DD')} onBlur={slotProps.textField.onBlur}
      onChange={(event) => onChange(require('dayjs')(event.target.value))} />
    {slotProps.textField.helperText && <span>{slotProps.textField.helperText}</span>}
  </div>
) }));

beforeEach(() => api.get.mockResolvedValue({ data: [] }));

const values = {
  id: 42, unitId: 7, status: 'Upcoming', source: 'Private', guestName: 'Test Guest', guests: 2,
  checkIn: '2026-11-21', checkOut: '2026-11-22', paymentMethod: 'no_pay',
};

for (const mode of ['edit', 'new', 'dashboard']) {
  test(`${mode}: limits checkout, rejects typed reversal and revalidates after check-in changes`, async () => {
    const save = jest.fn();
    render(<>{mode === 'edit'
      ? <BookingEditFormRHF initialValues={values} unitOptions={[{ id: 7, label: 'Test unit' }]} onSubmit={save} formId="date-test" />
      : <BookingNewFormRHF layout={mode === 'dashboard' ? mode : 'desktop'} initialUnit={{ id: 7, label: 'Test unit' }} initialCheckIn={values.checkIn} initialCheckOut={values.checkOut} onSubmit={save} formId="date-test" />}<button type="submit" form="date-test">Submit booking</button></>);
    const checkout = screen.getByLabelText('Check Out');
    expect(checkout).toHaveAttribute('min', '2026-11-22');
    fireEvent.change(checkout, { target: { value: '2026-11-01' } });
    expect(await screen.findByText('Check-out must be after check-in')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Submit booking' }));
    await waitFor(() => expect(save).not.toHaveBeenCalled());
    fireEvent.change(checkout, { target: { value: '2026-11-22' } });
    await waitFor(() => expect(screen.queryByText('Check-out must be after check-in')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Submit booking' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(mode === 'edit' ? 1 : 0));
    fireEvent.change(screen.getByLabelText('Check In'), { target: { value: '2026-11-23' } });
    expect(checkout).toHaveAttribute('min', '2026-11-24');
    expect(await screen.findByText('Check-out must be after check-in')).toBeVisible();
  });
}

test('manual Airbnb requires a code and locks payment to Platform', async () => {
  const save = jest.fn();
  render(<BookingNewFormRHF initialUnit={{ id: 7, label: 'Test unit' }}
    initialCheckIn={values.checkIn} initialCheckOut={values.checkOut} onSubmit={save} />);
  expect(screen.queryByLabelText(/Confirmation Code/)).toBeNull();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Source/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Airbnb' }));
  const payment = screen.getByRole('combobox', { name: /Payment Method/ });
  expect(payment).toHaveAttribute('aria-disabled', 'true');
  expect(payment).toHaveTextContent('Platform');
  fireEvent.change(screen.getByLabelText(/Guest Name/), { target: { value: 'Test Guest' } });
  const code = screen.getByLabelText(/Confirmation Code/);
  fireEvent.submit(code.form);
  expect(await screen.findByText('Confirmation code is required')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Payout'), { target: { value: '940,50' } });
  fireEvent.change(screen.getByLabelText('Cleaning Fee'), { target: { value: '100.25' } });
  fireEvent.change(code, { target: { value: ' hm12345678 ' } });
  fireEvent.submit(code.form);
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
    source: 'Airbnb', payout: 940.5, cleaningFee: 100.25, confirmationCode: 'HM12345678', paymentMethod: 'platform',
  })));
  expect(save.mock.calls[0][0]).not.toHaveProperty('commissionPercent');
});

test('Airbnb shows the configured rate by check-in and preserves the Private draft', async () => {
  api.get.mockImplementation(async (url, options) => url.endsWith('/commission')
    ? { data: { commissionPercent: options.params.checkIn === values.checkIn ? 17.5 : 18 } }
    : { data: [] });
  render(<BookingNewFormRHF initialUnit={{ id: 7, label: 'Test unit' }}
    initialCheckIn={values.checkIn} initialCheckOut={values.checkOut} />);
  const commission = () => screen.getByLabelText('Commission %');
  fireEvent.change(commission(), { target: { value: '13' } });
  const selectSource = async name => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Source/ }));
    fireEvent.click(await screen.findByRole('option', { name }));
  };
  await selectSource('Airbnb');
  expect(commission()).toHaveAttribute('readonly');
  await waitFor(() => expect(commission()).toHaveValue('17,5'));
  fireEvent.change(screen.getByLabelText('Check In'), { target: { value: '2026-11-20' } });
  await waitFor(() => expect(commission()).toHaveValue('18'));
  await selectSource('Private');
  expect(commission()).not.toHaveAttribute('readonly');
  expect(commission()).toHaveValue('13');
});

test('editing Airbnb displays its stored commission without submitting an override', async () => {
  const save = jest.fn();
  render(<BookingEditFormRHF initialValues={{ ...values, source: 'Airbnb', paymentMethod: 'platform', commissionPercent: 17 }}
    unitOptions={[{ id: 7, label: 'Test unit' }]} onSubmit={save} />);
  const field = screen.getByLabelText('Commission %');
  expect(field).toHaveAttribute('readonly');
  expect(field).toHaveValue('17');
  fireEvent.submit(field.form);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[0][0]).not.toHaveProperty('commissionPercent');
});
