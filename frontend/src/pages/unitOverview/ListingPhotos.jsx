import { guideDrafts, requireSavedDrafts } from '../ListingDraftStore';
import { addGuideTabs } from './listingGuide';
import React, { useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ArrowBack, ArrowForward, DownloadOutlined, StarOutline } from '@mui/icons-material';
import { Photo, request, api } from '../photoLibrary';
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
  const groups = new Map();
  const rank = p => p.tourRank ?? (/^other$/i.test(p.division) ? 16 : 15);
  const compare = (a, b) => Number(a.type === 'condo') - Number(b.type === 'condo')
    || rank(a) - rank(b) || area(a).localeCompare(area(b), 'en', { numeric: true });
  for (const p of [...photos].sort(compare)) {
    const shared = p.type === 'condo';
    const key = shared ? p.division : p.roomId;
    const id = area(p).endsWith('Additional photos') ? area(p) : p.type + '/' + (key || p.division);
    if (!groups.has(id)) groups.set(id, { name: area(p), photos: [],
      description: !individualDescription(p.division) && (shared ? data.sharedAreas : data.areas)?.find(a => a.key === key)?.description });
    groups.get(id).photos.push(p);
  }
  return Array.from(groups, ([id, group]) => <Stack key={id} gap={1}>
    <Typography variant="subtitle1">{group.name} ({group.photos.length})</Typography>
    {group.description && <CopyText label="Description" text={group.description} />}
    <Box sx={grid}>{group.photos.map(p => <Box key={p.id}>
      <Box sx={{ ...frame, aspectRatio: '4/3' }}>{image(p)}</Box>
      {!group.description && <CopyText label="Description" text={p.caption} />}
      <CopyText label="Visual description" text={p.alt} />
    </Box>)}</Box>
  </Stack>);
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
      requireSavedDrafts();
      const facts = format === 'brief' ? briefFacts(unit, plan, data) : undefined;
      const filename = format === 'brief' ? 'Unit_Brief.zip' : format === 'pending' ? 'Airbnb_Pending_Photos.zip' : 'Airbnb_Photos.zip';
      let destination;
      if (['photos', 'pending'].includes(format) && typeof window.showSaveFilePicker === 'function') {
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
      const layer = drafts ? drafts['cover-' + unit.id]?.value?.layer : coverLayer(unit.id);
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

export default function ListingPhotos({ library, unit, plan }) {
  const { data, busy, save, error, refresh } = library;
  const [tour, setTour] = useState(false);
  const { download, failure, exportZip } = useListingDownload(unit, plan, library);
  const saved = data.channels.Airbnb;
  const layer = coverLayer(unit.id);
  const byId = new Map(data.active.map(p => [p.id, p]));
  const tagged = [...new Set([saved.main, ...saved.order])].map(id => byId.get(id)).filter(Boolean);
  const photos = tagged.filter(p => p.division?.trim() && !/^(unassigned|archived)$/i.test(p.division.trim()));
  const ids = photos.map(p => p.id);
  const locked = busy || Boolean(download) || data.previewOnly;
  const missing = [
    ...(plan?.revision ? plan.rooms || [] : []).filter(room => !photos.some(p =>
      p.type === 'unit' && p.roomId === room.id)).map(room => room.name),
    ...(data.sharedAreas || []).filter(a => a.configured && !photos.some(p =>
      p.type === 'condo' && p.division === a.key)).map(a => 'Shared · ' + a.key),
  ];

  function move(from, to) {
    if (locked || from < 0 || from === to) return;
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

  return <Stack gap={1.5}>
    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
      <Typography variant="subtitle2" sx={{ flex: 1 }}>Airbnb photos ({photos.length})</Typography>
      <Button size="small" disabled={busy || Boolean(download)} onClick={refresh}>Refresh</Button>
      <Button size="small" variant="outlined" startIcon={<DownloadOutlined />}
        disabled={locked || !ids.length} onClick={() => exportZip('pending')}>
        {download === 'pending' ? 'Exporting…' : 'Export pending photos'}</Button>
      <Button size="small" variant="outlined" startIcon={<DownloadOutlined />}
        sx={{ minHeight: 32, px: 1.5, borderColor: 'var(--teal)', whiteSpace: 'nowrap',
          '&:hover': { borderColor: 'var(--teal)', bgcolor: 'var(--wash)' } }}
        disabled={locked || !ids.length} onClick={() => exportZip('photos')}>
        {download === 'photos' ? 'Exporting…' : 'Export Airbnb Photos'}</Button>
    </Stack>
    {(failure || error) && <Alert severity="error">{failure || error}</Alert>}
    {data.previewOnly ? <Alert severity="info">Read-only development previews</Alert> : <Typography variant="body2">The brief includes all active unit and condo photos. Import the reviewed ZIP to apply the first five and automatic order.</Typography>}
    {tagged.length > photos.length && <Alert severity="info">Assign tagged photos to a room or Other in Pictures before export.</Alert>}
    {!!missing.length && <Alert severity="warning">No Airbnb photo · {missing.join(', ')}</Alert>}
    {!photos.length ? <Alert severity="info">Tag photos as Airbnb in Pictures to start your gallery.</Alert> : <>
      <Preview photos={photos} layer={layer} />
      <Stack direction="row" gap={1} alignItems="center">
        <ToggleButtonGroup exclusive size="small" value={tour} onChange={(_, v) => { if (v !== null) setTour(v); }}>
          <ToggleButton value={false}>All photos</ToggleButton><ToggleButton value={true}>Photo tour</ToggleButton>
        </ToggleButtonGroup>
        {!tour && <Typography variant="caption">Drag to reorder. The first photo is the cover. Changes save for this unit only.</Typography>}
      </Stack>
      {tour ? <Tour data={data} photos={photos} /> : <Box sx={grid}>
        {photos.map((p, i) => <Box key={p.id} draggable={!locked}
          onDragStart={e => e.dataTransfer.setData('application/x-hausin-photo', p.id)}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); move(ids.indexOf(e.dataTransfer.getData('application/x-hausin-photo')), i); }}>
          <Box sx={{ ...frame, aspectRatio: '4/3', pointerEvents: 'none' }}>{image(p)}{!i && <Artwork layer={layer} />}</Box>
          <Typography variant="subtitle2">{i + 1} · {area(p)}</Typography>
          <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>{p.originalFilename}</Typography>
          <Stack direction="row">
            <IconButton size="small" disabled={locked || !i} aria-label={'Make photo ' + (i+1) + ' cover'} onClick={() => move(i, 0)}><StarOutline /></IconButton>
            <IconButton size="small" disabled={locked || !i} aria-label={'Move photo ' + (i+1) + ' earlier'} onClick={() => move(i, i-1)}><ArrowBack /></IconButton>
            <IconButton size="small" disabled={locked || i === ids.length-1} aria-label={'Move photo ' + (i+1) + ' later'} onClick={() => move(i, i+1)}><ArrowForward /></IconButton>
          </Stack>
        </Box>)}
      </Box>}
    </>}
  </Stack>;
}
