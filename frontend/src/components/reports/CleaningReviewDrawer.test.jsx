import React from 'react';
import { randomUUID } from 'crypto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import api from '../../api';
import CleaningReviewDrawer, { matchesCleaningReview } from './CleaningReviewDrawer';

let mockUploadFailure = false;
jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn() }));
jest.mock('../forms/HKTransactionNewFormRHF', () => (props) => <button data-billing-target={props.initialValues?.allocationTarget} onClick={async () => {
  const saved = await props.onSubmit({ date: '2026-12-04', categoryId: 8, paid: 50, charged: 100 });
  if (saved) { if (mockUploadFailure) props.onUploadError(new Error('Upload failed')); else props.onSubmitComplete(); }
}}>Save allocation</button>);
const cleaning = { id: 1, city: 'Tulum', unit_id: 5, unit_name: 'Synthetic unit', service_date: '2026-12-04', cleaning_type: 'checkout', status: 'done', report_status: 'pending', charged_cost: '100', total_cost: '30', cleaning_cost: '20', laundry_cost: '10' };
beforeEach(() => { mockUploadFailure = false; jest.clearAllMocks(); Object.defineProperty(global, 'crypto', { configurable: true, value: { randomUUID } }); });

test('reports reviewed costs and refreshes the list and summary without navigation', async () => {
  let saved = false;
  api.get.mockImplementation(async () => ({ data: { data: saved ? [] : [cleaning, { ...cleaning, id: 2, status: 'cancelled' }] } }));
  api.put.mockImplementation(async () => { saved = true; return { data: { ok: true } }; });
  const onSaved = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'cleanings', filter: 'done_unreported' }} onSaved={onSaved} onClose={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Synthetic unit' }));
  fireEvent.change(screen.getByLabelText(/Cleaning cost/), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and mark Reported' }));
  await screen.findByText('No records to review.');
  expect(api.put).toHaveBeenCalledWith('/api/hk-reconcile/1?month=2026-12&city=Tulum', expect.objectContaining({ cleaning_cost: '25', laundry_cost: '10', report_status: 'reported' }));
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('pending cleaning completion is explicit and failed saves retain the form', async () => {
  api.get.mockResolvedValue({ data: { data: [{ ...cleaning, status: 'pending' }] } });
  api.post.mockRejectedValue({ response: { data: { message: 'Completion denied' } } });
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'cleanings', filter: 'pending' }} onClose={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Synthetic unit' }));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Mark Done' }));
  await screen.findByText('Completion denied');
  expect(screen.getByRole('button', { name: 'Mark Done' })).toBeEnabled();
});

test('allocates a done service through the shared allocation form and refreshes', async () => {
  const job = { id: 8, unit: { id: 5, name: 'Synthetic unit', city: 'Tulum' }, category: { id: 8 }, scheduledDate: '2026-12-04', status: 'done', description: 'Refresh', bill_to: 'CLIENT', allocations: [] };
  let saved = false;
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? { allocationCategories: [] } : { jobs: saved ? [{ ...job, allocations: [{ id: 9 }] }] : [job] } }));
  api.put.mockImplementation(async () => { saved = true; return { data: { allocation: { id: 9 } } }; });
  const onSaved = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'services', filter: 'jobs_done_unallocated' }} onSaved={onSaved} onClose={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Synthetic unit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await screen.findByText('Allocated');
  expect(api.put).toHaveBeenCalledWith('/api/service-jobs/8/allocations', expect.objectContaining({ paid: 50, charged: 100, requestKey: expect.any(String) }));
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('filters reviews by city, month, category, completion and reporting/allocation state', () => {
  const review = { city: 'Tulum', kind: 'cleanings', filter: 'done_unreported' };
  expect(matchesCleaningReview(cleaning, review, '2026-12')).toBe(true);
  for (const values of [{ status: 'pending' }, { status: 'cancelled' }, { report_status: 'reported' }, { city: 'Playa del Carmen' }, { service_date: '2027-01-01' }, { cleaning_type: 'Refresh' }]) {
    expect(matchesCleaningReview({ ...cleaning, ...values }, review, '2026-12')).toBe(false);
  }
});

test('pending service can be reviewed and explicitly completed', async () => {
  let done = false;
  const job = { id: 8, unit: { id: 5, name: 'Synthetic unit', city: 'Tulum' }, category: { id: 13 }, scheduledDate: '2026-12-04', description: 'Extra linens', status: 'pending' };
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? {} : { jobs: [{ ...job, status: done ? 'done' : 'pending' }] } }));
  api.patch.mockImplementation(async () => { done = true; return { data: { job: { ...job, status: 'done' } } }; });
  const onSaved = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'services', filter: 'jobs_pending' }} onSaved={onSaved} onClose={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Synthetic unit' }));
  expect(api.patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Mark Done' }));
  await screen.findByText('No records to review.');
  expect(api.patch).toHaveBeenCalledWith('/api/service-jobs/8', expect.objectContaining({ status: 'done', scheduledDate: '2026-12-04', description: 'Extra linens' }));
  expect(onSaved).toHaveBeenCalledTimes(1);
});


test('a failed attachment keeps the saved allocation and removes it from the unallocated list', async () => {
  mockUploadFailure = true;
  let saved = false;
  const job = { id: 8, unit: { id: 5, name: 'Synthetic unit', city: 'Tulum' }, category: { id: 13 }, scheduledDate: '2026-12-04', status: 'done', allocations: [] };
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? {} : { jobs: saved ? [{ ...job, allocations: [{ id: 9 }] }] : [job] } }));
  api.put.mockImplementation(async () => { saved = true; return { data: { allocation: { id: 9 } } }; });
  const onSaved = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'services', filter: 'jobs_done_unallocated' }} onSaved={onSaved} onClose={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Synthetic unit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await screen.findByText('Allocated');
  expect(screen.getByText(/Allocation saved, but an attachment failed/)).toBeInTheDocument();
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('combined cleaning review shows pending and unreported rows with compact inline controls', async () => {
  let reported = false;
  api.get.mockImplementation(async () => ({ data: { data: [
    ...(reported ? [] : [cleaning]), { ...cleaning, id: 2, status: 'pending', unit_name: 'Pending unit' },
    { ...cleaning, id: 3, report_status: 'reported' }, { ...cleaning, id: 4, status: 'cancelled' },
  ] } }));
  api.put.mockImplementation(async () => { reported = true; return { data: { ok: true } }; });
  const onSaved = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'cleanings', filter: 'all' }} onSaved={onSaved} onClose={jest.fn()} />);
  expect(await screen.findByRole('heading', { name: 'Review Tulum Cleanings' })).toBeInTheDocument();
  await screen.findByText('Pending unit');
  const table = screen.getByRole('table', { name: 'Cleaning review' });
  expect(within(table).getAllByRole('row')).toHaveLength(3);
  for (const label of ['Date / Unit', 'Type', 'Charged / Paid / Balance', 'Status']) expect(within(table).getByRole('columnheader', { name: label })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Paid for HK-1'), { target: { value: '25' } });
  expect(screen.queryByRole('columnheader', { name: 'Notes' })).toBeNull();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status for HK-1' }));
  fireEvent.click(screen.getByRole('option', { name: 'Reported', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Save HK-1' }));
  await waitFor(() => expect(screen.queryByText('HK-1')).not.toBeInTheDocument());
  expect(screen.getByText('Pending unit')).toBeInTheDocument();
  expect(api.put).toHaveBeenCalledWith('/api/hk-reconcile/1?month=2026-12&city=Tulum', expect.objectContaining({ cleaning_cost: '25', report_status: 'reported' }));
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test('reporting a pending row explicitly completes it and preserves other row drafts', async () => {
  api.get.mockResolvedValue({ data: { data: [
    { ...cleaning, city: 'Playa del Carmen', status: 'pending' },
    { ...cleaning, city: 'Playa del Carmen', id: 2 },
  ] } });
  api.post.mockResolvedValue({ data: { ok: true } });
  api.put.mockResolvedValue({ data: { ok: true } });
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Playa del Carmen', kind: 'cleanings', filter: 'all' }} onSaved={jest.fn()} onClose={jest.fn()} />);
  await screen.findByLabelText('Laundry for HK-2');
  fireEvent.change(screen.getByLabelText('Laundry for HK-2'), { target: { value: '123' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status for HK-1' }));
  fireEvent.click(screen.getByRole('option', { name: 'Reported', exact: true }));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save HK-1' }));
  await waitFor(() => expect(screen.queryByText('HK-1')).not.toBeInTheDocument());
  expect(api.post).toHaveBeenCalledWith('/api/hk-cleanings/1/mark-done', {});
  expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/api/hk-reconcile/1?'), expect.objectContaining({ report_status: 'reported' }));
  expect(screen.getByLabelText('Laundry for HK-2')).toHaveValue(123);
});

test.each(['Paid', 'Laundry'])('entering zero in %s selects Reported and closing warns before discarding', async (label) => {
  api.get.mockResolvedValue({ data: { data: [{ ...cleaning, status: 'pending', cleaning_cost: '0', laundry_cost: '0' }] } });
  const onClose = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'cleanings', filter: 'all' }} onClose={onClose} />);
  const input = await screen.findByLabelText(`${label} for HK-1`);
  expect(screen.getByRole('combobox', { name: 'Status for HK-1' })).toHaveTextContent('Pending');
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.change(input, { target: { value: '0' } });
  expect(screen.getByRole('combobox', { name: 'Status for HK-1' })).toHaveTextContent('Reported');
  expect(api.post).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
  expect(await screen.findByRole('dialog', { name: 'Unsaved changes' })).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(await screen.findByRole('combobox', { name: 'Status for HK-1' })).toHaveTextContent('Reported');
  fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('combined service review lists Pending and Not allocated jobs and refreshes automatically after completion', async () => {
  let completed = false;
  const job = { id: 8, unit: { id: 5, name: 'Pending service unit', city: 'Tulum' }, category: { id: 2 }, scheduledDate: '2026-12-04', description: 'Extra linens', allocations: [] };
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? {} : { jobs: [
    { ...job, status: completed ? 'done' : 'pending' },
    { ...job, id: 9, status: 'done', unit: { ...job.unit, name: 'Unallocated service unit' } },
    { ...job, id: 10, status: 'cancelled', unit: { ...job.unit, name: 'Cancelled unit' } },
    { ...job, id: 11, status: 'done', allocations: [{ id: 1 }], unit: { ...job.unit, name: 'Allocated unit' } },
  ] } }));
  api.patch.mockImplementation(async () => { completed = true; return { data: { job: { ...job, status: 'done' } } }; });
  const onSaved = jest.fn();
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'services', filter: 'all' }} onSaved={onSaved} onClose={jest.fn()} />);
  await screen.findByRole('button', { name: 'Pending service unit' });
  expect(screen.getByRole('heading', { name: 'Review Tulum Services' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
  expect(screen.queryByText('Cancelled unit')).toBeNull();
  expect(screen.queryByText('Allocated unit')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pending service unit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mark Done' }));
  await screen.findByRole('button', { name: 'Pending service unit' });
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Add', exact: true })).toHaveLength(2));
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(api.get.mock.calls.filter(([url]) => url === '/api/service-jobs')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Unallocated service unit' }));
  expect(screen.getByRole('button', { name: 'Save allocation' })).toBeInTheDocument();
});

test('allocated jobs stay visible and allow adding another line or editing its icon', async () => {
  const job = { id: 8, unit: { id: 5, name: 'Synthetic unit', city: 'Tulum' }, category: { id: 13, name: 'Blancos_extra' }, provider: { name: 'Synthetic provider' }, scheduledDate: '2026-12-04', status: 'done', bill_to: 'CLIENT', description: 'Extra linens' };
  let lines = [];
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? {} : { jobs: [{ ...job, allocations: lines }] } }));
  api.put.mockImplementation(async (_, payload) => {
    const line = { id: payload.allocationId || lines.length + 1, lineType: lines.length ? 'equipment' : 'labour', transactionCode: lines.length ? 'HK-material' : 'HK-labour' };
    lines = [...lines.filter((item) => item.id !== line.id), line];
    return { data: { allocation: line } };
  });
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'services', filter: 'all' }} onSaved={jest.fn()} onClose={jest.fn()} />);
  await screen.findByRole('button', { name: 'Add', exact: true });
  expect(screen.getByText('04-12-2026')).toBeInTheDocument();
  expect(screen.getByText('Blancos_extra * Synthetic provider * Client')).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Charged / Paid / Balance' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await screen.findByText('Allocated');
  expect(screen.getByRole('button', { name: 'Labour · HK-labour' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await screen.findByRole('button', { name: 'Equipment · HK-material' });
  expect(screen.getByRole('button', { name: 'Labour · HK-labour' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Equipment · HK-material' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/api/service-jobs/8/allocations', expect.objectContaining({ allocationId: 2 })));
});


test.each([['CLIENT', 'Client'], ['OWNERS2', 'Owners2'], ['GUEST', 'Guest'], ['HOUSEKEEPERS', 'Housekeepers']])('service review preserves %s as allocation default', async (bill_to, expected) => {
  const job = { id: 8, unit: { id: 5, name: 'Synthetic unit', city: 'Tulum' }, category: { id: 8 }, scheduledDate: '2026-12-04', status: 'done', description: 'Refresh', bill_to, allocations: [] };
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? { allocationCategories: [] } : { jobs: [job] } }));
  render(<CleaningReviewDrawer month="2026-12" review={{ city: 'Tulum', kind: 'services', filter: 'jobs_done_unallocated' }} onClose={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Synthetic unit' }));
  expect(screen.getByRole('button', { name: 'Save allocation' })).toHaveAttribute('data-billing-target', expected);
});
