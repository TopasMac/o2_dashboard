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
