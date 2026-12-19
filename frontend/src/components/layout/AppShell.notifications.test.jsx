import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import theme from '../../theme';
import api from '../../api';
import NotificationHost from '../notifications/NotificationHost';
import AppShell from './AppShell';
import DashboardNotificationsCard from '../cards/DashboardNotificationsCard';

jest.mock('react-router-dom', () => {
  const { TextEncoder, TextDecoder } = require('util');
  Object.assign(globalThis, { TextEncoder, TextDecoder });
  return jest.requireActual('../../../node_modules/react-router');
}, { virtual: true });
jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));

function show(roles = ['ROLE_ADMIN'], inline = false) {
  localStorage.setItem('token', `test.${btoa(JSON.stringify({ roles }))}.test`);
  localStorage.setItem('roles', JSON.stringify(roles));
  return render(<ThemeProvider theme={theme}><MemoryRouter initialEntries={['/dashboard']}>
    <NotificationHost><Link to="/service-jobs">Go jobs</Link><Link to="/plain">Go plain</Link><Link to="/dashboard">Go dashboard</Link>
      <Routes>
        <Route path="/dashboard" element={<AppShell title="Dashboard"><AppShell title="Inner">Dashboard{inline && <DashboardNotificationsCard />}</AppShell></AppShell>} />
        <Route path="/service-jobs" element={<AppShell title="Jobs">Jobs</AppShell>} />
        <Route path="/plain" element={<div>No header page</div>} />
      </Routes>
    </NotificationHost>
  </MemoryRouter></ThemeProvider>);
}
let latest;
beforeEach(() => {
  jest.useFakeTimers(); latest = 1;
  api.get.mockReset(); api.post.mockReset();
  api.get.mockImplementation(async () => ({ data: { latest_id: latest, unread_count: latest, total: 1,
    items: [{ id: latest, notification_type: 'review_received', payload: { guest_name: `Guest ${latest}`, unit_name: 'Synthetic' }, read_at: null }] } }));
});
afterEach(() => { localStorage.clear(); jest.clearAllTimers(); jest.useRealTimers(); });

test.each([['ROLE_MANAGER'], ['ROLE_CLEANER'], ['ROLE_POWER_AUTOMATE'], ['ROLE_ADMIN', 'ROLE_POWER_AUTOMATE']])('no notification polling for %j', async (...roles) => {
  show(roles); await act(async () => {});
  expect(api.get).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /Notifications,/ })).not.toBeInTheDocument();
});

test('one persistent poller and banner survive header/page changes without replay', async () => {
  show();
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
  expect(screen.getAllByRole('button', { name: /Notifications/ })).toHaveLength(1);
  await act(async () => { jest.advanceTimersByTime(6000); });
  fireEvent.click(screen.getByText('Go jobs'));
  await act(async () => {});
  expect(api.get).toHaveBeenCalledTimes(1);
  latest = 2;
  await act(async () => { jest.advanceTimersByTime(4000); });
  expect(api.get).toHaveBeenCalledTimes(2);
  const banner = screen.getByRole('status', { name: 'New notification' });
  fireEvent.mouseEnter(banner);
  fireEvent.click(screen.getByText('Go plain'));
  expect(screen.getByRole('status', { name: 'New notification' })).toBe(banner);
  expect(screen.getAllByRole('button', { name: /Notifications/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification banner' }));
  fireEvent.click(screen.getByText('Go dashboard'));
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(api.get).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole('status', { name: 'New notification' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /Notifications/ })).toHaveLength(1);
  expect(api.post).not.toHaveBeenCalled();
});

test('leaving the desktop host cleans up polling and banners', async () => {
  const { unmount } = show();
  await act(async () => {});
  expect(api.get).toHaveBeenCalledTimes(1);
  unmount();
  await act(async () => { jest.advanceTimersByTime(30000); });
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: /Notifications/ })).not.toBeInTheDocument();
});

test('JWT claims control notification eligibility despite stale stored Admin roles', async () => {
  show(['ROLE_MANAGER']);
  localStorage.setItem('roles', JSON.stringify(['ROLE_ADMIN']));
  fireEvent.click(screen.getByText('Go jobs'));
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(api.get).not.toHaveBeenCalled();
});


test('homepage card shares the persistent poller and unmounts cleanly on navigation', async () => {
  show(['ROLE_ADMIN'], true);
  await screen.findByRole('article', { name: 'Guest 1 wrote a review' });
  const card = screen.getByRole('region', { name: 'Notifications' });
  expect(card.querySelector('h2 > svg')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Refresh notifications' })).toBeNull();
  expect(screen.getAllByRole('button', { name: /^Notifications/ })).toHaveLength(1);
  const initialRequests = api.get.mock.calls.length;
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(api.get).toHaveBeenCalledTimes(initialRequests + 1);
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Go jobs'));
  expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument();
  const afterNavigation = api.get.mock.calls.length;
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(api.get).toHaveBeenCalledTimes(afterNavigation + 1);
});

test('homepage notification card is unavailable for Managers', async () => {
  show(['ROLE_MANAGER'], true);
  await act(async () => {});
  expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument();
  expect(api.get).not.toHaveBeenCalled();
});
