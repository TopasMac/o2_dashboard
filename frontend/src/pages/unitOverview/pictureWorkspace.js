import { useCallback, useEffect, useState } from 'react';
import { api, request, uploadPhoto } from '../photoLibrary';

export const filePath = photo => [api, photo.type, photo.owner, photo.id].join('/');

export function pictureLabel(photo, index) {
  return (index + 1) + ' · ' + (photo.type === 'condo' ? 'Shared · ' : '') + (photo.division || 'Unassigned');
}

export function compareRooms(a, b) {
  return Number(a.type === 'condo') - Number(b.type === 'condo')
    || (a.tourRank ?? 15) - (b.tourRank ?? 15)
    || (a.division || 'Unassigned').localeCompare(b.division || 'Unassigned', 'en', { numeric: true })
    || (a.tourPosition ?? Infinity) - (b.tourPosition ?? Infinity);
}

export function orderedPhotos(data, channel) {
  if (!data) return [];
  const byId = new Map(data.active.map(photo => [photo.id, photo]));
  return data.channels[channel].order.map(id => byId.get(id));
}

export function sharedGroups(data) {
  const groups = new Map();
  for (const area of data.sharedAreas || []) {
    const id = 'shared/' + area.key;
    groups.set(id, { id, name: area.key, shared: true, area, photos: [] });
  }
  for (const p of data.active) {
    if (p.type !== 'condo') continue;
    const name = p.division || 'Unassigned';
    const id = 'shared/' + name;
    if (!groups.has(id)) groups.set(id, { id, name, shared: true, photos: [] });
    const group = groups.get(id);
    group.photos.push(p);
    if (p.cover || !group.cover) group.cover = p;
  }
  return [...groups.values()];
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

  async function upload(files, roomId = null) {
    if (!files.length || busy) return;
    setBusy(true);
    setError('');
    const target = api + '/unit/' + unitId
      + (roomId == null ? '' : '?roomId=' + encodeURIComponent(roomId));
    const known = new Set(data.active.map(p => p.id));
    const failures = [];
    let added = 0;
    let duplicates = 0;
    try {
      for (const [i, file] of files.entries()) {
        setNotice('Uploading ' + (i + 1) + ' of ' + files.length + '…');
        try {
          if (file.size > 20 * 1048576) throw new Error('Maximum size is 20 MB.');
          const { id } = await (await uploadPhoto(target, file)).json();
          if (known.has(id)) duplicates++;
          else { added++; known.add(id); }
        } catch (e) { failures.push(file.name + ' — ' + e.message); }
      }
      await refresh();
      setNotice(added + ' added to unit pictures' + (duplicates ? ' · ' + duplicates + ' duplicates skipped' : ''));
      if (failures.length) setError(previous => [previous, ...failures].filter(Boolean).join('\n'));
    } finally { setBusy(false); }
  }

  return { data, busy, notice, error, refresh, save, upload };
}
