import { summarizeHausin } from './hausinResults';

test('reconciles commission, signed Shuttle postings, uncategorized expenses and payroll', () => {
  const result = summarizeHausin({
    commissionByCityUnits: [{ city: 'Tulum', units: [{ amount: 100 }] }],
    slices: [{ o2_commission_in_month: 100 }],
    transactions: [
      { type: 'Ingreso', category_name: 'Shuttle', cost_centre: 'Owners2_Tulum', amount: 15 },
      { type: 'Gasto', category_name: 'Shuttle', amount: 5 },
      { type: 'Egreso', amount: 2 },
    ],
    employeeLedger: [{ type: 'salary', amount: 70 }, { type: 'advance', amount: 3 }],
  });
  expect(result.income).toBe(115);
  expect(result.expenses).toBe(80);
  expect(result.net).toBe(35);
  expect(result.margin).toBeCloseTo(35 / 115 * 100);
  expect(result.expenseGroups.map(g => [g.name, g.total])).toEqual([['HR', 73], ['Shuttle', 5], ['Uncategorized', 2]]);
});
test('zero income leaves margin undefined', () => {
  expect(summarizeHausin({}).margin).toBeNull();
});
