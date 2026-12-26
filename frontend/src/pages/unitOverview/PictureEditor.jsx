import React, { useState } from 'react';
import {
  Alert, Autocomplete, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, Stack, TextField, Typography,
} from '@mui/material';
import { Close, DownloadOutlined, ZoomIn } from '@mui/icons-material';
import { divisions, labels, Photo, request } from '../photoLibrary';
import { UnitRoomSelect } from './Rooms';
import { filePath } from './pictureWorkspace';

export function RoomInput({ value, setValue, options, disabled }) {
  return <Autocomplete freeSolo disabled={disabled} options={options} inputValue={value}
    onInputChange={(_, next, reason) => { if (reason !== 'reset' || next) setValue(next); }}
    renderInput={params => <TextField {...params} label="Room or area" placeholder="Choose or type a name" size="small"
      inputProps={{ ...params.inputProps, maxLength: 100 }} />} />;
}

export default function PictureEditor({ plan, manageRooms, photo, rooms, channel, main, archive, busy, saveError, apply, close, dirty, setDirty }) {
  const [draft, setDraft] = useState(photo);
  const [zoom, setZoom] = useState(false);
  const [error, setError] = useState('');
  const path = filePath(photo);
  const change = patch => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setDirty(['roomId','division','alt','caption'].some(k => next[k] !== photo[k])
      || labels.some(k => next.labels.includes(k) !== photo.labels.includes(k)));
  };
  async function download() {
    try {
      const blob = await (await request(path + '/original')).blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = photo.id + '.' + blob.type.split('/')[1];
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) { setError(e.message); }
  }
  const save = () => apply({
    action: 'edit', ids: [photo.id],
    ...(photo.type === 'condo' ? { division: draft.division } : draft.roomId !== photo.roomId ? { roomId: draft.roomId } : {}),
    alt: draft.alt, caption: draft.caption,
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
            <Photo path={path} alt={draft.alt} fill preview /><ZoomIn />
          </button>
          <Dialog open={zoom} onClose={() => setZoom(false)} maxWidth="lg" fullWidth>
            <DialogTitle>{draft.division || 'Picture preview'}<IconButton sx={{ float: 'right' }} aria-label="Close preview" onClick={() => setZoom(false)}><Close /></IconButton></DialogTitle>
            <DialogContent><Photo path={path} alt={draft.alt} preview /></DialogContent>
          </Dialog>
          <details><summary>File information</summary>
            <p>{photo.width} × {photo.height} · {(photo.size / 1048576).toFixed(2)} MB</p>
            <p>Uploaded {photo.created} UTC</p>
            <Button onClick={download} startIcon={<DownloadOutlined />}>Download original</Button>
          </details>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
        <Stack spacing={2} sx={{ width: { md: 330 }, pt: 1 }}>
          {photo.type === 'condo' && <Alert severity="info">Room, caption and alt text are shared by all units in this condo. Listing labels apply only to this unit.</Alert>}
          {photo.type === 'unit' ? <UnitRoomSelect plan={plan} manage={manageRooms} disabled={archive || busy}
            value={draft.roomId} onChange={roomId => change({ roomId })}
            legacy={!photo.roomId && photo.division && !draft.roomId ? 'Previous label: ' + photo.division : ''} /> :
          <RoomInput value={draft.division} setValue={division => change({ division })} disabled={archive || busy}
            options={[...new Set([...divisions[photo.type], ...rooms])]} />}
          {['caption','alt'].map(key => <TextField key={key} size="small" multiline minRows={2} disabled={archive || busy}
            label={key === 'alt' ? 'Alt text' : 'Caption'} value={draft[key]} inputProps={{ maxLength: key === 'alt' ? 500 : 1000 }}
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
              {main ? 'Main picture · ' : 'Make main · '}{channel}
            </Button>
          }
          {saveError && <Alert severity="error">{saveError}</Alert>}
        </Stack>
      </Stack>
    </DialogContent>
    <DialogActions sx={{ px: 3, py: 1.5 }}>
      <Button disabled={dirty || busy} onClick={() => apply({ action: archive ? 'restore' : 'archive', ids: [photo.id] })}>
        {archive ? 'Restore picture' : 'Archive picture'}
      </Button>
      <div style={{ flex: 1 }} />
      <Button disabled={busy} onClick={close}>{archive ? 'Close' : 'Cancel'}</Button>
      {!archive && <Button variant="contained" disabled={!dirty || busy} onClick={save}>Save Changes</Button>}
    </DialogActions>
  </Dialog>;
}
