import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import HKCleaningsRecon from './HKCleaningsRecon';
import api from '../api';

jest.mock('../api', () => ({ get: jest.fn(), put: jest.fn(), post: jest.fn() }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <div>{stickyHeader}{children}</div>);
jest.mock('../components/common/AppDrawer', () => () => null);
jest.mock('../components/forms/HKCleaningsEditFormRHF', () => () => null);
jest.mock('../components/drawers/HKReconMonthNotesDrawer', () => () => null);
jest.mock('../components/layout/components/YearMonthPicker', () => () => <span>Month picker</span>);

function setup(city, status = 'done', laundry = '0.00', report = 'reported', mount = true, amounts = {}) {
  let row = { id: 42, hk_cleaning_id: 42, unit_id: 1, unit_name: 'Synthetic Unit', city,
    service_date: '2026-11-23', status, report_status: report,
    display_status: null, cleaning_cost: '300.00', laundry_cost: laundry, charged_cost: '900.00', ...amounts };
  api.get.mockImplementation(async (url) => ({ data: { data: url.startsWith('/api/hk-reconcile?') ? [row] : [] } }));
  api.put.mockImplementation(async (_url, payload) => {
    row = { ...row, ...payload, status: payload.row_status === 'reported' ? 'done' : payload.row_status,
      display_status: payload.row_status, report_status: payload.report_status };
    return { data: { ok: true, updated: row } };
  });
  api.put.mockClear();
  if (mount) return render(<HKCleaningsRecon />);
}
const getRow = () => screen.getByText('Synthetic Unit').closest('tr');

test.each(['Tulum', 'Playa del Carmen'])('confirms cancellation and retains the %s row', async (city) => {
  setup(city);
  await screen.findByText('Synthetic Unit');
  fireEvent.mouseDown(within(getRow()).getByRole('combobox'));
  expect(screen.getAllByRole('option').at(-1)).toHaveTextContent('Cancelled');
  fireEvent.click(screen.getByRole('option', { name: 'Cancelled' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }));
  await waitFor(() => expect(within(getRow()).getByRole('combobox')).toHaveTextContent('Cancelled'));
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(within(getRow()).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/42?'), expect.objectContaining({ row_status: 'cancelled' })));
});

test.each(['Tulum', 'Playa del Carmen'])('filters cancelled %s rows and reopens them to Pending', async (city) => {
  setup(city, 'cancelled');
  await screen.findByText('Synthetic Unit');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  expect(screen.getAllByRole('option').at(-1)).toHaveTextContent('Cancelled');
  fireEvent.click(screen.getByRole('option', { name: 'Cancelled' }));
  expect(getRow()).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'All' }));
  fireEvent.mouseDown(within(getRow()).getByRole('combobox', { hidden: true }));
  fireEvent.click(screen.getByRole('option', { name: 'Pending' }));
  fireEvent.click(within(getRow()).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenLastCalledWith(expect.stringContaining('/42?'), expect.objectContaining({ row_status: 'pending' })));
  await waitFor(() => expect(within(getRow()).getByRole('combobox')).toHaveTextContent('Pending'));
});

test.each(['0.00', '73.25'])('Playa saves Paid while preserving separate laundry of %s', async (laundry) => {
  setup('Playa del Carmen', 'done', laundry, 'pending');
  await screen.findByText('Synthetic Unit');
  const row = within(getRow());
  expect(row.queryByRole('textbox', { name: 'Laundry' })).toBeNull();
  if (laundry === '73.25') expect(row.getByText('73,25 MXN')).toBeVisible();
  const paid = row.getByRole('textbox', { name: 'Paid' });
  fireEvent.change(paid, { target: { value: '400' } });
  fireEvent.blur(paid);
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/api/hk-reconcile/42?'),
    expect.objectContaining({ cleaning_cost: '400', laundry_cost: laundry })));
});

test.each([null, '0.00', '73.25'])('Reported Playa laundry (%s) is editable with manual save', async initial => {
  setup('Playa del Carmen', 'done', initial);
  await screen.findByText('Synthetic Unit');
  const row = within(getRow());
  const laundry = row.getByRole('textbox', { name: 'Laundry' });
  expect(laundry).toHaveValue(initial ?? '');
  fireEvent.change(laundry, { target: { value: '42.50' } });
  fireEvent.blur(laundry);
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(row.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/api/hk-reconcile/42?'),
    expect.objectContaining({ row_status: 'reported', laundry_cost: '42.50' })));
});

test('Tulum accepts a separate laundry cost in MXN', async () => {
  setup('Tulum', 'pending', null, 'pending');
  await screen.findByText('Synthetic Unit');
  const laundry = within(getRow()).getByRole('textbox', { name: 'Laundry' });
  fireEvent.change(laundry, { target: { value: '42.50' } });
  fireEvent.blur(laundry);
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/api/hk-reconcile/42?'),
    expect.objectContaining({ laundry_cost: '42.50', cleaning_cost: '300.00' })));
});

test.each([
  ['pending', 'pending', 'reported'], ['done', 'pending', 'reported'],
  ['done', 'needs_review', 'needs_review'], ['done', 'reported', 'reported'],
  ['cancelled', 'pending', 'pending'],
])('a Tulum Paid edit respects %s / %s', async (status, report, expected) => {
  setup('Tulum', status, '0.00', report);
  await screen.findByText('Synthetic Unit');
  const paid = within(getRow()).getByRole('textbox', { name: 'Paid' });
  fireEvent.change(paid, { target: { value: '350' } });
  fireEvent.blur(paid);
  if (report !== 'pending' || status === 'cancelled') {
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(within(getRow()).getByRole('button', { name: 'Save changes' }));
  }
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/42?'),
    expect.objectContaining({ report_status: expected })));
});

test('Tulum offers all five workflow statuses and saves Done explicitly', async () => {
  setup('Tulum', 'pending', '0.00', 'pending');
  await screen.findByText('Synthetic Unit');
  fireEvent.mouseDown(within(getRow()).getByRole('combobox'));
  expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(
    ['Pending', 'Done', 'Reported', 'Needs Review', 'Cancelled']);
  fireEvent.click(screen.getByRole('option', { name: 'Done' }));
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(within(getRow()).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/42?'), expect.objectContaining({ row_status: 'done', previous_status: 'pending' })));
});

test('Tulum holds a partial cost until manual reporting and saving', async () => {
  setup('Tulum', 'pending', null, 'pending');
  await screen.findByText('Synthetic Unit');
  const row = within(getRow());
  const paid = row.getByRole('textbox', { name: 'Paid' });
  fireEvent.change(paid, { target: { value: '310' } });
  fireEvent.blur(paid);
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.mouseDown(row.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: 'Reported' }));
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(row.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringContaining('/42?'),
    expect.objectContaining({ row_status: 'reported', laundry_cost: null })));
});

test('filters count changed fields and let the user keep or discard notes and costs', async () => {
  setup('Tulum');
  await screen.findByText('Synthetic Unit');
  const row = within(getRow());
  fireEvent.change(row.getByRole('textbox', { name: 'Paid' }), { target: { value: '350' } });
  fireEvent.change(row.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Receipt checked' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Total above Charged' }));
  expect(screen.getByText(/2 unsaved changes/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(row.getByDisplayValue('Receipt checked')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Total above Charged' }));
  fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Total above Charged' }));
  expect(within(getRow()).getByRole('textbox', { name: 'Notes' })).toHaveValue('');
  expect(api.put).not.toHaveBeenCalled();
});

test('a saved note reopens for inline editing after reload', async () => {
  const view = setup('Tulum');
  await screen.findByText('Synthetic Unit');
  const note = within(getRow()).getByRole('textbox', { name: 'Notes' });
  fireEvent.focus(note);
  fireEvent.change(note, { target: { value: 'Receipt checked' } });
  fireEvent.click(within(getRow()).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(within(getRow()).getByRole('button', { name: 'Save changes' })).toBeDisabled());
  view.unmount();
  render(<HKCleaningsRecon />);
  await screen.findByText('Synthetic Unit');
  const saved = within(getRow()).getByRole('textbox', { name: 'Notes' });
  expect(saved).toHaveValue('Receipt checked');
  fireEvent.focus(saved);
  fireEvent.change(saved, { target: { value: 'Revised receipt' } });
  expect(within(getRow()).getByRole('button', { name: 'Save changes' })).toBeEnabled();
});

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });

test('route navigation can be cancelled or continued with the outstanding edit count', async () => {
  const { createMemoryRouter, Link, RouterProvider, useBlocker } = require('react-router-dom');
  setup('Tulum', 'done', null, 'reported', false);
  const router = createMemoryRouter([
    { path: '/', element: <><Link to="/next">Next page</Link><HKCleaningsRecon useRouteGuard={useBlocker} /></> },
    { path: '/next', element: <h1>Destination</h1> },
  ]);
  render(<RouterProvider router={router} />);
  await screen.findByText('Synthetic Unit');
  fireEvent.change(within(getRow()).getByRole('textbox', { name: 'Notes' }), { target: { value: 'Draft' } });
  fireEvent.click(screen.getByRole('link', { name: 'Next page' }));
  expect(await screen.findByText(/1 unsaved change\./)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Next page' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Proceed' }));
  expect(await screen.findByRole('heading', { name: 'Destination' })).toBeVisible();
  expect(api.put).not.toHaveBeenCalled();
});

test.each(['Tulum', 'Playa del Carmen'])('a %s cleaning can match both warnings', async city => {
  setup(city, 'done', '100.00', 'reported', true, { cleaning_cost: '350', charged_cost: '400', expected_cost: '300' });
  await screen.findByText('Synthetic Unit');
  expect(within(getRow()).queryByText(/above normal/i)).not.toBeInTheDocument();
  expect(within(getRow()).getByText('-50,00')).toBeVisible();
  for (const name of ['Total above Charged', 'Paid above normal']) {
    fireEvent.click(screen.getByRole('button', { name }));
    expect(getRow()).toBeVisible();
  }
});

test.each(['Paid', 'Laundry'])('%s clears only an existing zero on focus', async label => {
  setup('Tulum', 'done', '0.00', 'reported', true, { cleaning_cost: '0.00' });
  await screen.findByText('Synthetic Unit');
  const row = within(getRow());
  const input = row.getByRole('textbox', { name: label });
  fireEvent.focus(input);
  expect(input).toHaveValue('');
  fireEvent.blur(input);
  expect(input).toHaveValue('0.00');
  expect(row.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '0' } });
  expect(input).toHaveValue('0');
  fireEvent.change(input, { target: { value: '25.50' } });
  fireEvent.blur(input);
  fireEvent.focus(input);
  expect(input).toHaveValue('25.50');
});
