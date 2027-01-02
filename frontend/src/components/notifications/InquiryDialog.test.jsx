import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import NotificationList from './NotificationList';

jest.mock('../../api', () => ({ get: jest.fn() }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });

const contact = { name: 'John Smith', email: 'john+test@example.com', language: 'en', comments: 'Hello <b>team</b>' };
function show(kind, title, details, inline = true) {
  const item = { id: 91, notification_type: 'website_inquiry', priority: 'high', title, message: contact.name,
    payload: { kind }, received_at: '2027-01-02T15:24:00Z' };
  const controller = { items: [item], total: 1, highCount: 1, busy: [], markRead: jest.fn(), changeArchive: jest.fn() };
  api.get.mockResolvedValue({ data: { ...contact, kind, ...details } });
  render(<ThemeProvider theme={theme}><NotificationList controller={controller} inline={inline} /></ThemeProvider>);
  const row = screen.getByRole('article', { name: title });
  expect(row).toHaveStyle({ height: '72px' });
  expect(within(row).getByText('High')).toBeVisible();
  expect(controller.markRead).not.toHaveBeenCalled();
  fireEvent.click(within(row).getByRole('button', { name: 'View inquiry' }));
  expect(controller.markRead).toHaveBeenCalledWith([91]);
  expect(api.get).toHaveBeenCalledWith('/api/notifications/91/inquiry', expect.anything());
  return controller;
}

test('management inquiry displays language, property, safe contact links and manual archive', async () => {
  const controller = show('proposal', 'Management Inquiry · Tulum', {
    phone: '12025550147', location: 'Tulum', building: 'Casa Palma', bedrooms: '2', status: 'operational',
  });
  const dialog = within(screen.getByRole('dialog', { name: 'Management Inquiry · Tulum' }));
  expect(await dialog.findByText('Casa Palma')).toBeVisible();
  expect(dialog.getByText('Language · English (EN)')).toBeVisible();
  expect(dialog.getByText('Operational')).toBeVisible();
  expect(dialog.getByText('Hello <b>team</b>')).toBeVisible();
  expect(dialog.getByRole('link', { name: 'Email' })).toHaveAttribute('href','mailto:john%2Btest@example.com');
  expect(dialog.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href','https://wa.me/12025550147');
  expect(controller.changeArchive).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Archive' }));
  expect(controller.changeArchive).toHaveBeenCalledWith(91, 'archive');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('copies the displayed international number and handles clipboard errors', async () => {
  const writeText = jest.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce();
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    show('proposal', 'Management Inquiry', { phone: '12025550147' });
    const copy = await screen.findByRole('button', { name: 'Copy phone number' });
    fireEvent.click(copy);
    expect(await screen.findByText(/Could not copy/)).toBeVisible();
    fireEvent.click(copy);
    expect(await screen.findByText('Copied')).toBeVisible();
    expect(writeText).toHaveBeenLastCalledWith('+12025550147');
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete navigator.clipboard;
  }
});

test('broker inquiry shows only submitted broker fields in the bell', async () => {
  const controller = show('broker', 'Broker Inquiry', { language: 'es', agency: 'Riviera Realty',
    location: 'both', interest: 'terms', comments: '' }, false);
  expect(await screen.findByText('Riviera Realty')).toBeVisible();
  expect(screen.getByText('Language · Spanish (ES)')).toBeVisible();
  expect(screen.getByText('Referral terms')).toBeVisible();
  expect(screen.getByText('Both cities')).toBeVisible();
  expect(screen.queryByText('Message')).toBeNull();
  fireEvent.click(screen.getByLabelText('Close inquiry'));
  expect(controller.changeArchive).not.toHaveBeenCalled();
});

test('general inquiry supports retry and omits optional phone and property details', async () => {
  api.get.mockRejectedValueOnce(new Error('offline'));
  show('message', 'General Inquiry', {});
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Hello <b>team</b>')).toBeVisible();
  expect(screen.queryByText('WhatsApp')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Copy phone number' })).toBeNull();
  expect(screen.queryByText('Property')).toBeNull();
  expect(screen.queryByText('Broker details')).toBeNull();
});
