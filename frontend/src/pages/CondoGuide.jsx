import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { api, downloadPhoto, Photo, request } from './photoLibrary';
import { filePath } from './unitOverview/pictureWorkspace';
import { CopyText, ListingExport } from './unitOverview/ListingTools';

export default function CondoGuide({ id }) {
  const path = api + '/condo/' + id;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    request(path).then(r => r.json()).then(result => { if (live) setData(result); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [path]);
  if (!data) return error ? <Alert severity="error">{error}</Alert> : <CircularProgress />;
  return <PhotoGuide data={data} photos={[...data.active].sort(byRank)} photoPath={p => path + '/' + p.id} />;
}

const byRank = (a, b) => (a.recommendation?.order ?? Infinity) - (b.recommendation?.order ?? Infinity);

export function listingOrder(data) {
  const ranked = [...data.active].sort(byRank);
  const recommended = ranked.filter(p => p.recommendation?.decision === 'use');
  const saved = data.channels.Airbnb;
  const privatePhotos = recommended.filter(p => p.type === 'unit');
  const shared = recommended.filter(p => p.type === 'condo');
  // Older galleries can use their selected private photos until they have a guide.
  if (!ranked.some(p => p.type === 'unit' && p.recommendation)) {
    const ids = [...new Set([saved.main, ...saved.order])];
    const candidates = ranked.filter(p => p.type === 'unit');
    const selected = ids.map(id => candidates.find(p => p.id === id)).filter(Boolean);
    const cover = candidates.find(p => p.cover) || candidates[0];
    for (const p of selected.length ? selected : cover ? [cover] : []) {
      privatePhotos.push({ ...p, recommendation: { decision: 'use', reason: selected.length ? 'Current Airbnb selection' : 'Unit gallery preview' } });
    }
  }
  const order = [...privatePhotos];
  if (order.length && shared.length) order.splice(2, 0, shared.shift());
  order.push(...shared);
  const used = new Set(order.map(p => p.id));
  return [...order, ...ranked.filter(p => !used.has(p.id))];
}

export function UnitGuide({ data, unit, rooms }) {
  return <PhotoGuide data={data} photos={listingOrder(data)} unit={unit} rooms={rooms} photoPath={filePath} />;
}

function PhotoGuide({ data, photos, unit, photoPath, rooms }) {
  const [error, setError] = useState('');
  const [es, setEs] = useState(false);
  const picks = photos.filter(p => p.recommendation?.decision === 'use');
  const cover = unit && picks[0]?.type === 'unit' ? picks[0] : null;
  const areas = unit ? [...(data.areas || []).map(a => ({ ...a, label: rooms?.find(r => r.id === a.key)?.name || photos.find(p => p.type === 'unit' && p.roomId === a.key)?.division || 'Unit area' })),
    ...(data.sharedAreas || []).map(a => ({ ...a, label: 'Shared · ' + a.key }))] : data.areas || [];
  return <Stack spacing={2} sx={{ pt: 2 }}>
    <Stack direction="row" gap={2} alignItems="center">
      <Typography variant="body2" sx={{ flex: 1 }}>{unit ? unit.unit_name + ' · Suggested upload order. Your saved listing stays unchanged.' :
        'Shared photos only. Choose the final order and cover in each unit’s Pictures tab.'}</Typography>
      {cover && <ListingExport unit={unit} data={data} guideOrder={picks.map(p => p.id)} />}
      {!unit && <Button onClick={() => setEs(!es)}>{es ? 'English' : 'Español'}</Button>}
    </Stack>
    {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
    {unit && !cover && <Alert severity="info">Add a private unit photo to recommend a listing cover.</Alert>}
    {cover && <Box className="uo-preview" sx={{ height: 280, flex: 'none' }}>
      {picks.slice(0, 4).map((p, i) => <div key={p.id}>
        <Photo fill preview={i === 0} path={photoPath(p)} alt={p.alt} adjustments={p.adjustments} />
        <Box sx={{ position: 'absolute', bottom: 8, left: 8, bgcolor: 'rgba(0,0,0,.72)', color: 'white', px: 1, borderRadius: 1, fontSize: 13 }}>
          {i === 0 ? 'Recommended cover' : i + 1} · {p.type === 'condo' && 'Shared · '}{p.division || 'Unassigned'}
        </Box>
      </div>)}
    </Box>}
    <Box className="uo-card">
      <Typography variant="subtitle1">{unit ? 'Rooms & shared areas' : 'Shared area descriptions'}</Typography>
      {areas.map(a => <Box key={a.key}>
        <CopyText label={a.label || a.key} text={es ? a.descriptionEs : a.description} />
        {data.amenityNotes?.[a.key] && <Typography variant="caption" color="text.secondary">
          Current note · {data.amenityNotes[a.key]}
        </Typography>}
      </Box>)}
    </Box>
    {!unit && !photos.length && <Alert severity="info">Import a condo ZIP in Pictures to start the guide.</Alert>}
    {[['use', 'Recommended'], ['archive', 'Archive candidates'], ['pending', 'Awaiting review']].map(([key, title]) => {
      const items = photos.filter(p => (p.recommendation?.decision || 'pending') === key);
      return items.length ? <Stack key={key} spacing={1}>
        <Typography variant="h6">{title} ({items.length})</Typography>
        {items.map((p, i) => <Box className="uo-card" key={p.id} sx={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 22%) 1fr', gap: 2 }}>
          <Box>
            <Box sx={{ height: 150 }}><Photo fill path={photoPath(p)} adjustments={p.adjustments} alt={p.alt} /></Box>
            <Button onClick={() => downloadPhoto(photoPath(p), p.adjustments).catch(e => setError(e.message))}>Download</Button>
          </Box>
          <Stack gap={1} sx={{ minWidth: 0 }}>
            <strong>{key === 'use' && (i + 1) + ' · '}{unit && (p.type === 'condo' ? 'Shared · ' : 'Unit · ')}{p.division || 'Unassigned'}</strong>
            <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>{p.originalFilename}</Typography>
            {p.recommendation && <Typography variant="body2">{p.recommendation.reason}</Typography>}
            <CopyText label="Caption" text={es ? p.captionEs : p.caption} />
            <CopyText label="Visual description (Alt text)" text={es ? p.altEs : p.alt} />
          </Stack>
        </Box>)}
      </Stack> : null;
    })}
  </Stack>;
}
