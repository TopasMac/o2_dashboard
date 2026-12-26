import React, { useRef, useState } from 'react';
import {
  Alert, Button, Checkbox, IconButton, Menu, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import { CloudUploadOutlined, MoreHoriz, Star } from '@mui/icons-material';
import { labels, Photo } from '../photoLibrary';
import { filePath, orderedPhotos } from './pictureWorkspace';
import { UnitRoomSelect } from './Rooms';
import PictureEditor, { RoomInput } from './PictureEditor';
import './PictureManager.css';

const channels = ['Internal', ...labels];
const sources = { all: 'All Pictures', unit: 'Unit Pictures', condo: 'Condo Pictures' };
const sorts = ['Custom order', 'Newest first', 'Room'];
const row = { direction: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 1 };

function Filter({ label, options, value, change, disabled }) {
  return <TextField select size="small" label={label} value={value} disabled={disabled}
    sx={{ width: 132 }} onChange={e => change(e.target.value)}>
    {options.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>)}
  </TextField>;
}

export default function PictureManager({ plan, manageRooms, library, unit, dirty, setDirty }) {
  const { data, busy, save, upload, notice, error, refresh } = library;
  const [source, setSource] = useState('all');
  const [channel, setChannel] = useState('Internal');
  const [sort, setSort] = useState(sorts[0]);
  const [room, setRoom] = useState('All rooms');
  const [unlabeled, setUnlabeled] = useState(false);
  const [archive, setArchive] = useState(false);
  const [selected, setSelected] = useState([]);
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(null);
  const [bulkRoom, setBulkRoom] = useState('');
  const [over, setOver] = useState(null);
  const input = useRef(null);
  const drag = useRef(null);

  const active = archive ? data.archive : orderedPhotos(data, channel);
  const bySource = key => active.filter(p => key === 'all' || p.type === key);
  const rooms = [...new Set(active.map(p => p.division).filter(Boolean))].sort();
  const visible = bySource(source).filter(p => (room === 'All rooms' || p.division === room)
    && (!unlabeled || !p.labels.length));
  if (sort === 'Newest first') visible.sort((a,b) => b.created.localeCompare(a.created));
  if (sort === 'Room') visible.sort((a,b) => a.division.localeCompare(b.division));
  const photo = visible.find(p => p.id === editing);
  const unitOnly = selected.length > 0 && selected.every(id => visible.some(p => p.id === id && p.type === 'unit'));
  const condoOnly = selected.length > 0 && selected.every(id => visible.some(p => p.id === id && p.type === 'condo'));
  const main = data.channels[channel].main;
  const canOrder = !archive && !busy && !dirty && sort === sorts[0] && !selected.length;
  const uploadType = source === 'condo' ? 'condo' : 'unit';
  const shared = visible.some(p => selected.includes(p.id) && p.type === 'condo');

  function clear() {
    setEditing(null);
    setSelected([]);
    setBulkRoom('');
    setMenu(null);
    setDirty(false);
  }
  function switchView(fn) {
    if (busy || (dirty && !window.confirm('Discard unsaved picture changes?'))) return;
    clear();
    fn();
  }
  function resetFilters() {
    setRoom('All rooms');
    setUnlabeled(false);
  }
  async function apply(payload) {
    setMenu(null);
    const includesShared = active.some(p => payload.ids.includes(p.id) && p.type === 'condo');
    if (['archive','restore'].includes(payload.action) && !window.confirm(
      (archive ? 'Restore' : 'Archive') + ' ' + payload.ids.length + ' picture(s)?' +
      (includesShared ? ' Shared pictures will change for ALL units in this condo.' : '')
    )) return;
    if (await save(payload)) {
      clear();
      if (payload.division !== undefined || payload.roomId !== undefined) setRoom('All rooms');
    }
  }
  function reorder(from, to) {
    if (!canOrder || from < 0 || to < 0 || to >= visible.length || from === to) return;
    // Keep filtered-out pictures in their existing slots.
    const moved = visible.map(p => p.id);
    moved.splice(to, 0, moved.splice(from, 1)[0]);
    const shown = new Set(moved);
    let i = 0;
    const ids = active.map(p => shown.has(p.id) ? moved[i++] : p.id);
    apply({ action: 'order', channel, ids });
  }
  function addFiles(files) {
    if (!files.length || archive || busy) return;
    switchView(() => {
      setChannel('Internal');
      resetFilters();
      upload(files, uploadType);
    });
  }
  const bulk = patch => apply({ action: 'bulk', ids: selected, ...patch });
  const menuIndex = visible.findIndex(p => p.id === menu?.id);
  const select = id => {
    if (dirty && !window.confirm('Discard unsaved picture changes?')) return;
    setDirty(false);
    setEditing(null);
    setBulkRoom('');
    setSelected(previous => previous.includes(id) ? previous.filter(x => x !== id) : [...previous, id]);
  };

  return <div className="pm">
    <Stack {...row} className="pm-toolbar">
      <ToggleButtonGroup exclusive size="small" disabled={busy} value={source} aria-label="Photo source"
        onChange={(_, key) => key && switchView(() => { setSource(key); resetFilters(); })}>
        {Object.entries(sources).map(([key, label]) => <ToggleButton key={key} value={key}
          disabled={busy || (key === 'condo' && !data.condoId)}>{label} ({bySource(key).length})</ToggleButton>)}
      </ToggleButtonGroup>
      {!archive && <ToggleButtonGroup exclusive size="small" value={channel} disabled={busy} aria-label="Picture order and main picture"
        onChange={(_, key) => key && switchView(() => { setChannel(key); resetFilters(); setSort(sorts[0]); })}>
        {channels.map(name => <ToggleButton key={name} value={name}>{name} ({data.channels[name].order.length})</ToggleButton>)}
      </ToggleButtonGroup>}
      <Stack {...row}>
        <Filter label="Room or area" options={['All rooms', ...rooms]} value={room} disabled={busy}
          change={v => switchView(() => setRoom(v))} />
        <Filter label="Sort by" options={sorts} value={sort} disabled={busy} change={v => switchView(() => setSort(v))} />
        {!archive && channel === 'Internal' && <Button variant={unlabeled ? 'contained' : 'outlined'} disabled={busy}
          onClick={() => switchView(() => setUnlabeled(!unlabeled))}>Unlabeled</Button>}
      </Stack>
      {!!visible.length && <Button disabled={busy} onClick={() => switchView(() => setSelected(
        selected.length === visible.length ? [] : visible.map(p => p.id)
      ))}>{selected.length === visible.length ? 'Clear selection' : 'Select all'}</Button>}
      <Stack {...row} sx={{ ml: 'auto' }}>
        <Button disabled={busy} onClick={() => switchView(() => {
          setArchive(!archive); setChannel('Internal'); resetFilters();
        })}>{archive ? 'Back to gallery' : 'Archive (' + data.archive.length + ')'}</Button>
        {!archive && <Button variant="contained" disabled={busy} startIcon={<CloudUploadOutlined />} onClick={() => input.current.click()}>
          {uploadType === 'condo' ? 'Upload Condo Pictures' : 'Upload Unit Pictures'}
        </Button>}
        <input ref={input} type="file" hidden multiple accept="image/jpeg,image/png,image/webp" aria-label="Choose pictures"
          onChange={e => { addFiles(Array.from(e.target.files)); e.target.value = ''; }} />
      </Stack>
    </Stack>
    <small>Private · Local only. {archive ? 'Restore pictures to make them active again.' :
      'Drag to arrange the ' + channel + ' gallery in Custom order. Listing labels never publish pictures.'}</small>
    {notice && <Alert severity="info">{notice}</Alert>}
    {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line' }} action={<Button onClick={() => switchView(refresh)}>Refresh</Button>}>{error}</Alert>}
    {!!selected.length && <Stack {...row} className="pm-bulk">
      <strong>{selected.length} selected</strong>
      {!archive && <>
        {unitOnly && <>
          <UnitRoomSelect plan={plan} manage={manageRooms} value={bulkRoom} disabled={busy} onChange={setBulkRoom} />
          <Button disabled={busy || !plan.options.some(r => r.id === bulkRoom)} onClick={() => bulk({ roomId: bulkRoom })}>Assign room</Button>
          <Button disabled={busy} onClick={() => bulk({ roomId: null })}>Clear room</Button>
        </>}
        {condoOnly && <>
        <RoomInput value={bulkRoom} setValue={setBulkRoom} disabled={busy} options={rooms} />
        <Button disabled={busy || !bulkRoom.trim()} onClick={() => {
          if (!shared || window.confirm('Change this room for all units sharing these condo photos?')) bulk({ division: bulkRoom });
        }}>Assign room</Button>
        </>}
        {labels.map(label => <React.Fragment key={label}>
          <Button disabled={busy} onClick={() => bulk({ add: [label] })}>+ {label}</Button>
          <Button disabled={busy} onClick={() => bulk({ remove: [label] })}>− {label}</Button>
        </React.Fragment>)}
      </>}
      <Button disabled={busy} onClick={() => apply({ action: archive ? 'restore' : 'archive', ids: selected })}>
        {archive ? 'Restore selected' : 'Archive selected'}</Button>
      <Button disabled={busy} onClick={clear}>Cancel</Button>
    </Stack>}
    <div className="pm-layout">
      <div className="pm-library">
        <div className="pm-grid">
          {visible.map((p, index) => <article key={p.id} className={'pm-tile' + (over === p.id ? ' pm-over' : '')}
            data-active={editing === p.id || selected.includes(p.id)} draggable={canOrder}
            onDragStart={e => { drag.current = index; e.dataTransfer.setData('text/plain', p.id); }}
            onDragEnd={() => { drag.current = null; setOver(null); }}
            onDragOver={e => { if (drag.current !== null) { e.preventDefault(); setOver(p.id); } }}
            onDrop={e => {
              e.preventDefault();
              if (drag.current !== null) reorder(drag.current, index);
              drag.current = null; setOver(null);
            }}>
            <button className="pm-image" aria-label={'Edit picture ' + (index + 1)} disabled={busy}
              onClick={() => selected.length ? select(p.id) : switchView(() => setEditing(p.id))}>
              <Photo path={filePath(p)} alt={p.alt} fill />
            </button>
            {!archive && p.id === main && <span className="pm-main"><Star /> Main · {channel}</span>}
            <Checkbox size="small" disabled={busy} checked={selected.includes(p.id)} onChange={() => select(p.id)}
              inputProps={{ 'aria-label': 'Select picture ' + (index + 1) }} />
            <div className="pm-tags">
              <span>{p.type === 'condo' ? 'Condo · ' : ''}{p.division || 'No room'}</span>
              {p.labels.map(label => <b key={label} title={label} aria-label={label}>{label[0]}</b>)}
            </div>
            <IconButton aria-label={'Picture ' + (index + 1) + ' actions'} disabled={busy || dirty || !!selected.length}
              onClick={e => setMenu({ anchor: e.currentTarget, id: p.id })}><MoreHoriz /></IconButton>
          </article>)}
        </div>
        {!visible.length && <div className="pm-empty">{archive ? 'No archived pictures here.' :
          channel !== 'Internal' ? 'Select pictures in Internal and add the ' + channel + ' label.' :
          active.length ? 'No matching pictures.' : 'No pictures yet.'}</div>}
        {!archive && <button type="button" className="pm-drop" disabled={busy} onClick={() => input.current.click()}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(Array.from(e.dataTransfer.files)); }}>
          <CloudUploadOutlined />Drop files or select pictures for {uploadType === 'condo' ? unit.condo_name + ' · shared with all units' : unit.unit_name}
          <small>JPEG, PNG or WebP · 20 MB and 32 MP maximum each</small>
        </button>}
      </div>
      {photo && <PictureEditor plan={plan} manageRooms={manageRooms} saveError={error} key={photo.id} photo={photo} rooms={rooms} channel={channel}
        main={main === photo.id} archive={archive} busy={busy} apply={apply} close={() => switchView(() => {})}
        dirty={dirty} setDirty={setDirty} />}
    </div>
    <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
      <MenuItem onClick={() => switchView(() => setEditing(menu.id))}>View details</MenuItem>
      {!archive && <MenuItem disabled={main === menu?.id} onClick={() => apply({ action: 'cover', channel, ids: [menu.id] })}>Make main · {channel}</MenuItem>}
      {!archive && <MenuItem disabled={!canOrder || menuIndex <= 0} onClick={() => reorder(menuIndex, menuIndex - 1)}>Move earlier</MenuItem>}
      {!archive && <MenuItem disabled={!canOrder || menuIndex >= visible.length - 1} onClick={() => reorder(menuIndex, menuIndex + 1)}>Move later</MenuItem>}
      <MenuItem onClick={() => apply({ action: archive ? 'restore' : 'archive', ids: [menu.id] })}>{archive ? 'Restore' : 'Archive'}</MenuItem>
    </Menu>
  </div>;
}
