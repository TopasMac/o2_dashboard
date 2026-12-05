import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import Dashboard from './Dashboard';
jest.mock('../components/cards/DashboardNotificationsCard', () => () => <div>Notificaciones</div>);
jest.mock('../components/layout/AppShell', () => ({ children }) => <main>{children}</main>);
jest.mock('../components/cards/DashboardQuickActions', () => ({ onSaved }) => <button onClick={onSaved}>Synthetic save</button>);
jest.mock('../components/cards/MonthSummaryCard', () => ({ refreshKey }) => <div>Summary refresh {refreshKey}</div>);
jest.mock('../components/cards/DashboardAlertCenterCard', () => ({ refreshKey }) => <div>Alerts refresh {refreshKey}</div>);
jest.mock('../components/cards/ActivityCard', () => ({ refreshKey }) => {
  const [date, setDate] = require('react').useState('selected day');
  return <button onClick={() => setDate('different day')}>Activity refresh {refreshKey} {date}</button>;
});
test('starts with quick actions and refreshes cards without remounting activity', () => {
  render(<ThemeProvider theme={theme}><Dashboard /></ThemeProvider>);
  expect(screen.queryByText(/Resumen operativo/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Activity refresh 0 selected day'));
  fireEvent.click(screen.getByText('Synthetic save'));
  expect(screen.getByText('Summary refresh 1')).toBeInTheDocument();
  expect(screen.getByText('Alerts refresh 1')).toBeInTheDocument();
  expect(screen.getByText('Activity refresh 1 different day')).toBeInTheDocument();
  localStorage.clear();
});
