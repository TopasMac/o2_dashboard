import React from 'react';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import NotificationList from './NotificationList';
import api from '../../api';

const items = [1, 2, 3].map((id) => ({
  id, title: `Notification ${id}`, received_at: '2026-12-05T10:00:00Z',
  read_at: id === 3 ? '2026-12-05T11:00:00Z' : null,
}));

test('High keeps read rows and advances with arrows', () => {
  const markRead = jest.fn();
  const entries = items.map(item => ({ ...item, priority: item.id === 3 ? 'normal' : 'high' }));
  const controller = { items: entries, total: 3, busy: [], markRead, highCount: 2 };
  const card = (data) => <ThemeProvider theme={theme}><NotificationList controller={data} inline highOnly /></ThemeProvider>;
  const { rerender } = render(card(controller));
  expect(markRead).not.toHaveBeenCalled();
  expect(screen.queryByRole('article', { name: 'Notification 3' })).not.toBeInTheDocument();
  const first = screen.getByRole('article', { name: 'Notification 1' });
  fireEvent.click(first);
  expect(markRead).toHaveBeenLastCalledWith([1]);
  rerender(card({ ...controller, items: [{ ...entries[0], read_at: '2026-12-05T11:00:00Z' }, ...entries.slice(1)] }));
  expect(within(first).queryByLabelText('Unread')).not.toBeInTheDocument();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(markRead).toHaveBeenLastCalledWith([2]);
  expect(screen.getByRole('article', { name: 'Notification 2' })).toHaveFocus();
  expect(first).toBeInTheDocument();
});

test.each([[true, false], [false, true], [true, true]])(
  'change request renders only the applicable sections (dates=%s, guests=%s)',
  (dates, guests) => {
    const url = 'https://www.airbnb.com/reservation/alteration/990000000000000001';
    const item = {
      ...items[0], title: 'Reservation change requested', priority: 'high',
      notification_type: 'reservation_change_requested', action_url: url, action_label: 'Review request',
      payload: {
        unit_name: 'Synthetic Unit', guest_name: 'Synthetic Guest',
        has_date_change: dates, original_dates: dates ? '01 Dec 2026 - 08 Dec 2026' : null, requested_dates: dates ? '1 Dec 2026 - 11 Dec 2026' : null,
        has_guest_change: guests, original_guests: guests ? '2 adults' : null, requested_guests: guests ? '3 adults' : null,
      },
    };
    const changeArchive = jest.fn();
    render(<ThemeProvider theme={theme}><NotificationList inline controller={{
      items: [item], total: 1, busy: [], markRead: jest.fn(), changeArchive,
    }} /></ThemeProvider>);
    expect(Boolean(screen.queryByText('Dates: 01 Dec - 08 Dec → 1 Dec - 11 Dec'))).toBe(dates);
    expect(Boolean(screen.queryByText('Guests: 2 adults → 3 adults'))).toBe(guests);
    expect(screen.getByText('High')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Review' });
    expect(link).toHaveAttribute('href', url);
    expect(link).toHaveAttribute('target', '_blank');
    fireEvent.click(link);
    expect(changeArchive).not.toHaveBeenCalled();
  }
);

test('Stripe payment row uses the payment icon and groups View with Archive', () => {
  const item = { ...items[0], notification_type: 'payment_received', title: 'Payment received · MXN 2,800.00',
    payload: { product_name: 'Shuttle Steven', product_description: '2 Airport - Playa Shuttle Services',
      formatted_amount: 'MXN 2,800.00', currency: 'mxn' },
    action_label: 'View payment in Stripe', action_url: 'https://dashboard.stripe.com/test/payments/pi_example' };
  const card = () => <ThemeProvider theme={theme}><NotificationList inline controller={{ items: [item], total: 1, busy: [] }} /></ThemeProvider>;
  const { rerender } = render(card());
  const article = screen.getByRole('article', { name: 'Stripe payment · Shuttle Steven' });
  expect(article).toHaveStyle({ height: '72px' });
  const row = within(article);
  expect(row.getByText(item.payload.product_description)).toBeInTheDocument();
  expect(row.getByText('Net: pending').parentElement).toHaveTextContent('Paid: $2,800.00 · Net: pending');
  item.payload = { ...item.payload, formatted_net: 'MXN 2,650.00', net_currency: 'mxn' };
  rerender(card());
  const net = row.getByText('Net: $2,650.00');
  expect(net).toHaveStyle({ color: theme.hausin.colors.primaryTeal });
  expect(net.parentElement).toHaveTextContent('Paid: $2,800.00 · Net: $2,650.00');
  expect(row.getByTestId('notification-icon-payment_received')).toBeInTheDocument();
  const link = row.getByRole('link', { name: 'View' });
  expect(link).toHaveAttribute('href', item.action_url);
  expect(link.parentElement).toHaveStyle({ gridColumn: '2', gridRow: '2', alignSelf: 'end' });
  expect(link.parentElement).toContainElement(row.getByRole('button', { name: 'Archive notification 1' }));
});

test.each([true, false])('front desk booking copies only the Spanish message (inline=%s)', async inline => {
  const item = { ...items[0], title: 'New Booking', priority: 'high', notification_type: 'front_desk_booking',
    payload: { unit_name: 'IT_001', guest_name: 'Synthetic Middle Guest', guests: 3, check_in: '2027-11-22', check_out: '2027-12-02' } };
  const controller = { items: [item], total: 1, busy: [], markRead: jest.fn(), changeArchive: jest.fn() };
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<ThemeProvider theme={theme}><NotificationList controller={controller} inline={inline} active={false} /></ThemeProvider>);
    expect(screen.getByTestId('notification-icon-front_desk_booking')).toBeInTheDocument();
    expect(screen.getByText('New Booking · IT_001')).toBeVisible();
    expect(screen.getByText('Synthetic Guest').parentElement).toHaveTextContent('Synthetic Guest · 3 pax');
    expect(screen.getByText('22 Nov – 2 Dec')).toHaveStyle({ lineHeight: '16px' });
    expect(screen.getByRole('button', { name: 'Copy' }).parentElement).toHaveStyle({ gridColumn: '2', gridRow: '2', alignSelf: 'start' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await screen.findByText('Copied');
    expect(writeText).toHaveBeenCalledWith('📋 NUEVA RESERVA\n\n🚪 Unidad: IT_001\n👤 Huésped: Synthetic Middle Guest (3 pax)\n🔑 Check-in: 22/11\n👋 Check-out: 02/12\n\n¡Gracias!');
    expect(controller.changeArchive).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete navigator.clipboard;
  }
});

test.each([true, false])('gas receipt has separate safe actions (inline=%s)', inline => {
  const base = 'https://www.cancungas.com/gas_ferozo/';
  const item = { ...items[0], source: 'cancun_gas', notification_type: 'gas_receipt',
    title: 'Sunrise · Cancun Gas', priority: 'high', message: 'Contract 10000000001',
    action_label: 'View receipt', action_url: base + 'recibo_buscar_vista_impresion.php?id=123456',
    payload: { payment_url: 'http://www.cancungas.com/gas_ferozo/zona_clientes/welcome_correo.php?id_recibo=123456' } };
  const list = data => <ThemeProvider theme={theme}><NotificationList inline={inline}
    controller={{ items: [data], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>;
  const { rerender } = render(list(item));
  expect(screen.queryByText(item.message)).not.toBeInTheDocument();
  expect(screen.getByText('High')).toBeVisible();
  expect(screen.getByRole('article', { name: item.title })).toHaveStyle({ height: '72px' });
  expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', item.action_url);
  const pay = screen.getByRole('link', { name: 'Pay receipt' });
  expect(pay).toHaveAttribute('href', item.payload.payment_url);
  expect(pay).toHaveAttribute('rel', 'noopener noreferrer');
  rerender(list({ ...item, payload: { payment_url: item.payload.payment_url.replace('123456', '654321') } }));
  expect(screen.queryByRole('link', { name: 'Pay receipt' })).toBeNull();
  rerender(list({ ...item, payload: { payment_url: 'https://untrusted.example/pay' } }));
  expect(screen.queryByRole('link', { name: 'Pay receipt' })).toBeNull();
});

test.each([true, false])('Totalplay shows the early price and discount deadline in the compact row (inline=%s)', inline => {
  const item = { ...items[0], source: 'totalplay', notification_type: 'totalplay_statement',
    title: 'Test unit · Totalplay', priority: 'high', message: 'Corte 10 dic 2026 · $669 MXN',
    action_label: 'Ver estado de cuenta', action_url: 'https://click.campaign.totalplay.com.mx/?qs=test',
    payload: { due_date: '2027-01-05', cutoff: '2026-12-10', amount_cents: 66900, amount_label: '$669', cutoff_label: 'Corte 10 dic 2026' } };
  render(<ThemeProvider theme={theme}><NotificationList inline={inline}
    controller={{ items: [item], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>);
  const row = screen.getByRole('article', { name: 'Totalplay · Test unit' });
  expect(row).toHaveStyle({ height: '72px' });
  expect(within(row).getByText('High')).toBeVisible();
  expect(row).toHaveTextContent('$669 · Due: 05/01');
  expect(row).not.toHaveTextContent('Corte');
  expect(within(row).getByRole('link', { name: item.action_label })).toHaveAttribute('href', item.action_url);
});

test.each(['gas_receipt', 'totalplay_statement'])('unmapped %s shows its identifier until resolved', type => {
  const item = { ...items[0], notification_type: type, priority: 'high', title: '(Unknown) · Supplier',
    payload: { unit_id: null, contract: '0000000001', amount_label: '$669', cutoff_label: 'Corte 10 dic 2026' } };
  const view = data => <ThemeProvider theme={theme}><NotificationList inline
    controller={{ items: [data], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>;
  const { rerender } = render(view(item));
  expect(screen.getByText(/0000000001/)).toBeVisible();
  rerender(view({ ...item, payload: { ...item.payload, unit_id: 1 } }));
  expect(screen.queryByText(/0000000001/)).toBeNull();
});

test('CFE offers a single PDF action and rejects XML', () => {
  const item = { ...items[0], source: 'cfe', notification_type: 'cfe_invoice', priority: 'high',
    title: '(Unknown) · CFE', payload: { unit_id: null, contract: '000000000001' },
    action_label: 'View PDF', action_url: 'https://app.cfe.mx/Aplicaciones/OTROS/ConfirmacionAccesoServicios/DescargaFacturas.aspx?rpu=000000000001&ta=1' };
  const view = data => <ThemeProvider theme={theme}><NotificationList inline
    controller={{ items: [data], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>;
  const { rerender } = render(view(item));
  expect(screen.getByText('Service 000000000001')).toBeVisible();
  expect(screen.getByRole('link', { name: 'View PDF' })).toHaveAttribute('href', item.action_url);
  rerender(view({ ...item, action_url: item.action_url.replace('ta=1', 'ta=2') }));
  expect(screen.queryByRole('link')).toBeNull();
});

test('GigNet shows only the payment link and amount in a compact row', () => {
  const item = { ...items[0], source: 'gignet', notification_type: 'gignet_invoice',
    title: 'GigNet · Test', priority: 'high', payload: { amount_label: '$599.00', unit_id: 1, due_date: '2026-12-11', due_label: 'Vence 11 dic 2026' },
    action_label: 'Link de pago', action_url: 'https://u111759153.ct.sendgrid.net/ls/click?upn=test.abc' };
  const view = data => <ThemeProvider theme={theme}><NotificationList inline
    controller={{ items: [data], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>;
  const { rerender } = render(view(item));
  const row = screen.getByRole('article', { name: item.title });
  expect(row).toHaveStyle({ height: '72px' });
  expect(row).toHaveTextContent('$599.00 · Due: 11/12');
  expect(screen.getByRole('link', { name: 'Link de pago' })).toHaveAttribute('href', item.action_url);
  rerender(view({ ...item, action_url: item.action_url.replace('sendgrid.net', 'example.org') }));
  expect(screen.queryByRole('link')).toBeNull();
});

test.each([true, false])('Xifra shows Mailpit confirmation instead of Copy (inline=%s)', inline => {
  const item = { ...items[0], title: 'Xifra · Sent to Mailpit', priority: 'normal', notification_type: 'front_desk_booking',
    payload: { unit_name: 'Xifra_5C', guest_name: 'John Paul Cottrell', guests: 2, check_in: '2027-11-19',
      check_out: '2027-12-17', xifra_mailpit: true, deliveries: [{ sent_at: '2026-12-28T00:00:00Z' }] } };
  render(<ThemeProvider theme={theme}><NotificationList inline={inline}
    controller={{ items: [item], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>);
  expect(screen.getByText('New Booking · Xifra_5C')).toBeVisible();
  expect(screen.getByRole('article')).toHaveTextContent('John Cottrell · 2 pax · 19 Nov – 17 Dec');
  expect(screen.getByText('Email sent to Mailpit')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
});

test.each([
  ['Xifra · Accepted', 'Email accepted by Microsoft'],
  ['Xifra · Check delivery', 'Check email delivery'],
])('Graph status for %s', (title, label) => {
  const item = { ...items[0], title, notification_type: 'front_desk_booking',
    payload: { unit_name: 'Xifra_5C', guest_name: 'Synthetic Guest', guests: 2, check_in: '2027-11-19',
      check_out: '2027-12-17', xifra_graph: true, deliveries: title.endsWith('Accepted') ? [{}] : [] } };
  render(<ThemeProvider theme={theme}><NotificationList inline
    controller={{ items: [item], busy: [], total: 1, markRead: jest.fn() }} /></ThemeProvider>);
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
});

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('../../api', () => ({ post: jest.fn(), get: async () => ({ data: [{ id: 20, name: 'Software', type: 'Gasto', allowO2: true }] }) }));

test('AWS opens a prefilled expense and links separately to its billing month', async () => {
  const item = { ...items[0], title: 'AWS · December 2026', notification_type: 'software_expense', payload: { provider: 'AWS', billing_period: 'December 2026', summary: '$1,868.79 MXN · Automatic payment' },
    message: '$1,868.79 MXN · Automatic payment', action_label: 'View billing statement',
    action_url: 'https://console.aws.amazon.com/billing/home', priority: 'normal' };
  const changeArchive = jest.fn();
  render(<ThemeProvider theme={theme}><NotificationList inline controller={{ changeArchive, items: [item], total: 1, busy: [] }} /></ThemeProvider>);
  const row = screen.getByRole('article', { name: item.title });
  expect(row).toHaveStyle({ height: '72px' });
  const details = within(row).getByText('$1,868.79 MXN · Autopay').parentElement;
  expect(details).toHaveStyle({ display: 'flex', flexWrap: 'nowrap' });
  const link = within(details).getByRole('link', { name: 'Open AWS bill for December 2026' });
  expect(link).toHaveAttribute('href', 'https://console.aws.amazon.com/billing/home#/bills?year=2026&month=12');
  expect(link).toHaveAttribute('target', '_blank');
  fireEvent.click(within(details).getByRole('button', { name: 'New HausIn Transaction' }));
  const dialog = await screen.findByRole('dialog', { name: 'New HausIn Transaction' });
  await within(dialog).findByRole('option', { name: 'AWS' });
  expect(within(dialog).getByLabelText('Date')).toHaveValue('2026-12-31');
  expect(within(dialog).getByLabelText('Category')).toHaveValue('20');
  expect(within(dialog).getByLabelText('Description')).toHaveValue('AWS');
  expect(within(dialog).getByLabelText('Type')).toHaveValue('Gasto');
  expect(within(dialog).getByLabelText('Amount')).toHaveValue(1868.79);
  expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveAttribute('form', 'software-transaction-form');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(changeArchive).not.toHaveBeenCalled();
  expect(within(details).getByLabelText('Archive notification 1')).toBeInTheDocument();
});

test('only the originating expense is archived after a successful save', async () => {
  const changeArchive = jest.fn();
  const item = { ...items[1], notification_type: 'software_expense', message: 'AWS',
    payload: { provider: 'AWS', billing_period: 'December 2026', summary: '$42.00 MXN' } };
  render(<ThemeProvider theme={theme}><NotificationList inline controller={{
    items: [items[0], item], total: 2, busy: [], changeArchive,
  }} /></ThemeProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'New HausIn Transaction' }));
  await screen.findByRole('option', { name: 'AWS' });
  await waitFor(() => expect(screen.getByLabelText("Type")).toHaveValue("Gasto"));
  const save = screen.getByRole('button', { name: 'Save' });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    api.post.mockRejectedValueOnce(new Error('Save failed'));
    fireEvent.click(save);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(save).toBeEnabled());
    expect(changeArchive).not.toHaveBeenCalled();
    let complete;
    api.post.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    fireEvent.click(save);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(changeArchive).not.toHaveBeenCalled();
    expect(api.post.mock.calls[1][1].awsBillingMonth).toBe('2026-12');
    complete({ data: { row: { id: 99 } } });
    await waitFor(() => expect(changeArchive).toHaveBeenCalledTimes(1));
    expect(changeArchive.mock.calls[0].slice(0, 2)).toEqual([item.id, 'archive']);
    expect(screen.queryByRole('dialog')).toBeNull();
  } finally {
    log.mockRestore();
  }
});
