import { useCallback, useEffect, useState } from 'react';
import { api, request } from '../photoLibrary';

export const filePath = photo => [api, photo.type, photo.owner, photo.id].join('/');

export function orderedPhotos(data, channel) {
  if (!data) return [];
  const byId = new Map(data.active.map(photo => [photo.id, photo]));
  return data.channels[channel].order.map(id => byId.get(id));
}

export function usePictures(unitId, enabled) {
  const path = api + '/unit/' + unitId + '/workspace';
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (busy || !notice) return undefined;
    const timeout = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timeout);
  }, [busy, notice]);

  const refresh = useCallback(async () => {
    setError('');
    try {
      setData(await (await request(path)).json());
    } catch (e) { setError(e.message); }
  }, [path]);
  useEffect(() => { if (enabled) refresh(); }, [enabled, refresh]);

  async function save(payload) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request(path, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, revision: data.revision }),
      });
      setData(await result.json());
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally { setBusy(false); }
  }

  async function upload(files, type) {
    if (!files.length || busy) return;
    setBusy(true);
    setError('');
    const target = api + '/' + type + '/' + (type === 'unit' ? unitId : data.condoId);
    const known = new Set(data.active.map(p => p.id));
    const failures = [];
    let added = 0;
    let duplicates = 0;
    try {
      for (const [i, file] of files.entries()) {
        setNotice('Uploading ' + (i + 1) + ' of ' + files.length + '…');
        try {
          if (file.size > 20 * 1048576) throw new Error('Maximum size is 20 MB.');
          const { id } = await (await request(target, { method: 'POST', body: file })).json();
          if (known.has(id)) duplicates++;
          else { added++; known.add(id); }
        } catch (e) { failures.push(file.name + ' — ' + e.message); }
      }
      await refresh();
      setNotice(added + ' added to ' + type + ' pictures' + (duplicates ? ' · ' + duplicates + ' duplicates skipped' : ''));
      if (failures.length) setError(previous => [previous, ...failures].filter(Boolean).join('\n'));
    } finally { setBusy(false); }
  }

  return { data, busy, notice, error, refresh, save, upload };
}
