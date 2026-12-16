import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import NotificationList from './NotificationList';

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
    expect(screen.getByText('Synthetic Guest')).toHaveAttribute('title', 'Synthetic Middle Guest');
    expect(screen.getByText('IT_001').parentElement).toHaveTextContent('IT_001 · Synthetic Guest · 3 pax');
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
