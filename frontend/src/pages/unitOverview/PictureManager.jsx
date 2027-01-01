import React, { useRef, useState } from 'react';
import {
  Alert, Button, Checkbox, IconButton, Menu, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import { DownloadOutlined, CloudUploadOutlined, MoreHoriz, Star } from '@mui/icons-material';
import { AreaEditor, ListingExport } from './ListingTools';
import { api, labels, Photo } from '../photoLibrary';
import { compareRooms, filePath, orderedPhotos, pictureLabel } from './pictureWorkspace';
import { UnitRoomSelect } from './Rooms';
import PreviewGallery from '../PreviewGallery';
import PictureEditor from './PictureEditor';
import ListingPhotos, { airbnbPhotos, useListingDownload } from './ListingPhotos';
import PhotoTour, { tourGroups } from './PhotoTour';
import './PictureManager.css';

const channels = ['Internal', ...labels];
const sources = { all: 'All Pictures', unit: 'Unit Pictures', condo: 'Condo Pictures' };
const sorts = ['Custom order', 'Newest first', 'Room'];
const row = { direction: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 1 };

function Filter({ label, options, value, change, disabled }) {
  return <TextField select size="small" label={label} value={value} disabled={disabled}
    sx={{ minWidth: 0 }} onChange={e => change(e.target.value)}>
    {options.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>)}
  </TextField>;
}

export default function PictureManager(props) {
  const [view, open] = useState(props.startAll ? 'all' : 'tour');
  const { library, unit, plan, dirty, setDirty } = props;
  const { busy, data } = library;
  const { exportZip, download, failure } = useListingDownload(unit, plan.data, library);
  const airbnb = view === 'airbnb';
  const tab = airbnb || view === 'all' ? view : 'tour';
  const groups = data.previewOnly ? null : tourGroups(plan, data);
  const locked = busy || !!download;
  const hasPhotos = airbnb ? airbnbPhotos(data).length : data.active.length || data.archive?.some(p => p.type === 'unit');
  function navigate(next) {
    if (locked || next === view || (dirty && !window.confirm('Discard unsaved picture changes?'))) return;
    setDirty(false);
    open(next);
  }
  return <Stack gap={1.5} sx={{ pt: 2 }}>
    <Stack {...row}>
      <ToggleButtonGroup exclusive size="small" value={tab} disabled={locked} aria-label="Picture view"
        onChange={(_, next) => navigate(next ?? tab)} sx={{ '& button': { textTransform: 'none', px: 2 } }}>
        <ToggleButton value="tour">Photo Tour</ToggleButton>
        <ToggleButton value="all">All Photos</ToggleButton>
        <ToggleButton value="airbnb">Airbnb Photos</ToggleButton>
      </ToggleButtonGroup>
      <Button variant="outlined" startIcon={<DownloadOutlined />} sx={{ ml: 'auto' }}
        disabled={locked || dirty || data.previewOnly || !hasPhotos}
        onClick={() => exportZip(airbnb ? 'rooms' : 'library')}>
        {download ? 'Downloading…' : airbnb ? 'Download Airbnb' : 'Download All'}
      </Button>
    </Stack>
    {failure && <Alert severity="error">{failure}</Alert>}
    {airbnb ? <ListingPhotos library={library} unit={unit} plan={plan.data} roomsOnly />
      : data.previewOnly ? <PreviewGallery key={view} data={data} all={view === 'all'} />
      : view === 'tour' ? <PhotoTour {...props} groups={groups} open={open} />
      : <Gallery key={view ?? 'unassigned'} {...props} group={groups.get(view)} open={open} />}
  </Stack>;
}

function Gallery({ group, open, plan, manageRooms, library, unit, dirty, setDirty }) {
  const { data, busy, save, upload, notice, error, refresh } = library;
  const [source, setSource] = useState('all');
  const [channel, setChannel] = useState('Internal');
  const [sort, setSort] = useState(group ? sorts[0] : 'Room');
  const [room, setRoom] = useState('All rooms');
  const [unlabeled, setUnlabeled] = useState(false);
  const archive = group?.id === 'archived';
  const [selected, setSelected] = useState([]);
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(null);
  const [moveAnchor, setMoveAnchor] = useState(null);
  const [bulkRoom, setBulkRoom] = useState('');
  const [over, setOver] = useState(null);
  const input = useRef(null);
  const drag = useRef(null);

  const grouped = !group && sort === 'Room';
  const active = group ? group.photos : grouped && channel === 'Internal' ? data.active : orderedPhotos(data, channel);
  const bySource = key => active.filter(p => key === 'all' || p.type === key);
  const archived = grouped && source !== 'condo' && channel === 'Internal' && room === 'All rooms' && !unlabeled
    ? (data.archive || []).filter(p => p.type === 'unit') : [];
  const rooms = [...new Set(active.map(p => p.division).filter(Boolean))].sort();
  const visible = bySource(source).filter(p => (room === 'All rooms' || p.division === room)
    && (!unlabeled || !p.labels.length));
  if (sort === 'Newest first') visible.sort((a,b) => b.created.localeCompare(a.created));
  if (sort === 'Room') visible.sort(compareRooms);
  const photo = visible.find(p => p.id === editing);
  const unitOnly = selected.length > 0 && selected.every(id => visible.some(p => p.id === id && p.type === 'unit'));
  const main = group ? group.cover?.id : data.channels[channel].main;
  const pinned = group || channel !== 'Internal' || data.thumbnailSelected !== false;
  const canOrder = !archive && !busy && !dirty && sort === sorts[0] && !selected.length;
  const canUpload = !archive && source !== 'condo';
  const shared = visible.some(p => selected.includes(p.id) && p.type === 'condo');

  function clear() {
    setMoveAnchor(null);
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
    if (includesShared && ['archive','restore','delete'].includes(payload.action)) return;
    if (payload.action === 'delete') {
      if (!window.confirm('Permanently delete ' + payload.ids.length + ' picture(s) and all their files? This cannot be undone.')) return;
      payload = { ...payload, archived: archive };
    }
    if (payload.action === 'archive' && !window.confirm('Archive ' + payload.ids.length + ' picture(s)?')) return;
    if (group && payload.action === 'cover') payload = { action: 'tourCover', ids: payload.ids };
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
    apply(group ? { action: 'tourOrder', ids } : { action: 'order', channel, ids });
  }
  function addFiles(files) {
    if (!files.length || !canUpload || busy) return;
    switchView(() => {
      setChannel('Internal');
      resetFilters();
      upload(files, group?.id);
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
    <div className="pm-toolbar">
      <div className="pm-toolbar-row">
        {group ? <>
          <h2>{group.name} ({active.length})</h2>
          {Number.isInteger(group.id) && <AreaEditor room={group} path={api + '/unit/' + unit.id}
            areas={data.areas} refresh={refresh} disabled={busy} />}
        </> : <>
        <ToggleButtonGroup exclusive size="small" disabled={busy} value={source} aria-label="Photo source"
          onChange={(_, key) => key && switchView(() => { setSource(key); resetFilters(); })}>
          {Object.entries(sources).map(([key, label]) => <ToggleButton key={key} value={key}
            disabled={busy || (key === 'condo' && !data.condoId)}>{label} ({bySource(key).length})</ToggleButton>)}
        </ToggleButtonGroup>
        {!archive && <ToggleButtonGroup exclusive size="small" value={channel} disabled={busy} aria-label="Picture order and main picture"
          onChange={(_, key) => key && switchView(() => { setChannel(key); resetFilters(); setSort(sorts[0]); })}>
          {channels.map(name => <ToggleButton key={name} value={name}>{name} ({data.channels[name].order.length})</ToggleButton>)}
        </ToggleButtonGroup>}
        </>}
      </div>
      <div className="pm-toolbar-row">
        {!group && <div className="pm-filters">
          <Filter label="Room or area" options={['All rooms', ...rooms]} value={room} disabled={busy}
            change={v => switchView(() => setRoom(v))} />
          <Filter label="Sort by" options={sorts} value={sort} disabled={busy} change={v => switchView(() => setSort(v))} />
          {!archive && channel === 'Internal' && <Button variant={unlabeled ? 'contained' : 'outlined'} disabled={busy}
            onClick={() => switchView(() => setUnlabeled(!unlabeled))}>Unlabeled</Button>}
        </div>}
        {!!visible.length && <Button disabled={busy} onClick={() => switchView(() => setSelected(
          selected.length === visible.length ? [] : visible.map(p => p.id)
        ))}>{selected.length === visible.length ? 'Clear selection' : 'Select all'}</Button>}
        <Stack {...row} sx={{ ml: 'auto' }}>
          {source === 'condo' && <Button href={'/condos/' + data.condoId + '/overview?tab=pictures'}>Manage in Condo Details</Button>}
          {canUpload && <Button variant="contained" disabled={busy} startIcon={<CloudUploadOutlined />} onClick={() => input.current.click()}>
            {group ? 'Upload Photos' : 'Upload Unit Pictures'}
          </Button>}
          <input ref={input} type="file" hidden multiple accept="image/jpeg,image/png,image/webp" aria-label="Choose pictures"
            onChange={e => { addFiles(Array.from(e.target.files)); e.target.value = ''; }} />
        </Stack>
      </div>
    </div>
    <small>Private · Admin only. {archive ? 'Move unit photos to a room to return them to All Photos.' :
      group ? 'Drag to reorder this group. Room covers and order are independent of listing channels.' :
      'Drag to arrange the ' + channel + ' gallery in Custom order. Listing labels never publish pictures.'}</small>
    {notice && <Alert severity="info">{notice}</Alert>}
    {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line' }} action={<Button onClick={() => switchView(refresh)}>Refresh</Button>}>{error}</Alert>}
    {!!selected.length && <Stack {...row} className="pm-bulk" sx={{
      '& .MuiButton-colorInfo:not(.Mui-disabled)': { color: 'primary.main' },
      '& .MuiButton-colorError:not(.Mui-disabled)': { color: 'error.main' },
      '& .MuiButton-colorWarning:not(.Mui-disabled)': { color: '#995C00' },
    }}>
      <strong>{selected.length} selected</strong>
      {unitOnly && group && <>
          <Button variant="contained" aria-haspopup="menu" disabled={busy} onClick={e => setMoveAnchor(e.currentTarget)}>Move to…</Button>
          <Menu anchorEl={moveAnchor} open={!!moveAnchor} onClose={() => setMoveAnchor(null)}>
            {[...plan.options, { id: 'other', name: 'Other' }, { id: null, name: 'Unassigned' }]
              .filter(item => item.id !== group.id).map(item =>
                <MenuItem key={item.id ?? 'unassigned'} onClick={() => {
                  setMoveAnchor(null);
                  if (archive) apply({ action: 'restore', ids: selected, roomId: item.id });
                  else bulk({ roomId: item.id });
                }}>{item.name}</MenuItem>)}
            <MenuItem divider onClick={manageRooms}>Open Configuration…</MenuItem>
          </Menu>
        </>}
      {!archive && <>
        {unitOnly && !group && <>
          <UnitRoomSelect plan={plan} manage={manageRooms} value={bulkRoom} disabled={busy} onChange={setBulkRoom} />
          <Button disabled={busy || (bulkRoom !== 'other' && !plan.options.some(r => r.id === bulkRoom))} onClick={() => bulk({ roomId: bulkRoom })}>Assign room</Button>
          <Button disabled={busy} onClick={() => bulk({ roomId: null })}>Clear room</Button>
        </>}
        <ListingExport unit={unit} data={data} selection={visible.filter(p => selected.includes(p.id)).map(p => p.id)} disabled={busy} />
        {labels.map(label => <React.Fragment key={label}>
          <Button disabled={busy} onClick={() => bulk({ add: [label] })}>+ {label}</Button>
          <Button disabled={busy || (!unitOnly && label === 'Airbnb')} onClick={() => bulk({ remove: [label] })}>− {label}</Button>
        </React.Fragment>)}
      </>}
      {unitOnly && !archive && <Button color="info" disabled={busy} onClick={() => apply({ action: 'archive', ids: selected })}>Move to Archived</Button>}
      {unitOnly && <Button color="error" disabled={busy} onClick={() => apply({ action: 'delete', ids: selected })}>Delete selected</Button>}
      {shared && <small>Manage shared files in Condo Details. Airbnb includes every active condo photo.</small>}
      <Button color="warning" disabled={busy} onClick={clear}>Cancel</Button>
    </Stack>}
    <div className="pm-layout">
      <div className="pm-library">
        <div className={group ? 'pm-grid' : 'pm-grid pm-sequence'}>
          {visible.map((p, index) => <div key={p.id}>
            <article className={'pm-tile' + (over === p.id ? ' pm-over' : '')}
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
                <Photo adjustments={p.adjustments} path={filePath(p)} alt={p.alt} fill />
              </button>
              {!archive && p.id === main && <span className="pm-main"><Star /> {group ? 'Room cover' : channel === 'Internal' ? 'Unit thumbnail' : 'Main · ' + channel}</span>}
              <Checkbox size="small" disabled={busy} checked={selected.includes(p.id)} onChange={() => select(p.id)}
                inputProps={{ 'aria-label': 'Select picture ' + (index + 1) }} />
              <div className="pm-tags">
                {group && <span>{p.type === 'condo' ? 'Condo · ' : ''}{p.division || 'No room'}</span>}
                {p.labels.map(label => <b key={label} title={label} aria-label={label}>{label[0]}</b>)}
              </div>
              <IconButton aria-label={'Picture ' + (index + 1) + ' actions'} disabled={busy || dirty || !!selected.length}
                onClick={e => setMenu({ anchor: e.currentTarget, id: p.id })}><MoreHoriz /></IconButton>
            </article>
            {!group && pictureLabel(p, index)}
          </div>)}
          {archived.map((p, index) =>
            <button key={p.id} type="button" className="pm-sequence-button" disabled={busy}
              aria-label={'Open Archived · ' + (p.division || 'Unassigned')}
              onClick={() => switchView(() => open('archived'))}>
              <div className="pm-tile"><Photo path={filePath(p)} alt={p.alt} fill /></div>
              Archived · {pictureLabel(p, visible.length + index)}
            </button>)}
        </div>
        {!visible.length && !archived.length && <div className="pm-empty">{archive ? 'No archived pictures here.' :
          channel !== 'Internal' ? 'Select pictures in Internal and add the ' + channel + ' label.' :
          active.length ? 'No matching pictures.' : 'No pictures yet.'}</div>}
        {canUpload && <button type="button" className="pm-drop" disabled={busy} onClick={() => input.current.click()}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(Array.from(e.dataTransfer.files)); }}>
          <CloudUploadOutlined />Drop files or select pictures for {unit.unit_name}{group && ' · ' + group.name}
          <small>JPEG, PNG or WebP · 20 MB and 32 MP maximum each</small>
        </button>}
      </div>
      {photo && <PictureEditor plan={plan} manageRooms={manageRooms} saveError={error} key={photo.id} photo={photo} channel={group ? group.name : channel} roomGallery={!!group}
        main={Boolean(pinned && main === photo.id)} archive={archive} busy={busy} apply={apply} close={() => switchView(() => {})}
        dirty={dirty} setDirty={setDirty} />}
    </div>
    <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
      <MenuItem onClick={() => switchView(() => setEditing(menu.id))}>View details</MenuItem>
      {!archive && <MenuItem disabled={Boolean(pinned && main === menu?.id)} onClick={() => apply({ action: 'cover', channel, ids: [menu.id] })}>{group ? 'Set room cover' : channel === 'Internal' ? 'Set unit thumbnail' : 'Make main · ' + channel}</MenuItem>}
      {!archive && <MenuItem disabled={!canOrder || menuIndex <= 0} onClick={() => reorder(menuIndex, menuIndex - 1)}>Move earlier</MenuItem>}
      {!archive && <MenuItem disabled={!canOrder || menuIndex >= visible.length - 1} onClick={() => reorder(menuIndex, menuIndex + 1)}>Move later</MenuItem>}
      {visible[menuIndex]?.type === 'unit' && <MenuItem onClick={() => apply({ action: archive ? 'restore' : 'archive', ids: [menu.id] })}>{archive ? 'Restore' : 'Move to Archived'}</MenuItem>}
      {visible[menuIndex]?.type === 'unit' && <MenuItem sx={{ color: 'error.main' }} onClick={() => apply({ action: 'delete', ids: [menu.id] })}>Delete</MenuItem>}
    </Menu>
  </div>;
}
