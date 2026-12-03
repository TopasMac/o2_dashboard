// Table options come from transaction history: inactive entries here already have a record.
export function eligibleHKTransactionUnitNames(transactions) {
  return [...new Set((transactions || [])
    .filter((row) => ['active', 'inactive'].includes(String(row.unitStatus ?? row.unit?.status ?? '').trim().toLowerCase()))
    .map((row) => row.unitName)
    .filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}
