import { softwareTransaction } from './softwareTransaction';

test('uses calendar month end and only prefills MXN amounts', () => {
  const bill = softwareTransaction({ provider: 'AWS', billing_period: 'February 2028', summary: '$150.00 USD' });
  expect(bill.defaults.date).toBe('2028-02-29');
  expect(bill.defaults.amount).toBeUndefined();
  expect(bill.billUrl).toMatch(/year=2028&month=2$/);
});

test('does not invent a period or link for unknown formats', () => {
  const bill = softwareTransaction({ provider: 'AWS', billing_period: 'December 2026&bad=true' });
  expect(bill.defaults.date).toBeUndefined();
  expect(bill.billUrl).toBeUndefined();
  expect(softwareTransaction({ provider: 'Microsoft' })).toEqual({ defaults: {} });
});
