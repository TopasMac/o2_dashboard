import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import theme from '../theme';
import api from '../api';
import TaskDialog from './myTasks/TaskDialog';
import MyTasks from './MyTasks';
import { NAV_GROUPS } from '../components/layout/navConfig';

jest.mock('../components/layout/AppShell', () => ({ children }) => <div>{children}</div>);
jest.mock('../components/layout/SectionHeader', () => () => null);
jest.mock('../components/common/DocumentPreview', () => () => null);
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn() }));

const endpoint = '/api/admin/my-tasks';
const task = {
  id: 42, code: 'MT00042', title: 'Call guest', description: 'Confirm arrival',
  association: { type: 'unit', unit_id: 7 }, unit_name: 'Unit Seven', notes: 'After lunch',
  priority: 'high', created_at: '2026-12-17T04:00:00Z', due_date: '2026-12-15',
  status: 'in_progress', overdue: true,
};
const result = {
  items: [task], total: 1, business_date: '2026-12-17',
  counts: { open: 1, overdue: 1, today: 0, upcoming: 0, ongoing: 1, backlog: 0 },
};
function mount() {
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}>
    <MyTasks />
  </LocalizationProvider></ThemeProvider>);
}
beforeEach(() => {
  jest.resetAllMocks();
  api.get.mockImplementation(async url => ({ data: url === endpoint ? result : [{ id: 7, unit_name: 'Unit Seven' }] }));
  api.patch.mockResolvedValue({ data: task });
  api.post.mockResolvedValue({ data: task });
});

test('admin Management link and two-line rows follow the business date', async () => {
  expect(NAV_GROUPS.management.links).toContainEqual({ label: 'My Tasks', to: '/my-tasks', roles: ['ROLE_ADMIN'] });
  mount();
  const row = within((await screen.findByText('Call guest')).closest('tr'));
  expect(screen.getAllByRole('columnheader').map(header => header.textContent.trim())).toEqual([
    'Created', 'Status', 'Task', 'Unit / Company', 'Action date',
  ]);
  expect(row.getByText('Confirm arrival').closest('td')).toHaveTextContent('Call guest');
  expect(row.getByText('After lunch').closest('td')).toHaveTextContent('Unit Seven');
  expect(row.getByText('16-12-2026')).toBeInTheDocument();
  expect(row.getByText('Overdue by 2 days')).toBeInTheDocument();
  expect(row.getByText('High priority')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByText('Edit')).not.toBeInTheDocument();
});

test('title alone creates a private pending task without owner or status fields', async () => {
  mount();
  await screen.findByText('Call guest');
  fireEvent.click(screen.getByText('+ New Task'));
  const dialog = within(screen.getByRole('dialog'));
  const create = dialog.getByText('Create Task');
  expect(create).toBeDisabled();
  fireEvent.change(dialog.getByRole('textbox', { name: /Title/ }), { target: { value: '  Follow up  ' } });
  fireEvent.click(create);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith(endpoint,
    { title: 'Follow up', description: null, notes: null, priority: 'normal', due_date: null }));
  expect(await screen.findByText('MT00042 created')).toBeInTheDocument();
});

test('editing via code sends only changed fields and preserves the draft if saving fails', async () => {
  api.patch.mockRejectedValueOnce({ response: { data: { error: 'Select an active unit.' } } });
  mount();
  fireEvent.click(await screen.findByText('MT00042'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Allocation' })).toHaveValue('Unit Seven');
  expect(dialog.getByLabelText('Description')).toHaveValue('Confirm arrival');
  expect(dialog.getByLabelText('Add note')).toHaveValue('');
  fireEvent.change(dialog.getByLabelText('Add note'), { target: { value: 'Line one\nLine two' } });
  fireEvent.click(dialog.getByText('Save Changes'));
  expect(await dialog.findByText('Select an active unit.')).toBeInTheDocument();
  expect(dialog.getByLabelText('Add note')).toHaveValue('Line one\nLine two');
  fireEvent.click(dialog.getByText('Save Changes'));
  await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
  expect(api.patch).toHaveBeenLastCalledWith(endpoint + '/42', { notes: 'Line one\nLine two' });
  await screen.findByText('MT00042 updated');
});

test('quick completion can undo to the previous in-progress status', async () => {
  mount();
  fireEvent.mouseDown(await screen.findByLabelText('Status for MT00042'));
  fireEvent.click(await screen.findByRole('option', { name: 'Completed' }));
  expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { status: 'completed' });
  fireEvent.click(await screen.findByText('Undo'));
  await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith(endpoint + '/42', { status: 'in_progress' }));
});

test('search returns to page one and clearing filters restores all open tasks', async () => {
  api.get.mockImplementation(async url => ({ data: url === endpoint ? { ...result, total: 26 } : [] }));
  mount();
  await screen.findByText('Call guest');
  fireEvent.click(screen.getByLabelText('Next page'));
  await screen.findByText('Showing 26–26 of 26');
  expect(api.get).toHaveBeenCalledWith(endpoint, { params: { page: 2, limit: 25, view: 'open' } });
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'lunch' } });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith(endpoint,
    { params: { page: 1, limit: 25, view: 'open', q: 'lunch' } }));
  fireEvent.click(screen.getByText('Clear Filters'));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(endpoint, { params: { page: 1, limit: 25, view: 'open' } }));
});

test('association selector groups companies and units and submits the link separately from notes', async () => {
  mount();
  await screen.findByText('Call guest');
  fireEvent.click(screen.getByText('+ New Task'));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox', { name: /Title/ }), { target: { value: 'Check access' } });
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Allocation' }));
  const list = within(await screen.findByRole('listbox'));
  expect(list.getByText('Companies')).toBeInTheDocument();
  expect(list.getByText('HausIn')).toBeInTheDocument();
  expect(list.getByText('Housekeepers')).toBeInTheDocument();
  expect(list.getByText('Units')).toBeInTheDocument();
  fireEvent.click(list.getByText('Unit Seven'));
  fireEvent.click(dialog.getByText('Create Task'));
  await screen.findByText('MT00042 created');
  expect(api.post).toHaveBeenCalledWith(endpoint, expect.objectContaining({ association: { type: 'unit', unit_id: 7 } }));
});

test('inline status change and completed view use separate API operations', async () => {
  mount();
  fireEvent.mouseDown(await screen.findByLabelText('Status for MT00042'));
  const cancelled = await screen.findByRole('option', { name: 'Cancelled' });
  expect(cancelled).toHaveStyle({ color: 'rgb(198, 40, 40)' });
  fireEvent.click(cancelled);
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { status: 'cancelled' }));
  fireEvent.mouseDown(screen.getByLabelText('View'));
  fireEvent.click(await screen.findByRole('option', { name: 'Completed' }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(endpoint, { params: { view: 'completed', page: 1, limit: 25 } }));
});

test('closing the last task on page two returns to the last available page', async () => {
  let total = 26;
  api.get.mockImplementation(async url => ({ data: url === endpoint ? { ...result, total } : [] }));
  mount();
  await screen.findByText('Call guest');
  fireEvent.click(screen.getByLabelText('Next page'));
  await screen.findByText('Showing 26–26 of 26');
  total = 25;
  fireEvent.mouseDown(await screen.findByLabelText('Status for MT00042'));
  fireEvent.click(await screen.findByRole('option', { name: 'Completed' }));
  await screen.findByText('Showing 1–25 of 25');
  expect(api.get).toHaveBeenLastCalledWith(endpoint, { params: { view: 'open', page: 1, limit: 25 } });
});

test('each summary counter selects its view, including zero counts, and keeps search', async () => {
  mount();
  await screen.findByText('Call guest');
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'guest' } });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith(endpoint, { params: expect.objectContaining({ q: 'guest' }) }));
  expect(screen.getByLabelText('View')).toHaveTextContent('All open');
  expect(screen.getByRole('button', { name: 'All open' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: /Upcoming|Open tasks|All tasks/ })).toBeNull();
  for (const [name, view] of [
    ['Overdue (1)', 'overdue'], ['Today (0)', 'today'], ['Ongoing (1)', 'ongoing'], ['Backlog (0)', 'backlog'], ['All open', 'open'],
  ]) {
    const counter = screen.getByRole('button', { name });
    fireEvent.click(counter);
    expect(counter).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(endpoint,
      { params: { view, page: 1, limit: 25, q: 'guest' } }));
    await screen.findByText('Call guest');
  }
});

test('View has only three options and reselecting All open clears a date shortcut', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Overdue (1)' }));
  expect(screen.getByLabelText('View')).toHaveTextContent('All open');
  fireEvent.mouseDown(screen.getByLabelText('View'));
  const options = await screen.findAllByRole('option');
  expect(options.map(option => option.textContent)).toEqual(['All open', 'Completed', 'Cancelled']);
  fireEvent.click(options[0]);
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(endpoint, { params: { view: 'open', page: 1, limit: 25 } }));
});

test('editor shows grouped history, expands older entries and appends even a repeated note', async () => {
  const at = '2026-12-17T04:00:00Z';
  const activity = [
    { kind: 'updated', at, note: 'After lunch', changes: { status: ['in_progress', 'waiting'], due_date: ['2026-12-15', null] } },
    { kind: 'updated', at, changes: { status: ['pending', 'in_progress'] } },
    { kind: 'legacy', at: null, note: 'Earlier details', changes: [] },
    { kind: 'created', at, note: 'Initial details', changes: [] },
  ];
  api.get.mockImplementation(async url => ({ data: url === endpoint ? result : url === endpoint + '/42' ? { activity } : [] }));
  mount();
  fireEvent.click(await screen.findByText('MT00042'));
  const dialog = within(screen.getByRole('dialog'));
  expect(await dialog.findByText('Activity (4)')).toBeVisible();
  expect(dialog.getByText('In progress → Waiting')).toBeVisible();
  expect(dialog.queryByText(/Action date ·/)).toBeNull();
  expect(dialog.getByText(/^Started 16 Dec 2026/)).toBeVisible();
  expect(dialog.getByText('Edit Task')).toBeVisible();
  expect(dialog.queryByText(/MT00042/)).toBeNull();
  expect(dialog.getByText('Existing note · Date unknown')).toBeVisible();
  expect(dialog.queryByText('Task created')).toBeNull();
  fireEvent.click(dialog.getByText('View all activity'));
  expect(dialog.getByText('Initial details')).toBeVisible();
  expect(dialog.queryByText('Task created')).toBeNull();
  fireEvent.change(dialog.getByLabelText('Add note'), { target: { value: 'After lunch' } });
  fireEvent.click(dialog.getByText('Save Changes'));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { notes: 'After lunch' }));
});

test('edits and confirms removal independently while retaining the task draft and transition', async () => {
  const entry = { id: 8, revision: 0, kind: 'updated', at: '2026-12-17T04:00:00Z',
    note: 'Typo', changes: { status: ['pending', 'waiting'] } };
  api.get.mockImplementation(async url => ({ data: url === endpoint ? result :
    url === endpoint + '/42' ? { activity: [entry] } : [] }));
  api.patch.mockResolvedValueOnce({ data: { activity: [{ ...entry, note: 'Fixed', revision: 2 }] } })
    .mockResolvedValueOnce({ data: { activity: [{ ...entry, note: null, revision: 3 }] } });
  mount();
  fireEvent.click(await screen.findByText('MT00042'));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Add note'), { target: { value: 'Draft' } });
  fireEvent.click(await dialog.findByLabelText('Edit note'));
  expect(dialog.getByText('Save Changes')).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Edit note'), { target: { value: 'Fixed' } });
  fireEvent.click(dialog.getByText('Save note'));
  expect(await dialog.findByText('Fixed')).toBeVisible();
  expect(await dialog.findByText(/· Edited/)).toBeVisible();
  expect(api.patch).toHaveBeenCalledWith(endpoint + '/42/notes/8', { note: 'Fixed', revision: 0 });
  fireEvent.click(dialog.getByLabelText('Delete note'));
  fireEvent.click(dialog.getByText('Cancel note'));
  expect(api.patch).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByLabelText('Delete note'));
  fireEvent.click(dialog.getByText('Confirm deletion'));
  await waitFor(() => expect(dialog.queryByText('Fixed')).toBeNull());
  expect(api.patch).toHaveBeenLastCalledWith(endpoint + '/42/notes/8', { note: null, revision: 2 });
  expect(dialog.queryByLabelText('Edit note')).toBeNull();
  expect(dialog.getByText('Not started → Waiting')).toBeVisible();
  expect(dialog.getByLabelText('Add note')).toHaveValue('Draft');
});

test('waiting relabels the optional date and closing preserves the saved date', async () => {
  mount();
  fireEvent.click(await screen.findByText('MT00042'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByText('Progress')).toBeNull();
  const descriptionRow = dialog.getByLabelText('Description').closest('.MuiFormControl-root').parentElement;
  expect(descriptionRow).toContainElement(dialog.getByRole('combobox', { name: 'Priority' }));
  const schedule = dialog.getByRole('combobox', { name: 'Status' }).closest('.MuiFormControl-root').parentElement;
  expect(Array.from(schedule.querySelectorAll('label'), label => label.textContent))
    .toEqual(['Status', 'Action date', 'Repeat']);
  const choose = async name => {
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name }));
  };
  await choose('Waiting');
  expect(dialog.getByText('Follow-up date', { selector: 'label' })).toBeVisible();
  await choose('Cancelled');
  expect(dialog.queryByText(/^(Follow-up|Action) date$/, { selector: 'label' })).toBeNull();
  await choose('In progress');
  expect(dialog.getByText('Action date', { selector: 'label' })).toBeVisible();
  await choose('Completed');
  fireEvent.change(dialog.getByLabelText('Add note'), { target: { value: 'Guest confirmed' } });
  fireEvent.click(dialog.getByText('Save Changes'));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { status: 'completed', notes: 'Guest confirmed' }));
});

function mountRecurring() {
  const monthly = { ...task, repeat_rule: 'monthly', repeat_anchor: '2027-01-03',
    scheduled_date: '2027-02-03', due_date: '2027-02-10', next_date: '2027-03-03' };
  api.get.mockImplementation(async url => ({ data: url === endpoint ? { ...result, items: [monthly] }
    : url === endpoint + '/42' ? { activity: [] } : [] }));
  mount();
}

test('repeat needs a date while ordinary new tasks can remain undated', async () => {
  mount();
  await screen.findByText('Call guest');
  fireEvent.click(screen.getByText('+ New Task'));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox', { name: /Title/ }), { target: { value: 'Pay bill' } });
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Repeat' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Monthly' }));
  expect(dialog.getByText('Create Task')).toBeDisabled();
  expect(dialog.getByText('Choose an action date to repeat this task.')).toBeVisible();
});

test('rescheduled occurrence previews the original cadence and stopping keeps the task open', async () => {
  mountRecurring();
  fireEvent.click(await screen.findByText('MT00042'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('Monthly on day 3 · Next occurrence 03-03-2027')).toBeVisible();
  fireEvent.click(dialog.getByText('Stop repeating'));
  fireEvent.click(dialog.getByText('Save Changes'));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { repeat_rule: 'never' }));
});

test('inline cancellation asks whether to skip the occurrence or stop the series', async () => {
  mountRecurring();
  fireEvent.mouseDown(await screen.findByLabelText('Status for MT00042'));
  fireEvent.click(await screen.findByRole('option', { name: 'Cancelled' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText('Save Changes')).toBeDisabled();
  expect(api.patch).not.toHaveBeenCalled();
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: /Recurring task/ }));
  fireEvent.click(await screen.findByRole('option', { name: /Skip this occurrence/ }));
  fireEvent.click(dialog.getByText('Save Changes'));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(endpoint + '/42', { status: 'cancelled', cancel_repeat: 'skip' }));
});


test('mobile edit keeps task details read-only and only saves outstanding changes', async () => {
  api.get.mockResolvedValue({ data: { activity: [] } });
  const save = jest.fn();
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}>
    <TaskDialog mobileEdit task={task} options={[]} onSave={save} onClose={jest.fn()} />
  </LocalizationProvider></ThemeProvider>);
  const dialog = within(await screen.findByRole('dialog'));
  for (const value of [task.title, task.unit_name, task.description]) {
    expect(dialog.getByText(value)).toBeVisible();
    expect(dialog.queryByDisplayValue(value)).toBeNull();
  }
  const button = dialog.getByText('Save Changes');
  expect(button).toBeDisabled();
  const note = dialog.getByLabelText('Add note');
  fireEvent.change(note, { target: { value: 'Contacted' } });
  expect(button).toBeEnabled();
  fireEvent.change(note, { target: { value: '  ' } });
  expect(button).toBeDisabled();
  fireEvent.change(note, { target: { value: 'Confirmed' } });
  fireEvent.click(button);
  await waitFor(() => expect(save).toHaveBeenCalledWith({ notes: 'Confirmed' }));
});

test('desktop edit retains editable title, allocation and description', async () => {
  api.get.mockResolvedValue({ data: { activity: [] } });
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}>
    <TaskDialog task={task} options={[]} onClose={jest.fn()} />
  </LocalizationProvider></ThemeProvider>);
  const dialog = within(await screen.findByRole('dialog'));
  for (const value of [task.title, task.unit_name, task.description]) {
    const input = dialog.getByDisplayValue(value);
    expect(input).toBeEnabled();
    expect(input).not.toHaveAttribute('readonly');
  }
});
