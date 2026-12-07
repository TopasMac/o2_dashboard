import { useEffect, useState } from 'react';
import api from '../api';

export async function fetchBookings(date, signal) {
  return (await api.get('/api/bookings/check-activity', { params: { start: date, end: date }, signal })).data;
}

export async function fetchJobs(date, signal) {
  return (await api.get('/api/service-jobs/activity', { params: { start: date, end: date }, signal })).data.jobs;
}

// Keep the last successful snapshot during refresh, but never show another day's entries.
export function useSnapshot(load, key, version) {
  const [state, setState] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    setState(previous => ({ data: previous.key === key ? previous.data : undefined, key, loading: true }));
    load(key, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data });
    }).catch(() => {
      if (!controller.signal.aborted) setState(previous => ({ ...previous, loading: false, error: true }));
    });
    return () => controller.abort();
  }, [key, load, version]);
  return state.key === key ? state : { loading: true };
}

export function useResumeRefresh(refresh) {
  useEffect(() => {
    let hiddenAt;
    function visibility() {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= 60000) refresh();
    }
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, [refresh]);
}
