import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import { MemoryRouter } from 'react-router-dom';
import HomeTasks from '../mobile/HomeTasks';
import Dashboard from './Dashboard';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import api from '../api';
jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn() }));
jest.mock('../components/cards/DashboardNotificationsCard', () => () => <div>Notifications</div>);
jest.mock('../components/layout/AppShell', () => ({ children }) => <main>{children}</main>);
jest.mock('../components/cards/DashboardQuickActions', () => ({ onSaved, onNewTask }) => <><button onClick={onSaved}>Synthetic save</button><button onClick={onNewTask}>New Task</button></>);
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

test('New Task loads units on demand and saves without reloading operational cards', async () => {
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({ data: { code: 'MT00012' } });
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}>
    <Dashboard showServiceJobs />
  </LocalizationProvider></ThemeProvider>);
  expect(api.get).not.toHaveBeenCalledWith('/api/unit-list', expect.anything());
  fireEvent.click(screen.getByText('New Task'));
  expect(api.get).toHaveBeenCalledWith('/api/unit-list', expect.anything());
  fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Check quote' } });
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save.closest('form')).toBeNull();
  expect(save.form).toContainElement(screen.getByRole('textbox', { name: /Title/ }));
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass('MuiButton-outlined');
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  fireEvent.click(save);
  await screen.findByText('MT00012 created');
  expect(api.post).toHaveBeenCalledWith('/api/admin/my-tasks', expect.objectContaining({ title: 'Check quote' }));
  expect(screen.getByText('Summary refresh 0')).toBeInTheDocument();
  expect(screen.getByText('Activity refresh 0 selected day')).toBeInTheDocument();
});

test('My Day bounds dates, avoids duplicate overdue rows and supports completion and undo', async () => {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Cancun' });
  const date = n => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const task = { id: 4, code: 'MT00004', title: 'Call plumber', due_date: date(-1), status: 'in_progress' };
  api.get.mockResolvedValue({ data: { items: [task, { ...task, title: 'Closed', status: 'cancelled' }], total: 2 } });
  api.patch.mockResolvedValue({});
  render(<ThemeProvider theme={theme}><Dashboard showServiceJobs /></ThemeProvider>);
  const overdue = await screen.findByRole('button', { name: 'Overdue (1)' });
  expect(overdue).toHaveAttribute('aria-pressed', 'false');
  expect(overdue).not.toHaveAttribute('aria-expanded');
  expect(screen.getByRole('button', { name: 'Today (0)' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Call plumber')).toBeNull();
  fireEvent.click(overdue);
  expect(screen.getByText('Call plumber')).toBeVisible();
  expect(screen.queryByText('Closed')).toBeNull();
  const reset = screen.getByRole('button', { name: 'Go to today' });
  expect(reset).toBeDisabled();
  expect(screen.queryByLabelText('Select date')).toBeNull();
  fireEvent.click(screen.getByLabelText('Previous day'));
  expect(overdue).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByText('Call plumber')).toHaveLength(1);
  fireEvent.click(screen.getByLabelText('Complete Call plumber'));
  fireEvent.click(await screen.findByText('Undo'));
  expect(api.patch).toHaveBeenCalledWith('/api/admin/my-tasks/4', { status: 'completed' });
  expect(api.patch).toHaveBeenCalledWith('/api/admin/my-tasks/4', { status: 'in_progress' });
  await screen.findByText('Call plumber');
  expect(reset).toBeEnabled();
  fireEvent.click(reset);
  expect(screen.getByLabelText(today)).toHaveAttribute('aria-pressed', 'true');
  expect(reset).toBeDisabled();
  for (let i = 0; i < 5; i++) fireEvent.click(screen.getByLabelText('Previous day'));
  expect(screen.getByLabelText('Previous day')).toBeDisabled();
  expect(screen.getByLabelText(date(-5))).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(reset);
  for (let i = 0; i < 7; i++) fireEvent.click(screen.getByLabelText('Next day'));
  expect(screen.getByLabelText(date(7))).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Next day')).toBeDisabled();
  expect(screen.getByText('Overdue (1)')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Backlog (0)' }));
  expect(await screen.findByText('No tasks in backlog.')).toBeVisible();
});

test('My Day puts high priority first in both groups and shows task context', async () => {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Cancun' });
  const items = ['Late', 'Urgent late', 'Today normal', 'Urgent today'].map((title, id) => ({
    id: id + 1, title, status: 'pending', priority: id % 2 ? 'high' : 'normal',
    due_date: id < 2 ? '2020-01-01' : today,
    association: id === 1 ? { type: 'hausin' } : null, description: 'Details ' + id,
  }));
  api.get.mockResolvedValue({ data: { items, total: items.length } });
  render(<ThemeProvider theme={theme}><Dashboard showServiceJobs /></ThemeProvider>);
  const todayFilter = await screen.findByRole('button', { name: 'Today (2)' });
  fireEvent.click(todayFilter);
  expect(todayFilter.closest('h2')).toHaveTextContent('My Tasks (4)');
  expect(screen.getAllByLabelText(/^Complete /).map(b => b.getAttribute('aria-label')))
    .toEqual(['Complete Urgent today', 'Complete Today normal']);
  fireEvent.click(screen.getByRole('button', { name: 'Overdue (2)' }));
  const buttons = await screen.findAllByRole('button', { name: /^Complete / });
  expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
    'Complete Urgent late', 'Complete Late',
  ]);
  expect(screen.getAllByText('1 ene')).toHaveLength(2);
  expect(screen.getAllByText('1 ene')[0]).toHaveAttribute('data-overdue', 'true');
  expect(screen.getAllByLabelText('High priority')).toHaveLength(1);
  expect(screen.getByRole('button', { name: /Urgent late · HausIn.*Details 1/ })).toBeVisible();
});

test('My Day month and year follow navigation across New Year and reset', async () => {
  jest.useFakeTimers('modern');
  try {
    jest.setSystemTime(new Date('2026-12-31T16:00:00Z'));
    api.get.mockResolvedValue({ data: { items: [], total: 0 } });
    render(<ThemeProvider theme={theme}><Dashboard showServiceJobs /></ThemeProvider>);
    await screen.findByText('Today (0)');
    expect(screen.getByText('December 2026')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Next day'));
    expect(screen.getByText('January 2027')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Go to today'));
    expect(screen.getByText('December 2026')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('task rows open the editor without starting work and preview the last note on ongoing tasks', async () => {
  const first = { id: 1, title: 'Review contracts', status: 'pending', due_date: null };
  const second = { id: 2, title: 'Ask owner', status: 'waiting', due_date: '2099-01-01', description: 'Confirm dates', notes: 'Sent message', latest_note_at: '2026-12-20T03:00:00Z' };
  api.get.mockImplementation(async (url, { params } = {}) => {
    if (url === '/api/unit-list') return { data: [] };
    if (url.endsWith('/2')) return { data: { activity: [] } };
    return { data: { items: [params.page === 1 ? second : first], total: 2 } };
  });
  api.patch.mockClear();
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}>
    <Dashboard showServiceJobs />
  </LocalizationProvider></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Backlog (1)' }));
  expect(screen.queryByLabelText('Start Review contracts')).toBeNull();
  expect(screen.getByText('Review contracts').closest('button').querySelector('time')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Ongoing (1)' }));
  const row = screen.getByText('Ask owner').closest('button');
  expect(screen.getByRole('img', { name: 'Waiting' })).toBeVisible();
  expect(row).toHaveTextContent('Confirm dates');
  expect(row).toHaveTextContent('19/dec · Sent message');
  expect(row.querySelector('time')).toHaveAttribute('datetime', '2099-01-01');
  expect(screen.queryByRole('button', { name: 'All (2)' })).toBeNull();
  expect(screen.queryByRole('button', { name: /My Tasks/ })).toBeNull();
  fireEvent.click(row);
  expect(await screen.findByText('Edit Task')).toBeVisible();
  expect(await screen.findByText('Activity (0)')).toBeVisible();
  expect(api.patch).not.toHaveBeenCalled();
});

test('dashboard counts distinct tasks across four filters without an upcoming view', async () => {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Cancun' });
  const items = [
    ['Late high', '2021-01-01', 'waiting', 'high'],
    ['Late old', '2020-01-01'],
    ['Today newer', today, 'pending', 'normal', '2021-01-01'],
    ['Today older', today, 'in_progress'],
    ['Undated', null, 'waiting'],
    ['Later ongoing', '2099-02-01', 'in_progress'],
    ['Important', '2099-03-01', 'waiting', 'high'],
    ['Future high', '2099-02-01', 'pending', 'high'],
    ['Future soon', '2099-01-01'],
    ['Future normal', '2099-02-01'],
    ['Idea', null],
    ['Urgent idea', null, 'pending', 'high'],
  ].map(([title, due_date, status = 'pending', priority = 'normal', created_at = '2020-01-01'], id) =>
    ({ id, title, due_date, status, priority, created_at }));
  api.get.mockResolvedValue({ data: { items, total: items.length } });
  render(<ThemeProvider theme={theme}><Dashboard showServiceJobs /></ThemeProvider>);
  const titles = () => screen.getAllByLabelText(/^Complete /).map(b => b.getAttribute('aria-label').slice(9));
  const todayFilter = await screen.findByRole('button', { name: 'Today (2)' });
  expect(todayFilter.closest('h2')).toHaveTextContent('My Tasks (9)');
  expect(screen.queryByRole('link', { name: /My Tasks/ })).toBeNull();
  expect(screen.queryByText(/Upcoming/)).toBeNull();
  expect(titles()).toEqual(['Today older', 'Today newer']);
  fireEvent.click(screen.getByRole('button', { name: 'Overdue (2)' }));
  expect(titles()).toEqual(['Late old', 'Late high']);
  fireEvent.click(screen.getByRole('button', { name: 'Ongoing (5)' }));
  expect(titles()).toEqual(['Late high', 'Important', 'Today older', 'Later ongoing', 'Undated']);
  expect(screen.getByText('Undated').closest('button').querySelector('[aria-label="Waiting"]')).toBeVisible();
  expect(screen.getByText('Later ongoing').closest('button').querySelector('[aria-label="Waiting"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Backlog (2)' }));
  expect(titles()).toEqual(['Urgent idea', 'Idea']);
});

test('recurring completion refreshes overdue tasks and undo restores the original', async () => {
  const feb = { id: 1, code: 'MT00001', title: 'Pay bill', due_date: '2020-02-10', status: 'pending', repeat_rule: 'monthly' };
  const mar = { ...feb, id: 2, code: 'MT00002', due_date: '2020-03-03' };
  let current = feb;
  api.get.mockImplementation(async () => ({ data: { items: [current], total: 1 } }));
  api.patch.mockImplementation(async (_, { status }) => { current = status === 'completed' ? mar : feb; });
  render(<ThemeProvider theme={theme}><Dashboard showServiceJobs /></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Overdue (1)' }));
  expect(screen.getByLabelText('Recurring task')).toBeVisible();
  fireEvent.click(screen.getByLabelText('Complete Pay bill'));
  expect(await screen.findByText('3 mar')).toBeVisible();
  fireEvent.click(screen.getByText('Undo'));
  expect(await screen.findByText('10 feb')).toBeVisible();
  expect(screen.queryByText('3 mar')).toBeNull();
});

test('mobile and desktop share completions, reopening and edits on refresh', async () => {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Cancun' });
  let task = { id: 7, code: 'MT00007', title: 'Check quote', due_date: today, status: 'pending', priority: 'normal' };
  api.get.mockImplementation(async url => {
    if (url === '/api/unit-list') return { data: [] };
    if (url === '/api/admin/my-tasks/7') return { data: { activity: [] } };
    if (url !== '/api/admin/my-tasks') throw new Error('Unexpected endpoint');
    const items = task.status === 'completed' ? [] : [task];
    return { data: { business_date: today, items, total: items.length, counts: { today: items.length, overdue: 0 } } };
  });
  api.patch.mockImplementation(async (url, fields) => {
    expect(url).toBe('/api/admin/my-tasks/7');
    task = { ...task, ...fields };
    return { data: task };
  });
  jest.useFakeTimers();
  const view = render(<ThemeProvider theme={theme}><MemoryRouter>
    <LocalizationProvider dateAdapter={AdapterDayjs}><Dashboard showServiceJobs /><HomeTasks version={0} /></LocalizationProvider>
  </MemoryRouter></ThemeProvider>);
  try {
    const tick = () => act(async () => { jest.advanceTimersByTime(30000); });
    fireEvent.click(await screen.findByLabelText('Complete Check quote'));
    await screen.findByText('Undo');
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(screen.queryByLabelText('Completar Check quote')).toBeNull();
    expect(screen.getByText('Hoy (0)')).toBeVisible();
    fireEvent.click(screen.getByText('Undo'));
    await screen.findByLabelText('Complete Check quote');
    await tick();
    expect(screen.getByLabelText('Completar Check quote')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Completar Check quote').nextElementSibling);
    fireEvent.change(await screen.findByLabelText('Add note'), { target: { value: 'Mobile update' } });
    fireEvent.click(screen.getByText('Save Changes'));
    await tick();
    expect(await screen.findByText('Mobile update')).toBeVisible();
    fireEvent.click(screen.getByText('Mobile update'));
    fireEvent.change(await screen.findByRole('textbox', { name: /Title/ }), { target: { value: 'Review updated quote' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await tick();
    fireEvent.click(screen.getByLabelText('Completar Review updated quote'));
    await waitFor(() => expect(task.status).toBe('completed'));
    await tick();
    expect(screen.queryByLabelText('Complete Review updated quote')).toBeNull();
    expect(screen.queryByLabelText('Completar Review updated quote')).toBeNull();
    expect(screen.getByText('Today (0)')).toBeVisible();
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});
