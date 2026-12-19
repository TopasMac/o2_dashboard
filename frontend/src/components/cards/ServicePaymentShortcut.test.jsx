import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import api from '../../api';
import DashboardAlertCenterCard from './DashboardAlertCenterCard';
import AlertCenter from './AlertCenter';
import ServicePaymentDialog from '../forms/ServicePaymentDialog';

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
const alert = { id: 'hoa-42', occurrenceKey: 'service-payment:missing:hoa:42:2026-11', type: 'service-payment-overdue', service: 'HOA', unitId: 42, unitName: 'Synthetic Unit', yearMonth: '2026-11', deadline: 8, amount: 100 };

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.clear();
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/dashboard/alerts'
    ? { serviceAlerts: [alert], reservationAlerts: [] } : { states: {} } }));
});

test('pay shortcut locks context, saves by category ID, closes and refreshes alerts', async () => {
  render(<DashboardAlertCenterCard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Register HOA payment for Synthetic Unit' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Register HOA Payment')).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Unit')).toBeDisabled();
  expect(within(dialog).getByLabelText('Category')).toHaveValue('Pago de Servicios');
  expect(within(dialog).getByLabelText('Category')).toBeDisabled();
  expect(within(dialog).getByLabelText('Description')).toHaveValue('HOA');
  expect(within(dialog).getByLabelText('Description')).toBeDisabled();
  expect(within(dialog).getByLabelText(/Date/)).toHaveValue(new Date().toLocaleString('sv-SE', { timeZone: 'America/Cancun' }).slice(0, 10));
  fireEvent.change(within(dialog).getByLabelText(/Date/), { target: { value: '2026-11-08' } });
  fireEvent.change(within(dialog).getByLabelText(/Amount/), { target: { value: '123,45' } });
  fireEvent.change(within(dialog).getByLabelText('Comments'), { target: { value: 'Synthetic payment' } });
  api.post.mockResolvedValue({ data: { id: 999 } });
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/dashboard/alerts'
    ? { serviceAlerts: [], reservationAlerts: [] } : { states: {} } }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.post).toHaveBeenCalledWith('/api/unit_transactions', {
    unit: '/api/units/42', category: '/api/transaction_categories/1', type: 'Gasto', description: 'HOA',
    date: '2026-11-08', amount: '123.45', comments: 'Synthetic payment', costCenter: 'Client',
  });
  expect(await screen.findByRole('button', { name: 'Pagos de Servicios (0)' })).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledTimes(1);
});

test('failed payment stays open and cancel writes nothing', async () => {
  const onClose = jest.fn();
  const onSaved = jest.fn();
  render(<ServicePaymentDialog alert={alert} onClose={onClose} onSaved={onSaved} />);
  api.post.mockRejectedValue(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(onSaved).not.toHaveBeenCalled();
  api.post.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(api.post).not.toHaveBeenCalled();
});

test('attachment retry uses the saved transaction without creating a second payment', async () => {
  const onSaved = jest.fn();
  render(<ServicePaymentDialog dashboard alert={{ ...alert, service: 'Water' }} onClose={jest.fn()} onSaved={onSaved} />);
  expect(screen.getByLabelText('Description')).toHaveValue('Aguakan');
  const file = new File(['synthetic'], 'receipt.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('Attachment'), { target: { files: [file] } });
  api.post.mockResolvedValueOnce({ data: { id: 999 } }).mockRejectedValueOnce(new Error('upload failed'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Payment saved, but the attachment failed');
  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByLabelText(/Amount/)).toBeDisabled();
  api.post.mockResolvedValueOnce({ data: {} });
  const retry = screen.getByRole('button', { name: 'Retry upload' });
  expect(retry.closest('form')).toBeNull();
  expect(retry.form).toBe(screen.getByRole('form'));
  fireEvent.click(retry);
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(api.post.mock.calls.filter(([url]) => url === '/api/unit_transactions')).toHaveLength(1);
  const [url, body] = api.post.mock.calls[2];
  expect(url).toBe('/api/documents');
  expect(body.get('file').name).toBe(file.name);
  expect(body.get('file').size).toBe(file.size);
  expect(body.get('targetId')).toBe('999');
  expect(body.get('categoryId')).toBe('1');
  expect(body.get('description')).toBe('Aguakan');
});

test.each(['', '0', '-10', 'invalid', '0.004', '1e3'])('invalid amount %s cannot create a payment', async (amount) => {
  render(<ServicePaymentDialog alert={alert} onClose={jest.fn()} onSaved={jest.fn()} />);
  fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: amount } });
  fireEvent.submit(screen.getByRole('form', { name: 'Register service payment' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('amount greater than zero');
  expect(api.post).not.toHaveBeenCalled();
});

test('My Day defaults to Overdue and keeps payment actions available when switching filters', async () => {
  api.get.mockImplementation(async url => ({ data: url === '/api/dashboard/alerts'
    ? { serviceAlerts: [alert,
      { ...alert, id: 'next', occurrenceKey: 'test-next', type: 'service-payment-due-soon', yearMonth: '2099-11' },
      { ...alert, id: 'mismatch', occurrenceKey: 'test-mismatch', type: 'service-payment-mismatch', unitName: 'Mismatch Unit' }] }
    : { states: {} } }));
  render(<DashboardAlertCenterCard homepage myDay />);
  const overdue = await screen.findByRole('button', { name: 'Overdue (1)' });
  const upcoming = screen.getByRole('button', { name: 'Today & Upcoming (1)' });
  expect(overdue).toHaveAttribute('aria-pressed', 'true');
  expect(upcoming).toHaveAttribute('aria-pressed', 'false');
  expect(upcoming.closest('h2')).toHaveTextContent('Payments (2)');
  expect(screen.getByText('HOA · Synthetic Unit')).toBeVisible();
  fireEvent.click(upcoming);
  expect(screen.queryByText(/Mismatch Unit/)).toBeNull();
  expect(upcoming).toHaveAttribute('aria-pressed', 'true');
  expect(overdue).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText('HOA · Synthetic Unit')).toBeVisible();
  fireEvent.click(overdue);
  expect(overdue).toHaveAttribute('aria-pressed', 'true');
  expect(api.get.mock.calls.filter(([url]) => url === '/api/dashboard/alerts')).toHaveLength(1);
  fireEvent.click(screen.getAllByRole('button', { name: 'Register HOA payment for Synthetic Unit' })[0]);
  expect(screen.getByRole('dialog')).toBeVisible();
});

test('My Day defaults to Today & Upcoming without overdue payments and respects manual selection', async () => {
  api.get.mockImplementation(async url => ({ data: url === '/api/dashboard/alerts'
    ? { serviceAlerts: [{ ...alert, type: 'service-payment-mismatch' }] }
    : { states: {} } }));
  render(<DashboardAlertCenterCard homepage myDay />);
  const upcoming = await screen.findByRole('button', { name: 'Today & Upcoming (0)' });
  expect(upcoming).toHaveAttribute('aria-pressed', 'true');
  expect(upcoming.closest('h2')).toHaveTextContent('Payments (0)');
  expect(await screen.findByText('No upcoming payments.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Overdue (0)' }));
  expect(screen.getByText('No overdue payments.')).toBeVisible();
});

test('the My Day header opens conflicts and review reminders without refetching payments', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  try {
    const { unmount } = render(<DashboardAlertCenterCard homepage myDay showAirbnbReviews alertHost={host} />);
    expect(screen.queryByText('Other alerts')).toBeNull();
    fireEvent.click(await within(host).findByRole('button', { name: /^Reviews/ }));
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Reviews/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(await within(host).findByRole('button', { name: /^Conflicts/ }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Alerts' }));
    expect(dialog.getByRole('button', { name: /^Conflicts/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(dialog.getByRole('button', { name: /^Reviews/ }));
    expect(dialog.getByRole('button', { name: /^Reviews/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(api.get.mock.calls.filter(([url]) => url === '/api/dashboard/alerts')).toHaveLength(1);
    unmount();
  } finally { host.remove(); }
});

test('only inline dashboard payments use the compact task date', () => {
  const alerts = [{ ...alert, yearMonth: '2020-11' }];
  const { rerender } = render(<AlertCenter alerts={alerts} homepagePayments inlineList />);
  const date = screen.getByText('8 nov');
  expect(date).toHaveClass('day-due-date');
  expect(date).toHaveAttribute('data-overdue', 'true');
  rerender(<AlertCenter alerts={alerts} />);
  expect(screen.getByText('8 nov')).not.toHaveClass('day-due-date');
});
