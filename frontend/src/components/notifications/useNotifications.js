import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api';

const PAGE_SIZE = 25;
export const NOTIFICATION_POLL_MS = 10000;

function inboxVersion(data) {
  return [data.latest_id, data.total, data.unread_count, data.high_count].join(':');
}

export default function useNotifications(open, view) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [highCount, setHighCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [readError, setReadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState([]);
  const [arrivals, setArrivals] = useState([]);
  const latestSeen = useRef(null);
  const context = useRef({ open, view });
  context.current = { open, view };
  const alive = useRef(true);
  const sequence = useRef(0);
  const countSequence = useRef(0);
  const fetching = useRef(false);
  const page = useRef(0);
  const failedPage = useRef(1);
  const reading = useRef(new Set());
  const failedInquiryReads = useRef(new Set());
  const acting = useRef(new Set());
  const confirmedReads = useRef(new Map());
  const currentItems = useRef(items);
  currentItems.current = items;

  const loadedVersion = useRef(null);
  const refreshCount = useCallback(async (syncList = false) => {
    const listRequest = sequence.current;
    const request = ++countSequence.current;
    try {
      const { data } = await api.get('/api/notifications', { params: { view: 'active', page: 1, limit: PAGE_SIZE } });
      if (!alive.current || request !== countSequence.current) return;
      setUnreadCount(data.unread_count);
      // A read changes the unread count. Archiving an already-read row changes
      // only the total. Reconcile the loaded window without clearing the list.
      const canSync = () => syncList && context.current.open && context.current.view === 'active'
        && listRequest === sequence.current && page.current > 0 && !fetching.current
        && !reading.current.size && !acting.current.size;
      const version = inboxVersion(data);
      if (canSync() && version !== loadedVersion.current) {
        const pages = Math.max(1, Math.min(page.current, Math.ceil(data.total / PAGE_SIZE)));
        const snapshots = [data];
        for (let n = 2; n <= pages; n++) {
          const response = await api.get('/api/notifications', { params: { view: 'active', page: n, limit: PAGE_SIZE } });
          if (!alive.current || request !== countSequence.current || !canSync()) return;
          snapshots.push(response.data);
        }
        // A concurrent change can shift page boundaries. Retry on the next poll.
        if (snapshots.every(snapshot => inboxVersion(snapshot) === version)) {
          setItems(snapshots.flatMap(snapshot => snapshot.items));
          setTotal(data.total);
          setHighCount(data.high_count ?? 0);
          confirmedReads.current.clear();
          page.current = pages;
          loadedVersion.current = version;
        }
      } else {
        // Stripe details can change independently of the inbox counts.
        const pendingPages = new Set();
        currentItems.current.forEach((item, index) => {
          if (item.notification_type === 'payment_received' && !item.payload?.stripe_complete) {
            pendingPages.add(Math.floor(index / PAGE_SIZE) + 1);
          }
        });
        const updates = new Map();
        for (const pendingPage of pendingPages) {
          const selectedView = context.current.view;
          const snapshot = pendingPage === 1 && selectedView === 'active' ? data :
            (await api.get('/api/notifications', { params: { view: selectedView, page: pendingPage, limit: PAGE_SIZE } })).data;
          if (!alive.current || request !== countSequence.current) return;
          for (const item of snapshot.items) {
            if (item.notification_type === 'payment_received') updates.set(item.id, item.payload);
          }
        }
        if (updates.size) setItems(previous => previous.map(item =>
          updates.has(item.id) ? { ...item, payload: updates.get(item.id) } : item));
      }
      const ceiling = data.latest_id;
      // First successful snapshot is a baseline, not a replay of the existing inbox.
      if (!Number.isInteger(ceiling)) return;
      if (latestSeen.current === null) { latestSeen.current = ceiling; return; }
      const previous = latestSeen.current;
      if (ceiling <= previous) return;
      let batch = data.items;
      let nextPage = 1;
      const pending = new Map();
      while (batch.length) {
        batch.filter((item) => item.id > previous && item.id <= ceiling && !item.read_at)
          .forEach((item) => pending.set(item.id, item));
        if (batch[batch.length - 1].id <= previous || batch.length < PAGE_SIZE) break;
        const response = await api.get('/api/notifications', { params: { view: 'active', page: ++nextPage, limit: PAGE_SIZE } });
        if (!alive.current || request !== countSequence.current) return;
        batch = response.data.items;
      }
      if (!alive.current || request !== countSequence.current) return;
      latestSeen.current = ceiling;
      setArrivals((queue) => [...queue, ...[...pending.values()].sort((a, b) => a.id - b.id)
        .filter((item) => !queue.some((old) => old.id === item.id))]);
    } catch {
      // Opening the bell provides the actionable list error; don't replace a saved count with zero.
      if (alive.current && request === countSequence.current) setError('Notifications could not be refreshed.');
    }
  }, []);

  const fetchPage = useCallback(async (nextPage = 1) => {
    const request = ++sequence.current;
    const selectedView = context.current.view;
    fetching.current = true;
    setLoading(true);
    setError(null);
    if (nextPage === 1) {
      confirmedReads.current.clear();
      page.current = 0;
      setItems([]);
      setTotal(0);
    }
    try {
      const { data } = await api.get('/api/notifications', { params: { view: selectedView, page: nextPage, limit: PAGE_SIZE } });
      if (!alive.current || request !== sequence.current) return;
      const incoming = data.items.map((item) => confirmedReads.current.has(item.id)
        ? { ...item, read_at: confirmedReads.current.get(item.id) } : item);
      setItems((previous) => nextPage === 1 ? incoming : [...previous, ...incoming.filter((item) => !previous.some((old) => old.id === item.id))]);
      setTotal(data.total);
      setHighCount(data.high_count ?? 0);
      if (nextPage === 1) loadedVersion.current = inboxVersion(data);
      page.current = nextPage;
      // Read mutations may have happened while the list request was in flight.
      refreshCount();
    } catch {
      if (alive.current && request === sequence.current) {
        failedPage.current = nextPage;
        setError('Notifications could not be loaded. Please retry.');
      }
    } finally {
      if (alive.current && request === sequence.current) { fetching.current = false; setLoading(false); }
    }
  }, [refreshCount]);

  const refresh = useCallback(() => fetchPage(1), [fetchPage]);
  const loadMore = useCallback(() => {
    if (!fetching.current) return fetchPage(page.current + 1);
  }, [fetchPage]);
  const retry = useCallback(() => fetchPage(failedPage.current), [fetchPage]);

  useEffect(() => {
    alive.current = true;
    refreshCount();
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (context.current.open && !acting.current.size) fetchPage(1);
      else refreshCount();
    };
    const poll = setInterval(() => {
      if (document.visibilityState !== 'hidden') refreshCount(true);
    }, NOTIFICATION_POLL_MS);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      alive.current = false;
      sequence.current += 1;
      countSequence.current += 1;
      clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [fetchPage, refreshCount]);

  useEffect(() => {
    sequence.current += 1;
    fetching.current = false;
    setLoading(false);
    setItems([]);
    setError(null);
    setActionError(null);
    setReadError(null);
    failedInquiryReads.current.clear();
    if (open) fetchPage(1);
  }, [open, view, fetchPage]);

  const markRead = useCallback(async (visibleIds) => {
    const ids = visibleIds.filter((id) => !reading.current.has(id)
      && currentItems.current.some((item) => item.id === id && !item.read_at));
    if (!ids.length) return;
    const inquiries = currentItems.current.filter(item =>
      item.notification_type === 'website_inquiry' && ids.includes(item.id));
    ids.forEach((id) => reading.current.add(id));
    try {
      await api.post('/api/notifications/state', { action: 'read', ids });
      if (!alive.current) return;
      inquiries.forEach(item => failedInquiryReads.current.delete(item.id));
      const stamp = new Date().toISOString();
      ids.forEach((id) => confirmedReads.current.set(id, stamp));
      setItems((previous) => previous.map((item) => ids.includes(item.id) ? { ...item, read_at: item.read_at || stamp } : item));
      refreshCount();
    } catch {
      if (alive.current) {
        inquiries.forEach(item => failedInquiryReads.current.add(item.id));
        setReadError('Notifications could not be marked as read.');
      }
    } finally {
      ids.forEach((id) => reading.current.delete(id));
    }
  }, [refreshCount]);

  const retryReads = () => {
    setReadError(null);
    // Other notifications retry through the visibility observer. Inquiries never do.
    const ids = [...failedInquiryReads.current];
    failedInquiryReads.current.clear();
    if (ids.length) markRead(ids);
  };

  const changeArchive = useCallback(async (id, action, failureMessage) => {
    if (acting.current.has(id)) return;
    acting.current.add(id);
    setBusy([...acting.current]);
    setActionError(null);
    try {
      await api.post('/api/notifications/state', { action, ids: [id] });
      if (alive.current) {
        // Refetch after removal so server pagination can't skip a shifted row.
        if (context.current.open) await fetchPage(1);
        else refreshCount();
      }
    } catch {
      if (alive.current) setActionError(failureMessage || 'The notification could not be updated. Please try its action again.');
    } finally {
      acting.current.delete(id);
      if (alive.current) setBusy([...acting.current]);
    }
  }, [fetchPage, refreshCount]);

  const dismissArrival = useCallback(() => setArrivals((queue) => queue.slice(1)), []);

  return { items, total, highCount, unreadCount, loading, error, readError, actionError, busy, arrivals, dismissArrival,
    refresh, loadMore, retry, markRead, changeArchive, retryReads };
}
