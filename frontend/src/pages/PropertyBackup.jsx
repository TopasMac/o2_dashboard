import React, { useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { api, request } from './photoLibrary';
import { remote, requireSavedDrafts } from './ListingDraftStore';

const chunk = 128 * 1024 * 1024;
const prefix = 'hausin:listing:v1:';

// Development keeps listing edits in this browser. Never enumerate browser storage.
function localFields(type, id, condo) {
  if (remote) return {};
  const keys = type === 'unit' ? ['unit-' + id, 'listing-' + id, 'pricing-' + id, 'hausin-' + id,
    'checklist:' + id, 'arrival-times-' + id, 'arrival-copy-' + id + '-' + (condo || 'standalone'), 'cover-' + id]
    : ['condo-' + id, 'quiet-hours-' + id];
  return Object.fromEntries(keys.map(key => [key, key === 'cover-' + id ? 'hausin:airbnb:cover:v1:' + id : prefix + key]));
}

function browserSnapshot(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, path]) => [key, localStorage.getItem(path)]));
}

function restoreBrowser(fields, saved, rooms, id, layout) {
  for (const [key, path] of Object.entries(fields)) {
    if (layout === 'retain' && key === 'unit-' + id) continue;
    let value = saved[key];
    if (key === 'unit-' + id && value) {
      const data = JSON.parse(value);
      if (data.rooms) {
        data.rooms = Object.fromEntries(Object.entries(data.rooms).filter(([room]) => rooms[room])
          .map(([room, answers]) => [rooms[room], answers]));
        value = JSON.stringify(data);
      }
    }
    if (value == null) localStorage.removeItem(path);
    else localStorage.setItem(path, value);
  }
}

async function upload(url, file, preview, progress) {
  const total = Math.ceil(file.size / chunk);
  if (!total || total > 8) throw new Error('Choose a nonempty Full Backup ZIP up to 1 GiB.');
  const parts = Array.from({ length: total }, (_, i) => file.slice(i * chunk, (i + 1) * chunk));
  const digests = [];
  if (total > 1) {
    for (const part of parts) {
      const hash = await window.crypto.subtle.digest('SHA-256', await part.arrayBuffer());
      digests.push(Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join(''));
    }
  }
  let result;
  for (const [index, part] of parts.entries()) {
    const header = { mode: preview ? 'restore' : 'preview', number: index + 1, total, digests,
      session: result?.session, ticket: preview?.ticket, expires: preview?.expires };
    progress((preview ? 'Restoring' : 'Checking') + (total > 1 ? ' part ' + header.number + ' of ' + total : ' backup') + '…');
    const response = await request(url + '/restore', { method: 'POST',
      body: new Blob([JSON.stringify(header) + '\n', part], { type: 'application/octet-stream' }) });
    result = await response.json();
  }
  return result;
}

export default function PropertyBackup({ type, id, condo, disabled, reload = () => window.location.reload() }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);
  const fields = localFields(type, id, condo);
  const url = api + '/' + type + '/' + id;
  const locked = Boolean(disabled || busy || done);

  async function download() {
    setError('');
    setBusy('Preparing backup…');
    try {
      requireSavedDrafts();
      const filename = 'HausIn-' + type + '-' + id + '-' + new Date().toISOString().slice(0, 10) + '-backup.zip';
      const destination = await window.showSaveFilePicker?.({ suggestedName: filename,
        types: [{ description: 'Private backup', accept: { 'application/zip': ['.zip'] } }] });
      const response = await request(url + '/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(browserSnapshot(fields)) });
      if (destination) await response.body.pipeTo(await destination.createWritable());
      else {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(await response.blob());
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch (e) { if (e.name !== 'AbortError') setError(e.message); }
    finally { setBusy(''); }
  }

  async function check(file) {
    if (!file) return;
    setBusy('Checking backup…');
    setConfirmed(false);
    setError('');
    try {
      requireSavedDrafts();
      const current = browserSnapshot(fields);
      const preview = await upload(url, file, null, setBusy);
      if (!preview.ticket) throw new Error('Backup validation failed.');
      if (!remote) {
        const filled = data => Object.values(data).filter(value => value && value !== '{}').length;
        if (preview.layout === 'retain') preview.local = { ...preview.local, ['unit-' + id]: current['unit-' + id] };
        preview.current['Browser drafts'] = filled(current);
        preview.after['Browser drafts'] = filled(preview.local);
        if (Object.keys(fields).some(key => current[key] !== (preview.local[key] ?? null))) {
          preview.changes = [...(preview.changes || []), 'Browser drafts'];
        }
      }
      setReview({ file, current, preview });
    } catch (e) { setError(e.message); }
    finally { setBusy(''); }
  }

  async function restore() {
    if (!confirmed || locked) return;
    setBusy('Restoring backup…');
    setError('');
    try {
      requireSavedDrafts();
      if (JSON.stringify(browserSnapshot(fields)) !== JSON.stringify(review.current)) throw new Error('Listing changed. Preview again.');
      const result = await upload(url, review.file, review.preview, setBusy);
      if (!result.restored) throw new Error('Restore was not confirmed. Reload and verify the saved property.');
      setDone(true);
      try { restoreBrowser(fields, review.preview.local, result.rooms, id, review.preview.layout); }
      catch { setError('Property restored, but some browser-only drafts could not be saved. Keep the backup.'); }
    } catch (e) { setError(e.message); setConfirmed(false); }
    finally { setBusy(''); }
  }

  const preview = review?.preview;
  return <>
    <Button size="small" disabled={locked} onClick={download}>Download Full Backup</Button>
    <Button component="label" size="small" disabled={locked}>Restore Backup
      <input hidden type="file" accept=".zip" aria-label="Choose Full Backup ZIP" disabled={locked}
        onChange={event => { const file = event.target.files[0]; event.target.value = ''; check(file); }} />
    </Button>
    {!review && busy && <Typography role="status">{busy}</Typography>}
    {!review && error && <Alert severity="error">{error}</Alert>}
    <Dialog open={!!preview} fullWidth maxWidth="sm" onClose={busy || done ? undefined : () => setReview(null)}>
      <DialogTitle>{done ? 'Backup restored' : 'Review backup'} · {preview?.name}</DialogTitle>
      <DialogContent><Stack spacing={2}>
        {done ? <Alert severity="success">Reload the dashboard to see the restored property.</Alert> : preview && <>
          <Typography variant="body2">{type === 'unit' ? 'Unit' : 'Condo'} #{id} · {new Date(preview.date).toLocaleString()}</Typography>
          <Table size="small" aria-label="Backup changes">
            <TableHead><TableRow><TableCell>Content</TableCell><TableCell align="right">Current</TableCell><TableCell align="right">After restore</TableCell></TableRow></TableHead>
            <TableBody>{Object.entries(preview.current).map(([key, count]) => <TableRow key={key}>
              <TableCell>{key}</TableCell><TableCell align="right">{count}</TableCell><TableCell align="right">{preview.after[key]}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
          {!!preview.changes?.length && <Typography variant="body2">Changes include {preview.changes.join(', ')}.</Typography>}
          {type === 'unit' && <Typography variant="body2">{{
            automatic: 'Rooms will still be suggested from the current unit details. No layout will be saved.',
            retain: 'This backup has no saved layout. Your current layout, beds, room descriptions and amenities will be kept.',
            unchanged: 'Your saved layout and beds will stay the same.',
            replace: 'The saved layout and beds from the backup will replace the current layout.',
          }[preview.layout]}</Typography>}
          <Alert severity="warning">This restores {type === 'unit' ? 'listing content, photos, cover, photo order and checklist progress' : 'amenities, map pin, shared listing copy and photos'}.
            <div>Moving to Archived: {preview.archive}</div>
            <div>Returning to active photos: {preview.reactivate}</div>
            Active photos added since the backup will move to Archived. No photos will be permanently deleted.
            {!!preview.linked && ' Shared changes affect ' + preview.linked + ' linked units.'}</Alert>
          <Typography variant="body2">Bookings, finances, access credentials and live Airbnb listings stay unchanged.</Typography>
          <FormControlLabel control={<Checkbox checked={confirmed} disabled={!!busy} onChange={(_, value) => setConfirmed(value)} />}
            label="I understand and want to apply the changes shown above." />
        </>}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack></DialogContent>
      <DialogActions>{done ? <Button onClick={reload}>Reload dashboard</Button> : <>
        <Button disabled={!!busy} onClick={() => { setReview(null); setError(''); }}>Cancel</Button>
        <Button disabled={locked || !confirmed} color="warning" variant="contained" onClick={restore}>{busy || 'Confirm restore'}</Button>
      </>}</DialogActions>
    </Dialog>
  </>;
}
