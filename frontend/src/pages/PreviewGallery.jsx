import React, { useState } from 'react';
import { Alert, Button, Dialog, DialogContent, DialogTitle, Stack } from '@mui/material';
import { Photo } from './photoLibrary';
import { filePath } from './unitOverview/pictureWorkspace';
import { TourCards } from './unitOverview/PhotoTour';
import './unitOverview/PictureManager.css';

export default function PreviewGallery({ data, path }) {
  const [group, setGroup] = useState(null);
  const [selected, setSelected] = useState(null);
  const photoPath = p => path ? path + '/' + p.id : filePath(p);
  const rooms = new Map();
  for (const p of data.active) {
    const shared = !path && p.type === 'condo';
    const name = p.division || 'Unassigned';
    const id = (shared ? 'shared/' : 'own/') + (p.roomId ?? name);
    if (!rooms.has(id)) rooms.set(id, { id, name, shared, photos: [], cover: p });
    const room = rooms.get(id);
    room.photos.push(p);
    if (p.tourCover || p.cover) room.cover = p;
  }
  if (data.archive?.length) rooms.set('archive', {
    id: 'archive', name: 'Archived', photos: data.archive, cover: data.archive[0],
  });
  const current = rooms.get(group);
  return <Stack className="pm" gap={2}>
    <Alert severity="info">Read-only development previews. Editing and downloads are disabled.</Alert>
    {current ? <>
      <div><Button onClick={() => setGroup(null)}>← Photo Tour</Button> {current.name}</div>
      <div className="pm-tour">{current.photos.map(p => <button type="button" key={p.id} onClick={() => setSelected(p)}>
        <div className="pm-tour-cover"><Photo fill path={photoPath(p)} alt={p.alt} /></div>
        <strong>{p.caption || p.division || 'Preview'}</strong>
      </button>)}</div>
    </> : rooms.size ? <TourCards rooms={[...rooms.values()]} photoPath={photoPath} onOpen={room => setGroup(room.id)} />
      : <div>No photos in this local snapshot.</div>}
    {selected && <Dialog open maxWidth="md" fullWidth onClose={() => setSelected(null)}>
      <DialogTitle>{current.name}</DialogTitle>
      <DialogContent>
        <Photo preview path={photoPath(selected)} alt={selected.alt} />
        <p>{selected.caption}</p>
        <Button onClick={() => setSelected(null)}>Close</Button>
      </DialogContent>
    </Dialog>}
  </Stack>;
}
