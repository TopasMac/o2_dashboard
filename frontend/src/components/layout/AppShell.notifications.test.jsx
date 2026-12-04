import React from 'react';
import { render, screen } from '@testing-library/react';
import AppShell from './AppShell';

let mockPath = '/dashboard';
jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: mockPath }),
  Link: ({ children, to }) => <a href={to}>{children}</a>,
  NavLink: ({ children, to }) => <a href={to}>{children}</a>,
}), { virtual: true });
jest.mock('../notifications/NotificationBell', () => () => <div data-testid="live-notification-bell" />);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); mockPath = '/dashboard'; });
test.each([
  [['ROLE_ADMIN'], '/dashboard', true],
  [['ROLE_MANAGER'], '/dashboard', false],
  [['ROLE_ADMIN'], '/service-jobs', false],
  [['ROLE_ADMIN', 'ROLE_POWER_AUTOMATE'], '/dashboard', false],
])('live bell is limited to Admin dashboard: %j %s', (roles, path, enabled) => {
  localStorage.setItem('roles', JSON.stringify(roles)); mockPath = path;
  render(<AppShell title="Dashboard" enableNotifications><div>Content</div></AppShell>);
  expect(Boolean(screen.queryByTestId('live-notification-bell'))).toBe(enabled);
});

test('the outer legacy shell does not mount a second live bell', () => {
  localStorage.setItem('roles', JSON.stringify(['ROLE_ADMIN']));
  render(<AppShell title="Dashboard"><AppShell title="Dashboard" enableNotifications>Content</AppShell></AppShell>);
  expect(screen.getAllByTestId('live-notification-bell')).toHaveLength(1);
});
