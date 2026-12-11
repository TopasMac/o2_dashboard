export const SERVICE_JOB_STATUS_COLORS = { pending: '#D4A017', done: '#1E6F68', cancelled: '#C62828', allocated: '#1565C0' };

export function formatServiceJobCompletionCell(job) {
  if (job.status !== 'done' || !job.doneAt) return '-';
  const date = new Date(job.doneAt);
  if (Number.isNaN(date.getTime())) return '-';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Cancun', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  const actor = job.doneBy?.isAdmin ? 'Admin' : job.doneBy?.name;
  return `${parts.day}-${parts.month}-${parts.year}, ${parts.hour}:${parts.minute}${actor ? ` (${actor})` : ''}`;
}

export function providerServesUnit(provider, unit) {
  if (!unit) return false;
  const area = String(provider?.area || '').trim().toLowerCase();
  const city = String(unit.city || '').trim().toLowerCase();
  return area === 'both' || (['playa', 'playa del carmen'].includes(city) && area === 'playa')
    || (city === 'tulum' && area === 'tulum');
}
