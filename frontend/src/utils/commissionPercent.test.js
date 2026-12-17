import { formatCommissionPercent } from './formatters';

test.each([
  [15.488, '15.49%'],
  ['15.488', '15.49%'],
  [18.5, '18.5%'],
  [20, '20%'],
  [0, '0%'],
  [null, ''],
])('formats commission %s for display', (rate, expected) => {
  expect(formatCommissionPercent(rate)).toBe(expected);
});
