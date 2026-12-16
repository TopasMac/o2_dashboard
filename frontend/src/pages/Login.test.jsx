import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../api';
import Login from './Login';
import { refreshAfterLogin } from '../utils/appRefresh';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/login', search: '?from=/m/v2/cleanings%3Fday%3D2' }),
}), { virtual: true });
jest.mock('../api', () => ({ post: jest.fn(), get: jest.fn() }));
jest.mock('../utils/appRefresh', () => ({ refreshAfterLogin: jest.fn() }));
beforeEach(() => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  localStorage.clear();
  sessionStorage.clear();
  jest.clearAllMocks();
});

function submit() {
  render(<Login />);
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

afterEach(() => { delete navigator.standalone; });

test.each([true, false])('preserves Cleaner login and destination with refresh=%s', async refresh => {
  api.post.mockResolvedValue({ data: { token: 'synthetic', roles: ['ROLE_EMPLOYEE'] } });
  api.get.mockResolvedValue({ data: { employee: { area: 'Cleaner' } } });
  refreshAfterLogin.mockImplementation(async () => {
    expect(localStorage.getItem('token')).toBe('synthetic');
    return refresh;
  });
  submit();
  await waitFor(() => expect(refreshAfterLogin).toHaveBeenCalledWith('/m/v2/cleanings?day=2'));
  if (refresh) expect(mockNavigate).not.toHaveBeenCalled();
  else expect(mockNavigate).toHaveBeenCalledWith('/m/v2/cleanings?day=2', { replace: true });
});

test('a missing token never initiates a refresh', async () => {
  api.post.mockResolvedValue({ data: {} });
  submit();
  await screen.findByText(/no token/i);
  expect(refreshAfterLogin).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('ordinary desktop sign-in stays on the existing router', async () => {
  delete navigator.standalone;
  api.post.mockResolvedValue({ data: { token: 'synthetic', roles: ['ROLE_ADMIN'] } });
  submit();
  await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
  expect(refreshAfterLogin).not.toHaveBeenCalled();
});
