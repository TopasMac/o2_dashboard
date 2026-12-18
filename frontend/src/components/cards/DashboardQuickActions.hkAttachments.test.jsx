/* eslint-disable testing-library/no-node-access -- Real file inputs are selected by their existing form field names. */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import theme from '../../theme';
import api from '../../api';
import DashboardQuickActions from './DashboardQuickActions';
import { MemoryRouter } from 'react-router-dom';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../../node_modules/react-router');
}, { virtual: true });

jest.mock('../../api', () => ({ get: jest.fn(), post: jest.fn() }));
// Only unrelated routes/forms are replaced. HKTransactionNewFormRHF and all its
// RHF fields, validation and create/upload submission code run unchanged.
jest.mock('../../pages/ServiceJobs', () => () => null);
jest.mock('../forms/NewO2TransactionForm', () => () => null);
jest.mock('../forms/UnitTransactionNewFormRHF', () => () => null);
jest.mock('../forms/BookingNewFormRHF', () => () => null);
jest.mock('../forms/BlockCalFormRHF', () => () => null);
const creates = () => api.post.mock.calls.filter(([url]) => url === '/api/hk-transactions');
const uploads = () => api.post.mock.calls.filter(([url]) => url.endsWith('/documents/upload'));

beforeEach(() => {
  jest.resetAllMocks();
  api.get.mockResolvedValue({ data: { units: [{ id: 1, unitName: 'Synthetic unit', city: 'Tulum' }], categories: [{ id: 2, name: 'Mantenimiento', type: 'Gasto' }] } });
});
async function openForm() {
  const onSaved = jest.fn();
  render(<ThemeProvider theme={theme}><LocalizationProvider dateAdapter={AdapterDayjs}><MemoryRouter><DashboardQuickActions isAdmin onSaved={onSaved} /></MemoryRouter></LocalizationProvider></ThemeProvider>);
  fireEvent.click(screen.getByText('New Transaction'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Housekeepers Transaction' }));
  const dialog = await screen.findByRole('dialog', { name: 'New Housekeepers Transaction' });
  const fields = within(dialog);
  expect(fields.queryByRole('button', { name: 'Close' })).toBeNull();
  const save = fields.getByRole('button', { name: 'Save' });
  expect(save.closest('form')).toBeNull();
  expect(save.closest('.MuiDialogActions-root')).toBeInTheDocument();
  fireEvent.change(await fields.findByRole('combobox', { name: 'Unit' }), { target: { value: 'Synthetic' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Synthetic unit' }));
  expect(fields.queryByRole('combobox', { name: 'City' })).toBeNull();
  expect(fields.getByRole('combobox', { name: 'Cost Centre' })).toHaveTextContent('HK_Tulum');
  fireEvent.change(fields.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Test notes' } });
  fireEvent.mouseDown(fields.getByRole('combobox', { name: 'Category' }));
  fireEvent.click(screen.getByRole('option', { name: 'Mantenimiento' }));
  fireEvent.change(fields.getByRole('textbox', { name: 'Description' }), { target: { value: 'Synthetic repair' } });
  fireEvent.change(fields.getByRole('textbox', { name: 'Paid' }), { target: { value: '100' } });
  expect(save.form).toBe(dialog.querySelector('form'));
  return { dialog, fields, onSaved };
}
function attach(dialog, field, name) {
  const file = new File([name], name, { type: 'application/pdf' });
  fireEvent.change(dialog.querySelector(`input[name="${field}"]`), { target: { files: [file] } });
}

test('retries only the failed attachment with the original ID, then completes once', async () => {
  let failures = 0;
  api.post.mockImplementation(async (url, body) => {
    if (url === '/api/hk-transactions') return { data: { id: 701 } };
    if (body.get('file').name === 'second.pdf' && failures++ === 0) throw new Error('Synthetic upload failure');
    return { data: {} };
  });
  const { dialog, fields, onSaved } = await openForm();
  attach(dialog, 'doc1', 'first.pdf'); attach(dialog, 'doc2', 'second.pdf');
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/transaction.*701.*created/i);
  expect(screen.getByRole('alert')).toHaveTextContent(/attachment.*failed/i);
  expect(creates()).toHaveLength(1);
  expect(creates()[0][1]).toMatchObject({ city: 'Tulum', costCentre: 'HK_Tulum', notes: 'Test notes' });
  expect(uploads()).toHaveLength(2);
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(fields.getByRole('button', { name: 'Retry attachments' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(creates()).toHaveLength(1);
  expect(uploads().map(([url]) => url)).toEqual(Array(3).fill('/api/hk-transactions/701/documents/upload'));
  expect(uploads().map(([, body]) => body.get('file').name)).toEqual(['first.pdf', 'second.pdf', 'second.pdf']);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('a creation failure retains the draft and retries creation before uploading', async () => {
  let attempts = 0;
  api.post.mockImplementation(async (url) => {
    if (url === '/api/hk-transactions' && attempts++ === 0) throw new Error('Synthetic create failure');
    return { data: { id: 702 } };
  });
  const { dialog, fields, onSaved } = await openForm(); attach(dialog, 'doc1', 'receipt.pdf');
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/transaction creation failed/i);
  expect(uploads()).toHaveLength(0); expect(onSaved).not.toHaveBeenCalled();
  expect(fields.getByRole('textbox', { name: 'Description' })).toHaveValue('Synthetic repair');
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(creates()).toHaveLength(2); expect(uploads()).toHaveLength(1);
  expect(uploads()[0][0]).toBe('/api/hk-transactions/702/documents/upload');
});

test('repeated upload failures never recreate and never refresh until all pending uploads succeed', async () => {
  let attempts = 0;
  api.post.mockImplementation(async (url) => {
    if (url === '/api/hk-transactions') return { data: { id: 703 } };
    if (++attempts < 3) throw new Error('Synthetic upload failure');
    return { data: {} };
  });
  const { dialog, fields, onSaved } = await openForm(); attach(dialog, 'doc1', 'pending.pdf');
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  await screen.findByRole('alert');
  fireEvent.click(fields.getByRole('button', { name: 'Retry attachments' }));
  await screen.findByRole('alert');
  expect(onSaved).not.toHaveBeenCalled(); expect(creates()).toHaveLength(1);
  fireEvent.click(fields.getByRole('button', { name: 'Retry attachments' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(creates()).toHaveLength(1); expect(uploads()).toHaveLength(3);
  expect(uploads().every(([url]) => url === '/api/hk-transactions/703/documents/upload')).toBe(true);
});

test('an acknowledged create with a missing ID cannot be submitted as another create', async () => {
  api.post.mockResolvedValue({ data: {} });
  const { fields, onSaved } = await openForm();
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/ID was not returned/);
  expect(fields.getByRole('button', { name: 'Retry attachments' })).toBeDisabled();
  expect(creates()).toHaveLength(1); expect(uploads()).toHaveLength(0);
  expect(onSaved).not.toHaveBeenCalled();
});

test('with no attachments, successful creation completes and refreshes once', async () => {
  api.post.mockResolvedValue({ data: { id: 704 } });
  const { fields, onSaved } = await openForm();
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(creates()).toHaveLength(1); expect(uploads()).toHaveLength(0);
});


test('a pending upload blocks duplicate submissions, closing and file changes until completion', async () => {
  let resolveUpload;
  const pending = new Promise((resolve) => { resolveUpload = resolve; });
  api.post.mockImplementation((url) => url === '/api/hk-transactions'
    ? Promise.resolve({ data: { id: 705 } }) : pending);
  const { dialog, fields, onSaved } = await openForm(); attach(dialog, 'doc1', 'pending.pdf');
  fireEvent.click(fields.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(uploads()).toHaveLength(1));
  expect(onSaved).not.toHaveBeenCalled();
  expect(fields.getByRole('button', { name: 'Retry attachments' })).toBeDisabled();
  expect(fields.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(dialog.querySelector('input[name="doc1"]').closest('fieldset')).toBeDisabled();
  fireEvent.submit(dialog.querySelector('form'));
  await act(async () => { await Promise.resolve(); });
  expect(creates()).toHaveLength(1); expect(uploads()).toHaveLength(1);
  expect(fields.getByRole('button', { name: 'Retry attachments' })).toBeDisabled();
  await act(async () => { resolveUpload({ data: {} }); });
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
});
