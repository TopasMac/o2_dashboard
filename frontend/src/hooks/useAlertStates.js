import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api';

const LEGACY_KEY = 'dashboard:dismissedAlerts';
const CHANGE_EVENT = 'hausin:alert-states-changed';
export const isServiceAlert = (alert) => String(alert?.type || '').startsWith('service-payment-');
export const usesSharedAlertState = (alert) => isServiceAlert(alert) || alert?.type === 'booking-ical-conflict';

// Missing-payment identities survive due-soon -> overdue escalation. Never infer
// a mismatch fingerprint from an old ID: match that ID to a current server alert.
export function legacyServiceKeys(alerts, storage = localStorage) {
  let ids;
  try { ids = JSON.parse(storage.getItem(LEGACY_KEY) || '[]'); } catch { return []; }
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.flatMap((id) => {
    if (typeof id !== 'string') return [];
    const missing = id.match(/^service-(?:overdue|due-soon)-(cfe|hoa|internet|water)-([1-9][0-9]*)-([0-9]{4})(0[1-9]|1[0-2])$/);
    if (missing) return [`service-payment:missing:${missing[1]}:${missing[2]}:${missing[3]}-${missing[4]}`];
    const fallback = id.match(/^(cfe|internet|hoa|water)-missing-([1-9][0-9]*)-([0-9]{4}-(?:0[1-9]|1[0-2]))$/);
    if (fallback) return [`service-payment:missing:${fallback[1]}:${fallback[2]}:${fallback[3]}`];
    const current = alerts.find((a) => a.id === id && isServiceAlert(a));
    return current?.occurrenceKey ? [current.occurrenceKey] : [];
  }))];
}

export function legacyConflictKeys(alerts, storage = localStorage) {
  let ids;
  try { ids = JSON.parse(storage.getItem(LEGACY_KEY) || '[]'); } catch { return []; }
  if (!Array.isArray(ids)) return [];
  return [...new Set(alerts.filter((alert) => alert.type === 'booking-ical-conflict'
    && String(alert.bookingSource || '').toLowerCase() === 'private'
    && alert.conflictType === 'date_mismatch'
    && !alert.icalCheckIn && !alert.eventDtStart && !alert.icalCheckOut && !alert.eventDtEnd
    && alert.occurrenceKey && ids.includes(alert.id)).map((alert) => alert.occurrenceKey))];
}

export default function useAlertStates(sourceAlerts) {
  const [states, setStates] = useState({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const sequence = useRef(0);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const { data } = await api.get('/api/alert-states');
      if (alive.current && request === sequence.current) {
        setStates(data.states || {});
        setReady(true);
        setError(null);
      }
    } catch {
      if (alive.current && request === sequence.current) {
        setError('No se pudieron cargar los descartes guardados. Vuelve a intentarlo.');
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener(CHANGE_EVENT, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive.current = false;
      sequence.current += 1;
      window.removeEventListener(CHANGE_EVENT, refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const mark = useCallback(async (keys, action) => {
    try {
      // Each batch is idempotent; a partially completed legacy import is safe to retry.
      for (let i = 0; i < keys.length; i += 200) {
        const { data } = await api.post('/api/alert-states', { action, keys: keys.slice(i, i + 200) });
        sequence.current += 1;
        if (alive.current) {
          setStates((previous) => ({ ...previous, ...data.states }));
          setReady(true);
          setError(null);
        }
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
      return true;
    } catch {
      if (alive.current) setError('No se pudo guardar el descarte. El aviso sigue activo; vuelve a intentarlo.');
      return false;
    }
  }, []);

  const legacyKeys = [...legacyServiceKeys(sourceAlerts), ...legacyConflictKeys(sourceAlerts)]
    .filter((key) => !states[key]?.dismissedAt);
  const importLegacy = useCallback(async () => {
    if (!legacyKeys.length || !window.confirm(`Importar ${legacyKeys.length} descartes de este navegador a tu cuenta actual? Si el navegador fue compartido, podrían pertenecer a otra persona. Los conflictos se descartan tal como aparecen ahora; sus fechas podrían haber cambiado desde el descarte anterior.`)) return false;
    return mark(legacyKeys, 'dismiss');
  }, [legacyKeys, mark]);

  return { states, ready, error, refresh, mark, legacyCount: legacyKeys.length, importLegacy };
}
