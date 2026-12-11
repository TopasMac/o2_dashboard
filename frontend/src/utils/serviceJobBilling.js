export const SERVICE_JOB_BILL_TO = Object.freeze({
  CLIENT: 'Client',
  GUEST: 'Guest',
  HOUSEKEEPERS: 'Housekeepers',
  OWNERS2: 'Owners2',
});

export function serviceJobCostCentre(city, target) {
  const normalized = String(city || '').trim().toLowerCase();
  const suffix = normalized === 'tulum' ? 'Tulum'
    : ['playa', 'playa del carmen'].includes(normalized) ? 'Playa' : 'General';
  return `${target === 'Owners2' ? 'Owners2' : 'HK'}_${suffix}`;
}

export const SHUTTLE_CATEGORY_ID = 23;

export function isShuttleAllocation(job, line) {
  return Number(job?.category?.id) === SHUTTLE_CATEGORY_ID && (!line || line.lineType === 'shuttle');
}

export function allocationLabel(line) {
  if (line.lineType === 'shuttle') return `Shuttle · ${line.transactionCode ?? 'Break-even'}`;
  return `${line.lineType === 'equipment' ? 'Equipment' : 'Labour'} · ${line.transactionCode}`;
}
