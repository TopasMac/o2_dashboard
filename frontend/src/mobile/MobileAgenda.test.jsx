import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MobileV2Cleanings from './MobileV2Cleanings';
import api from '../api';
jest.mock('../api', () => ({ get: jest.fn(), patch: jest.fn() }));
jest.mock('./calendarModel', () => ({ getTodayYmd: () => '2026-12-04' }));
jest.mock('../components/common/mobile/MobileFormDrawer', () => ({ open, children, title }) => open ? <div>{title}{children}</div> : null);
const access = { isCleaner: true, normCity: 'Tulum', permissions: ['mobile.cleanings.view'] };
const job = { id: 12, unitName: 'Job unit', city: 'Playa del Carmen', categoryName: 'Mantenimiento', description: 'Deliver towels', status: 'pending', access: { accessCode: 'synthetic-code' } };
beforeEach(() => jest.clearAllMocks());
test('shows assigned jobs alongside arrivals with separate totals and shared unit-access panel', async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/api/mobile/service-jobs' ? { jobs: [job] } : [{ unit_id: 1, unit_name: 'Arrival unit', city: 'Tulum', event_check_in: true, check_in: '2026-12-04', guest: 'Synthetic guest' }] }));
  render(<MobileV2Cleanings access={access} />);
  expect(await screen.findByText('Deliver towels')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Mi agenda' })).toBeInTheDocument();
  expect(screen.getByText('Arrival unit')).toBeInTheDocument();
  expect(screen.getByText('0/0')).toBeInTheDocument();
  expect(screen.getByText('0/1')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/api/mobile/service-jobs', { params: { date: '2026-12-04' } });
  expect(api.get).toHaveBeenCalledWith('/api/bookings/check-activity', { params: { start: '2026-12-04', end: '2026-12-04', city: 'Tulum' } });
  fireEvent.click(screen.getByRole('button', { name: /Ver acceso de Job unit/ }));
  expect(await screen.findByText('synthetic-code')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/mobile/service-jobs', { params: { date: '2026-12-05' } }));
});

test('service loading failure leaves cleaning activity usable and offers refresh', async () => {
  api.get.mockImplementation((url) => url === '/api/mobile/service-jobs' ? Promise.reject(new Error('Unavailable')) : Promise.resolve({ data: [{ unit_id: 1, unit_name: 'Arrival unit', event_check_in: true, check_in: '2026-12-04' }] }));
  render(<MobileV2Cleanings access={access} />);
  expect(await screen.findByText(/No pudimos cargar los servicios/)).toBeInTheDocument();
  expect(screen.getByText('Arrival unit')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar agenda' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(4));
});
