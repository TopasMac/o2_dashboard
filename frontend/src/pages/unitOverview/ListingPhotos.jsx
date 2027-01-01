import useGuideChecks from './useGuideChecks';
import { guideDrafts, requireSavedDrafts } from '../ListingDraftStore';
import { addGuideTabs } from './listingGuide';
import React, { useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ArrowBack, ArrowForward, DownloadOutlined, StarOutline } from '@mui/icons-material';
import { Photo, request, api } from '../photoLibrary';
import { TourCards } from './PhotoTour';
import { filePath } from './pictureWorkspace';
import { CopyText, individualDescription } from './ListingTools';
import { coverLayer } from './airbnbCover';
import { briefFacts } from './airbnbBrief';

const area = p => (p.type === 'condo' ? 'Shared · ' : '') +
  (!p.division || /^(other|unassigned)$/i.test(p.division) ? 'Additional photos' : p.division === 'Sleeping Area' ? 'Sleeping area' : p.division);
const image = (p, preview = false) => <Photo preview={preview} path={filePath(p)} alt={p.alt || area(p)} adjustments={p.adjustments} fill />;
const grid = { display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' };
const frame = { overflow: 'hidden', borderRadius: 2, bgcolor: 'action.hover', position: 'relative' };

function Artwork({ layer }) {
  return layer ? <Box component="img" aria-hidden="true" alt="" src={'data:image/png;base64,' + layer}
    sx={{ position: 'absolute', top: 0, left: 0, height: '100%', width: 'auto', maxWidth: '100%', pointerEvents: 'none' }} /> : null;
}

function Preview({ photos, layer }) {
  return <Box aria-label="Listing preview" role="group" sx={{ display: 'grid', gap: 1, height: 'clamp(240px, 26vw, 420px)',
    gridAutoFlow: 'column', gridTemplateRows: 'repeat(2,minmax(0,1fr))', gridTemplateColumns: '2fr 1fr 1fr' }}>
    {Array.from({ length: 5 }, (_, i) => <Box key={i} sx={{ ...frame, gridRow: i ? 'auto' : 'span 2', '& img': { objectFit: 'cover' } }}>
      {photos[i] && image(photos[i], true)}
      {!i && photos[i] && <Artwork layer={layer} />}
      <Typography variant="caption" sx={{ position: 'absolute', right: 10, top: 10, borderRadius: 2,
        bgcolor: 'background.paper', px: 1, py: 0.25 }}>{i ? i + 1 : '1 · Cover'}</Typography>
    </Box>)}
  </Box>;
}

function Tour({ photos, data }) {
  const [room, setRoom] = useState(null);
  const groups = new Map();
  const rank = p => p.tourRank ?? (/^other$/i.test(p.division) ? 16 : 15);
  const compare = (a, b) => Number(a.type === 'condo') - Number(b.type === 'condo')
    || rank(a) - rank(b) || area(a).localeCompare(area(b), 'en', { numeric: true });
  for (const p of [...photos].sort(compare)) {
    const shared = p.type === 'condo';
    const key = shared ? p.division : p.roomId;
    const id = area(p).endsWith('Additional photos') ? area(p) : p.type + '/' + (key || p.division);
    if (!groups.has(id)) groups.set(id, { id, name: area(p), photos: [], cover: p,
      description: !individualDescription(p.division) && (shared ? data.sharedAreas : data.areas)?.find(a => a.key === key)?.description });
    groups.get(id).photos.push(p);
  }
  if (!groups.has(room)) {
    return <div className="pm"><TourCards rooms={[...groups.values()]} onOpen={g => setRoom(g.id)} /></div>;
  }
  const group = groups.get(room);
  return <Stack gap={1}>
    <div><Button onClick={() => setRoom(null)}>← Photo Tour</Button></div>
    <Typography variant="subtitle1">{group.name} ({group.photos.length})</Typography>
    {group.description && <CopyText label="Description" text={group.description} />}
    <Box sx={grid}>{group.photos.map(p => <Box key={p.id}>
      <Box sx={{ ...frame, aspectRatio: '4/3' }}>{image(p)}</Box>
      {!group.description && <CopyText label="Description" text={p.caption} />}
      <CopyText label="Visual description" text={p.alt} />
    </Box>)}</Box>
  </Stack>;
}

export function guideProgress(unitId, data, drafts) {
  const channel = data?.channels?.Airbnb;
  const selected = new Set(channel?.order);
  const ids = (data?.active || []).filter(p => selected.has(p.id) && p.division?.trim()
    && !/^(unassigned|archived)$/i.test(p.division.trim())).map(p => p.id);
  const branded = ids.length > 0 && Boolean(drafts ? drafts['cover-' + unitId]?.value?.layer : coverLayer(unitId));
  return {
    scope: 'guide-progress:' + encodeURIComponent(unitId) + ':' + encodeURIComponent(data?.revision ?? '') + (branded ? ':cover' : ''),
    photos: ids.length + Number(branded),
    photoKeys: ids.map(id => 'photo:' + id).concat(branded
      ? ['cover:' + (ids.includes(channel.main) ? channel.main : channel.order.find(id => ids.includes(id)))] : []),
  };
}

export function useListingDownload(unit, plan, library) {
  const { data } = library || {};
  const [download, setDownload] = useState('');
  const [failure, setFailure] = useState('');
  async function exportZip(format, getGuide) {
    let tab;
    setDownload(format);
    setFailure('');
    try {
      const clean = format === 'rooms' || format === 'library';
      if (!clean) requireSavedDrafts();
      const facts = format === 'brief' ? briefFacts(unit, plan, data) : undefined;
      const filename = {
        rooms: 'Airbnb_Rooms.zip', library: 'All_Photos.zip', brief: 'Unit_Brief.zip', pending: 'Airbnb_Pending_Photos.zip',
      }[format] || 'Airbnb_Photos.zip';
      let destination;
      if ((clean || ['photos', 'pending'].includes(format)) && typeof window.showSaveFilePicker === 'function') {
        try {
          destination = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
          });
        } catch (error) {
          if (error.name === 'AbortError') return;
          throw error;
        }
      }
      if (format === 'guide') {
        tab = window.open('about:blank', '_blank');
        if (!tab) throw new Error('Allow pop-ups for this dashboard to open the guide.');
        tab.opener = null;
        tab.document.title = 'Preparing Airbnb guide…';
        tab.document.body.textContent = 'Preparing Airbnb guide…';
      }
      const snapshot = data || await (await request(api + '/unit/' + unit.id + '/workspace')).json();
      if (!data && unit.condoId !== snapshot.condoId) throw new Error('Unit association changed. Refresh Condo Overview.');
      const drafts = format === 'guide' ? await guideDrafts(unit.id) : undefined;
      const layer = clean ? undefined : drafts ? drafts['cover-' + unit.id]?.value?.layer : coverLayer(unit.id);
      const response = await request(api + '/unit/' + unit.id + '/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, revision: snapshot.revision, facts, branded: format === 'brief' ? Boolean(layer) : undefined, coverLayer: format !== 'brief' ? layer : undefined }),
      });
      if (tab) {
        const html = addGuideTabs(await response.text(), await getGuide(drafts), guideProgress(unit.id, snapshot, drafts).scope);
        if (tab.closed) return;
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
        try { tab.location.replace(url); }
        finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
        return;
      }
      if (destination) {
        const file = await destination.createWritable();
        await response.body.pipeTo(file);
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) {
      if (tab && !tab.closed) tab.close();
      setFailure(e.message);
    }
    finally { setDownload(''); }
  }
  return { download, failure, exportZip };
}

export function airbnbPhotos(data) {
  const { main, order } = data.channels.Airbnb;
  const byId = new Map(data.active.map(p => [p.id, p]));
  return [...new Set([main, ...order])].map(id => byId.get(id)).filter(p =>
    p?.division?.trim() && !/^(unassigned|archived)$/i.test(p.division.trim()));
}

// Mirror the guide's legacy setup check without writing progress.
function hasPendingUploads(unitId, scope, photoKeys, checks) {
  if (!checks || !photoKeys.some(key => !checks[key + ':0'])) return false;
  if (checks['photos:ready']) return true;
  if (!Object.keys(checks).some(key => /^(photo|cover):[^:]+:0$/.test(key) && checks[key])) return false;
  const prefix = 'hausin:listing:v1:guide-progress:' + unitId + ':';
  try {
    return Object.keys(localStorage).some(key => {
      if (!key.startsWith(prefix) || key === 'hausin:listing:v1:' + scope) return false;
      const summary = JSON.parse(localStorage.getItem(key));
      return summary?.done === summary?.total && summary.total > 8;
    });
  } catch { return false; }
}

export default function ListingPhotos({ library, unit, plan, roomsOnly = false }) {
  const { data, busy, save, error, refresh } = library;
  const [tour, setTour] = useState(!roomsOnly);
  const { download, failure, exportZip } = useListingDownload(unit, plan, library);
  const saved = data.channels.Airbnb;
  const layer = roomsOnly ? undefined : coverLayer(unit.id);
  const photos = airbnbPhotos(data);
  const ids = photos.map(p => p.id);
  const { scope, photoKeys } = roomsOnly ? {} : guideProgress(unit.id, data);
  const progress = useGuideChecks(unit.id, scope, !roomsOnly && !data.previewOnly && ids.length > 0, data);
  const pending = !progress?.failed && hasPendingUploads(unit.id, scope, photoKeys, progress?.checks);
  const sequence = [...photos];
  const cleanIndex = layer && photos.length ? Math.min(5, photos.length) : -1;
  if (cleanIndex >= 0) sequence.splice(cleanIndex, 0, photos[0]);
  const locked = busy || Boolean(download) || data.previewOnly;
  const missing = [
    ...(plan?.revision ? plan.rooms || [] : []).filter(room => !photos.some(p =>
      p.type === 'unit' && p.roomId === room.id)).map(room => room.name),
    ...(data.sharedAreas || []).filter(a => a.configured && !photos.some(p =>
      p.type === 'condo' && p.division === a.key)).map(a => 'Shared · ' + a.key),
  ];

  function move(from, to) {
    if (roomsOnly || locked || from < 0 || from === to) return;
    if (to === 0 && from > 0) {
      save({ action: 'cover', channel: 'Airbnb', ids: [ids[from]] });
      return;
    }
    const order = [...ids];
    order.splice(to, 0, ...order.splice(from, 1));
    if (from > 0 && saved.main === ids[0]) {
      // Reorder the visible strip without moving the pinned cover's underlying slot.
      const rest = order.slice(1);
      const next = saved.order.map(id => id !== saved.main && ids.includes(id) ? rest.shift() : id);
      save({ action: 'order', channel: 'Airbnb', ids: next });
      return;
    }
    const pending = saved.order.filter(id => !ids.includes(id));
    save({ action: 'airbnbSelection', ids: [...order, ...pending] });
  }

  return <Stack gap={1.5} className={roomsOnly ? 'pm-library' : undefined}>
    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
      <ToggleButtonGroup exclusive size="small" value={tour} onChange={(_, v) => { if (v !== null) setTour(v); }}>
        <ToggleButton value={true}>Photo tour</ToggleButton><ToggleButton value={false}>All photos</ToggleButton>
      </ToggleButtonGroup>
      {!roomsOnly && <>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>Airbnb photos ({sequence.length})</Typography>
        <Button size="small" disabled={busy || Boolean(download)} onClick={refresh}>Refresh</Button>
        <Button size="small" variant="outlined" startIcon={<DownloadOutlined />}
          disabled={locked || !pending} onClick={() => exportZip('pending')}>
          {download === 'pending' ? 'Exporting…' : 'Export pending photos'}</Button>
        <Button size="small" variant="outlined" startIcon={<DownloadOutlined />}
          sx={{ minHeight: 32, px: 1.5, borderColor: 'var(--teal)', whiteSpace: 'nowrap',
            '&:hover': { borderColor: 'var(--teal)', bgcolor: 'var(--wash)' } }}
          disabled={locked || !ids.length} onClick={() => exportZip('photos')}>
          {download === 'photos' ? 'Exporting…' : 'Export Airbnb Photos'}</Button>
      </>}
    </Stack>
    {progress?.failed && <Alert severity="warning">Could not check pending uploads. Refresh to retry.</Alert>}
    {(failure || error) && <Alert severity="error">{failure || error}</Alert>}
    {data.previewOnly ? <Alert severity="info">Read-only development previews</Alert> : roomsOnly
      ? <Typography variant="body2">Export clean photos by room under Unit and Condo. Manage the cover and order in Airbnb Listing.</Typography>
      : <Typography variant="body2">The brief includes all active unit and condo photos. Import the reviewed ZIP to apply the first five and automatic order.</Typography>}
    {saved.order.length > photos.length && <Alert severity="info">Assign tagged photos to a room or Other in Pictures before export.</Alert>}
    {!roomsOnly && !!missing.length && <Alert severity="warning">No Airbnb photo · {missing.join(', ')}</Alert>}
    {!photos.length ? <Alert severity="info">Tag photos as Airbnb in Pictures to start your gallery.</Alert> : <>
      {tour && !roomsOnly && <Preview photos={photos} layer={layer} />}
      {!tour && !roomsOnly && !data.previewOnly && <Typography variant="caption">Drag to reorder. The first photo is the cover. Changes save for this unit only.</Typography>}
      {tour ? <Tour data={data} photos={photos} /> : <Box
        className={roomsOnly ? 'pm-grid pm-sequence' : undefined} sx={roomsOnly ? undefined : grid}>
        {sequence.map((p, position) => {
          const clean = position === cleanIndex;
          const i = cleanIndex >= 0 && position > cleanIndex ? position - 1 : position;
          return <Box key={clean ? 'clean-' + p.id : p.id} draggable={!locked && !roomsOnly && !clean}
            onDragStart={e => e.dataTransfer.setData('application/x-hausin-photo', p.id)}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); if (!clean) move(ids.indexOf(e.dataTransfer.getData('application/x-hausin-photo')), i); }}>
            <Box sx={{ ...frame, aspectRatio: '4/3', pointerEvents: 'none' }}>{image(p)}{!i && <Artwork layer={layer} />}</Box>
            <Typography variant="subtitle2">{position + 1} · {area(p)}{clean && ' · Clean cover'}</Typography>
            {!roomsOnly && !clean && <Stack direction="row">
              <IconButton size="small" disabled={locked || !i} aria-label={'Make photo ' + (position+1) + ' cover'} onClick={() => move(i, 0)}><StarOutline /></IconButton>
              <IconButton size="small" disabled={locked || !i} aria-label={'Move photo ' + (position+1) + ' earlier'} onClick={() => move(i, i-1)}><ArrowBack /></IconButton>
              <IconButton size="small" disabled={locked || i === ids.length-1} aria-label={'Move photo ' + (position+1) + ' later'} onClick={() => move(i, i+1)}><ArrowForward /></IconButton>
            </Stack>}
          </Box>;
        })}
      </Box>}
    </>}
  </Stack>;
}
