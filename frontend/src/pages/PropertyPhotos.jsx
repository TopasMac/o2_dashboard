import React, { useEffect, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Card, Checkbox, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton,
  Menu, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import {
  ArrowBack, ArrowForward, CloudUploadOutlined, LockOutlined, MoreHoriz, PhotoLibraryOutlined,
  Star, StarBorder,
} from '@mui/icons-material';
import PageScaffold from '../components/layout/PageScaffold';

import { missingAmenities } from './unitOverview/completion';
import { TourCards } from './unitOverview/PhotoTour';
import './unitOverview/PictureManager.css';
import ChatGPTImport from './unitOverview/ChatGPTImport';
import { AreaEditor } from './unitOverview/ListingTools';
import { UnitRoomSelect, useRoomPlan } from './unitOverview/Rooms';
import { api, labels, divisions, request, Photo, uploadPhoto, downloadPhoto } from './photoLibrary';

function impactMessage(data, ids) {
  const units = new Map(Object.entries(data.linkedUnits || {}).map(([id, name]) => [id, { name, uses: new Set() }]));
  for (const photo of ids) {
    for (const [id, channels] of Object.entries(data.usage?.[photo] || {})) {
      if (!units.has(id)) units.set(id, { name: 'Former unit #' + id, uses: new Set() });
      for (const [channel, use] of Object.entries(channels)) units.get(id).uses.add(channel + ' ' + use);
    }
  }
  const lines = [...units.values()].map(({ name, uses }) => name + (uses.size ? ' — ' + [...uses].join(', ') : ''));
  if (data.active.some(p => p.cover && ids.includes(p.id))) lines.unshift('Condo cover');
  return lines.length ? '\n\n' + lines.join('\n') : '';
}

function Editor({ plan, type, photo, path, archive, options, busy, close, change, impact }) {
  const [draft, setDraft] = useState(photo);
  const [error, setError] = useState('');
  const field = (name, label, limit) => (
    <TextField size="small" multiline minRows={2} label={label} value={draft[name] || ''} disabled={archive || busy}
      inputProps={{ maxLength: limit }} onChange={e => setDraft({ ...draft, [name]: e.target.value })} />
  );
  async function download() {
    try {
      await downloadPhoto(path);
    } catch (e) { setError(e.message); }
  }
  async function apply(action) {
    setError('');
    const { division, alt, caption, altEs, captionEs, labels: selected } = draft;
    if (action === 'delete' && !window.confirm('Permanently delete this photo and all its files? This cannot be undone.' +
      (type === 'condo' ? ' This affects ALL units in the condo.' + impact : ''))) return;
    if (type === 'condo' && action !== 'edit' && action !== 'delete' && !window.confirm('This changes the shared gallery for all units in this condo. Continue?' + impact)) return;
    const result = await change(photo, action === 'delete' ? { action, archived: archive } : { action, division, alt, caption, altEs, captionEs, labels: selected,
      ...(type === 'unit' && photo.roomId !== draft.roomId ? { roomId: draft.roomId } : {}) });
    if (result) setError(result);
    else close();
  }
  return (
    <Dialog open maxWidth="lg" fullWidth onClose={busy ? undefined : close}>
      <DialogTitle>{archive ? 'Archived photo' : 'Photo details'}</DialogTitle>
      <DialogContent>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ pt: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Photo adjustments={draft.adjustments} path={path} alt={draft.alt} preview />
            {!!(photo.hasEnhanced || photo.adjustments) && <Button disabled={busy}
              onClick={() => downloadPhoto(path, photo.adjustments, photo.hasEnhanced ? 'enhanced' : 'original')
                .catch(e => setError(e.message))}>Download enhanced</Button>}
            <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>Uploaded filename · {photo.originalFilename || 'Not recorded'}</Typography>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="caption">{photo.width} × {photo.height} · {(photo.size / 1048576).toFixed(2)} MB</Typography>
              <Button onClick={download}>Download original</Button>
            </Stack>
          </Box>
          <Stack spacing={2} sx={{ width: { md: 350 } }}>
            {type === 'unit' ? <UnitRoomSelect plan={plan} value={draft.roomId} disabled={archive || busy}
              onChange={roomId => setDraft({ ...draft, roomId })} legacy={plan.error || (!photo.roomId && photo.division ? 'Previous label: ' + photo.division : '')} /> :
            <Autocomplete freeSolo disabled={archive || busy} options={options} value={draft.division || null} inputValue={draft.division}
              onInputChange={(_, division, reason) => {
                if (reason !== 'reset' || division) setDraft(d => ({ ...d, division }));
              }}
              renderInput={params => <TextField {...params} label="Room or area" placeholder="Choose or type a name" size="small"
                inputProps={{ ...params.inputProps, maxLength: 100 }} />} />}
            {field('alt', 'Alt text', 500)}
            {field('caption', 'Caption', 1000)}
            {field('altEs', 'Alt text · ES', 500)}
            {field('captionEs', 'Caption · ES', 1000)}
            {type === 'condo' ? <Alert severity="info">Details are shared. Set listing labels for each unit under Unit Details → Pictures.</Alert> : <Box>
              <Typography variant="subtitle2">Listing labels</Typography>
              {labels.map(label => (
                <FormControlLabel key={label} label={label} control={<Checkbox disabled={archive || busy}
                  checked={draft.labels.includes(label)} onChange={(_, checked) => setDraft({
                    ...draft, labels: checked ? [...draft.labels, label] : draft.labels.filter(item => item !== label),
                  })} />} />
              ))}
              <Typography variant="body2" color="text.secondary">Choose either, both or neither. Labels never publish a photo.</Typography>
            </Box>}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="error" disabled={busy} onClick={() => apply('delete')}>Delete</Button>
        <Button color={archive ? 'primary' : 'warning'} disabled={busy} onClick={() => apply(archive ? 'restore' : 'archive')}>
          {archive ? 'Restore photo' : 'Archive photo'}
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button disabled={busy} onClick={close}>Cancel</Button>
        {!archive && <Button variant="contained" disabled={busy} onClick={() => apply('edit')}>Save changes</Button>}
      </DialogActions>
    </Dialog>
  );
}

function CondoImport({ data, ownerId, name, disabled, refresh }) {
  const amenities = data?.enabledAmenities || {};
  const options = Object.keys(amenities).map(key => ({ id: key, name: key }));
  function downloadBrief() {
    const brief = { condo: name, condoId: Number(ownerId), enabledAmenities: { ...amenities },
      amenityNotes: { ...data.amenityNotes } };
    const areas = (data.areas || []).filter(a => amenities[a.key] && (a.description || a.descriptionEs));
    const photos = data.active.filter(p => amenities[p.division]).map(p => ({
      originalFilename: p.originalFilename, room: p.division, caption: p.caption, captionEs: p.captionEs,
      alt: p.alt, altEs: p.altEs, recommendation: p.recommendation,
    }));
    if (areas.length || photos.length) brief.currentGuide = { areas, photos };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(brief, null, 2)], { type: 'application/json' }));
    link.download = 'HausIn-condo-' + ownerId + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <>
    <Tooltip title="Give this file to the photo chat with the shared photos. Includes the condo name, ID, enabled amenities, their notes and current guide text and filenames. Review notes for private details before sharing.">
      <span><Button disabled={disabled} onClick={downloadBrief}>Download condo brief</Button></span>
    </Tooltip>
    <ChatGPTImport condo={{ id: ownerId, name }} areas={data?.areas} plan={{ options }}
      refresh={refresh} disabled={disabled} />
    {!disabled && !options.length && <Typography variant="caption">Enable amenities in Overview to match shared areas.</Typography>}
  </>;
}

const condoArea = photo => photo.division || 'Other';

function condoGroups(data) {
  const names = new Set([...Object.keys(data.enabledAmenities || {}), ...(data.areas || []).map(a => a.key),
    ...data.active.map(condoArea)]);
  names.delete('Other');
  const groups = [...names, 'Other'].map(name => ({
    id: 'area/' + name, name, photos: data.active.filter(p => condoArea(p) === name),
  }));
  groups.push({ id: 'archive', name: 'Archived', photos: data.archive });
  return groups.map(group => ({ ...group, cover: group.photos.find(p => p.cover) || group.photos[0] }));
}

function SharedActions({ count, archive, destinations, busy, apply, clear }) {
  const [anchor, setAnchor] = useState(null);
  return <Stack className="pm-bulk" direction="row" alignItems="center" gap={1} flexWrap="wrap"
    sx={{ bgcolor: 'var(--wash, #edf5f4)' }}>
    <strong>{count} selected</strong>
    {!!destinations.length && <Button variant="contained" disabled={busy} aria-haspopup="menu"
      onClick={e => setAnchor(e.currentTarget)}>Move to…</Button>}
    <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
      {destinations.map(name => <MenuItem key={name} onClick={() => {
        setAnchor(null);
        apply(archive ? 'restore' : 'move', name);
      }}>{name}</MenuItem>)}
    </Menu>
    <Button color="primary" disabled={busy} onClick={() => apply(archive ? 'restore' : 'archive')}>
      {archive ? 'Restore selected' : 'Move to Archived'}</Button>
    <Button color="error" disabled={busy} onClick={() => apply('delete')}>Delete selected</Button>
    <Button sx={{ color: '#995C00' }} disabled={busy} onClick={clear}>Cancel</Button>
  </Stack>;
}

function CondoTiles({ photos, path, busy, checked, toggle, edit, change, canReorder }) {
  const [menu, setMenu] = useState(null);
  const current = menu && photos.find(p => p.id === menu.id);
  const act = action => {
    setMenu(null);
    if (action === 'edit') edit(current);
    else change(current, { action });
  };
  return <div className="pm-library">
    <div className="pm-grid">
      {photos.map((p, i) => <article key={p.id} className="pm-tile" data-active={checked.includes(p.id)}>
        <button type="button" className="pm-image" aria-label={'Open photo ' + (i + 1)} disabled={busy}
          title={p.caption || p.alt} onClick={() => checked.length ? toggle(p.id) : edit(p)}>
          <Photo fill adjustments={p.adjustments} path={path + '/' + p.id} alt={p.alt} />
        </button>
        {p.cover && <span className="pm-main"><Star /> Cover</span>}
        <Checkbox size="small" disabled={busy} checked={checked.includes(p.id)} onChange={() => toggle(p.id)}
          inputProps={{ 'aria-label': 'Select picture ' + (i + 1) }} />
        <div className="pm-tags">
          <span>{condoArea(p)}</span>
          {p.labels.map(label => <b key={label} title={label} aria-label={label}>{label[0]}</b>)}
        </div>
        <IconButton aria-label={'Picture ' + (i + 1) + ' actions'} disabled={busy || !!checked.length}
          onClick={event => setMenu({ anchor: event.currentTarget, id: p.id })}><MoreHoriz /></IconButton>
      </article>)}
    </div>
    {current && <Menu open anchorEl={menu.anchor} onClose={() => setMenu(null)}>
      <MenuItem onClick={() => act('edit')}>Photo details</MenuItem>
      <MenuItem disabled={current.cover} onClick={() => act('cover')}>Make cover</MenuItem>
      <MenuItem disabled={!canReorder || current === photos[0]} onClick={() => act('earlier')}>Move earlier</MenuItem>
      <MenuItem disabled={!canReorder || current === photos[photos.length - 1]} onClick={() => act('later')}>Move later</MenuItem>
    </Menu>}
  </div>;
}

export function Gallery({ path, type, name, onBusy, ownerId }) {
  const input = React.useRef(null);
  const plan = useRoomPlan(ownerId, type === 'unit');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [checked, setChecked] = useState([]);
  const selecting = checked.length > 0;
  const toggle = id => setChecked(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);
  const [view, setView] = useState(type === 'condo' ? 'tour' : 'all');
  const tour = view === 'tour';
  const allCondo = type === 'condo' && view === 'all';
  const [sort, setSort] = useState('Custom order');
  const archive = view === 'archive';
  const area = view.startsWith('area/') ? view.slice(5) : '';
  function openView(next) {
    setChecked([]);
    setView(next);
    setSort('Custom order');
    setRoom('');
    setFilter('All labels');
    setNotice('');
  }
  const [filter, setFilter] = useState('All labels');
  const [room, setRoom] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    request(path).then(r => r.json()).then(items => { if (live) setData(items); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [path, reload]);

  const photos = data?.[archive ? 'archive' : 'active'] || [];
  const areaOf = allCondo ? condoArea : p => p.division;
  const rooms = [...new Set(photos.map(areaOf).filter(Boolean))].sort();
  const shown = photos.filter(p => (!area || condoArea(p) === area) && (!room || areaOf(p) === room) &&
    (filter === 'All labels' || (filter === 'Unlabeled' ? !p.labels.length : p.labels.includes(filter))));
  if (sort === 'Newest first') shown.sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  if (sort === 'Room') shown.sort((a, b) => condoArea(a).localeCompare(condoArea(b)));
  const areaNames = [...new Set([...(type === 'condo' ? ['Other'] : []), ...divisions[type], ...rooms, ...(data?.areas || []).map(a => a.key)])];
  const filtered = Boolean(area || room) || filter !== 'All labels';

  function working(value) {
    setBusy(value);
    onBusy(value);
  }

  async function applyShared(action, division) {
    const count = checked.length;
    const verb = { move: 'Move', archive: 'Archive', restore: 'Restore', delete: 'Permanently delete' }[action];
    const target = division ? ' to ' + division : '';
    const warning = action === 'delete' ? ' All files will be deleted. This cannot be undone.' : '';
    if (!window.confirm(verb + ' ' + count + ' shared photo' + (count === 1 ? '' : 's') + target +
      '? This affects ALL units in ' + name + '.' + warning + impactMessage(data, checked))) return;
    working(true);
    setError('');
    setNotice('');
    try {
      const response = await request(path, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: data.revision, ids: checked, action, archived: archive, division }),
      });
      setData(await response.json());
      setChecked([]);
      setRoom('');
      setFilter('All labels');
      const result = { move: 'Moved', archive: 'Archived', restore: 'Restored', delete: 'Deleted' }[action];
      setNotice(result + ' ' + count + ' shared photo' + (count === 1 ? '' : 's') + target);
    } catch (e) { setError(e.message); }
    finally { working(false); }
  }

  async function change(photo, payload) {
    working(true);
    setError('');
    setNotice('');
    try {
      await request(path + '/' + photo.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, revision: data.revision }),
      });
      const next = await (await request(path)).json();
      setData(next);
      if (room && !next[archive ? 'archive' : 'active'].some(p => areaOf(p) === room)) setRoom('');
      return '';
    } catch (e) {
      setError(e.message);
      return e.message;
    } finally { working(false); }
  }

  async function upload(files) {
    if (!files.length) return;
    working(true);
    setError('');
    setFilter('All labels');
    setRoom('');
    const failures = [];
    let revision = data.revision;
    const known = new Set(data.active.map(p => p.id));
    let added = 0;
    let duplicates = 0;
    try {
      for (const [i, file] of files.entries()) {
        setNotice('Uploading ' + (i + 1) + ' of ' + files.length + '…');
        try {
          if (file.size > 20 * 1048576) throw new Error('Maximum size is 20 MB.');
          const query = new URLSearchParams();
          if (area) query.set('area', area);
          if (type === 'condo') query.set('revision', revision);
          const uploaded = await (await uploadPhoto(query.toString() ? path + '?' + query : path, file)).json();
          const { id } = uploaded;
          revision = uploaded.revision;
          if (known.has(id)) duplicates++;
          else { added++; known.add(id); }
        } catch (e) { failures.push(file.name + ' — ' + e.message); }
      }
      setNotice(added + ' added to ' + name + (duplicates ? ' · ' + duplicates + ' already in gallery' : ''));
      setData(await (await request(path)).json());
    } catch (e) { failures.push(e.message); }
    finally { setError(failures.join('\n')); working(false); }
  }

  const uploadButton = !selecting && !archive && <Button component="label" variant="contained" startIcon={<CloudUploadOutlined />} disabled={busy || !data}>
          {area ? 'Upload to ' + area : allCondo ? 'Upload Condo Pictures' : 'Upload photos'}
          <input ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || !data}
            onChange={e => { upload(Array.from(e.target.files)); e.target.value = ''; }} />
        </Button>;
  const selectAll = !!shown.length && <Button disabled={busy} onClick={() => setChecked(checked.length === shown.length ? [] : shown.map(p => p.id))}>
          {checked.length === shown.length ? 'Deselect all' : 'Select all'}
        </Button>;
  return (
    <Stack className={allCondo ? 'pm' : undefined} spacing={allCondo ? 0 : 2} sx={allCondo ? { minWidth: 0 } : undefined}>
      {allCondo ? <div className="pm-toolbar">
        <div className="pm-toolbar-row">
          <Button startIcon={<ArrowBack />} disabled={busy} onClick={() => openView('tour')}>Photo Tour</Button>
          <strong>All Photos ({shown.length})</strong>
          {!selecting && <>
            <AreaEditor path={path} revision={data?.revision} areas={data?.areas} names={areaNames}
              refresh={() => setReload(n => n + 1)} disabled={busy || !data} />
            <Box sx={{ flex: 1 }} />
            <CondoImport data={data} ownerId={ownerId} name={name} disabled={busy || !data}
              refresh={() => { setRoom(''); setFilter('All labels'); setReload(n => n + 1); }} />
          </>}
        </div>
        <div className="pm-toolbar-row">
          {!selecting && <div className="pm-filters">
            <TextField select label="Room or area" size="small" value={room || 'All areas'} disabled={busy}
              onChange={e => setRoom(e.target.value === 'All areas' ? '' : e.target.value)}>
              {['All areas', ...rooms].map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
            </TextField>
            <TextField select label="Sort by" size="small" value={sort} disabled={busy} onChange={e => setSort(e.target.value)}>
              {['Custom order', 'Newest first', 'Room'].map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
            </TextField>
            <TextField select label="Label" size="small" value={filter} disabled={busy} sx={{ width: 135 }}
              onChange={e => setFilter(e.target.value)}>
              {['All labels', ...labels, 'Unlabeled'].map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
            </TextField>
          </div>}
          {selectAll}
          <Box sx={{ flex: 1 }} />
          {uploadButton}
        </div>
      </div> : <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        {type === 'condo' && (tour ? <>
          <h2 style={{ margin: 0 }}>Photo Tour</h2>
          <Button sx={{ ml: 'auto' }} variant="outlined" startIcon={<PhotoLibraryOutlined />}
            disabled={busy || !data} onClick={() => openView('all')}>All Photos ({data?.active.length || 0})</Button>
        </> : <>
          <Button startIcon={<ArrowBack />} disabled={busy} onClick={() => openView('tour')}>Photo Tour</Button>
          <Typography variant="h6">{area || (archive ? 'Archived' : 'All Photos')} ({shown.length})</Typography>
        </>)}
        {type === 'condo' && !archive && !selecting && <AreaEditor path={path} revision={data?.revision} areas={data?.areas} names={areaNames}
          refresh={() => setReload(n => n + 1)} disabled={busy || !data} />}
        {type === 'unit' && <ToggleButtonGroup exclusive size="small" value={archive ? 'archive' : 'active'} disabled={busy || !data}
          onChange={(_, v) => { if (v) openView(v === 'archive' ? 'archive' : 'all'); }}>
          <ToggleButton value="active">Gallery ({data?.active.length || 0})</ToggleButton>
          <ToggleButton value="archive">Archived ({data?.archive.length || 0})</ToggleButton>
        </ToggleButtonGroup>}
        {!tour && !area && !selecting && <>
        <TextField select label="Label" size="small" value={filter} disabled={busy} sx={{ minWidth: 145 }}
          onChange={e => setFilter(e.target.value)}>
          {['All labels', ...labels, 'Unlabeled'].map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
        </TextField>
        <TextField select label="Room or area" size="small" value={room} disabled={busy} sx={{ minWidth: 175 }}
          onChange={e => setRoom(e.target.value)}>
          <MenuItem value="">All rooms and areas</MenuItem>
          {rooms.map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
        </TextField>
        </>}
        {!tour && <Box sx={{ flex: 1 }} />}
        {!selecting && !area && !archive && type === 'condo' && <CondoImport data={data} ownerId={ownerId} name={name}
          disabled={busy || !data} refresh={() => { setRoom(''); setFilter('All labels'); setReload(n => n + 1); }} />}
        {uploadButton}
      </Stack>}
      {tour && data && <>
        <Typography variant="body2" color="text.secondary">
          {data.active.length ? 'Open an area to view or add photos. Unassigned photos appear in Other.' : 'Upload the first photos for ' + name + '.'}
        </Typography>
        <div className="pm" style={{ padding: 0 }}>
          <TourCards rooms={condoGroups(data)} missing={new Set(missingAmenities(data).map(area => 'area/' + area))} busy={busy} onOpen={group => openView(group.id)}
            photoPath={photo => path + '/' + photo.id} />
          <button className="pm-drop" disabled={busy} onClick={() => input.current.click()}
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) upload(Array.from(e.dataTransfer.files)); }}>
            <CloudUploadOutlined />Drop photos here or select files to add to Other
            <small>Private · Admin only · JPEG, PNG or WebP · 20 MB and 32 MP maximum each</small>
          </button>
        </div>
      </>}
      {!tour && type === 'condo' && !!shown.length && (!allCondo || selecting) && <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        {!allCondo && selectAll}
        {selecting && <SharedActions count={checked.length} archive={archive} busy={busy}
          destinations={[...new Set([...condoGroups(data).filter(g => g.id !== 'archive').map(g => g.name),
            ...data.archive.map(p => p.division).filter(Boolean)])].filter(name => name !== area)}
          apply={applyShared} clear={() => setChecked([])} />}
      </Stack>}
      {!selecting && !tour && !archive && <Typography variant="body2" color="text.secondary">
        JPEG, PNG or WebP · Up to 20 MB and 32 MP each. Select a photo to edit its details.
        {area ? ' Open All Photos to reorder.' : filtered || sort !== 'Custom order' ? ' Clear filters and select Custom order to reorder photos.' : ''}
      </Typography>}
      {notice && <Alert severity="info">{notice}</Alert>}
      {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line' }}
        action={<Button onClick={() => { setChecked([]); setError(''); setReload(n => n + 1); }}>Refresh</Button>}>{error}</Alert>}
      {!data && !error && <CircularProgress />}
      {!tour && data && !shown.length && <Box sx={{ textAlign: 'center', p: 6, bgcolor: 'grey.50', borderRadius: 2 }}>
        <PhotoLibraryOutlined color="primary" sx={{ fontSize: 40 }} />
        <Typography variant="h6">{filtered ? 'No matching photos' : archive ? 'Archive is empty' : 'No photos yet'}</Typography>
        <Typography color="text.secondary">{area ? 'Upload photos to ' + area + '.' : filtered ? 'Try another room or label.' : archive
          ? 'Archived photos can be restored here.' : 'Upload the first photos for ' + name + '.'}</Typography>
      </Box>}
      {allCondo ? <CondoTiles photos={shown} path={path} busy={busy} checked={checked} toggle={toggle}
        edit={setSelected} change={change} canReorder={!filtered && sort === 'Custom order'} /> :
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(245px,100%),1fr))', gap: 2 }}>
        {!tour && shown.map((p, i) => (
          <Card variant="outlined" key={p.id} sx={{ position: 'relative',
            ...(checked.includes(p.id) && { borderColor: 'primary.main', boxShadow: '0 0 0 1px currentColor' }) }}>
            {type === 'condo' && <Checkbox size="small" disabled={busy} checked={checked.includes(p.id)}
              inputProps={{ 'aria-label': 'Select picture ' + (i + 1) }} onChange={() => toggle(p.id)}
              sx={{ position: 'absolute', right: 8, top: 8, zIndex: 1, bgcolor: 'white', p: .25,
                borderRadius: 1, '&:hover': { bgcolor: 'white' } }} />}
            <Box component="button" type="button" disabled={busy} aria-label={'Open photo ' + (i + 1)}
              onClick={() => selecting ? toggle(p.id) : setSelected(p)} sx={{ p: 0, border: 0, cursor: 'pointer', width: '100%', display: 'block' }}>
              <Photo adjustments={p.adjustments} path={path + '/' + p.id} alt={p.alt} />
            </Box>
            <Stack sx={{ p: 1.5 }} spacing={1}>
              <Typography variant="subtitle2" noWrap>{p.division || 'Unassigned area'}</Typography>
              <Typography variant="body2" noWrap color="text.secondary">{p.caption || p.alt || 'No description'}</Typography>
              <Stack direction="row" gap={0.5} alignItems="center">
                {p.cover && <Chip size="small" color="primary" label="Cover" />}
                {p.labels.map(label => <Chip key={label} size="small" label={label} />)}
                {!p.labels.length && <Chip size="small" variant="outlined" label="Unlabeled" />}
              </Stack>
              {!archive && !selecting && <Stack direction="row" alignItems="center">
                <Tooltip title={p.cover ? 'Current cover' : 'Make cover'}><span>
                  <IconButton size="small" color="primary" aria-label="Make cover" disabled={busy || p.cover} onClick={() => change(p, { action: 'cover' })}>
                    {p.cover ? <Star /> : <StarBorder />}
                  </IconButton>
                </span></Tooltip>
                <Box sx={{ flex: 1 }} />
                <IconButton aria-label="Move earlier" size="small" disabled={busy || filtered || i === 0} onClick={() => change(p, { action: 'earlier' })}><ArrowBack /></IconButton>
                <IconButton aria-label="Move later" size="small" disabled={busy || filtered || i === shown.length - 1} onClick={() => change(p, { action: 'later' })}><ArrowForward /></IconButton>
              </Stack>}
            </Stack>
          </Card>
        ))}
      </Box>}
      {selected && <Editor impact={impactMessage(data, [selected.id])} plan={plan} type={type} photo={selected} path={path + '/' + selected.id} archive={archive}
        options={type === 'condo' ? condoGroups(data).filter(g => g.id !== 'archive').map(g => g.name) : areaNames} busy={busy} close={() => setSelected(null)} change={change} />}
    </Stack>
  );
}

export default function PropertyPhotos() {
  const [type, setType] = useState('unit');
  const [owners, setOwners] = useState({ unit: [], condo: [] });
  const [owner, setOwner] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    request(api).then(r => r.json()).then(setOwners).catch(e => setError(e.message));
  }, []);
  const condo = owners.condo.find(c => c.id === owner?.condoId);
  const path = owner && api + '/' + type + '/' + owner.id;
  return (
    <PageScaffold title="Property Photos" sectionKey="management" currentPath="/property-photos">
      <Stack spacing={2} sx={{ p: 1 }}>
        <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1.5}>
          <ToggleButtonGroup exclusive size="small" value={type} disabled={busy}
            onChange={(_, v) => { if (v) { setType(v); setOwner(null); } }}>
            <ToggleButton value="unit">Unit</ToggleButton>
            <ToggleButton value="condo">Condo</ToggleButton>
          </ToggleButtonGroup>
          <Autocomplete disabled={busy} sx={{ width: 330, maxWidth: '100%' }} options={owners[type]}
            getOptionLabel={item => item.name || '#' + item.id} value={owner} onChange={(_, value) => setOwner(value)}
            renderInput={params => <TextField {...params} size="small" label={type === 'unit' ? 'Choose a unit' : 'Choose a condo'} />} />
          {condo && <Button variant="outlined" disabled={busy} onClick={() => { setType('condo'); setOwner(condo); }}>
            Common areas · {condo.name}
          </Button>}
          <Box sx={{ flex: 1 }} />
          <Chip icon={<LockOutlined />} label="Admin only · Local" variant="outlined" />
        </Stack>
        {error && <Alert severity="error">{error}</Alert>}
        {owner && type === 'unit' && <Alert severity="info" action={<Button href={'/units/' + owner.id + '/overview?tab=pictures'}>Manage Pictures</Button>}>
          This is the source library. Use Unit Details for the combined gallery, channel order and main pictures.
        </Alert>}
        {owner ? <Gallery ownerId={owner.id} key={path} path={path} type={type} name={owner.name} onBusy={setBusy} />
          : <Typography color="text.secondary">Choose a unit for interior photos or a condo for shared areas.</Typography>}
      </Stack>
    </PageScaffold>
  );
}
