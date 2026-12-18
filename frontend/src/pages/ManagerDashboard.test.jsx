import React from 'react';
import { render, screen } from '@testing-library/react';
import api from '../api';
import ManagerDashboard from './ManagerDashboard';

jest.mock('../api', () => ({ get: jest.fn() }));
jest.mock('../components/layout/PageScaffold', () => ({ children }) => <main>{children}</main>);
jest.mock('../components/cards/DashboardAlertCenterCard', () => () => <div>Alerts</div>);
jest.mock('../components/cards/ActivityCard', () => () => <div>Activity</div>);
jest.mock('../components/cards/AirbnbReviewsCard', () => () => <div>Reviews</div>);

test('manager dashboard keeps its operational cards without loading employee tasks', () => {
  render(<ManagerDashboard />);
  for (const label of ['Alerts', 'Activity', 'Reviews']) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  expect(api.get.mock.calls.some(([url]) => url.startsWith('/api/employee-tasks'))).toBe(false);
});
