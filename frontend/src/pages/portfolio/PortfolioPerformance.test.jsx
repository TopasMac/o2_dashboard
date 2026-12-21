import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import theme from '../../theme';
import PortfolioPerformance from './PortfolioPerformance';
jest.mock('../../api', () => ({
  get: async () => {
    const units = ['Veranto 209', 'Palma 301', 'Ceiba 14', 'Luna 15'].map((name, id) => ({
      name,
      id,
      city: 'Playa del Carmen',
      type: '2 Bdr',
      start: id === 0 ? null : '2025-01-01',
      Water: 1,
      Internet: 1,
      CFE: 1,
    }));
    return {
      data: {
        units,
        through: '2025-12-31',
        stays: units.map(({ id }) => ({
          unit_id: id,
          arrival: '2025-01-01',
          departure: '2025-01-03',
          channel: 'Airbnb',
          kind: 'guest',
          rate: [1200, 1300, 1500, 800][id],
          base: 1500,
          commission: 300,
        })),
        bills: ['Water', 'CFE', 'Internet'].map((service) => ({
          unit_id: 1,
          month: '2025-01',
          service,
          amount: 300,
        })),
      },
    };
  },
}));
jest.mock(
  '../../components/layout/PageScaffold',
  () =>
    ({ children }) =>
      children,
);

test('switches period controls, supports multiple units and resets preview inputs', async () => {
  render(
    <ThemeProvider theme={theme}>
      <PortfolioPerformance />
    </ThemeProvider>,
  );
  await screen.findByText('Summary');
  const period = screen.getByLabelText('Period');
  expect(screen.getByLabelText('Unit type')).toHaveValue('All types');
  fireEvent.change(period, { target: { value: 'Custom period' } });
  expect(screen.getByLabelText('From')).toHaveAttribute('type', 'month');
  expect(screen.getByLabelText('To')).toHaveAttribute('type', 'month');
  fireEvent.change(period, { target: { value: 'Last 12 months' } });
  const through = screen.getByLabelText('Through month');
  expect(through).toHaveAttribute('max', '2025-12');
  fireEvent.change(through, { target: { value: '2026-06' } });
  expect(through).toBeInvalid();
  expect(screen.getByRole('status')).toHaveTextContent(/Through month.*2025-12/);
  expect(screen.queryByText('Summary')).not.toBeInTheDocument();
  fireEvent.change(through, { target: { value: '2025-12' } });
  expect(through).toBeValid();
  expect(screen.getByText('Summary')).toBeVisible();
  const input = screen.getByLabelText('Unit');
  expect(input).toHaveValue('All units');
  fireEvent.click(input);
  const menu = within(screen.getByRole('dialog'));
  fireEvent.click(menu.getByLabelText('Select all'));
  expect(input).toHaveValue('0 of 4 units');
  const search = menu.getByLabelText('Search units');
  function selectUnit(name) {
    fireEvent.change(search, { target: { value: name } });
    fireEvent.click(menu.getByLabelText(name));
  }
  selectUnit('Veranto 209');
  expect(input).toHaveValue('Veranto 209');
  selectUnit('Palma 301');
  expect(input).toHaveValue('2 of 4 units');
  expect(menu.getByLabelText('Select all')).toHaveAttribute('data-indeterminate', 'true');
  fireEvent.keyDown(search, { key: 'Escape' });
  fireEvent.click(screen.getByText('Reset filters'));
  expect(period).toHaveValue('Calendar year');
  expect(screen.getByLabelText('Year')).toHaveValue('2025');
  expect(screen.queryByText(/Export Excel|Download PDF|Compare by|Columns ▾/)).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Estimated management start/)).toBeVisible();
});
test('renders monthly summary and sorts unit metrics numerically', async () => {
  render(
    <ThemeProvider theme={theme}>
      <PortfolioPerformance />
    </ThemeProvider>,
  );
  await screen.findByText('Summary');
  const [months, channels, units] = screen.getAllByRole('table');
  expect(months.tBodies[0].rows).toHaveLength(13);
  expect(channels.tBodies[0].rows).toHaveLength(2);
  const adr = within(units).getByText('ADR');
  fireEvent.click(adr);
  expect(units.tBodies[0].rows[0]).toHaveTextContent('Luna 15');
  fireEvent.click(adr);
  expect(units.tBodies[0].rows[0]).toHaveTextContent('Ceiba 14');
});

test('switches earnings models and selects comparable service costs', async () => {
  render(
    <ThemeProvider theme={theme}>
      <PortfolioPerformance />
    </ThemeProvider>,
  );
  await screen.findByText('Summary');
  const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const utilities = screen.getByText('Estimated Monthly Utilities');
  expect(utilities).toHaveTextContent('Select a city and unit type');
  change('City', 'Playa del Carmen');
  fireEvent.click(screen.getByLabelText('Unit type'));
  const menu = within(screen.getByRole('dialog'));
  fireEvent.click(menu.getByLabelText('Studio'));
  expect(utilities).toHaveTextContent('Select a city and unit type');
  fireEvent.click(menu.getByLabelText('1 Bedroom'));
  fireEvent.keyDown(menu.getByLabelText('Search types'), { key: 'Escape' });
  expect(screen.getByLabelText('Unit type')).toHaveValue('2 Bedrooms');
  await screen.findAllByRole('table');
  expect(utilities).toHaveTextContent('$900 per unit');
  expect(screen.getByText('Water')).not.toBeVisible();
  fireEvent.click(utilities);
  expect(screen.getByText('Water')).toBeVisible();
  expect(screen.getAllByText(/1 unit · 1 covered/)).toHaveLength(3);
  const summary = () => screen.getByRole('row', { name: /^Summary/ }).textContent;
  const initial = summary();
  const toggle = screen.getByText('Earnings model');
  expect(screen.getByLabelText('Commission (%)')).not.toBeVisible();
  expect(toggle).toHaveTextContent('74.4% of unit revenue');
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Commission (%)')).toBeVisible();
  change('Commission (%)', '10');
  expect(toggle).toHaveTextContent('83.7% of unit revenue');
  expect(summary()).not.toBe(initial);
  change('Owner earnings model', 'Historical earnings');
  expect(screen.queryByLabelText('Commission (%)')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveTextContent('Historical earnings');
  expect(screen.getByLabelText('Owner earnings model')).not.toBeVisible();
  const historical = summary();
  expect(historical).not.toBe(initial);
  fireEvent.click(screen.getByLabelText('Water'));
  expect(summary()).not.toBe(historical);
  fireEvent.click(utilities);
  expect(utilities).toHaveTextContent('$600 per unit');
  expect(screen.getByText('Water')).not.toBeVisible();
  change('Period', 'Custom period');
  change('From', '2025-02');
  expect(utilities).toHaveTextContent('No data');
  expect(screen.getByLabelText('CFE')).toBeDisabled();
  expect(screen.getByLabelText('CFE')).not.toBeChecked();
  change('From', '2025-01');
  expect(screen.getByLabelText('CFE')).toBeChecked();
  expect(screen.getByLabelText('Water')).not.toBeChecked();
  fireEvent.click(screen.getByText('Reset filters'));
  expect(screen.getByLabelText('Commission (%)')).toHaveValue(20);
});

test('data notes and warnings start collapsed and toggle together', async () => {
  render(
    <ThemeProvider theme={theme}>
      <PortfolioPerformance />
    </ThemeProvider>,
  );
  const toggle = await screen.findByText('Data notes and warnings');
  const notes = screen.getByText(/MXN · Cutoff/);
  const warning = screen.getByText(/estimated starts/);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByText('Earnings model'));
  expect(screen.getByLabelText('Commission (%)')).toBeVisible();
  expect(notes).not.toBeVisible();
  expect(warning).not.toBeVisible();
  fireEvent.click(toggle);
  expect(notes).toBeVisible();
  expect(warning).toBeVisible();
  expect(screen.getByLabelText('Commission (%)')).toBeVisible();
  fireEvent.click(toggle);
  expect(warning).not.toBeVisible();
});
