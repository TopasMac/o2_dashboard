import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import HKResults from './HKResults';

jest.mock('../../api', () => ({ get: jest.fn(), put: jest.fn(), post: jest.fn(), patch: jest.fn() }));
jest.mock('../forms/HKTransactionNewFormRHF', () => () => null);
jest.mock('./CleaningReviewDrawer', () => ({ review, onClose }) => <div role="dialog">{review.city} {review.kind} {review.filter}<button onClick={onClose}>Close review</button></div>);

test('Cleaning Results shows Playa category balances and removes its HR deductions', () => {
  render(<HKResults report={{ summary: {
    playa_cleanings: { result: 85, categories: { 7: 70, 8: -10, 13: 25 }, counts: { 7: 13, 8: 5, 13: 0 }, fixed_hr_cost: 999 },
    tulum_cleanings: { result: 123, categories: { 7: 100, 8: 20, 13: 3 }, counts: { 7: 2, 8: 1, 13: 1 } },
  } }} />);
  const card = within(screen.getByRole('table', { name: 'hk cleaning results' }));
  for (const [label, amount] of [['Playa del Carmen', '85'], ['Limpiezas (13)', '70'], ['Limpiezas Extra (5)', '-10'], ['Blancos Extra', '25']]) {
    expect(card.getByText(label).closest('tr').textContent).toContain(amount);
  }
  expect(card.queryByText('Fixed HR cost (Cleaner)')).toBeNull();
  expect(card.queryByText('Laundry')).toBeNull();
  expect(card.getByText('Tulum').closest('tr').textContent).toContain('123');
  expect(card.getByText('Limpiezas (2)').closest('tr').textContent).toContain('100');
  expect(card.getByText('Limpiezas Extra (1)').closest('tr').textContent).toContain('20');
  expect(card.getByText('Blancos Extra (1)').closest('tr').textContent).toContain('3');
  expect(card.queryByText('Charged (cat 7 + 8 + 14)')).toBeNull();
  expect(card.queryByText('Paid (incl. laundry)')).toBeNull();
});

test('cleaning and service totals open combined review directly without dropdowns', () => {
  render(<HKResults yearMonth="2026-12" report={{ summary: {
    playa_cleanings: { warnings: { done_unreported: 3, pending: 5, jobs_done_unallocated: 2, jobs_pending: 4 } },
    tulum_cleanings: { warnings: { done_unreported: 1, pending: 7 } },
  } }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Playa del Carmen: Cleanings to review: 8' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Playa del Carmen cleanings all');
  fireEvent.click(screen.getByRole('button', { name: 'Close review' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tulum: Cleanings to review: 8' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Tulum cleanings all');
  fireEvent.click(screen.getByRole('button', { name: 'Close review' }));
  fireEvent.click(screen.getByRole('button', { name: 'Playa del Carmen: Services to review: 6' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Playa del Carmen services all');
  expect(screen.queryByRole('button', { name: 'Pending: 4' })).toBeNull();
});

test('All adds canonical cleaning figures once and matches the displayed category balances', () => {
  render(<HKResults report={{ summary: { cleanings: { checkout: 1000, checkout_paid: 300, owner: 800, owner_paid: 600 } } }} rows={[
    { id: 1, category_id: 7, category_name: 'Limpieza', charged: 900, paid: 100 },
    { id: 2, category_id: 8, category_name: 'Limpieza_extra', charged: 200, paid: 50 },
    { id: 3, category_id: 14, category_name: 'Laundry', charged: 0, paid: 20 },
    { id: 4, category_id: 2, category_name: 'Mantenimiento', charged: 120, paid: 100 },
  ]} />);
  const table = within(screen.getByRole('table', { name: 'hk by category' }));
  const all = table.getByText('All').closest('tr');
  expect(all).toHaveTextContent('1.000');
  expect(all).toHaveTextContent('1.920');
  expect(all).toHaveTextContent('920');
  expect(table.getByText('Limpiezas').closest('tr')).toHaveTextContent('900');
  expect(table.queryByText('Limpieza')).toBeNull();
});

test('Month result menu shows Playa and Tulum balances with HR deducted once', async () => {
  render(<HKResults report={{ summary: { balance: 7733 }, by_city: [
    { city: 'Playa del Carmen', balance: 6683 }, { city: 'Tulum', balance: 1050 },
  ], hr: { rows: [{ id: 1, type: 'salary', amount: 100, cost_centre: 'HK_Playa' }] } }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Month result' }));
  const menu = within(screen.getByRole('menu'));
  expect(menu.getByRole('menuitem', { name: /Playa del Carmen/ })).toHaveTextContent('6.583');
  expect(menu.getByRole('menuitem', { name: /Tulum/ })).toHaveTextContent('1.050');
  expect(menu.getByRole('menuitem', { name: /All/ })).toHaveTextContent('7.633');
  fireEvent.click(menu.getByRole('menuitem', { name: /Tulum/ }));
  expect(within(screen.getByRole('table', { name: 'hk summary' })).getByText('Month result: Tulum').closest('tr')).toHaveTextContent('1.050');
});
