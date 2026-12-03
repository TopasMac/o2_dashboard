import { eligibleHKTransactionUnitNames } from './hkTransactionFilters';

test('unit filter keeps Active and historical Inactive units but excludes Alor and other statuses', () => {
  const records = [
    { unitName: 'Amira_114', unitStatus: 'Alor' },
    { unitName: 'Amira_114', unitStatus: 'Alor' },
    { unitName: 'Active unit', unitStatus: 'Active' },
    { unitName: 'Inactive historical unit', unitStatus: 'Inactive' },
    { unitName: 'Inactive historical unit', unitStatus: 'Inactive' },
    { unitName: 'Other status unit', unitStatus: 'Prospect' },
    { unitName: 'Unknown status unit', unitStatus: null },
    { unitName: 'HK alias', unitStatus: ' active ' },
    { unitName: 'Nested status unit', unit: { status: 'Inactive' } },
  ];
  expect(eligibleHKTransactionUnitNames(records)).toEqual(['Active unit', 'HK alias', 'Inactive historical unit', 'Nested status unit']);
  expect(records).toHaveLength(9);
});
