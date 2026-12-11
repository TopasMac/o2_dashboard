// The monthly report supplies booking-slice commissions and separate O2 ledger postings.
export function summarizeHausin(report) {
  const cities = report.commissionByCityUnits || [];
  const commission = cities.reduce((sum, city) => sum + city.units.reduce((n, u) => n + u.amount, 0), 0);
  const credits = new Map();
  const debits = new Map();
  function add(groups, name, item) {
    if (!groups.has(name)) groups.set(name, { name, total: 0, items: [] });
    const group = groups.get(name);
    group.items.push(item);
    group.total += Number(item.amount);
  }
  for (const tx of report.transactions || []) {
    const type = String(tx.type).trim().toLowerCase();
    let name = tx.category_name || 'Uncategorized';
    if ((tx.direction ?? type) === 'income' || ['in', 'ingreso', 'abono'].includes(type)) {
      if (name === 'Servicios Externos' && /^Servicio Shuttle\b/i.test(tx.description || '')) name = 'Shuttle';
      add(credits, name, tx);
    } else if (['gasto', 'expense', 'egreso', 'out'].includes(type)) {
      add(debits, name, tx);
    }
  }
  for (const row of report.employeeLedger || []) {
    if (!['advance', 'salary'].includes(row.type)) continue;
    add(debits, 'HR', {
      ledgerId: row.id, date: row.entry_date, amount: row.amount,
      description: [row.employee_shortname, row.type === 'advance' ? 'Advance' : 'Salary'].filter(Boolean).join(' · '),
    });
  }
  const ranked = groups => Array.from(groups.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const incomeGroups = ranked(credits);
  const expenseGroups = ranked(debits);
  const income = report.financialTotals?.income ?? incomeGroups.reduce((sum, g) => sum + g.total, commission);
  const expenses = report.financialTotals?.expenses ?? expenseGroups.reduce((sum, g) => sum + g.total, 0);
  const net = income - expenses;
  return { cities, commission, incomeGroups, expenseGroups, income, expenses, net, margin: income ? net / income * 100 : null };
}
