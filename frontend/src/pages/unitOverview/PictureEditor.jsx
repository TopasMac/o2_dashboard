import React, { useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, Stack, TextField, Typography,
} from '@mui/material';
import { Close, DownloadOutlined, ZoomIn } from '@mui/icons-material';
import { labels, Photo, downloadPhoto } from '../photoLibrary';
import { UnitRoomSelect } from './Rooms';
import { filePath } from './pictureWorkspace';

export default function PictureEditor({ plan, manageRooms, photo, channel, roomGallery, main, archive, busy, saveError, apply, close, dirty, setDirty }) {
  const [draft, setDraft] = useState(photo);
  const [zoom, setZoom] = useState(false);
  const [error, setError] = useState('');
  const path = filePath(photo);
  const change = patch => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setDirty(['roomId','division','alt','caption','altEs','captionEs'].some(k => next[k] !== photo[k])
      || labels.some(k => next.labels.includes(k) !== photo.labels.includes(k)));
  };
  async function download() {
    try {
      await downloadPhoto(path);
    } catch (e) { setError(e.message); }
  }
  const save = () => apply({
    action: 'edit', ids: [photo.id],
    ...(photo.type === 'unit' ? {
      ...(draft.roomId !== photo.roomId ? { roomId: draft.roomId } : {}),
      alt: draft.alt, caption: draft.caption, altEs: draft.altEs, captionEs: draft.captionEs,
    } : {}),
    add: draft.labels, remove: labels.filter(label => !draft.labels.includes(label)),
  });
  return <Dialog open fullWidth maxWidth="md" onClose={busy ? undefined : close}
    aria-labelledby="picture-editor-title" className="pm-editor"
    sx={theme => ({ '--teal': theme.hausin.colors.primaryTeal, '--subtle': theme.hausin.colors.subtle })}>
    <DialogTitle id="picture-editor-title" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      {archive ? 'Archived picture' : 'Edit picture'}
      <IconButton aria-label="Close editor" disabled={busy} onClick={close}><Close /></IconButton>
    </DialogTitle>
    <DialogContent dividers>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
        <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0 }}>
          <button className="pm-preview" onClick={() => setZoom(true)} aria-label="Enlarge picture">
            <Photo adjustments={draft.adjustments} path={path} alt={draft.alt} fill preview /><ZoomIn />
          </button>
          <Dialog open={zoom} onClose={() => setZoom(false)} maxWidth="lg" fullWidth>
            <DialogTitle>{draft.division || 'Picture preview'}<IconButton sx={{ float: 'right' }} aria-label="Close preview" onClick={() => setZoom(false)}><Close /></IconButton></DialogTitle>
            <DialogContent><Photo adjustments={draft.adjustments} path={path} alt={draft.alt} preview /></DialogContent>
          </Dialog>
          {!!(photo.hasEnhanced || photo.adjustments) && <Button disabled={busy}
              onClick={() => downloadPhoto(path, photo.adjustments, photo.hasEnhanced ? 'enhanced' : 'original')
                .catch(e => setError(e.message))}>Download enhanced</Button>}
          <details><summary>File information</summary>
            <p style={{ overflowWrap: 'anywhere' }}>Uploaded filename · {photo.originalFilename || 'Not recorded'}</p>
            <p>{photo.width} × {photo.height} · {(photo.size / 1048576).toFixed(2)} MB</p>
            <p>Uploaded {photo.created} UTC</p>
            <Button onClick={download} startIcon={<DownloadOutlined />}>Download original</Button>
          </details>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
        <Stack spacing={2} sx={{ width: { md: 330 }, pt: 1 }}>
          {photo.type === 'condo' && <Alert severity="info">This photo is shared by all units. Edit the original in Condo Details. Listing labels apply only to this unit.</Alert>}
          {photo.type === 'unit' ? <UnitRoomSelect plan={plan} manage={manageRooms} disabled={busy}
            value={draft.roomId} onChange={roomId => change({ roomId })}
            legacy={!photo.roomId && photo.division && !draft.roomId ? 'Previous label: ' + photo.division : ''} /> :
          <TextField size="small" label="Shared area" disabled value={draft.division || 'Other'} />}
          {['caption','alt','captionEs','altEs'].map(key => <TextField key={key} size="small" multiline minRows={2} disabled={photo.type === 'condo' || archive || busy}
            label={(key.startsWith('alt') ? 'Alt text' : 'Caption') + (key.endsWith('Es') ? ' · ES' : '')}
            value={draft[key] || ''} inputProps={{ maxLength: key.startsWith('alt') ? 500 : 1000 }}
            onChange={e => change({ [key]: e.target.value })} />)}
          <div>
            <Typography variant="subtitle2">Listing labels · this unit</Typography>
            {labels.map(label => <FormControlLabel key={label} label={label} control={
              <Checkbox size="small" disabled={archive || busy} checked={draft.labels.includes(label)}
                onChange={(_, checked) => change({ labels: checked ? [...draft.labels, label] : draft.labels.filter(l => l !== label) })} />
            } />)}
          </div>
          {!archive &&
            <Button variant="outlined" disabled={busy || dirty || main}
              onClick={() => apply({ action: 'cover', ids: [photo.id], channel })}>
              {roomGallery ? (main ? 'Room cover' : 'Set room cover') : channel === 'Internal' ? (main ? 'Unit thumbnail' : 'Set unit thumbnail') : (main ? 'Main picture · ' : 'Make main · ') + channel}
            </Button>
          }
          {saveError && <Alert severity="error">{saveError}</Alert>}
        </Stack>
      </Stack>
    </DialogContent>
    <DialogActions sx={{ px: 3, py: 1.5 }}>
      {photo.type === 'unit' && <>
      <Button color="error" disabled={dirty || busy} onClick={() => apply({ action: 'delete', ids: [photo.id] })}>Delete</Button>
      <Button disabled={(!archive && dirty) || busy} onClick={() => apply({
        action: archive ? 'restore' : 'archive', ids: [photo.id],
        ...(archive && photo.type === 'unit' ? { roomId: draft.roomId ?? null } : {}),
      })}>
        {archive ? (photo.type === 'unit' ? 'Move to selected room' : 'Restore picture') : 'Move to Archived'}
      </Button>
      </>}
      <div style={{ flex: 1 }} />
      <Button disabled={busy} onClick={close}>{archive ? 'Close' : 'Cancel'}</Button>
      {!archive && <Button variant="contained" disabled={!dirty || busy} onClick={save}>Save Changes</Button>}
    </DialogActions>
  </Dialog>;
}
