import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import api from '../api';
import theme from '../theme';
import Units from './Units';
import { checklistState, guideTotals } from './unitOverview/listingChecklist';

jest.mock('react-router-dom', () => {
  Object.assign(global, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../api', () => ({ get: jest.fn() }));
jest.mock('../components/common/DocumentPreview', () => () => null);
jest.mock('../components/layout/PageScaffold', () => ({ stickyHeader, children }) => <>{stickyHeader}{children}</>);
jest.mock('../components/common/AppDrawer', () => () => null);
jest.mock('../components/forms/UnitNewFormRHF', () => () => null);
jest.mock('../components/forms/UnitEditFormRHF', () => () => null);
jest.mock('./photoLibrary', () => ({ api: '/media', Photo: ({ path }) => <span data-testid="thumbnail">{path}</span> }));

test('counts guide tasks, optional code, pending removals, reviews and fee changes like the editor', () => {
  const checks = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['field:' + i, true]));
  const keys = ['photo:a','cover:a'];
  for (const key of keys) Object.assign(checks, { [key + ':0']: true, [key + ':1']: true });
  expect(guideTotals(keys, checks, false)).toEqual({ done: 11, total: 11 });
  const guide = guideTotals(keys, checks, true);
  expect(guide).toEqual({ done: 12, total: 12 });
  const saved = { availability: true, cleaning: '25', outbound: true, pricing: true, hosts: true, messages: true };
  const setup = { private_ical_enabled: true, airbnb_ical: true, last_success: true, export_ready: true };
  expect(checklistState(saved, setup, 25, guide).done).toBe(8);
  expect(checklistState(saved, setup, 35, guide).done).toBe(7);
  const pending = guideTotals(keys, { ...checks, 'photo:old:0': true, 'review:cover': true }, true);
  expect(pending).toEqual({ done: 12, total: 14 });
  expect(checklistState(saved, setup, 25, pending).done).toBe(7);
});

test('toolbar filters connected units independently of setup, thumbnails link to pictures and alerts count private rooms', async () => {
  const units = [{ id: 1, unit_name: 'Suite_A', city: 'Tulum', cfe: true, type: 'Studio', status: 'Active' },
    { id: 2, unit_name: 'Suite_B', city: 'Playa', status: 'Active' }];
  const a = { setup: { private_ical_enabled: true, airbnb_ical: true }, photoIds: ['a'], checks: {}, thumbnail: 'a' };
  localStorage.setItem('hausin:listing:v1:checklist:1', '{"hosts":true}');
  api.get.mockImplementation(async url => ({ data: url.endsWith('/warnings')
    ? { 1: { areas: 1, sections: [], missingRooms: ['Kitchen'] } }
    : url.endsWith('table-summary') ? { 1: a, 2: { ...a, setup: {}, thumbnail: 'b', thumbnailCondoId: 7 } } : units }));
  render(<ThemeProvider theme={theme}><MemoryRouter><Units canManage /></MemoryRouter></ThemeProvider>);
  expect(await screen.findByRole('link', { name: 'Airbnb setup 1 of 8' })).toHaveAttribute('href', '/units/1/overview?tab=airbnb');
  expect(screen.getByText('/media/unit/1/a')).toBeVisible();
  expect(screen.getByText('/media/condo/7/b')).toBeVisible();
  expect(screen.getByRole('link', { name: '1 area missing photos' })).toHaveTextContent('1');
  expect(within(screen.getAllByRole('row')[0]).queryByRole('combobox')).toBeNull();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Airbnb' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Connected' }));
  expect(screen.queryByText('Suite_B')).toBeNull();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Setup' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Guide not started' }));
  expect(screen.getByText('Suite_A')).toBeVisible();
  fireEvent.click(screen.getByText('Clear Filters'));
  expect(screen.getByText('Suite_B')).toBeVisible();
  localStorage.clear();
});
