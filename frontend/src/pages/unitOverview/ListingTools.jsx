import React, { useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { ContentCopy, DownloadOutlined } from '@mui/icons-material';
import { api, Photo, request } from '../photoLibrary';
import { dashboardFormSx } from '../../components/layout/DashboardForm';
import { filePath } from './pictureWorkspace';

export function AreaFields({ value, change, disabled, previous }) {
  return ['description', 'descriptionEs'].map(key => <TextField key={key} multiline minRows={2} size="small"
    label={'Area description · ' + (key === 'description' ? 'EN' : 'ES')} fullWidth disabled={disabled}
    helperText={previous?.[key] && previous[key] !== value[key] ? 'Current · ' + previous[key] : ''}
    inputProps={{ maxLength: 2000 }} value={value[key] || ''} onChange={e => change({ [key]: e.target.value })} />);
}

export function AreaEditor({ path, revision, room, areas = [], names = [], refresh, disabled }) {
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = key => setDraft({ key, description: '', descriptionEs: '', ...areas.find(a => a.key === key) });
  const close = () => { setDraft(null); setError(''); };
  async function save() {
    setBusy(true);
    try {
      await request(path + '/areas', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, revision }) });
      await refresh();
      close();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <>
    <Button disabled={disabled} variant="outlined" onClick={() => load(room?.id ?? '')}>
      {room ? 'Room description' : 'Shared areas'}
    </Button>
    {draft && <Dialog open fullWidth sx={dashboardFormSx} onClose={busy ? undefined : close}>
      <DialogTitle>{room ? room.name + ' · Description' : 'Shared condo areas'}</DialogTitle>
      <DialogContent><Stack spacing={2}>
        {!room && <>
          <Typography variant="body2">Choose or add an area. Its name and descriptions appear in every linked unit.</Typography>
          <Autocomplete freeSolo options={names} inputValue={draft.key} disabled={busy}
            onInputChange={(_, value, reason) => { if (reason !== 'reset' || value) load(value); }}
            renderInput={props => <TextField {...props} label="Shared area name" size="small"
              inputProps={{ ...props.inputProps, maxLength: 100 }} />} />
        </>}
        <AreaFields value={draft} disabled={busy} change={patch => setDraft({ ...draft, ...patch })} />
        {error && <Alert severity="error">{error}</Alert>}
      </Stack></DialogContent>
      <DialogActions><Button disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={busy || !String(draft.key).trim()} variant="contained" onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>}
  </>;
}

export function CopyText({ label, text }) {
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Copied');
    } catch { setStatus('Select text to copy'); }
    setTimeout(() => setStatus(''), 2000);
  }
  return <Stack direction="row" gap={1} alignItems="center">
    <Typography variant="body2" sx={{ flex: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }}>
      <strong>{label}</strong> · <span>{text || 'Missing'}</span>
    </Typography>
    <Button size="small" disabled={!text} aria-label={'Copy ' + label} startIcon={<ContentCopy />} onClick={copy}>
      {status || 'Copy'}
    </Button>
  </Stack>;
}

export function SharedArea({ group, close }) {
  return <Dialog open fullWidth maxWidth="md" onClose={close}>
    <DialogTitle>Shared · {group.name}</DialogTitle>
    <DialogContent>
      <Typography variant="body2">Shared from Condo Details. Choose photos for this unit in Pictures → All Photos.</Typography>
      <CopyText label="Description EN" text={group.area?.description} />
      <CopyText label="Description ES" text={group.area?.descriptionEs} />
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 1, mt: 2 }}>
        {group.photos.map(p => <Box key={p.id}>
          <Photo path={filePath(p)} alt={p.alt} adjustments={p.adjustments} />
          {p.recommendation && <Typography variant="caption" color="text.secondary">
            {p.recommendation.decision === 'use' ? 'Recommended · ' + p.recommendation.order : 'Archive candidate'}
          </Typography>}
          {p.caption && <Typography variant="body2">{p.caption}</Typography>}
        </Box>)}
      </Box>
      {!group.photos.length && <Typography>No shared photos yet.</Typography>}
    </DialogContent>
    <DialogActions><Button onClick={close}>Close</Button></DialogActions>
  </Dialog>;
}

export function ListingExport({ unit, data, selection, disabled, guideOrder, guideLabel = 'Export recommended' }) {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState('EN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { order, main } = data.channels.Airbnb;
  const ids = guideOrder || [...new Set([main, ...order, ...(selection || [])])].filter(id => id && (!selection || selection.includes(id)));
  const byId = new Map(data.active.map(photo => [photo.id, photo]));
  const photos = ids.map(id => byId.get(id)).filter(Boolean);
  const suffix = lang === 'EN' ? '' : 'Es';
  const seen = new Set();
  async function download() {
    setBusy(true);
    setError('');
    try {
      const response = await request(api + '/unit/' + unit.id + '/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, revision: data.revision }),
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = unit.unit_name + '_Airbnb.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <>
    <Button variant="outlined" disabled={disabled} onClick={() => { setError(''); setOpen(true); }}>
      {guideOrder ? guideLabel + ' (' + photos.length + ')' : selection ? 'Export selected' : 'Airbnb export (' + photos.length + ')'}
    </Button>
    {open && <Dialog open fullWidth maxWidth="md" onClose={busy ? undefined : () => setOpen(false)}>
      <DialogTitle>Airbnb · {unit.unit_name} · {photos.length} photos</DialogTitle>
      <DialogContent dividers>
        <Stack direction="row" gap={2} alignItems="center">
          {!guideOrder && <ToggleButtonGroup size="small" exclusive value={lang} onChange={(_, value) => value && setLang(value)}>
            <ToggleButton value="EN">EN</ToggleButton><ToggleButton value="ES">ES</ToggleButton>
          </ToggleButtonGroup>}
          <Typography variant="body2">{photos.length
            ? 'Copy text below or download full-size photos by area with both languages in Descriptions.txt. Nothing is published.'
            : 'In All Photos, select pictures and choose + Airbnb or Export selected.'}</Typography>
        </Stack>
        {photos.map((p, i) => {
          const shared = p.type === 'condo';
          const key = shared ? p.division : p.roomId;
          const group = p.type + '/' + key;
          const first = !seen.has(group);
          seen.add(group);
          const area = (shared ? data.sharedAreas : data.areas)?.find(a => a.key === key);
          return <Stack key={p.id} direction="row" gap={2} sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' }}>
            <Box sx={{ width: 150 }}><Photo path={filePath(p)} alt={p.alt} adjustments={p.adjustments} /></Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle2">{String(i + 1).padStart(3, '0')} · {shared && 'Shared · '}{p.division || 'Unassigned'}</Typography>
              {first && <CopyText label="Area" text={area?.['description' + suffix]} />}
              <CopyText label="Caption" text={p['caption' + suffix]} />
              <CopyText label="Visual description (Alt text)" text={p['alt' + suffix]} />
            </Box>
          </Stack>;
        })}
      </DialogContent>
      <DialogActions>
        {error && <Alert severity="error">{error}</Alert>}
        {photos.length > 100 && <Typography>Select up to 100 photos per ZIP.</Typography>}
        <Button disabled={busy} onClick={() => setOpen(false)}>Close</Button>
        <Button variant="contained" startIcon={<DownloadOutlined />} disabled={busy || !photos.length || photos.length > 100}
          onClick={download}>{busy ? 'Preparing…' : 'Download ZIP'}</Button>
      </DialogActions>
    </Dialog>}
  </>;
}
