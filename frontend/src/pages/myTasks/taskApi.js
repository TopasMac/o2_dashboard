import { useEffect, useState } from 'react';
import api from '../../api';
import { associationOptions } from './taskFields';

export const endpoint = '/api/admin/my-tasks';

export function saveTask(id, fields) {
  return id ? api.patch(endpoint + '/' + id, fields) : api.post(endpoint, fields);
}

export function useTaskOptions(attempt = 0) {
  const [unitError, setUnitError] = useState('');
  const [options, setOptions] = useState(() => associationOptions([]));

  useEffect(() => {
    let active = true;
    api.get('/api/unit-list', { params: { lifecycle: 'active', fields: 'id,unit_name' } })
      .then(({ data: units }) => {
        if (!active) return;
        setOptions(associationOptions(units));
        setUnitError('');
      })
      .catch(() => { if (active) setUnitError('Could not load units. Existing associations are preserved.'); });
    return () => { active = false; };
  }, [attempt]);

  return { options, unitError };
}

// Other devices can change this user's tasks without a local save event.
export function useTaskRefresh() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let lastRefresh = 0;
    function refresh() {
      if (document.hidden || Date.now() - lastRefresh < 1000) return;
      lastRefresh = Date.now();
      setRevision(n => n + 1);
    }
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return revision;
}
