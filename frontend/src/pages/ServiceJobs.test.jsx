import { randomUUID } from 'crypto';
import React from 'react';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';

import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';

const render = (ui) => rtlRender(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);
import ServiceJobs from './ServiceJobs';

jest.mock('../components/layout/AppShell', () => ({ children }) => <div>{children}</div>);
jest.mock('../components/layout/SectionHeader', () => () => null);
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() }));

test('shows jobs newest scheduled date first, with newer IDs first on the same date', async () => {
  const job = {
    unit: { id: 1, name: 'Test unit' }, category: { id: 2, name: 'Mantenimiento' },
    status: 'pending', bill_to: 'CLIENT',
  };
  const jobs = [
    { ...job, id: 1, scheduledDate: '2020-02-01', description: 'Oldest job' },
    { ...job, id: 2, scheduledDate: '2020-02-20', description: 'Later job' },
    { ...job, id: 3, scheduledDate: '2020-02-20', description: 'Newest job' },
  ];
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs },
    '/api/service-jobs/options': { units: [], categories: [] },
    '/api/service-providers': { providers: [] },
  }[url] }));
  const originalUrl = window.location.href;
  window.history.replaceState(null, '', '/service-jobs?job=1');
  try {
    render(<ServiceJobs />);
    await screen.findByText('Newest job');
    const rows = screen.getAllByRole('row').filter((row) => /Oldest job|Later job|Newest job/.test(row.textContent));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Newest job');
    expect(rows[1]).toHaveTextContent('Later job');
    expect(rows[2]).toHaveTextContent('Oldest job');
  } finally {
    window.history.replaceState(null, '', originalUrl);
  }
});

test('paginates newest jobs and resets the page when toolbar filters change', async () => {
  const jobs = Array.from({ length: 27 }, (_, index) => ({
    id: index + 1, scheduledDate: '2020-02-20', description: `Task ${index + 1}`,
    unit: index === 0 ? { id: 2, name: 'Historical unit' } : { id: 1, name: 'Test unit' },
    category: [{ id: 23, name: 'Shuttle' }, { id: 15, name: 'Otros' }][index] ?? { id: 2, name: 'Mantenimiento' },
    status: index === 0 ? 'done' : 'pending', bill_to: 'CLIENT',
  }));
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs },
    '/api/service-jobs/options': { units: [], categories: [] },
    '/api/service-providers': { providers: [] },
  }[url] }));
  const originalUrl = window.location.href;
  window.history.replaceState(null, '', '/service-jobs?job=27');
  try {
    render(<ServiceJobs />);
    await screen.findByText('Task 27');
    expect(screen.getByRole('heading', { name: 'Service Jobs' })).toBeInTheDocument();
    expect(screen.getByText('Showing 1–25 of 27')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Task 1')).toBeInTheDocument();
    const filters = within(screen.getByRole('group', { name: 'Table filters' }));
    fireEvent.mouseDown(filters.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(screen.getByRole('option', { name: 'Pending' }));
    expect(screen.getByText('Showing 1–25 of 26')).toBeInTheDocument();
    expect(screen.getByText('Task 27')).toBeInTheDocument();
    expect(screen.queryByText('Task 1')).not.toBeInTheDocument();
    const unitInput = filters.getByRole('combobox', { name: 'Unit' });
    expect(screen.getAllByRole('combobox', { name: 'Unit' })).toHaveLength(1);
    expect(screen.queryByRole('combobox', { name: 'Provider' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Description' })).not.toBeInTheDocument();
    fireEvent.change(unitInput, { target: { value: 'Historical' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Historical unit' }));
    expect(screen.getByText('Showing 0 of 0')).toBeInTheDocument();
    fireEvent.mouseDown(filters.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(screen.getByRole('option', { name: 'All' }));
    expect(screen.getByText('Task 1')).toBeInTheDocument();
    expect(screen.getByText('Showing 1–1 of 1')).toBeInTheDocument();
    fireEvent.mouseDown(filters.getByRole('combobox', { name: 'Category' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['All', 'Mantenimiento', 'Shuttle', 'Otros']);
    fireEvent.click(screen.getByRole('option', { name: 'Mantenimiento' }));
    expect(screen.getByText('Showing 0 of 0')).toBeInTheDocument();
    fireEvent.click(filters.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('Showing 1–25 of 27')).toBeInTheDocument();
    expect(filters.getByRole('button', { name: 'Clear Filters' })).toBeDisabled();
  } finally {
    window.history.replaceState(null, '', originalUrl);
  }
});

test('opens the linked job month and scrolls to its row', async () => {
  const job = {
    id: 42, unit: { id: 1, name: 'Test unit' }, category: { id: 2, name: 'Mantenimiento' },
    scheduledDate: '2020-02-01', description: 'Repair pump', status: 'pending',
  };
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [job] },
    '/api/service-jobs/options': { units: [], categories: [] },
    '/api/service-providers': { providers: [] },
  }[url] }));

  const originalUrl = window.location.href;
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  const scrollIntoView = jest.fn(function () { return this; });
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  window.history.replaceState(null, '', '/service-jobs?job=42');
  try {
    render(<ServiceJobs />);
    const row = await screen.findByRole('row', { name: /Repair pump/ });
    await waitFor(() => expect(scrollIntoView).toHaveReturnedWith(row));
  } finally {
    window.history.replaceState(null, '', originalUrl);
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  }
});

test('schedules an unassigned job, then edits it to assign a provider and complete it', async () => {
  const unit = { id: 1, name: 'IT_001', city: 'Playa del Carmen' };
  const category = { id: 2, name: 'Mantenimiento' };
  const provider = { id: 3, name: 'Test Plumber', area: 'Both' };
  const pending = {
    id: 4, unit, category, provider: null, status: 'pending', bill_to: 'CLIENT',
    description: 'Clean pipes', scheduledDate: '2026-11-12', notes: null,
  };
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [] },
    '/api/service-jobs/options': { units: [unit], categories: [category] },
    '/api/service-providers': { providers: [provider] },
  }[url] }));
  api.post.mockResolvedValue({ data: { job: pending } });
  api.patch.mockResolvedValue({ data: { job: { ...pending, provider, status: 'done', bill_to: 'OWNERS2' } } });

  render(<ServiceJobs />);
  await screen.findByText('No service jobs scheduled.');
  fireEvent.click(screen.getByTitle('Clear month filter'));
  fireEvent.click(screen.getByRole('button', { name: '+ Add Service' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText(/Scheduled Date/), { target: { value: pending.scheduledDate } });
  fireEvent.change(dialog.getByRole('textbox', { name: /Description/ }), { target: { value: pending.description } });

  const select = (label, option) => {
    fireEvent.mouseDown(within(screen.getByRole('dialog')).getByRole('combobox', { name: label }));
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  fireEvent.change(dialog.getByRole('combobox', { name: /Unit/ }), { target: { value: 'IT_' } });
  fireEvent.click(screen.getByRole('option', { name: unit.name }));
  select(/Category/, category.name);
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

  const edit = await screen.findByRole('button', { name: 'HKSJ00004' });
  expect(screen.getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: /12-11-2026 HKSJ00004/ })).toContainElement(edit);
  expect(api.post).toHaveBeenCalledWith('/api/service-jobs', expect.objectContaining({
    unitId: unit.id, categoryId: category.id, providerId: null, status: 'pending', bill_to: 'CLIENT',
  }));
  expect(screen.getByRole('cell', { name: 'Unassigned -' })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(edit);
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Assigned Provider' }), {
    target: { value: 'Plumb' },
  });
  fireEvent.click(screen.getByRole('option', { name: provider.name }));
  select(/Bill To/, 'Owners2');
  select('Status', 'Done');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));

  expect(await screen.findByRole('combobox', { name: 'Status for HKSJ00004' }, { timeout: 3000 })).toHaveTextContent('Done');
  expect(screen.getByRole('cell', { name: `${provider.name} -` })).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: 'Clean pipes Mantenimiento * Owners2' })).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Pending' }));
  expect(screen.queryByRole('combobox', { name: 'Status for HKSJ00004' })).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Done' }));
  expect(screen.getByRole('combobox', { name: 'Status for HKSJ00004' })).toHaveTextContent('Done');
  expect(api.patch).toHaveBeenCalledWith('/api/service-jobs/4', expect.objectContaining({
    providerId: provider.id, status: 'done', bill_to: 'OWNERS2',
  }));

  const rowStatus = screen.getByRole('combobox', { name: 'Status for HKSJ00004' });
  api.patch.mockResolvedValueOnce({ data: { job: { ...pending, provider, status: 'cancelled', bill_to: 'OWNERS2' } } });
  fireEvent.mouseDown(rowStatus);
  fireEvent.click(screen.getByRole('option', { name: 'Cancelled' }));
  await waitFor(() => expect(rowStatus).not.toBeInTheDocument());
  expect(api.patch).toHaveBeenLastCalledWith('/api/service-jobs/4', { status: 'cancelled' });
});


beforeAll(() => {
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID } });
});

test('allocates and reopens Labour and Equipment through the HK form', async () => {
  URL.createObjectURL = jest.fn(() => 'blob:attachment-preview');
  URL.revokeObjectURL = jest.fn();
  const unit = { id: 1, name: 'IT_001', city: 'Tulum' };
  const category = { id: 2, name: 'Mantenimiento', type: 'Gasto' };
  const equipmentCategory = { id: 3, name: 'Equipamiento', type: 'Gasto' };
  const job = {
    id: 4, unit, category, status: 'done', bill_to: 'OWNERS2', description: 'Clean pipes',
    scheduledDate: '2026-11-12', allocations: [],
  };
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [job] },
    '/api/service-jobs/options': { units: [unit], categories: [category], allocationCategories: [category, equipmentCategory] },
    '/api/service-providers': { providers: [] },
  }[url] }));
  api.put.mockImplementation(async (url, values) => {
    const lineType = values.categoryId === category.id ? 'labour' : 'equipment';
    return { data: { allocation: { ...values, lineType, id: lineType === 'labour' ? 7 : 8, transactionCode: 'HK-' + lineType } } };
  });
  render(<LocalizationProvider dateAdapter={AdapterDayjs}><ServiceJobs /></LocalizationProvider>);
  await screen.findByRole('columnheader', { name: 'Allocation' });
  fireEvent.click(screen.getByTitle('Clear month filter'));
  fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
  let dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Unit' })).toHaveValue('IT_001');
  expect(dialog.getByRole('combobox', { name: 'Charge to' })).toHaveTextContent('Owners2');
  expect(dialog.getByRole('textbox', { name: /Description/ })).toHaveValue('Clean pipes');
  fireEvent.change(dialog.getByRole('textbox', { name: 'Paid' }), { target: { value: '100' } });
  const receipt = new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' });
  const photo = new File(['photo'], 'photo.png', { type: 'image/png' });
  fireEvent.change(document.querySelector('input[name=doc1]'), { target: { files: [receipt] } });
  fireEvent.click(dialog.getByRole('button', { name: 'Preview receipt.pdf' }));
  const preview = within(screen.getByRole('dialog', { name: 'receipt.pdf' }));
  expect(preview.getByTitle('receipt.pdf')).toHaveAttribute('src', 'blob:attachment-preview');
  fireEvent.click(preview.getByRole('button', { name: 'Close preview' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'receipt.pdf' })).not.toBeInTheDocument());
  fireEvent.click(dialog.getByRole('button', { name: 'Remove receipt.pdf' }));
  expect(dialog.queryByText('receipt.pdf')).not.toBeInTheDocument();
  fireEvent.change(document.querySelector('input[name=doc1]'), { target: { files: [receipt] } });
  fireEvent.change(document.querySelector('input[name=doc2]'), { target: { files: [photo] } });
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled());
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Labour · HK-labour' });
  expect(api.put).toHaveBeenLastCalledWith('/api/service-jobs/4/allocations', expect.objectContaining({
    unitId: 1, categoryId: 2, date: '2026-11-12', allocationTarget: 'Owners2', paid: 100, charged: 100,
  }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('cell', { name: 'Allocated' })).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Done' }));
  expect(screen.queryByRole('cell', { name: 'Allocated' })).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Allocated' }));
  const allocatedLabour = screen.getByRole('button', { name: 'Labour · HK-labour' });
  const uploads = api.post.mock.calls.filter(([url]) => url === '/api/hk-transactions/7/documents/upload');
  expect(uploads.map(([, body]) => body.get('file').name)).toEqual(['receipt.pdf', 'photo.png']);
  fireEvent.click(allocatedLabour);
  dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('Edit - IT_001 * Clean pipes')).toBeInTheDocument();
  expect(document.querySelector('input[name=doc1]')).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  dialog = within(screen.getByRole('dialog'));
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Category' }));
  fireEvent.click(screen.getByRole('option', { name: 'Equipamiento' }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Paid' }), { target: { value: '25' } });
  fireEvent.change(dialog.getByRole('textbox', { name: 'Charged' }), { target: { value: '30' } });
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled());
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'Equipment · HK-equipment' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Labour · HK-labour' })).toBeInTheDocument();
  expect(api.put).toHaveBeenLastCalledWith('/api/service-jobs/4/allocations', expect.objectContaining({ categoryId: 3 }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Equipment · HK-equipment' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  const confirmation = within(screen.getByRole('dialog', { name: 'Delete allocation?' }));
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(confirmation.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Equipment · HK-equipment' })).not.toBeInTheDocument());
  expect(api.delete).toHaveBeenCalledWith('/api/service-jobs/4/allocations/8');
}, 15000);

test('extra cleaning type is conditional, clears on category change, and survives save/edit', async () => {
  const unit = { id: 1, name: 'IT_001' };
  const extra = { id: 8, name: 'Limpieza_extra' };
  const maintenance = { id: 2, name: 'Mantenimiento' };
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [] },
    '/api/service-jobs/options': { units: [unit], categories: [extra, maintenance] },
    '/api/service-providers': { providers: [] },
  }[url] }));
  api.post.mockImplementation(async (_, payload) => ({ data: { job: { ...payload, id: 99, unit, category: extra, provider: null } } }));
  render(<ServiceJobs />);
  await screen.findByText('No service jobs scheduled.');
  fireEvent.click(screen.getByTitle('Clear month filter'));
  fireEvent.click(screen.getByRole('button', { name: '+ Add Service' }));
  const dialog = () => within(screen.getByRole('dialog'));
  const select = (name, option) => {
    fireEvent.mouseDown(dialog().getByRole('combobox', { name }));
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  expect(dialog().queryByRole('combobox', { name: 'Cleaning Type' })).toBeNull();
  select(/Category/, 'Limpieza Extra');
  fireEvent.mouseDown(dialog().getByRole('combobox', { name: 'Cleaning Type' }));
  for (const type of ['Initial', 'Mid-stay', 'Redo', 'Refresh', 'Other', 'Sofa cleaning', 'Deep cleaning']) {
    expect(screen.getByRole('option', { name: type })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('option', { name: 'Initial' }));
  select(/Category/, 'Mantenimiento');
  expect(dialog().queryByRole('combobox', { name: 'Cleaning Type' })).toBeNull();
  select(/Category/, 'Limpieza Extra');
  expect(dialog().getByRole('combobox', { name: 'Cleaning Type' })).not.toHaveTextContent('Initial');
  select('Cleaning Type', 'Mid-stay');
  fireEvent.change(dialog().getByLabelText(/Scheduled Date/), { target: { value: '2026-11-24' } });
  fireEvent.change(dialog().getByRole('combobox', { name: /Unit/ }), { target: { value: 'IT_' } });
  fireEvent.click(screen.getByRole('option', { name: unit.name }));
  fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
  const edit = await screen.findByRole('button', { name: 'HKSJ00099' });
  expect(api.post).toHaveBeenLastCalledWith('/api/service-jobs', expect.objectContaining({ description: 'Mid-stay' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(edit);
  expect(dialog().getByRole('combobox', { name: 'Cleaning Type' })).toHaveTextContent('Mid-stay');
});

test('offers alphabetical categories with Otros last and creates category 15', async () => {
  const unit = { id: 1, name: 'Synthetic unit', city: 'Tulum' };
  const categories = [
    { id: 3, name: 'Servicios Externos' }, { id: 15, name: 'Otros' },
    { id: 2, name: 'Mantenimiento' }, { id: 8, name: 'Limpieza_extra' }, { id: 13, name: 'Blancos_extra' },
  ];
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [] },
    '/api/service-jobs/options': { units: [unit], categories },
    '/api/service-providers': { providers: [] },
  }[url] }));
  api.post.mockResolvedValue({ data: { job: { id: 99, unit, category: categories[1], scheduledDate: '2026-12-04', description: 'Synthetic other service', status: 'pending', bill_to: 'CLIENT' } } });
  render(<ServiceJobs />);
  const addService = await screen.findByRole('button', { name: '+ Add Service' });
  await waitFor(() => expect(addService).toBeEnabled());
  fireEvent.click(addService);
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Category' }));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Blancos Extra', 'Limpieza Extra', 'Mantenimiento', 'Servicios Externos', 'Otros']);
  fireEvent.click(screen.getByRole('option', { name: 'Otros', exact: true }));
  fireEvent.change(dialog.getByLabelText(/Scheduled Date/), { target: { value: '2026-12-04' } });
  fireEvent.change(dialog.getByRole('textbox', { name: /Description/ }), { target: { value: 'Synthetic other service' } });
  fireEvent.change(dialog.getByRole('combobox', { name: 'Unit' }), { target: { value: 'Synthetic' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Synthetic unit' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/service-jobs', expect.objectContaining({ categoryId: 15 })));
});

test('renders assignment/provider notes and completion attribution in separate two-line columns', async () => {
  const originalUrl = window.location.href;
  window.history.replaceState(null, '', '/service-jobs?job=91');
  const base = {
    unit: { id: 1, name: 'Synthetic unit' }, category: { id: 2, name: 'Mantenimiento' },
    scheduledDate: '2026-12-03', bill_to: 'CLIENT', provider: { id: 3, name: 'Jovita' },
    notes: 'Assigned instructions', allocations: [],
  };
  const jobs = [
    { ...base, id: 91, description: 'Pending work', status: 'pending', workerNotes: 'Draft not yet completed' },
    { ...base, id: 92, description: 'Worker completed', status: 'done', workerNotes: 'Delivered towels', doneAt: '2026-12-03T19:20:00Z', doneBy: { name: 'Jovita', isAdmin: false } },
    { ...base, id: 93, description: 'Admin completed', status: 'done', workerNotes: '  ', doneAt: '2026-12-03T20:30:00Z', doneBy: { name: 'Admin · Test account', isAdmin: true } },
    { ...base, id: 94, description: 'Historical done', status: 'done', workerNotes: null },
  ];
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs }, '/api/service-jobs/options': { units: [], categories: [] }, '/api/service-providers': { providers: [] },
  }[url] }));
  try {
    render(<ServiceJobs />);
    await screen.findByText('Pending work');
    const pending = within(screen.getByRole('row', { name: /Pending work/ }));
    expect(pending.getByRole('cell', { name: 'Assigned instructions -' })).toBeInTheDocument();
    expect(screen.queryByText('Draft not yet completed')).not.toBeInTheDocument();
    const completed = within(screen.getByRole('row', { name: /Worker completed/ }));
    expect(completed.getByRole('cell', { name: 'Assigned instructions Delivered towels' })).toBeInTheDocument();
    expect(completed.getByRole('cell', { name: 'Jovita 03-12-2026, 14:20 (Jovita)' })).toBeInTheDocument();
    const admin = within(screen.getByRole('row', { name: /Admin completed/ }));
    expect(admin.getByRole('cell', { name: 'Jovita 03-12-2026, 15:30 (Admin)' })).toBeInTheDocument();
    expect(admin.getByText('sin notas').tagName).toBe('EM');
    const historical = within(screen.getByRole('row', { name: /Historical done/ }));
    expect(historical.getByRole('cell', { name: 'Jovita -' })).toBeInTheDocument();
    expect(historical.getByText('sin notas').tagName).toBe('EM');
  } finally { window.history.replaceState(null, '', originalUrl); }
});


test('requires a unit before provider selection and filters coverage when changing city', async () => {
  const units = [{ id: 1, name: 'Playa unit', city: 'Playa del Carmen' }, { id: 2, name: 'Tulum unit', city: 'Tulum' }];
  const providers = [{ id: 3, name: 'Playa provider', area: 'Playa' }, { id: 4, name: 'Tulum provider', area: 'Tulum' }, { id: 5, name: 'Both provider', area: 'Both' }];
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [] }, '/api/service-jobs/options': { units, categories: [] }, '/api/service-providers': { providers },
  }[url] }));
  render(<ServiceJobs />);
  const add = await screen.findByRole('button', { name: '+ Add Service' });
  await waitFor(() => expect(add).toBeEnabled()); fireEvent.click(add);
  const dialog = within(screen.getByRole('dialog'));
  const unitInput = dialog.getByRole('combobox', { name: 'Unit' });
  const providerInput = dialog.getByRole('combobox', { name: 'Assigned Provider' });
  expect(providerInput).toBeDisabled();
  fireEvent.change(unitInput, { target: { value: 'Playa' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Playa unit' }));
  expect(providerInput).toBeEnabled();
  fireEvent.mouseDown(providerInput);
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Playa provider', 'Both provider']);
  fireEvent.click(screen.getByRole('option', { name: 'Playa provider' }));
  fireEvent.change(unitInput, { target: { value: 'Tulum' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Tulum unit' }));
  expect(providerInput).toHaveValue('');
  fireEvent.mouseDown(providerInput);
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Tulum provider', 'Both provider']);
  fireEvent.click(screen.getByRole('option', { name: 'Both provider' }));
  fireEvent.change(unitInput, { target: { value: 'Playa' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Playa unit' }));
  expect(providerInput).toHaveValue('Both provider');
  fireEvent.click(within(unitInput.closest('.MuiAutocomplete-root')).getByTitle('Clear'));
  expect(providerInput).toBeDisabled(); expect(providerInput).toHaveValue('');
});

test('Shuttle filters assignments by occupation, activity and coverage and can be saved unassigned', async () => {
  const unit = { id: 1, name: 'Synthetic unit', city: 'Tulum' };
  const shuttle = { id: 23, name: 'Shuttle' };
  const providers = [
    { id: 1, name: 'Repair service', occupation: 'Handyman', area: 'Both' },
    { id: 2, name: 'Local driver', occupation: 'Shuttle', area: 'Tulum' },
    { id: 3, name: 'Regional driver', occupation: 'Shuttle', area: 'Both' },
    { id: 4, name: 'Playa driver', occupation: 'Shuttle', area: 'Playa' },
    { id: 5, name: 'Inactive driver', occupation: 'Shuttle', area: 'Both', is_active: false },
  ];
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [] },
    '/api/service-jobs/options': { units: [unit], categories: [shuttle, { id: 2, name: 'Mantenimiento' }] },
    '/api/service-providers': { providers },
  }[url] }));
  api.post.mockImplementation(async (_, payload) => ({ data: { job: { ...payload, id: 99, unit, category: shuttle } } }));
  render(<ServiceJobs />);
  const add = await screen.findByRole('button', { name: '+ Add Service' });
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  const dialog = within(screen.getByRole('dialog'));
  const provider = dialog.getByRole('combobox', { name: 'Assigned Provider' });
  const selectCategory = (name) => {
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(screen.getByRole('option', { name }));
  };
  fireEvent.change(dialog.getByRole('combobox', { name: 'Unit' }), { target: { value: 'Synthetic' } });
  fireEvent.click(await screen.findByRole('option', { name: unit.name }));
  selectCategory('Mantenimiento');
  fireEvent.mouseDown(provider);
  fireEvent.click(screen.getByRole('option', { name: 'Repair service' }));
  selectCategory('Shuttle');
  expect(provider).toHaveValue('');
  const billTo = dialog.getByRole('combobox', { name: /Bill To/ });
  expect(billTo).toHaveTextContent('Guest');
  const pickup = () => dialog.queryByRole('combobox', { name: 'Pickup location' });
  fireEvent.mouseDown(pickup());
  fireEvent.click(screen.getByRole('option', { name: 'Synthetic unit (departure)' }));
  const notes = dialog.getByRole('textbox', { name: 'Notes' });
  expect(notes.value).toContain('💰:\n🔄 Salida\nStatus:');
  expect(notes.value).toContain('👤 (X pax) ; 📱 ; ✈️ ; 🕐\n⏰ Recogida:');
  const description = dialog.getByRole('textbox', { name: /Description/ });
  expect(description).toHaveValue('Tulum -> Aeropuerto');
  fireEvent.mouseDown(provider);
  const providerOptions = within(document.getElementById(provider.getAttribute('aria-controls')));
  expect(providerOptions.getAllByRole('option').map(option => option.textContent)).toEqual(['Local driver', 'Regional driver']);
  fireEvent.click(screen.getByRole('option', { name: 'Local driver' }));
  selectCategory('Mantenimiento');
  expect(pickup()).toBeNull();
  expect(billTo).toHaveTextContent('Client');
  expect(description).toHaveValue('');
  expect(notes).toHaveValue('');
  selectCategory('Shuttle');
  expect(pickup()).not.toHaveTextContent('Synthetic unit (departure)');
  fireEvent.mouseDown(pickup());
  fireEvent.click(screen.getByRole('option', { name: 'Airport (arrival)' }));
  expect(provider).toHaveValue('Local driver');
  expect(billTo).toHaveTextContent('Guest');
  fireEvent.mouseDown(billTo);
  fireEvent.click(screen.getByRole('option', { name: 'Owners2' }));
  expect(description).toHaveValue('Aeropuerto -> Tulum');
  expect(notes.value).not.toContain('⏰');
  fireEvent.change(notes, { target: { value: notes.value.replace('X pax', '3 pax') } });
  fireEvent.click(within(provider.closest('.MuiAutocomplete-root')).getByTitle('Clear'));
  fireEvent.change(dialog.getByLabelText(/Scheduled Date/), { target: { value: '2026-12-04' } });
  fireEvent.change(dialog.getByRole('textbox', { name: /Description/ }), { target: { value: 'Synthetic airport pickup' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/service-jobs', expect.objectContaining({ categoryId: 23, providerId: null, bill_to: 'OWNERS2',
    notes: expect.stringContaining('💰:\n🔄 Llegada\nStatus:'),
  })));
  const payload = api.post.mock.calls.at(-1)[1];
  expect(payload).not.toHaveProperty('shuttlePickup');
  expect(payload.notes).toContain('👤 (3 pax)');
  expect(payload.notes).not.toContain('Aeropuerto');
}, 15000);

test('allocates a Shuttle with locked category and city centre and reopens a break-even line', async () => {
  const unit = { id: 1, name: 'Test unit', city: 'Playa del Carmen' };
  const category = { id: 23, name: 'Shuttle' };
  const job = { id: 17, unit, category, status: 'done', bill_to: 'GUEST', description: 'Airport ride',
    scheduledDate: '2026-12-10', allocations: [] };
  api.get.mockImplementation(async (url) => ({ data: {
    '/api/service-jobs': { jobs: [job] },
    '/api/service-jobs/options': { units: [unit], categories: [category], allocationCategories: [] },
    '/api/service-providers': { providers: [] },
  }[url] }));
  api.put.mockImplementation(async (_, values) => ({ data: { allocation: { ...values, lineType: 'shuttle',
    id: 'shuttle-1', transactionCode: null, attachmentCount: 0 } } }));
  render(<LocalizationProvider dateAdapter={AdapterDayjs}><ServiceJobs /></LocalizationProvider>);
  await screen.findByRole('columnheader', { name: 'Allocation' });
  fireEvent.click(screen.getByTitle('Clear month filter'));
  fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Unit' })).toBeDisabled();
  expect(dialog.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Shuttle');
  expect(dialog.getByRole('combobox', { name: 'Category' })).toHaveAttribute('aria-disabled', 'true');
  expect(dialog.getByRole('combobox', { name: 'Charge to' })).toHaveTextContent('Guest');
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Charge to' }));
  fireEvent.click(screen.getByRole('option', { name: 'Client' }));
  expect(dialog.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent('Owners2_Playa');
  for (const name of ['Paid', 'Charged']) {
    fireEvent.change(dialog.getByRole('textbox', { name }), { target: { value: '100' } });
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  const saved = await screen.findByRole('button', { name: 'Shuttle · Break-even' });
  expect(api.put).toHaveBeenCalledWith('/api/service-jobs/17/allocations', expect.objectContaining({
    categoryId: 23, allocationTarget: 'Client', costCentre: 'Owners2_Playa', paid: 100, charged: 100,
  }));
  fireEvent.click(saved);
  expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Paid' })).toHaveValue('100');
});

test('copies only the WhatsApp details from a saved Shuttle row', async () => {
  const job = {
    id: 75, category: { id: 23, name: 'Shuttle' }, scheduledDate: '2026-12-04',
    status: 'pending', description: 'Airport transfer', bill_to: 'GUEST',
    unit: { id: 1, name: 'Unit A', city: 'Playa del Carmen', googleMaps: 'https://example.org/map' },
    notes: 'Status: internal only\n💰: 1500\n👤 Ana (3 pax) ; 📱 555 ; ✈️ AB123 ; 🕐 10:45\n🔄 Llegada',
  };
  api.get.mockImplementation(async url => ({ data: {
    '/api/service-jobs': { jobs: [job] },
    '/api/service-jobs/options': { units: [], categories: [] },
    '/api/service-providers': { providers: [] },
  }[url] }));
  const url = window.location.href;
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  window.history.replaceState(null, '', '/service-jobs?job=75');
  try {
    render(<ServiceJobs />);
    expect(await screen.findByText('Ana (3 pax) · Llegada')).toBeVisible();
    expect(screen.getByText('10:45 · Status: internal only')).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy WhatsApp message' }));
    expect(writeText).toHaveBeenCalledWith([
      '🚐 *Aeropuerto -> Playa*', '📅 04-12-2026', '✈️ AB123', '🕐 10:45',
      '👤 Ana (3 pax)', '📱 555', '🚪 Unit A', '📍 https://example.org/map',
    ].join('\n'));
    await screen.findByText('WhatsApp message copied.');
  } finally {
    window.history.replaceState(null, '', url);
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete navigator.clipboard;
  }
});

test('dashboard opens New Service Job with Category and Bill To', async () => {
  api.get.mockResolvedValue({ data: { units: [], categories: [], providers: [] } });
  render(<ServiceJobs dashboard createOnly />);
  const dialog = within(screen.getByRole('dialog', { name: 'New Service Job' }));
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(dialog.getByRole('combobox', { name: /Category/ })).toBeVisible();
  expect(dialog.getByRole('combobox', { name: /Bill To/ })).toBeVisible();
});
