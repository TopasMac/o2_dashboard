import ChatGPTImport from './ChatGPTImport';
import { missingPhotoAreas } from './completion';
import { ListingExport, SharedArea } from './ListingTools';
import React, { useRef, useState } from 'react';
import { Alert, Button, Stack } from '@mui/material';
import { AddPhotoAlternateOutlined, CloudUploadOutlined, PhotoLibraryOutlined } from '@mui/icons-material';
import { Photo } from '../photoLibrary';
import { filePath, sharedGroups } from './pictureWorkspace';

export function tourGroups(plan, data) {
  const groups = new Map([...plan.options, { id: 'other', name: 'Other' }, { id: null, name: 'Unassigned' }]
    .map(room => [room.id, { ...room, photos: [] }]));
  for (const photo of data.active) {
    if (photo.type !== 'unit') continue;
    const group = groups.get(photo.roomId ?? null);
    if (group) group.photos.push(photo);
  }
  for (const group of groups.values()) {
    group.photos.sort((a, b) => (a.tourPosition ?? Number.MAX_SAFE_INTEGER) - (b.tourPosition ?? Number.MAX_SAFE_INTEGER));
    group.cover = group.photos.find(p => p.tourCover) || group.photos[0];
  }
  for (const group of sharedGroups(data)) groups.set(group.id, group);
  const archived = data.archive || [];
  groups.set('archived', { id: 'archived', name: 'Archived', photos: archived, cover: archived[0] });
  return groups;
}

export function TourCards({ rooms, busy, pending, missing, photoPath = filePath, onOpen }) {
  return (
    <div className="pm-tour">
      {rooms.map(group => <button type="button" key={group.id ?? 'unassigned'} disabled={busy}
        onClick={() => onOpen(group)} data-pending={group === pending && !!group.cover}>
        <div className="pm-tour-cover">{group.cover
          ? <Photo adjustments={group.cover.adjustments} path={photoPath(group.cover)} alt="" fill />
          : <AddPhotoAlternateOutlined fontSize="large" />}
          {missing?.has(group.id) && <span className="pm-missing" aria-hidden="true">Missing photo</span>}
        </div>
        <strong>{group.shared && 'Shared · '}{group.name}</strong>
        <small>{group.photos.length === 1 ? '1 photo' : group.photos.length + ' photos'}</small>
      </button>)}
    </div>
  );
}

export default function PhotoTour({ unit, groups, library, plan, manageRooms, open }) {
  const input = useRef(null);
  const [shared, setShared] = useState(null);
  const { busy, error, notice, refresh, upload } = library;
  const unassigned = groups.get(null);
  const archived = groups.get('archived');
  const rooms = [...groups.values()].filter(g => g !== unassigned && g !== archived);
  if (unassigned.photos.length) rooms.unshift(unassigned);
  else rooms.push(unassigned);
  rooms.push(archived);
  const add = files => upload(Array.from(files));
  return <div className="pm">
    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
      <h2>Photo Tour</h2>
      <Button sx={{ ml: 'auto' }} variant="outlined" startIcon={<PhotoLibraryOutlined />}
        disabled={busy} onClick={() => open('all')}>All Photos ({library.data.active.length})</Button>
      {process.env.NODE_ENV === 'production' && <ChatGPTImport areas={library.data.areas} unit={unit} plan={plan} refresh={refresh} disabled={busy} />}
      <ListingExport unit={unit} data={library.data} disabled={busy} />
      <Button variant="contained" startIcon={<CloudUploadOutlined />} disabled={busy}
        onClick={() => input.current.click()}>Upload Photos</Button>
      <input ref={input} hidden type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label="Upload to Unassigned"
        onChange={e => { add(e.target.files); e.target.value = ''; }} />
    </Stack>
    <small>Open a room to add photos or edit its description. Shared areas belong to the condo.</small>
    {shared && <SharedArea group={shared} close={() => setShared(null)} />}
    {notice && <Alert severity="info">{notice}</Alert>}
    {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line' }} action={<Button onClick={refresh}>Refresh</Button>}>{error}</Alert>}
    {plan.data && !plan.options.length && <Alert severity="info"
      action={<Button disabled={busy} onClick={manageRooms}>Configuration</Button>}>
      Save the property layout to add rooms to this tour.
    </Alert>}
    <TourCards missing={missingPhotoAreas(plan.options, library.data)} rooms={rooms} busy={busy} pending={unassigned}
      onOpen={group => group.shared ? setShared(group) : open(group.id)} />
    <button className="pm-drop" disabled={busy} onClick={() => input.current.click()}
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <CloudUploadOutlined />Drop photos here or select files to add to Unassigned
      <small>Private · Admin only · JPEG, PNG or WebP · 20 MB and 32 MP maximum each</small>
    </button>
  </div>;
}
