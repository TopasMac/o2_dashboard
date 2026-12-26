import React, { useEffect, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Card, Checkbox, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton,
  MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import {
  ArrowBack, ArrowForward, CloudUploadOutlined, LockOutlined, PhotoLibraryOutlined,
  Star, StarBorder,
} from '@mui/icons-material';
import PageScaffold from '../components/layout/PageScaffold';

import { UnitRoomSelect, useRoomPlan } from './unitOverview/Rooms';
import { api, labels, divisions, request, Photo } from './photoLibrary';

function Editor({ plan, type, photo, path, archive, options, busy, close, change }) {
  const [draft, setDraft] = useState(photo);
  const [error, setError] = useState('');
  const field = (name, label, limit) => (
    <TextField size="small" multiline minRows={2} label={label} value={draft[name]} disabled={archive || busy}
      inputProps={{ maxLength: limit }} onChange={e => setDraft({ ...draft, [name]: e.target.value })} />
  );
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
  async function apply(action) {
    setError('');
    const { division, alt, caption, labels: selected } = draft;
    if (type === 'condo' && action !== 'edit' && !window.confirm('This changes the shared gallery for all units in this condo. Continue?')) return;
    const result = await change(photo, { action, division, alt, caption, labels: selected,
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
            <Photo path={path} alt={draft.alt} preview />
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="caption">{photo.width} × {photo.height} · {(photo.size / 1048576).toFixed(2)} MB</Typography>
              <Button onClick={download}>Download original</Button>
            </Stack>
          </Box>
          <Stack spacing={2} sx={{ width: { md: 350 } }}>
            {type === 'unit' ? <UnitRoomSelect plan={plan} value={draft.roomId} disabled={archive || busy}
              onChange={roomId => setDraft({ ...draft, roomId })} legacy={plan.error || (!photo.roomId && photo.division ? 'Previous label: ' + photo.division : '')} /> :
            <Autocomplete freeSolo disabled={archive || busy} options={options} inputValue={draft.division}
              onInputChange={(_, division, reason) => {
                if (reason !== 'reset' || division) setDraft(d => ({ ...d, division }));
              }}
              renderInput={params => <TextField {...params} label="Room or area" placeholder="Choose or type a name" size="small"
                inputProps={{ ...params.inputProps, maxLength: 100 }} />} />}
            {field('alt', 'Alt text', 500)}
            {field('caption', 'Caption', 1000)}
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

function Gallery({ path, type, name, onBusy, ownerId }) {
  const plan = useRoomPlan(ownerId, type === 'unit');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [archive, setArchive] = useState(false);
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
  const rooms = [...new Set(photos.map(p => p.division).filter(Boolean))].sort();
  const shown = photos.filter(p => (!room || p.division === room) &&
    (filter === 'All labels' || (filter === 'Unlabeled' ? !p.labels.length : p.labels.includes(filter))));
  const filtered = Boolean(room) || filter !== 'All labels';

  function working(value) {
    setBusy(value);
    onBusy(value);
  }

  async function change(photo, payload) {
    working(true);
    setError('');
    setNotice('');
    try {
      await request(path + '/' + photo.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const next = await (await request(path)).json();
      setData(next);
      if (room && !next[archive ? 'archive' : 'active'].some(p => p.division === room)) setRoom('');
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
    const known = new Set(data.active.map(p => p.id));
    let added = 0;
    let duplicates = 0;
    try {
      for (const [i, file] of files.entries()) {
        setNotice('Uploading ' + (i + 1) + ' of ' + files.length + '…');
        try {
          if (file.size > 20 * 1048576) throw new Error('Maximum size is 20 MB.');
          const { id } = await (await request(path, { method: 'POST', body: file })).json();
          if (known.has(id)) duplicates++;
          else { added++; known.add(id); }
        } catch (e) { failures.push(file.name + ' — ' + e.message); }
      }
      setNotice(added + ' added to ' + name + (duplicates ? ' · ' + duplicates + ' already in gallery' : ''));
      setData(await (await request(path)).json());
    } catch (e) { failures.push(e.message); }
    finally { setError(failures.join('\n')); working(false); }
  }

  return (
    <Stack spacing={2}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        <ToggleButtonGroup exclusive size="small" value={archive ? 'archive' : 'active'} disabled={busy || !data}
          onChange={(_, v) => { if (v) { setArchive(v === 'archive'); setFilter('All labels'); setRoom(''); } }}>
          <ToggleButton value="active">Gallery ({data?.active.length || 0})</ToggleButton>
          <ToggleButton value="archive">Archive ({data?.archive.length || 0})</ToggleButton>
        </ToggleButtonGroup>
        <TextField select label="Label" size="small" value={filter} disabled={busy} sx={{ minWidth: 145 }}
          onChange={e => setFilter(e.target.value)}>
          {['All labels', ...labels, 'Unlabeled'].map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
        </TextField>
        <TextField select label="Room or area" size="small" value={room} disabled={busy} sx={{ minWidth: 175 }}
          onChange={e => setRoom(e.target.value)}>
          <MenuItem value="">All rooms and areas</MenuItem>
          {rooms.map(item => <MenuItem value={item} key={item}>{item}</MenuItem>)}
        </TextField>
        <Box sx={{ flex: 1 }} />
        {!archive && <Button component="label" variant="contained" startIcon={<CloudUploadOutlined />} disabled={busy || !data}>
          Upload photos
          <input hidden type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || !data}
            onChange={e => { upload(Array.from(e.target.files)); e.target.value = ''; }} />
        </Button>}
      </Stack>
      {!archive && <Typography variant="body2" color="text.secondary">
        JPEG, PNG or WebP · Up to 20 MB and 32 MP each. Select a photo to edit its details.
        {filtered && ' Clear filters to reorder photos.'}
      </Typography>}
      {notice && <Alert severity="info">{notice}</Alert>}
      {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line' }}
        action={<Button onClick={() => { setError(''); setReload(n => n + 1); }}>Refresh</Button>}>{error}</Alert>}
      {!data && !error && <CircularProgress />}
      {data && !shown.length && <Box sx={{ textAlign: 'center', p: 6, bgcolor: 'grey.50', borderRadius: 2 }}>
        <PhotoLibraryOutlined color="primary" sx={{ fontSize: 40 }} />
        <Typography variant="h6">{filtered ? 'No matching photos' : archive ? 'Archive is empty' : 'No photos yet'}</Typography>
        <Typography color="text.secondary">{filtered ? 'Try another room or label.' : archive
          ? 'Archived photos can be restored here.' : 'Upload the first photos for ' + name + '.'}</Typography>
      </Box>}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(245px,100%),1fr))', gap: 2 }}>
        {shown.map((p, i) => (
          <Card variant="outlined" key={p.id}>
            <Box component="button" type="button" disabled={busy} aria-label={'Open photo ' + (i + 1)}
              onClick={() => setSelected(p)} sx={{ p: 0, border: 0, cursor: 'pointer', width: '100%', display: 'block' }}>
              <Photo path={path + '/' + p.id} alt={p.alt} />
            </Box>
            <Stack sx={{ p: 1.5 }} spacing={1}>
              <Typography variant="subtitle2" noWrap>{p.division || 'Unassigned area'}</Typography>
              <Typography variant="body2" noWrap color="text.secondary">{p.caption || p.alt || 'No description'}</Typography>
              <Stack direction="row" gap={0.5} alignItems="center">
                {p.cover && <Chip size="small" color="primary" label="Cover" />}
                {p.labels.map(label => <Chip key={label} size="small" label={label} />)}
                {!p.labels.length && <Chip size="small" variant="outlined" label="Unlabeled" />}
              </Stack>
              {!archive && <Stack direction="row" alignItems="center">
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
      </Box>
      {selected && <Editor plan={plan} type={type} photo={selected} path={path + '/' + selected.id} archive={archive}
        options={[...new Set([...divisions[type], ...rooms])]} busy={busy} close={() => setSelected(null)} change={change} />}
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
