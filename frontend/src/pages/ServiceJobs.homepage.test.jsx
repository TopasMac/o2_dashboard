import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import api from '../api';
import ServiceJobs from './ServiceJobs';
jest.mock('../components/layout/PageScaffoldTable', () => ({ children }) => <div>{children}</div>);
jest.mock('../api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn() }));
const unit = { id: 1, name: 'Synthetic unit', city: 'Tulum' };
const category = { id: 2, name: 'Mantenimiento' };
const provider = { id: 3, name: 'Synthetic provider', area: 'Tulum' };
const mount = (props) => render(<ThemeProvider theme={theme}><ServiceJobs createOnly {...props} /></ThemeProvider>);
beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/options') ? { units: [unit], categories: [category] } : { providers: [provider] } }));
});
test('reuses service creation with provider coverage, failed-save retention, and successful callback', async () => {
  const onSaved = jest.fn();
  api.post.mockRejectedValueOnce({ response: { data: { error: 'Synthetic save failure' } } }).mockResolvedValueOnce({ data: { job: { id: 10, unit, category, description: 'Synthetic repair', scheduledDate: '2026-12-08', status: 'pending' } } });
  mount({ onSaved });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(api.get).not.toHaveBeenCalledWith('/api/service-jobs');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  const fields = screen.getAllByRole('combobox');
  const dateRow = screen.getByLabelText(/Scheduled Date/).closest('.MuiFormControl-root').parentElement;
  expect(within(dateRow).getByRole('combobox', { name: /Unit/ })).toBe(fields[0]);
  expect(fields).toEqual([
    screen.getByRole('combobox', { name: /Unit/ }),
    screen.getByRole('combobox', { name: /Category/ }),
    screen.getByRole('combobox', { name: 'Assigned Provider' }),
    screen.getByRole('combobox', { name: /Bill To/ }),
  ]);
  expect(screen.getByRole('combobox', { name: 'Assigned Provider' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Scheduled Date/), { target: { value: '2026-12-08' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Description/ }), { target: { value: 'Synthetic repair' } });
  fireEvent.change(screen.getByRole('combobox', { name: /Unit/ }), { target: { value: 'Synthetic' } });
  fireEvent.click(await screen.findByRole('option', { name: unit.name }));
  expect(screen.getByRole('combobox', { name: 'Assigned Provider' })).toBeEnabled();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Category/ }));
  fireEvent.click(screen.getByRole('option', { name: category.name }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Synthetic save failure');
  expect(screen.getByRole('textbox', { name: /Description/ })).toHaveValue('Synthetic repair');
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 10 })));
  expect(api.post).toHaveBeenLastCalledWith('/api/service-jobs', expect.objectContaining({ unitId: 1, categoryId: 2, providerId: null, status: 'pending', bill_to: 'CLIENT' }));
}, 15000);
test('cancel closes without a mutation', async () => {
  const onClose = jest.fn(); mount({ onClose });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(api.post).not.toHaveBeenCalled();
});

test('agenda edits the selected job without overwriting unchanged fields', async () => {
  const job = { id: 42, unit, category, provider, status: 'pending', bill_to: 'CLIENT',
    scheduledDate: '2026-12-06', description: 'Synthetic repair', workerNotes: 'Full report' };
  const saved = { ...job, status: 'done' };
  api.patch.mockResolvedValue({ data: { job: saved } });
  const onSaved = jest.fn();
  mount({ initialJob: job, onSaved });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(screen.getByLabelText('Notas del proveedor')).toHaveAttribute('readonly');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
  expect(api.patch).toHaveBeenCalledWith('/api/service-jobs/42', { status: 'done' });
});
