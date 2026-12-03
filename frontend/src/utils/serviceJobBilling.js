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
