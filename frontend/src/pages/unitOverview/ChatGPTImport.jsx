import React, { useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, MenuItem, Snackbar, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { dashboardFormSx } from '../../components/layout/DashboardForm';
import { api, request } from '../photoLibrary';
import { AreaFields } from './ListingTools';
import { matchDescription, matchRoom } from './importRooms';
import { UnitRoomSelect } from './Rooms';

const fields = { caption: 'Caption · EN', alt: 'Alt text · EN', captionEs: 'Caption · ES', altEs: 'Alt text · ES' };

export default function ChatGPTImport({ areas = [], unit, condo, plan, refresh, disabled }) {
  const target = condo ? '/condo/' + condo.id : '/unit/' + unit.id;
  const areaLabel = condo ? 'Shared areas' : 'Rooms & Areas';
  const [tab, setTab] = useState('areas');
  const [areaEdits, setDrafts] = useState([]);
  // Explicit Skip and Unassigned choices must survive edits and tab switches.
  const drafts = areaEdits.map(d => ({
    ...d, key: d.key ?? matchDescription(d.name, plan.options, areaEdits),
  }));
  const mapped = drafts.filter(d => d.key !== '');
  const duplicateRooms = new Set(mapped.map(d => d.key)).size !== mapped.length;
  const [file, setFile] = useState(null);
  const [photoEdits, setRows] = useState([]);
  const rows = photoEdits.map(p => ({
    ...p, roomId: p.roomId === undefined ? matchRoom(p.room, plan.options) : p.roomId,
  }));
  function replaces(draft) {
    const current = areas.find(area => area.key === draft.key);
    return current && ['description', 'descriptionEs'].some(k => current[k]?.trim() && current[k].trim() !== draft[k].trim());
  }
  const overwrites = mapped.filter(replaces).length;
  const [revision, setRevision] = useState();
  const [digest, setDigest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const close = () => { setFile(null); setRows([]); setDrafts([]); setError(''); };
  const update = (index, patch) => setRows(prev => prev.map((r, i) => i === index ? { ...r, ...patch } : r));
  const selected = {};
  rows.forEach(({ include, roomId, update, caption, alt, captionEs, altEs }, index) => {
    if (include) selected[index] = { ...(update ? { update } : condo ? { division: roomId } : { roomId }), caption, alt, captionEs, altEs };
  });
  const count = Object.keys(selected).length;
  const updates = rows.filter(r => r.update);
  const incomplete = Object.values(selected).some(row => Object.keys(fields).some(key => !row[key].trim()));

  const total = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const summary = total(count, 'photo') + (drafts.length ? ' · ' + total(mapped.length, 'description') : '');

  async function send(zip, action) {
    setBusy(true);
    setError('');
    setFile(zip);
    try {
      if (zip.size > 128 * 1024 * 1024) throw new Error('Choose a ZIP up to 128 MB.');
      const header = action === 'preview' ? { action } : { action, digest, revision, selected, ...(mapped.length ? { areas: mapped } : {}) };
      const response = await request(api + target + '/import', {
        method: 'POST', body: new Blob([JSON.stringify(header) + '\n', zip], { type: 'application/octet-stream' }),
      });
      const result = await response.json();
      if (action === 'preview') {
        setRevision(result.revision);
        setDigest(result.digest);
        setTab(result.areas?.length ? 'areas' : 'photos');
        setDrafts(result.areas || []);
        setRows(result.photos.map(row => ({ ...row, include: !row.duplicate && !row.update })));
      } else {
        await refresh();
        close();
        setNotice('Imported ' + result.imported + (result.imported === 1 ? ' photo' : ' photos') +
          (result.updated ? ' · Updated ' + result.updated : '') +
          (mapped.length ? ' · ' + total(mapped.length, condo ? 'area description' : 'room description') : ''));
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return <>
    <Button component="label" variant="outlined" disabled={disabled || busy}>Import from ChatGPT
      <input hidden type="file" accept=".zip" aria-label="Choose ChatGPT ZIP" disabled={disabled || busy}
        onChange={e => {
          const zip = e.target.files[0];
          e.target.value = '';
          if (zip) send(zip, 'preview');
        }} />
    </Button>
    <Snackbar open={!!notice} message={notice} autoHideDuration={3000} onClose={() => setNotice('')} />
    <Dialog open={!!file} fullWidth maxWidth="lg" onClose={busy ? undefined : close} aria-labelledby="import-title"
      sx={theme => ({ ...dashboardFormSx(theme), '& .MuiDialog-paper': {
        ...dashboardFormSx(theme)['& .MuiDialog-paper'], maxWidth: 1140,
      } })}>
      <DialogTitle id="import-title">Import from ChatGPT · {condo ? condo.name : unit.unit_name}</DialogTitle>
      {!!rows.length && <Box sx={{ px: 3, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        {condo && <Typography variant="body2">Enabled amenities and Other are shared with all linked units. Unassigned stays in this condo.</Typography>}
        <Tabs value={tab} onChange={(_, next) => setTab(next)} aria-label="Import review">
          <Tab id="import-areas" aria-controls="review-areas" value="areas" label={areaLabel + ' (' + drafts.length + ')'} />
          <Tab id="import-photos" aria-controls="review-photos" value="photos" label={'Photos (' + rows.length + ')'} />
        </Tabs>
        {!!updates.length && <FormControlLabel label={'Update existing photos (' + updates.length + ')'}
          control={<Checkbox checked={updates.every(r => r.include)} disabled={busy}
            indeterminate={updates.some(r => r.include) && !updates.every(r => r.include)}
            onChange={(_, include) => setRows(prev => prev.map(r => r.update ? { ...r, include } : r))} />} />}
        {overwrites > 0 && <Alert severity="warning" sx={{ mb: 1 }}>
          Import will replace {total(overwrites, 'saved description')}. Choose Skip description to keep existing text.
        </Alert>}
        {duplicateRooms && <Alert severity="warning">Choose a different area for each description.</Alert>}
        {incomplete && <Alert severity="warning">Complete both languages for selected photos in Photos.</Alert>}
      </Box>}
      <DialogContent key={tab} sx={{ overscrollBehavior: 'contain', pt: 2 }}>
        {busy && !rows.length && <Typography>Checking photos and metadata…</Typography>}
        {!!rows.length && tab === 'areas' && <Box role="tabpanel" id="review-areas" aria-labelledby="import-areas">
          <Typography variant="body2">{drafts.length
            ? 'Unique area names are matched automatically. Review the matches or skip a description. Photo assignments are separate.'
            : 'This package has no area descriptions. Review individual photos in Photos.'}</Typography>
          {drafts.map((draft, i) => {
            const updateDraft = patch => setDrafts(prev => prev.map((d, index) => index === i ? { ...d, ...patch } : d));
            const existing = replaces(draft);
            return <Stack key={i} direction={{ xs: 'column', md: 'row' }} gap={2} sx={{ py: 1.5 }}>
              <TextField select size="small" sx={{ width: 190, flexShrink: 0 }} label={draft.name} value={draft.key}
                disabled={busy} onChange={e => updateDraft({ key: e.target.value })} SelectProps={{ displayEmpty: true }}
                InputLabelProps={{ shrink: true }} FormHelperTextProps={{ sx: { color: 'warning.dark' } }}
                helperText={existing ? 'Replaces saved text' : ''}>
                <MenuItem value="">Skip description</MenuItem>
                {plan.options.map(r => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
              </TextField>
              <AreaFields previous={condo && existing ? areas.find(a => a.key === draft.key) : null} value={draft} change={updateDraft} disabled={busy} />
            </Stack>;
          })}
        </Box>}
        {!!rows.length && tab === 'photos' && <Box role="tabpanel" id="review-photos" aria-labelledby="import-photos">
          <Typography variant="body2">Exact matches are preselected. Unmatched photos stay Unassigned. No listing labels will be applied.</Typography>
          {rows.map((row, i) => <Box key={i} sx={{ borderBottom: 1, borderColor: 'divider', pb: 2, pt: 1 }}>
            <FormControlLabel label={row.filename} control={<Checkbox checked={row.include} disabled={busy || row.duplicate}
              onChange={(_, include) => update(i, { include })} />} />
            {row.update && <Alert severity="info">Existing photo · Check to update its text and guide. The image and area stay unchanged.</Alert>}
            {row.recommendation && <Typography variant="body2">Guide · {row.recommendation.decision === 'use' ?
              'Recommended #' + row.recommendation.order : 'Archive candidate'} · {row.recommendation.reason}</Typography>}
            {row.duplicate && <Typography variant="caption">Duplicate photo · skipped</Typography>}
            {!row.duplicate && <Stack direction={{ xs: 'column', md: 'row' }} gap={2} mt={1}>
              <Stack gap={1.5} sx={{ flex: 1 }}>
                <Stack direction="row" gap={1}>
                  {(row.original ? ['original','enhanced'] : ['enhanced']).map(key => <Box key={key} sx={{ flex: 1, minWidth: 0 }}>
                    <Box component="img" alt={key} src={row[key]} sx={{ width: '100%', height: row.original ? 140 : 175, objectFit: 'contain', bgcolor: 'grey.100' }} />
                    <Typography variant="caption">{key === 'original' ? 'Source' : 'Final photo'}</Typography>
                  </Box>)}
                </Stack>
                <Box sx={{ width: 190, '& .MuiTextField-root': { width: 190 } }}>
                  {row.update ? (row.room || 'Unassigned') : condo ? <TextField select size="small" label="Shared area" value={row.roomId ?? ''}
                    disabled={!row.include || busy} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}
                    helperText={row.room && !row.roomId ? 'Suggested · ' + row.room : ''}
                    onChange={e => update(i, { roomId: e.target.value || null })}>
                    <MenuItem value="">Unassigned</MenuItem>
                    {plan.options.map(r => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
                  </TextField> : <UnitRoomSelect plan={plan} value={row.roomId} disabled={!row.include || busy}
                    legacy={row.room ? 'Suggested room · ' + row.room : undefined} onChange={roomId => update(i, { roomId })} />}
                </Box>
              </Stack>
              {['', 'Es'].map(lang => <Stack key={lang} gap={2} sx={{ flex: 1 }}>
                {['caption','alt'].map(base => {
                  const key = base + lang;
                  return <TextField key={key} multiline minRows={4} required size="small" label={fields[key]}
                    helperText={row.previous && row.previous[key] !== row[key] ? 'Current · ' + (row.previous[key] || '—') : ''}
                    inputProps={{ maxLength: base === 'alt' ? 500 : 1000 }} disabled={!row.include || busy}
                    value={row[key]} error={row.include && !row[key].trim()} onChange={e => update(i, { [key]: e.target.value })} />;
                })}
              </Stack>)}
            </Stack>}
          </Box>)}
        </Box>}
      </DialogContent>
      <DialogActions>
        {error && <Alert severity="error" sx={{ mr: 'auto' }}>{error}</Alert>}
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button variant="contained" disabled={(!count && !mapped.length) || duplicateRooms || incomplete || busy} onClick={() => send(file, 'import')}>
          {busy && rows.length ? 'Importing…' : 'Import ' + summary}
        </Button>
      </DialogActions>
    </Dialog>
  </>;
}
