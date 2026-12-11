import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import api from '../../api';
import { FinancialChecks } from './FinancialChecks';

jest.mock('../../api', () => ({ get: jest.fn() }));
jest.mock('../../pages/ServiceJobs', () => ({ initialJob, onSaved }) =>
  <button onClick={() => onSaved({ ...initialJob, status: 'done' })}>Save edited job</button>);
jest.mock('../forms/AllocationDialog', () => ({ AllocationDialog: ({ onComplete }) =>
  <button onClick={() => onComplete({ id: 99 })}>Save allocation</button> }));
jest.mock('./CleaningReviewDrawer', () => ({ review, onSaved }) =>
  <button onClick={onSaved}>Save cleaning {review.id}</button>);

test('batch review keeps unfinished financial work, removes resolved jobs and retains the empty drawer', async () => {
  const pending = { id: 2, unit_name: 'Later unit', status: 'pending', date: '2026-11-29', description: 'Repair', assignee: 'Assigned provider' };
  const done = { id: 1, unit_name: 'Earlier unit', status: 'done', date: '2026-11-23', description: 'Delivery' };
  api.get.mockImplementation(async url => ({ data: url.endsWith('options') ? { allocationCategories: [] } : { job: { id: 2 } } }));
  const saved = jest.fn();
  const view = jobs => <ThemeProvider theme={theme}><FinancialChecks company="HausIn" month="2026-11" jobs={jobs} onSaved={saved} /></ThemeProvider>;
  const { rerender } = render(view([done, pending]));
  fireEvent.click(screen.getByRole('button', { name: /Service Jobs/ }));
  expect(screen.getByText('29-11-2026')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Review all (2)' }));
  let dialog = within(screen.getByRole('dialog', { name: 'Review Service Jobs' }));
  expect(dialog.getByText('November 2026 · HausIn')).toBeVisible();
  const [firstEdit] = dialog.getAllByRole('button', { name: 'Edit' });
  expect(dialog.getAllByText(/Later unit|Earlier unit/).map(el => el.textContent)).toEqual(['Later unit', 'Earlier unit']);
  expect(dialog.getAllByRole('button', { name: 'Allocate' })).toHaveLength(1);
  fireEvent.click(firstEdit);
  fireEvent.click(await screen.findByText('Save edited job'));
  expect(saved).toHaveBeenCalledTimes(1);
  rerender(view([{ ...pending, status: 'done' }]));
  dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('Review Service Jobs (1)')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Allocate' }));
  fireEvent.click(await screen.findByText('Save allocation'));
  rerender(view([]));
  expect(saved).toHaveBeenCalledTimes(2);
  expect(screen.getByText('No outstanding service jobs.')).toBeVisible();
  expect(screen.getByRole('button', { name: /Add another allocation/ })).toBeVisible();
});

test('cleaning review returns to the outstanding list until financial reporting is complete', async () => {
  const row = { id: 7, unit_name: 'Example', status: 'pending', date: '2026-11-03', city: 'Tulum' };
  const saved = jest.fn();
  const view = cleanings => <ThemeProvider theme={theme}><FinancialChecks company="Housekeepers" month="2026-11" cleanings={cleanings} onSaved={saved} /></ThemeProvider>;
  const { rerender } = render(view([row]));
  fireEvent.click(screen.getByRole('button', { name: /Cleanings/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Review all (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Review cleaning' }));
  fireEvent.click(screen.getByText('Save cleaning 7'));
  rerender(view([{ ...row, status: 'done' }]));
  expect(within(screen.getByRole('dialog')).getByText('Not reported')).toBeVisible();
  rerender(view([]));
  expect(screen.getByText('No outstanding cleanings.')).toBeVisible();
});
