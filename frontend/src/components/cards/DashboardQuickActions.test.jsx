import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import DashboardQuickActions from './DashboardQuickActions';
import { MemoryRouter } from 'react-router-dom';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../../node_modules/react-router');
}, { virtual: true });
jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('../../pages/ServiceJobs', () => ({ createOnly, onSaved, onClose }) => <div role="dialog" aria-label="Service Job"><p>{String(createOnly)}</p><button onClick={onSaved}>Save service</button><button onClick={onClose}>Cancel service</button></div>);
jest.mock('../forms/NewO2TransactionForm', () => ({ onSaved }) => <button onClick={onSaved}>Save O2 form</button>);
jest.mock('../forms/UnitTransactionNewFormRHF', () => ({ onSave }) => <button onClick={onSave}>Save Unit form</button>);
jest.mock('../forms/HKTransactionNewFormRHF', () => ({ onSubmit, onSubmitComplete, onSubmitError, unitOptions }) => <button onClick={async () => { try { await onSubmit({ unitId: unitOptions[0].id }); onSubmitComplete(); } catch (error) { onSubmitError(error); } }}>Save HK form</button>);
jest.mock('../forms/BookingNewFormRHF', () => ({ onSaved }) => <button onClick={onSaved}>Save Reservation form</button>);
jest.mock('../forms/BlockCalFormRHF', () => ({ onSuccess }) => <button onClick={onSuccess}>Save Block form</button>);
const mount = (props = {}) => render(<ThemeProvider theme={theme}><MemoryRouter><DashboardQuickActions isAdmin {...props} /></MemoryRouter></ThemeProvider>);
beforeEach(() => { jest.clearAllMocks(); api.get.mockResolvedValue({ data: { units: [{ id: 1 }], categories: [] } }); api.post.mockResolvedValue({ data: { id: 5 } }); });
test.each([['HausIn Transaction', 'Save O2 form'], ['Unit Transaction', 'Save Unit form'], ['Housekeepers Transaction', 'Save HK form']])('opens and completes %s using the existing form callback', async (option, save) => {
  const onSaved = jest.fn(); mount({ onSaved });
  fireEvent.click(screen.getByText('New Transaction'));
  fireEvent.click(screen.getByRole('menuitem', { name: option }));
  fireEvent.click(await screen.findByRole('button', { name: save }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
});
test.each([['New Reservation', 'Save Reservation form'], ['New Block / Hold', 'Save Block form']])('opens and completes %s', async (option, save) => {
  const onSaved = jest.fn(); mount({ onSaved });
  fireEvent.click(screen.getByText('New Reservation'));
  fireEvent.click(within(screen.getByRole('menu', { name: 'New reservation' })).getByRole('menuitem', { name: option }));
  const formButton = await screen.findByRole('button', { name: save });
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass('MuiButton-outlined');
  expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('form',
    option === 'New Reservation' ? 'homepage-booking-form' : 'homepage-block-form');
  fireEvent.click(formButton);
  expect(onSaved).toHaveBeenCalledTimes(1);
});
test('opens service creation directly and restricts it to Admins', async () => {
  const onSaved = jest.fn(); const view = mount({ onSaved });
  fireEvent.click(screen.getByText('New Service Job'));
  expect(screen.getByRole('dialog', { name: 'Service Job' })).toHaveTextContent('true');
  fireEvent.click(screen.getByText('Save service'));
  expect(onSaved).toHaveBeenCalledTimes(1);
  view.rerender(<ThemeProvider theme={theme}><MemoryRouter><DashboardQuickActions isAdmin={false} /></MemoryRouter></ThemeProvider>);
  expect(screen.getByRole('button', { name: /New Service Job/ })).toBeDisabled();
});
test('HK save failure leaves the dialog open and does not refresh', async () => {
  api.post.mockRejectedValue(new Error('offline'));
  const onSaved = jest.fn(); mount({ onSaved });
  fireEvent.click(screen.getByText('New Transaction'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Housekeepers Transaction' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save HK form' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Transaction creation failed');
  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

test('desktop icons link to their pages and the task label opens the form', () => {
  const onNewTask = jest.fn();
  mount({ compact: true, onNewTask });
  expect(screen.getAllByRole('button', { name: /^New / }).map(button => button.textContent)).toEqual([
    'New Reservation', 'New Transaction', 'New Task', 'New Service Job',
  ]);
  expect(screen.queryByText('Maintenance & services')).toBeNull();
  expect(screen.queryByText('O2 · Unit · Housekeepers')).toBeNull();
  expect(screen.queryByText('Reservation · Block / Hold')).toBeNull();
  expect(screen.queryByText('Personal tasks & reminders')).toBeNull();
  for (const [name, path] of [['Open Service Jobs', '/service-jobs'], ['Open Calendar', '/bookings-timeline'], ['Open My Tasks', '/my-tasks']]) {
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', path);
  }
  fireEvent.click(screen.getByRole('button', { name: 'New Task' }));
  expect(onNewTask).toHaveBeenCalledTimes(1);
});

test('wallet menu navigates without opening a transaction form', () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Open transactions' }));
  const menu = within(screen.getByRole('menu', { name: 'Open transactions' }));
  for (const [name, path] of [['HausIn', 'o2'], ['Unit', 'unit'], ['Housekeepers', 'hk']]) {
    expect(menu.getByRole('menuitem', { name: name + ' Transactions' })).toHaveAttribute('href', '/' + path + '-transactions');
  }
  expect(api.get).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

test.each([{ mobile: true }, { isAdmin: false }])('no desktop task shortcut for %o', props => {
  mount({ ...props, onNewTask: jest.fn() });
  expect(screen.queryByText('New Task')).toBeNull();
});
