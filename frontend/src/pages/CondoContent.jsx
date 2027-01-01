import React, { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { ContentCopy } from '@mui/icons-material';
import { dashboardFormSx } from '../components/layout/DashboardForm';
import { api, Photo, request } from './photoLibrary';
import { condoNotes } from './unitOverview/airbnbBrief';
import { useDraft } from './AirbnbContent';

function ContentField({ label, value, change, disabled, limit, notify, copyValue = value }) {
  async function copy() {
    try { await navigator.clipboard.writeText(copyValue); notify('Copied'); }
    catch { notify('Clipboard unavailable. Select the text to copy it.'); }
  }
  return <Stack direction="row" alignItems="flex-start">
    <TextField fullWidth size="small" multiline minRows={limit === 6000 ? 8 : 2} label={label}
      value={value} disabled={disabled} inputProps={{ maxLength: limit }} onChange={e => change(e.target.value)} />
    <IconButton size="small" aria-label={'Copy ' + label} disabled={!value} onClick={copy}>
      <ContentCopy fontSize="small" />
    </IconButton>
  </Stack>;
}

export default function CondoContent({ id, closing, gallery, setGallery, suggestion, close }) {
  const path = api + '/condo/' + id;
  const state = useDraft('condo-' + id);
  const [original, setOriginal] = useState(state.saved?.access?.en || '');
  const [savedNotes, setSavedNotes] = useState(state.saved?.otherThingsToNote || '');
  const [notes, setNotes] = useState(savedNotes);
  const [access, setAccess] = useState(original || suggestion);
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const covers = new Map();
  for (const photo of gallery?.active || []) {
    const key = photo.division?.trim();
    if (key && key !== 'Unassigned' && (!covers.has(key) || photo.cover)) covers.set(key, photo);
  }
  const names = Array.from(covers.keys()).sort((a, b) => Number(a === 'Other') - Number(b === 'Other')
    || a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
  const [tab, setTab] = useState(names.length ? 0 : 1);
  const saved = key => gallery.areas?.find(a => a.key === key);
  const value = (key, field) => edits[key]?.[field] ?? saved(key)?.[field] ?? '';
  const changed = key => value(key, 'description') !== (saved(key)?.description ?? '');
  const dirty = notes !== savedNotes || names.some(changed) || access !== (original || suggestion);
  function dismiss() {
    if (!busy && (!dirty || window.confirm('Discard unsaved condo content changes?'))) close();
  }
  async function saveArea(key) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(path + '/areas', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, revision: gallery.revision, description: value(key, 'description') }) });
      setGallery(await (await request(path)).json());
      setEdits(prev => ({ ...prev, [key]: undefined }));
      setNotice(key + ' saved');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function saveNotes() {
    if ((state.saved?.otherThingsToNote || '') !== savedNotes) {
      setError('The notes changed elsewhere. Reopen Condo Content to review them.');
      return;
    }
    setNotice('Saving…');
    setBusy(true);
    const saved = state.persist({ ...state.saved, otherThingsToNote: notes.trim() });
    const confirmed = saved === true || await saved;
    if (!confirmed) setNotice('');
    setBusy(false);
    if (confirmed) {
      setSavedNotes(notes.trim());
      setNotes(notes.trim());
      setNotice('Other things to note saved');
    }
  }
  async function saveAccess() {
    if ((state.saved?.access?.en || '') !== original) {
      setError('Guest access changed elsewhere. Reopen Condo Content to review it.');
      return;
    }
    setNotice('Saving…');
    setBusy(true);
    const saved = state.persist({ ...state.saved, access: { ...state.saved.access, en: access.trim() } });
    const confirmed = saved === true || await saved;
    if (!confirmed) setNotice('');
    setBusy(false);
    if (confirmed) {
      setOriginal(access.trim());
      setAccess(access.trim());
      setNotice('Guest access saved');
    }
  }
  const props = { disabled: busy, notify: setNotice };
  return <Dialog open fullWidth maxWidth="md" sx={dashboardFormSx} onClose={dismiss} aria-labelledby="condo-content-title">
    <DialogTitle id="condo-content-title">Condo Content</DialogTitle>
    <DialogContent>
      <Tabs variant="scrollable" value={tab} onChange={(_, next) => { if (busy) return; setTab(next); setNotice(''); }}>
        <Tab label="Area descriptions" /><Tab label="Guest access" /><Tab label="Other things to note" />
      </Tabs>
      {tab === 0 ? <Stack spacing={2} pt={2}>
        {gallery === false ? <Alert severity="warning">Could not load photos. Reopen the condo to retry.</Alert>
          : !gallery ? <Typography>Loading photos…</Typography>
          : !names.length && <Typography>No photos allocated yet.</Typography>}
        {names.map(key => <Box key={key} borderBottom={1} borderColor="divider" pb={2}>
          <Stack direction="row" alignItems="center" gap={1} mb={1.5}>
            <Box width={88} height={60} position="relative" overflow="hidden" borderRadius={1}>
              <Photo fill path={path + '/' + covers.get(key).id} alt={covers.get(key).alt || key} />
            </Box>
            <Typography variant="subtitle2" flex={1}>{key}</Typography>
            <Button size="small" disabled={busy || gallery?.previewOnly || !changed(key)} onClick={() => saveArea(key)}>Save {key}</Button>
          </Stack>
          <ContentField {...props} disabled={busy || gallery?.previewOnly} limit={2000} label={key + ' · English'} value={value(key, 'description')}
            change={text => { setNotice(''); setEdits({ ...edits, [key]: { description: text } }); }} />
        </Box>)}
      </Stack> : tab === 1 ? <Stack spacing={2} pt={2}>
        <Typography variant="body2">Shared by linked units. Keep door codes and private details out.</Typography>
        {!original && suggestion && <Alert severity="info">Draft from current amenities. Check fees and restrictions before saving.</Alert>}
        <ContentField {...props} limit={6000} label="Guest access · English" value={access}
          change={text => { setAccess(text); setNotice(''); }} />
        <Stack direction="row" justifyContent="space-between">
          {suggestion && <Button disabled={busy || access === suggestion} onClick={() => { setNotice(''); setAccess(suggestion); }}>Use current amenities</Button>}
          <Button variant="contained" disabled={busy || !state.saved || !access.trim() || access.trim() === original} onClick={saveAccess}>Save guest access</Button>
        </Stack>
      </Stack> : <Stack spacing={2} pt={2}>
        <Typography variant="body2">Shared by linked units. Copy includes the HausIn closing below.</Typography>
        <ContentField {...props} limit={6000} label="Other things to note · English" value={notes}
          copyValue={condoNotes(notes, closing)} change={text => { setNotice(''); setNotes(text); }} />
        <Box bgcolor="action.hover" borderRadius={1} p={1.5}>
          <Typography variant="caption">Shared closing · Edit in Airbnb Listing → HausIn templates</Typography>
          <Typography variant="body2" whiteSpace="pre-wrap">{closing}</Typography>
        </Box>
        <Button sx={{ alignSelf: 'flex-end' }} variant="contained" disabled={busy || !state.saved || notes.trim() === savedNotes}
          onClick={saveNotes}>Save other things to note</Button>
      </Stack>}
    </DialogContent>
    <DialogActions>
      <Box flex={1} role="status">{error || state.error || notice}</Box>
      <Button disabled={busy} onClick={dismiss}>Close</Button>
    </DialogActions>
  </Dialog>;
}
