import { transfer } from './importBatches';
import { holdImport, readDraft, writeDraft } from '../ListingDraftStore';
import React, { useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, MenuItem, Snackbar, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import UploadOutlined from '@mui/icons-material/UploadOutlined';
import { dashboardFormSx } from '../../components/layout/DashboardForm';
import { api, request } from '../photoLibrary';
import { individualDescription, AreaFields } from './ListingTools';
import { matchDescription, matchRoom } from './importRooms';
import { saveCoverLayer } from './airbnbCover';
import { UnitRoomSelect } from './Rooms';

const fields = { caption: 'Caption · EN', alt: 'Alt text · EN' };

export default function ChatGPTImport({ areas = [], unit, condo, plan, refresh, disabled, prepareListing, onListingSaved, onBusy }) {
  const target = condo ? '/condo/' + condo.id : '/unit/' + unit.id;
  const areaLabel = condo ? 'Shared areas' : 'Rooms & Areas';
  const [batchSize, setBatchSize] = useState(1);
  const [queue, setQueue] = useState([]);
  const [listing, setListing] = useState(null);
  const [gallery, setGallery] = useState(null);
  const [changes, setChanges] = useState([]);
  const [confirmed, setConfirmed] = useState(false);
  const [notes, setNotes] = useState('');
  const [acceptNotes, setAcceptNotes] = useState(false);
  const [access, setAccess] = useState('');
  const [acceptAccess, setAcceptAccess] = useState(false);
  const [output, setOutput] = useState('');
  const [acceptOutput, setAcceptOutput] = useState(false);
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
  const condoOptions = condo && !plan.options.some(o => o.id === 'Exterior')
    ? [{ id: 'Exterior', name: 'Exterior' }, ...plan.options] : plan.options;
  const rows = photoEdits.map(p => ({
    ...p, roomId: p.roomId === undefined ? matchRoom(p.room, condo ? condoOptions : [...plan.options, { id: 'other', name: 'Other' }]) : p.roomId,
  })).map(p => {
    if (!p.roomDescriptions) return p;
    const key = p.update ? p.room : p.roomId;
    const name = plan.options.find(o => o.id === key)?.name || key;
    const inherited = !individualDescription(name) && (mapped.find(a => a.key === key) || areas.find(a => a.key === key))?.description;
    return inherited ? { ...p, inherited, caption: inherited } : p;
  });
  function replaces(draft) {
    const current = areas.find(area => area.key === draft.key);
    return current && current.description?.trim() && current.description.trim() !== draft.description.trim();
  }
  const overwrites = mapped.filter(replaces).length;
  const [revision, setRevision] = useState();
  const [digest, setDigest] = useState('');
  const [savingContent, setSavingContent] = useState(false);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const close = () => { setListing(null); setQueue([]); setNotes(''); setAcceptNotes(false); setAccess(''); setAcceptAccess(false); setOutput(''); setAcceptOutput(false); setFile(null); setRows([]); setDrafts([]); setChanges([]); setGallery(null); setConfirmed(false); setError(''); };
  const update = (index, patch) => setRows(prev => prev.map((r, i) => i === index ? { ...r, ...patch } : r));
  const selected = {};
  rows.forEach(({ include, roomId, update, archive, disposition, caption, alt }, index) => {
    if (include) selected[index] = { ...(update ? { update } : condo ? { division: roomId, ...(archive ? { archive: true } : {}) } : {
      roomId, ...(disposition ? { disposition, ...(archive ? { archive: true } : {}) } : {}),
    }), caption, alt };
  });
  const enablesExterior = condo && !condo.exterior && (
    Object.values(selected).some(row => row.division === 'Exterior' && !row.archive) ||
    changes.some(change => change.room === 'Exterior' && change.action !== 'Archive'));
  const count = Object.keys(selected).length;
  const updates = rows.filter(r => r.update);
  const incomplete = rows.some(row => row.include && Object.keys(fields).some(key =>
    !row[key]?.trim() || (row.roomDescriptions && [...row[key].trim()].length > 250)));

  const total = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const airbnbCount = Object.values(selected).filter(row => row.disposition === 'airbnb').length;
  const needsRoom = Object.values(selected).some(row => row.disposition === 'airbnb' && !row.roomId);
  const archiveCount = Object.values(selected).filter(row => row.archive).length;
  const saveNotes = Boolean(condo && notes && acceptNotes);
  const saveAccess = Boolean(condo && access && acceptAccess);
  const saveOutput = Boolean(condo && output && acceptOutput);
  const summary = (changes.length ? total(changes.length, 'update') + (count ? ' · ' + total(count, 'new photo') : '') : (saveNotes || saveAccess || saveOutput) && !count ? (saveNotes || saveAccess ? 'condo content' : 'neighborhood') : total(count, 'photo')) + (drafts.length ? ' · ' + total(mapped.length, 'description') : '');

  async function send(zip, action, batch = batchSize) {
    const commitListing = action === 'import' && listing ? prepareListing(listing, true) : null;
    if (listing && action === 'import' && !commitListing) return;
    const { release, markPhotosCommitted } = holdImport();
    setBusy(true);
    onBusy?.(true);
    setError('');
    setFile(zip);
    setNotice('');
    try {
      const header = action === 'preview' ? { action } : { action, digest, revision, selected, ...(changes.length ? { applyChanges: confirmed } : {}), ...(mapped.length ? { areas: mapped.map(({ name, key, description }) => ({ name, key, description })) } : {}) };
      let result = { imported: 0 };
      if (action === 'preview' || count || mapped.length || changes.length || gallery) {
        result = await transfer(zip, header, async (part, fields) => {
          const response = await request(api + target + '/import', {
            method: 'POST', body: new Blob([JSON.stringify(fields) + '\n', part], { type: 'application/octet-stream' }),
          });
          return response.json();
        }, setProgress);
        setProgress('');
      }
      if (action === 'preview') {
        if (result.listing && !prepareListing) throw new Error('Import this ZIP under Airbnb Listing → Setup & Checklist.');
        if (result.listingOnly) {
          if (batch > 1) throw new Error('Choose the standalone listing ZIP separately.');
          const commit = prepareListing(result.listing);
          if (commit) {
            setSavingContent(true);
            if (!await commit()) throw new Error('Could not save listing copy.');
            onListingSaved?.();
          }
          close();
          return;
        }
        setListing(result.listing || null);
        setGallery(result.gallery || null);
        setChanges(result.changes || []);
        setConfirmed(false);
        setRevision(result.revision);
        setDigest(result.digest);
        setNotes(condo ? result.otherThingsToNote || '' : '');
        setAcceptNotes(Boolean(condo && result.otherThingsToNote));
        setAccess(condo ? result.guestAccess || '' : '');
        setAcceptAccess(Boolean(condo && result.guestAccess));
        setOutput(condo ? result.neighborhoodOutput || '' : '');
        setAcceptOutput(Boolean(condo && result.neighborhoodOutput));
        setTab(result.areas?.length ? 'areas' : 'photos');
        setDrafts(result.areas || []);
        setRows(result.photos.map(row => ({ ...row, roomDescriptions: result.roomDescriptions, include: !row.duplicate && !row.update,
          archive: !condo ? row.disposition === 'archive' : result.approvedCondo && !row.update && row.recommendation?.decision === 'archive' })));
        return;
      }
      if (condo && (count || mapped.length || changes.length)) refresh(result.amenityProfile);
      // A committed gallery batch must never be submitted again on a local storage failure.
      setRows([]);
      setChanges([]); setGallery(null);
      setDrafts([]);
      setListing(null);
      const writes = [];
      if (commitListing) writes.push(commitListing());
      if (!condo && gallery && gallery.coverLayer !== undefined) {
        try {
          writes.push(saveCoverLayer(unit.id, gallery.coverLayer));
        } catch {
          await refresh();
          throw new Error('Photos imported. Could not save the cover artwork.');
        }
      }
      if (saveOutput || saveAccess || saveNotes) {
        try {
          const key = 'hausin:listing:v1:condo-' + condo.id;
          const current = JSON.parse(readDraft(key) || '{}');
          if (!current || typeof current !== 'object' || Array.isArray(current)) throw new Error();
          writes.push(writeDraft(key, JSON.stringify({ ...current,
            ...(saveNotes ? { otherThingsToNote: notes } : {}),
            ...(saveOutput ? { neighborhoodOutput: output } : {}),
            ...(saveAccess ? { access: { ...current.access, en: access } } : {}),
          })));
          window.dispatchEvent(new StorageEvent('hausin:condo-draft', { key }));
        } catch {
          throw new Error('Photo changes are complete. Could not save tool output. Retry the text import.');
        }
      }
      setNotes(''); setAcceptNotes(false); setAccess(''); setAcceptAccess(false); setOutput('');
      setAcceptOutput(false);
      const media = Boolean(count || mapped.length || changes.length || gallery);
      if (media && writes.some(write => write?.then)) markPhotosCommitted();
      setSavingContent(writes.length > 0);
      const [copySaved] = await Promise.all(writes);
      if (!condo && media) await refresh();
      if (commitListing && !copySaved) throw new Error('Photos imported. Listing copy could not be saved.');
      if (commitListing) onListingSaved?.();
      setNotice((gallery ? 'Airbnb photo order saved' : (saveNotes || saveAccess) && !count ? 'Condo content saved' : saveOutput && !count ? 'Neighborhood saved' : 'Imported ' + result.imported + (result.imported === 1 ? ' photo' : ' photos')) +
        (result.updated ? ' · Updated ' + result.updated : '') +
        (mapped.length ? ' · ' + total(mapped.length, condo ? 'area description' : 'room description') : '') +
        (saveNotes && count ? ' · Other things to note saved' : '') + (saveOutput && count ? ' · Neighborhood saved' : '') + (saveAccess && count ? ' · Guest access saved' : ''));
      if (queue.length) {
        setQueue(queue.slice(1));
        await send(queue[0], 'preview');
      } else close();
    } catch (e) { setError(e.message); }
    finally { setProgress(''); release(); setSavingContent(false); setBusy(false); onBusy?.(false); }
  }

  const fileInput = (
    <input hidden multiple type="file" accept=".zip" aria-label={prepareListing ? 'Import listing ZIP' : 'Choose ChatGPT ZIP'} disabled={disabled || busy}
      onChange={e => {
        const [zip, ...rest] = Array.from(e.target.files).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
        setBatchSize(rest.length + 1);
        setQueue(rest);
        e.target.value = '';
        if (zip) send(zip, 'preview', rest.length + 1);
      }} />
  );
  return <>
    {condo ? (
      <IconButton component="label" size="small" color="primary" title="Upload ZIP" aria-label="Upload ZIP"
        disabled={disabled || busy}>
        <UploadOutlined fontSize="small" />
        {fileInput}
      </IconButton>
    ) : (
      <Button component="label" size={prepareListing ? 'small' : 'medium'} variant="outlined" disabled={disabled || busy}>
        {prepareListing ? 'Import listing ZIP' : 'Import from ChatGPT'}
        {fileInput}
      </Button>
    )}
    <Snackbar open={!!notice} message={notice} autoHideDuration={3000} onClose={() => setNotice('')} />
    <Dialog open={!!file} fullWidth maxWidth="lg" onClose={busy ? undefined : close} aria-labelledby="import-title"
      sx={theme => ({ ...dashboardFormSx(theme), '& .MuiDialog-paper': {
        ...dashboardFormSx(theme)['& .MuiDialog-paper'], maxWidth: 1140,
      } })}>
      <DialogTitle id="import-title">Import from ChatGPT · {condo ? condo.name : unit.unit_name}</DialogTitle>
      {progress && <Typography role="status" sx={{ px: 3 }}>{progress}</Typography>}
      {batchSize > 1 && <Typography sx={{ px: 3 }}>ZIP {batchSize - queue.length} of {batchSize} · {file?.name}</Typography>}
      {listing && <Alert severity="info">Includes listing copy · {listing.title}. Import replaces the saved listing fields included in this ZIP.</Alert>}
      {gallery && <Alert severity="info"> {gallery.full ? 'Full reassessment · Confirm existing allocations, descriptions and selection. Includes' : gallery.update ? 'Photo update · Listing text and cover artwork stay unchanged. Apply the reviewed order with' : 'Import replaces this unit’s Airbnb cover and order with the reviewed picks and automatic sequence, including'} {gallery.shared.length} shared photos.{gallery.coverLayer && ' The cover artwork will follow your cover selection.'}</Alert>}
      {!!airbnbCount && <Alert severity="info">{airbnbCount} selected photo(s) will be labeled Airbnb.{!changes.length && ' Existing selections are unchanged.'}</Alert>}
      {needsRoom && <Alert severity="warning">Assign a room or Other to each Airbnb photo in Photos.</Alert>}
      {enablesExterior && <Alert severity="info">Importing these photos will check Exterior in Condo Amenities.</Alert>}
      {!!archiveCount && <Alert severity="info">{archiveCount} selected photo(s) will go directly to Archived.</Alert>}
      {(!!rows.length || !!drafts.length) && <Box sx={{ px: 3, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        {condo && <Typography variant="body2">Every active photo is included on linked Airbnb listings. Unassigned photos appear under Additional photos.</Typography>}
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
        {incomplete && <Alert severity="warning">Complete descriptions and visual descriptions for selected photos in Photos.</Alert>}
      </Box>}
      <DialogContent key={tab} sx={{ overscrollBehavior: 'contain', pt: 2 }}>
        {busy && !rows.length && <Typography>{savingContent ? 'Saving listing changes…' : 'Checking photos and metadata…'}</Typography>}
        {!!changes.length && <Box mb={2}>
          <Typography variant="subtitle2">Existing {condo ? 'condo' : 'unit'} photos · {changes.length} changes</Typography>
          {changes.map(change => <Box key={change.id} py={0.5}>
            <strong>{change.action}</strong> · {change.filename} · {change.from || 'Unassigned'} → {change.room || 'Unassigned'}
            {change.replacement && <Typography>Replace in the same position with {change.replacement}</Typography>}
            {!!change.covers && change.action === 'Archive' && <Alert severity="warning">Confirm the cover in {change.covers} affected listing guide(s).</Alert>}
            {!!change.usage && <Alert severity="warning">Used by {change.usage} unit(s). This affects their shared galleries.</Alert>}
            {Object.entries(change.text).map(([key, value]) => <Typography key={key} variant="body2">{fields[key]} · {value}</Typography>)}
          </Box>)}
        </Box>}
        {!!notes && <Box mb={2}>
          <FormControlLabel control={<Checkbox checked={acceptNotes} disabled={busy}
            onChange={(_, checked) => setAcceptNotes(checked)} />} label="Replace Other things to note" />
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{notes}</Typography>
        </Box>}
        {!!access && <Box mb={2}>
          <FormControlLabel control={<Checkbox checked={acceptAccess} disabled={busy}
            onChange={(_, checked) => setAcceptAccess(checked)} />} label="Replace Guest access" />
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{access}</Typography>
        </Box>}
        {!!output && <Box mb={2}>
          <FormControlLabel control={<Checkbox checked={acceptOutput} disabled={busy}
            onChange={(_, checked) => setAcceptOutput(checked)} />} label="Replace Neighborhood & Other Details tool output" />
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{output}</Typography>
        </Box>}
        {(!!rows.length || !!drafts.length) && tab === 'areas' && <Box role="tabpanel" id="review-areas" aria-labelledby="import-areas">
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
          <Typography variant="body2">Exact matches are preselected. Unmatched photos stay Unassigned.
            {rows.some(row => row.disposition) ? ' Reviewed decisions apply when you import.' : ' No listing labels will be applied.'}</Typography>
          {rows.map((row, i) => <Box key={i} sx={{ borderBottom: 1, borderColor: 'divider', pb: 2, pt: 1 }}>
            <FormControlLabel label={row.filename} control={<Checkbox checked={row.include} disabled={busy || row.duplicate}
              onChange={(_, include) => update(i, { include })} />} />
            {row.update && <Alert severity="info">Existing photo · Check to update its text and guide. The image and area stay unchanged.</Alert>}
            {row.disposition && !row.duplicate && <Typography variant="body2" fontWeight={600}>
              {{ airbnb: 'Label Airbnb', keep: 'Keep active without a label', archive: 'Archive on import' }[row.disposition]}
            </Typography>}
            {row.recommendation && <Typography variant="body2">Guide · {row.recommendation.decision === 'use' ?
              'Recommended #' + row.recommendation.order : row.archive ? 'Archive on import' : 'Archive candidate'} · {row.recommendation.reason}</Typography>}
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
                    {condoOptions.map(r => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
                  </TextField> : <UnitRoomSelect plan={plan} value={row.roomId} disabled={!row.include || busy}
                    legacy={row.room ? 'Suggested room · ' + row.room : undefined} onChange={roomId => update(i, { roomId })} />}
                </Box>
              </Stack>
              <Stack gap={2} sx={{ flex: 1 }}>
                {row.inherited && <Typography variant="body2">Room description · {row.inherited}</Typography>}
                {(row.inherited ? ['alt'] : ['caption','alt']).map(base => {
                  const key = base;
                  return <TextField key={key} multiline minRows={4} required size="small" label={row.roomDescriptions ? (base === 'alt' ? 'Visual description' : 'Description') : fields[key]}
                    helperText={row.previous && row.previous[key] !== row[key] ? 'Current · ' + (row.previous[key] || '—') : ''}
                    inputProps={{ maxLength: row.roomDescriptions ? 250 : base === 'alt' ? 500 : 1000 }} disabled={!row.include || busy}
                    value={row[key]} error={row.include && !row[key].trim()} onChange={e => update(i, { [key]: e.target.value })} />;
                })}
              </Stack>
            </Stack>}
          </Box>)}
        </Box>}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        {error && <Alert severity="error" sx={{ mr: 'auto' }}>{error}</Alert>}
        <Button disabled={busy} onClick={close}>Cancel</Button>
        {!!queue.length && <Button disabled={busy} onClick={() => {
          setListing(null); setRows([]); setDrafts([]); setChanges([]); setGallery(null); setConfirmed(false); setNotes(''); setAcceptNotes(false); setAccess(''); setAcceptAccess(false); setOutput(''); setAcceptOutput(false);
          setQueue(queue.slice(1)); send(queue[0], 'preview');
        }}>Skip ZIP</Button>}
        {!!changes.length && <FormControlLabel
          label={condo ? 'Apply these changes to existing condo photos' : 'Apply these changes to existing unit photos'}
          sx={{ mr: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
          control={<Checkbox size="small" checked={confirmed} disabled={busy} onChange={(_, value) => setConfirmed(value)} />} />}
        <Button variant="contained" disabled={(!count && !mapped.length && !saveOutput && !saveAccess && !saveNotes && !changes.length && !gallery) || (!!changes.length && !confirmed) || duplicateRooms || incomplete || needsRoom || busy} onClick={() => send(file, 'import')}>
          {busy ? 'Importing…' : 'Import ' + summary}
        </Button>
      </DialogActions>
    </Dialog>
  </>;
}
