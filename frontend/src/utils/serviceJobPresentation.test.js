import { formatServiceJobCompletionCell, providerServesUnit } from './serviceJobPresentation';

test('renders Cancun date/time and the actual completion actor', () => {
  expect(formatServiceJobCompletionCell({ status: 'done', doneAt: '2026-12-03T19:20:00Z', doneBy: { name: 'Jovita', isAdmin: false } })).toBe('03-12-2026, 14:20 (Jovita)');
});
test('renders Admin without the account name', () => {
  expect(formatServiceJobCompletionCell({ status: 'done', doneAt: '2026-12-04T04:20:00Z', doneBy: { name: 'Admin · Synthetic account', isAdmin: true } })).toBe('03-12-2026, 23:20 (Admin)');
});
test.each([
  { status: 'pending', doneAt: '2026-12-03T19:20:00Z' },
  { status: 'cancelled' }, { status: 'done', doneAt: null }, { status: 'done', doneAt: 'invalid' },
])('does not invent completion data for %j', (job) => {
  expect(formatServiceJobCompletionCell(job)).toBe('-');
});


test.each([
  ['Playa del Carmen', 'Playa', true], ['Playa del Carmen', 'Tulum', false], ['Playa del Carmen', 'Both', true],
  ['Tulum', 'Playa', false], ['Tulum', 'Tulum', true], ['Tulum', 'Both', true],
])('provider coverage for %s / %s is %s', (city, area, allowed) => {
  expect(providerServesUnit({ area }, { city })).toBe(allowed);
});
test('provider cannot be selected without a unit', () => {
  expect(providerServesUnit({ area: 'Both' }, null)).toBe(false);
});
