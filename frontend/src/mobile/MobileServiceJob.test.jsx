import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MobileServiceJobCard, MobileServiceJobPanel, formatServiceJobCompletion } from './MobileServiceJob';
import api from '../api';

jest.mock('../api', () => ({ patch: jest.fn() }));
jest.mock('../components/common/mobile/MobileFormDrawer', () => ({ open, children, showActions, formId, onClose }) => open ? (
  <div>{children}{showActions && <button type="submit" form={formId}>Guardar</button>}<button onClick={onClose}>Cancelar</button></div>
) : null);
const job = {
  id: 12, unitName: 'Synthetic unit', city: 'Tulum', categoryName: 'Mantenimiento', categoryId: 9,
  description: 'Deliver towels', instructions: 'Before 15:00', status: 'pending', workerNotes: '',
};
beforeEach(() => jest.clearAllMocks());

test('key and status badge open separate panels', () => {
  const access = jest.fn(); const edit = jest.fn();
  render(<MobileServiceJobCard job={job} onOpenAccess={access} onOpenJob={edit} />);
  fireEvent.click(screen.getByRole('button', { name: /Ver acceso/ }));
  expect(access).toHaveBeenCalledWith(job);
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Actualizar servicio/ }));
  expect(edit).toHaveBeenCalledWith(job);
  expect(screen.getByText('Instrucciones: Before 15:00')).toBeInTheDocument();
});

test('saves a draft separately from admin instructions without completing', async () => {
  api.patch.mockResolvedValue({ data: { job } }); const saved = jest.fn();
  render(<MobileServiceJobPanel job={job} onClose={jest.fn()} onSaved={saved} />);
  fireEvent.change(screen.getByLabelText('Notas del servicio'), { target: { value: ' In progress ' } });
  fireEvent.click(screen.getByText('Guardar'));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(api.patch).toHaveBeenCalledWith('/api/mobile/service-jobs/12', { workerNotes: 'In progress', complete: false, reopen: false });
});

test('closing a changed form asks before discarding completion changes', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  api.patch.mockResolvedValue({ data: { job } }); const saved = jest.fn(); const close = jest.fn();
  render(<MobileServiceJobPanel job={job} onClose={close} onSaved={saved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Marcar como completado' }));
  expect(api.patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(close).toHaveBeenCalled(); expect(api.patch).not.toHaveBeenCalled();
  confirm.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(api.patch).toHaveBeenCalledWith('/api/mobile/service-jobs/12', { workerNotes: '', complete: true, reopen: false });
});

test('save failure retains notes and shows an error', async () => {
  api.patch.mockRejectedValue(new Error('reassigned')); const saved = jest.fn();
  render(<MobileServiceJobPanel job={job} onClose={jest.fn()} onSaved={saved} />);
  fireEvent.change(screen.getByLabelText('Notas del servicio'), { target: { value: 'Retain this' } });
  fireEvent.click(screen.getByText('Guardar'));
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos guardar');
  expect(screen.getByLabelText('Notas del servicio')).toHaveValue('Retain this');
  expect(saved).not.toHaveBeenCalled();
});

test('completed jobs show Cancun time and are read-only for workers', () => {
  const done = { ...job, status: 'done', doneAt: '2026-12-04T19:35:00Z', doneBy: { name: 'Jovita' } };
  render(<MobileServiceJobPanel job={done} onClose={jest.fn()} onSaved={jest.fn()} />);
  expect(screen.getByText(/Jovita ·.*14:35.*Cancún/)).toBeInTheDocument();
  expect(screen.getByLabelText('Notas del servicio')).toBeDisabled();
  expect(screen.queryByText('Guardar')).not.toBeInTheDocument();
  expect(screen.queryByText('Reabrir servicio')).not.toBeInTheDocument();
});

test('only admin sees the reopening control', async () => {
  api.patch.mockResolvedValue({ data: { job } }); const saved = jest.fn();
  render(<MobileServiceJobPanel job={{ ...job, status: 'done' }} isAdmin onClose={jest.fn()} onSaved={saved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reabrir servicio' }));
  fireEvent.click(screen.getByText('Guardar'));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(api.patch).toHaveBeenCalledWith('/api/mobile/service-jobs/12', { workerNotes: '', complete: false, reopen: true });
});

test('legacy completed jobs do not invent an actor or date', () => {
  expect(formatServiceJobCompletion({ status: 'done' })).toBe('Fecha y autor de finalización no registrados');
});

test('the completer revises only notes on a done job', async () => {
  api.patch.mockResolvedValue({});
  const saved = jest.fn();
  render(<MobileServiceJobPanel job={{ ...job, status: 'done', canEditNotes: true }} onClose={jest.fn()} onSaved={saved} />);
  fireEvent.change(screen.getByLabelText('Notas del servicio'), { target: { value: ' Revised ' } });
  fireEvent.click(screen.getByText('Guardar'));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(api.patch).toHaveBeenCalledWith('/api/mobile/service-jobs/12', { workerNotes: 'Revised' });
});
