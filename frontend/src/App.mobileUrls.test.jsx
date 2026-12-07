import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from './theme';
import App from './App';
import api from './api';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../node_modules/react-router');
}, { virtual: true });
jest.mock('./api', () => ({ get: jest.fn(), post: jest.fn() }));

// Give this BrowserRouter test the mobile hostname while keeping jsdom's
// location and history connected. The production host/path rules run as usual.
jest.mock('./mobile/mobileRoutes', () => {
  const routes = jest.requireActual('./mobile/mobileRoutes');
  const hostname = 'app.myhausin.com';
  return {
    ...routes,
    isMobileHost: () => routes.isMobileHost(hostname),
    mobilePath: page => routes.mobilePath(page, hostname),
  };
});

test('an old Units bookmark returns a signed-out Cleaner to Mi agenda after login', async () => {
  const roles = ['ROLE_EMPLOYEE'];
  const profile = { roles, employee: { area: 'Cleaner' }, permissions: ['mobile.units.view', 'mobile.cleanings.view'] };
  api.post.mockResolvedValue({ data: { token: 'local-test-session', roles } });
  api.get.mockImplementation(async url => ({ data: url === '/api/session/me' ? profile : [] }));
  window.history.replaceState(null, '', '/m/v2/units?q=A%26B#access');
  const initialHistoryLength = window.history.length;
  jest.spyOn(window, 'scrollTo').mockImplementation(() => {});

  try {
    render(<ThemeProvider theme={theme}><App /></ThemeProvider>);
    fireEvent.change(await screen.findByLabelText(/email/i), { target: { value: 'cleaner@example.test' } });
    expect(window.location.pathname).toBe('/login');
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'fixture' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('heading', { name: 'Mi agenda' })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/cleanings');
    expect(window.history.length).toBe(initialHistoryLength);
    expect(screen.queryByRole('link', { name: 'Calendario' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Unidades' })).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(await screen.findByRole('heading', { name: 'Mi agenda' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/cleanings');
  } finally {
    window.scrollTo.mockRestore();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  }
});
