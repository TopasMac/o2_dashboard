import React, { useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ArrowBack, ArrowForward, StarOutline } from '@mui/icons-material';
import { Photo, request, api } from '../photoLibrary';
import { filePath } from './pictureWorkspace';
import { CopyText } from './ListingTools';
import { briefFacts } from './airbnbBrief';

const area = p => (p.type === 'condo' ? 'Shared · ' : '') +
  (!p.division || /^(other|unassigned)$/i.test(p.division) ? 'Additional photos' : p.division);
const image = (p, preview = false) => <Photo preview={preview} path={filePath(p)} alt={p.alt || area(p)} adjustments={p.adjustments} fill />;
const grid = { display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' };
const frame = { overflow: 'hidden', borderRadius: 2, bgcolor: 'action.hover', position: 'relative' };

function Preview({ photos }) {
  return <Box aria-label="Listing preview" role="group" sx={{ display: 'grid', gap: 1, height: 'clamp(240px, 26vw, 420px)',
    gridAutoFlow: 'column', gridTemplateRows: 'repeat(2,minmax(0,1fr))', gridTemplateColumns: '2fr 1fr 1fr' }}>
    {Array.from({ length: 5 }, (_, i) => <Box key={i} sx={{ ...frame, gridRow: i ? 'auto' : 'span 2', '& img': { objectFit: 'cover' } }}>
      {photos[i] && image(photos[i], true)}
      <Typography variant="caption" sx={{ position: 'absolute', left: 10, top: 10, borderRadius: 2,
        bgcolor: 'background.paper', px: 1, py: 0.25 }}>{i ? i + 1 : '1 · Cover'}</Typography>
    </Box>)}
  </Box>;
}

function Tour({ photos, data }) {
  const groups = new Map();
  for (const p of photos) {
    const shared = p.type === 'condo';
    const key = shared ? p.division : p.roomId;
    const id = area(p).endsWith('Additional photos') ? area(p) : p.type + '/' + (key || p.division);
    if (!groups.has(id)) groups.set(id, { name: area(p), photos: [],
      description: (shared ? data.sharedAreas : data.areas)?.find(a => a.key === key)?.description });
    groups.get(id).photos.push(p);
  }
  return Array.from(groups, ([id, group]) => <Stack key={id} gap={1}>
    <Typography variant="subtitle1">{group.name} ({group.photos.length})</Typography>
    <CopyText label="Area" text={group.description} />
    <Box sx={grid}>{group.photos.map(p => <Box key={p.id}>
      <Box sx={{ ...frame, aspectRatio: '4/3' }}>{image(p)}</Box>
      <CopyText label="Caption" text={p.caption} />
      <CopyText label="Visual description (Alt text)" text={p.alt} />
    </Box>)}</Box>
  </Stack>);
}

export function useListingDownload(unit, plan, library) {
  const { data } = library || {};
  const [download, setDownload] = useState('');
  const [failure, setFailure] = useState('');
  async function exportZip(format) {
    setDownload(format);
    setFailure('');
    try {
      const facts = format === 'brief' ? briefFacts(unit, plan, data) : undefined;
      const response = await request(api + '/unit/' + unit.id + '/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, revision: data.revision, facts }),
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = format === 'brief' ? 'Unit_Brief.zip' : 'Airbnb_Photos.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) { setFailure(e.message); }
    finally { setDownload(''); }
  }
  return { download, failure, exportZip };
}

export default function ListingPhotos({ library, unit, plan }) {
  const { data, busy, save, error, refresh } = library;
  const [tour, setTour] = useState(false);
  const { download, failure, exportZip } = useListingDownload(unit, plan, library);
  const saved = data.channels.Airbnb;
  const byId = new Map(data.active.map(p => [p.id, p]));
  const tagged = [...new Set([saved.main, ...saved.order])].map(id => byId.get(id)).filter(Boolean);
  const photos = tagged.filter(p => p.division?.trim() && !/^(unassigned|archived)$/i.test(p.division.trim()));
  const ids = photos.map(p => p.id);
  const locked = busy || Boolean(download);
  const missing = [
    ...(plan?.revision ? plan.rooms || [] : []).filter(room => !photos.some(p =>
      p.type === 'unit' && p.roomId === room.id)).map(room => room.name),
    ...(data.sharedAreas || []).filter(a => a.configured && !photos.some(p =>
      p.type === 'condo' && p.division === a.key)).map(a => 'Shared · ' + a.key),
  ];

  function move(from, to) {
    if (locked || from < 0 || from === to) return;
    const order = [...ids];
    order.splice(to, 0, ...order.splice(from, 1));
    const pending = saved.order.filter(id => !ids.includes(id));
    save({ action: 'airbnbSelection', ids: [...order, ...pending] });
  }

  return <Stack gap={1.5}>
    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
      <Typography variant="subtitle2" sx={{ flex: 1 }}>Airbnb photos ({photos.length})</Typography>
      <Button size="small" disabled={locked} onClick={refresh}>Refresh</Button>
      <Button size="small" variant="contained" disabled={locked || !ids.length} onClick={() => exportZip('listing')}>
        {download === 'listing' ? 'Exporting…' : 'Export Airbnb Photos'}</Button>
    </Stack>
    {(failure || error) && <Alert severity="error">{failure || error}</Alert>}
    <Typography variant="body2">The brief includes all active unit photos and Airbnb-tagged condo photos. Review the HTML guide, then change labels in Pictures.</Typography>
    {tagged.length > photos.length && <Alert severity="info">Assign tagged photos to a room or Other in Pictures before export.</Alert>}
    {!!missing.length && <Alert severity="warning">No Airbnb photo · {missing.join(', ')}</Alert>}
    {!photos.length ? <Alert severity="info">Tag photos as Airbnb in Pictures to start your gallery.</Alert> : <>
      <Preview photos={photos} />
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
          <Box sx={{ ...frame, aspectRatio: '4/3', pointerEvents: 'none' }}>{image(p)}</Box>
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
