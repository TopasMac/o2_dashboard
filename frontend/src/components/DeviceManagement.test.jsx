import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DeviceManagement from './DeviceManagement';
import api from '../api';

jest.mock('../api', () => ({ get: jest.fn(), delete: jest.fn() }));

test('lists sessions and revokes only the confirmed device', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  api.get.mockResolvedValue({ data: [
    { id: 'phone', email: 'cleaner@example.invalid', device: 'iPhone', kind: 'app', last_active: 100 },
  ] });
  api.delete.mockResolvedValue({});
  render(<DeviceManagement />);
  fireEvent.click(screen.getByText('User Management'));
  expect(await screen.findByText('cleaner@example.invalid')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Sign out'));
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Sign out'));
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/admin/devices/phone'));
  expect(await screen.findByText('No persistent sessions.')).toBeInTheDocument();
  confirm.mockRestore();
});
