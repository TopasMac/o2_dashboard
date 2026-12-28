import { fieldValue } from './completion';
import { isLegacyBedType } from '../../components/forms/bedTypes';
import React, { useEffect, useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, Menu, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { Add, Close, EditOutlined } from '@mui/icons-material';
import { api, request } from '../photoLibrary';

export function useRoomPlan(unitId, enabled = true, gallery = null) {
  const path = api + '/unit/' + unitId + '/rooms';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    request(path).then(r => r.json()).then(plan => { if (live) setData(plan); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [enabled, path]);
  async function save(rooms, layout) {
    const response = await request(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rooms, layout, revision: data.revision, sourceRevision: data.sourceRevision }),
    });
    const result = await response.json();
    setData(result);
    return result;
  }
  // Keep room deletion guards current after a move or upload in the Pictures tab.
  const current = React.useMemo(() => {
    if (!gallery || !data?.revision) return data;
    const counts = new Map();
    for (const photo of [...gallery.active, ...gallery.archive]) {
      if (photo.type === 'unit' && photo.roomId) counts.set(photo.roomId, (counts.get(photo.roomId) || 0) + 1);
    }
    return { ...data, rooms: data.rooms.map(r => ({ ...r, pictures: counts.get(r.id) || 0 })) };
  }, [data, gallery]);
  return { data: current, error, save, options: current?.revision ? current.rooms : [] };
}

export function UnitRoomSelect({ plan, value, onChange, manage, disabled, legacy }) {
  return <TextField select size="small" label="Room or area" sx={{ minWidth: 185 }} disabled={disabled}
    value={value || ''} onChange={e => e.target.value === 'manage' ? manage() : onChange(e.target.value || null)}
    helperText={legacy || (!plan.data?.revision ? 'Review suggested rooms first.' : undefined)}>
    <MenuItem value="">Unassigned</MenuItem>
    {plan.options.map(room => <MenuItem value={room.id} key={room.id}>{room.name}</MenuItem>)}
    <MenuItem value="other">Other</MenuItem>
    {manage && plan.data && <MenuItem value="manage" divider>Open Configuration…</MenuItem>}
  </TextField>;
}

const row = { direction: 'row', alignItems: 'center', gap: 1, flexWrap: 'wrap' };
const quantity = n => Number.isInteger(n) && n >= 1 && n <= 99;
const total = room => Object.values(room.beds).reduce((n, count) => n + Number(count || 0), 0);

function BedEditor({ beds, types, roomType, update }) {
  const [anchor, setAnchor] = useState(null);
  const options = Object.entries(types).filter(([code]) =>
    roomType === 'living' ? code === 'sofa_bed' : !isLegacyBedType(code));
  const remove = key => {
    const next = { ...beds };
    delete next[key];
    update(next);
  };
  return <div className="uo-beds">
    {Object.entries(beds).map(([key, qty]) => <div className="uo-bed" key={key}>
      <label>{types[key]}
        <input type="number" min={1} max={99} value={qty}
          onChange={e => update({ ...beds, [key]: e.target.value === '' ? '' : Number(e.target.value) })} />
      </label>
      <IconButton size="small" aria-label={'Remove ' + types[key]} onClick={() => remove(key)}><Close /></IconButton>
    </div>)}
    {!Object.keys(beds).length ? (
      <TextField select label="Add bed type" size="small" sx={{ width: 122 }} value="" onChange={e => update({ [e.target.value]: 1 })}>
        {options.map(([code, label]) => <MenuItem key={code} value={code}>{label}</MenuItem>)}
      </TextField>
    ) : options.some(([code]) => !(code in beds)) && <>
      <IconButton size="small" aria-label="Add another bed type" title="Add another bed type"
        aria-haspopup="menu" onClick={e => setAnchor(e.currentTarget)}><Add fontSize="small" /></IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {options.filter(([code]) => !(code in beds)).map(([code, label]) =>
          <MenuItem key={code} onClick={() => { setAnchor(null); update({ ...beds, [code]: 1 }); }}>{label}</MenuItem>)}
      </Menu>
    </>}
  </div>;
}

const areas = {
  living: 'Living room', dining: 'Dining', pool: 'Private pool',
  rooftop: 'Private rooftop', laundry: 'Laundry Machine', office: 'Office',
};
// Keep 1 for existing rooms and pools. Value 2 selects the alternate type.
const alternateType = { pool: 'jacuzzi', dining: 'dining_area', office: 'office_area' };
const spaceOptions = {
  pool: [['0','No'], ['1','Yes'], ['2','Jacuzzi']],
  office: [['0','No'], ['2','Office area'], ['1','Office']],
  dining: [['0','No'], ['2','Dining area'], ['1','Dining room']],
};
const maxBedrooms = 4;
const bathCounts = { bathroom: 'Bathrooms', half_bath: 'Half-bathrooms' };
const choices = {
  cooking: { kitchen: 'Full kitchen', kitchenette: 'Kitchenette' },
  outdoor: { none: 'None', balcony: 'Balcony', terrace: 'Terrace', patio: 'Patio', both: 'Balcony and terrace' },
};
export const unitType = n => n == null ? '—' : n === 0 ? 'Studio' : n + ' Bdr';

function targets(layout) {
  const result = { bedroom: layout.bedroom ?? 0, studio: Number(layout.bedroom === 0) };
  for (const code of Object.keys(bathCounts)) result[code] = layout[code] ?? 0;
  for (const code of Object.keys(areas)) result[code] = layout[code] ? 1 : 0;
  for (const code of Object.keys(spaceOptions)) {
    result[code] = Number(layout[code] === 1);
    result[alternateType[code]] = Number(layout[code] === 2);
  }
  for (const code of ['kitchen','kitchenette']) result[code] = Number(layout.cooking === code);
  result.patio = Number(layout.outdoor === 'patio');
  for (const code of ['balcony','terrace']) result[code] = Number([code,'both'].includes(layout.outdoor));
  return result;
}

export function assignedParking(layout, legacy) {
  return layout?.parking ?? ({ Assigned: 1, Yes: 1, No: 0, 'Not Assigned': 0 })[legacy];
}

export function Configuration({ condoParking, unitParking, plan, onSaved, dirty, setDirty, busy, setBusy }) {
  const { source, types, bedTypes, rooms: initial, configuration, revision } = plan.data;
  const [editor, setEditor] = useState(null);
  const editing = editor === 'layout';
  const editingRooms = editor === 'rooms';
  const [layout, setLayout] = useState(configuration.layout);
  const [rooms, setRooms] = useState(initial);
  const [bathDraft, setBathDraft] = useState({});
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  const countOf = code => rooms.filter(r => r.type === code).length;
  function nameOf(r) {
    const n = rooms.slice(0, rooms.indexOf(r)+1).filter(x => x.type === r.type).length;
    if (r.type === 'bedroom') return 'Bedroom ' + n;
    return r.customName || types[r.type].name + (countOf(r.type) > 1 ? ' ' + n : '');
  }
  function change(next, updated) {
    setRooms(updated);
    setLayout(next);
    setDirty(true);
    setNotice('');
    setError('');
  }
  function replace(room, patch) {
    change(layout, rooms.map(r => r === room ? { ...r, ...patch } : r));
  }
  const bedrooms = countOf('bedroom');
  const sleeping = rooms.filter(r => ['bedroom', 'studio', 'living'].includes(r.type));
  function update(key, value) {
    const next = { ...layout, [key]: value };
    const updated = [...rooms];
    if (spaceOptions[key] && layout[key] && value) {
      const type = value === 2 ? alternateType[key] : key;
      change(next, rooms.map(r => [key,alternateType[key]].includes(r.type) ? { ...r, type } : r));
      return;
    }
    const before = targets(layout);
    const remove = [];
    for (const [code, n] of Object.entries(targets(next))) {
      if (before[code] === n) continue;
      const existing = rooms.filter(r => r.type === code);
      if (existing.length > n) {
        const amount = existing.length - n;
        if (existing.filter(r => !r.pictures).length < amount) {
          setError('Reassign linked pictures, including archived pictures, before removing this room.');
          return;
        }
        remove.push({ code, amount, existing });
      }
      for (let i = existing.length; i < n; i++) {
        updated.push({ type: code, key: code + '-' + Date.now() + '-' + i, beds: {}, customName: '' });
      }
    }
    if (remove.length) {
      setPending({ next, updated, remove, selected: remove.flatMap(g => g.amount === g.existing.length ? g.existing : []) });
    } else change(next, updated);
  }
  function cancel() {
    if (dirty && !window.confirm('Discard unsaved configuration changes?')) return;
    setBathDraft({});
    setLayout(configuration.layout);
    setRooms(initial);
    setDirty(false);
    setEditor(null);
    setError('');
  }
  async function save() {
    if (pending || Object.keys(bathDraft).length) return;
    setBusy(true);
    setError('');
    try {
      const saved = await plan.save(rooms, layout);
      setRooms(saved.rooms);
      setLayout(saved.configuration.layout);
      setDirty(false);
      setEditor(null);
      setNotice({ editor, message: editingRooms ? 'Rooms saved' : 'Layout saved' });
      await onSaved();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function select(key, label, options, numeric = false) {
    const field = key === 'type' ? 'bedroom' : key;
    const entries = spaceOptions[field] ?? Object.entries(options);
    const value = field === 'parking' ? assignedParking(layout, unitParking)
      : field === 'cooking' && layout[field] === 'none' ? null : layout[field];
    if (!editing) return <div key={key}><small>{label}</small><strong>{fieldValue(Object.fromEntries(entries)[value])}</strong></div>;
    return <TextField key={key} select size="small" label={label} value={value ?? ''} disabled={busy}
      InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true, ...(['cooking', 'laundry', 'parking'].includes(field) && value == null ? { renderValue: () => 'Unknown' } : {}) }}
      onChange={e => update(field, e.target.value === '' ? null : numeric ? Number(e.target.value) : e.target.value)}>
      {!['cooking', 'laundry', 'parking'].includes(key) && <MenuItem value="">Unknown</MenuItem>}
      {entries.map(([code, text]) => <MenuItem key={code} value={code}>{text}</MenuItem>)}
    </TextField>;
  }
  const numbers = max => Array.from({ length: max + 1 }, (_, i) => String(i));
  const bedCount = rooms.reduce((n, r) => n + total(r), 0);
  const invalidCapacity = layout.pax != null && (!Number.isInteger(layout.pax) || layout.pax < 1 || layout.pax > 999);
  const invalidBath = value => value != null && (!Number.isInteger(value) || value < 0 || value > 50);
  const invalid = Object.values(bathDraft).some(invalidBath) || invalidCapacity || rooms.some(r => Object.values(r.beds).some(q => !quantity(q)));
  const legacy = Array.isArray(source.bedConfig) ? source.bedConfig.filter(b => b?.type)
    .map(b => (b.count ?? 1) + ' × ' + (bedTypes[b.type] || b.type)).join(', ') : '';
  function actions(section) {
    const isLayout = section === 'layout';
    const label = isLayout ? 'Edit Property Layout' : 'Edit Sleeping Arrangements';
    if (editor !== section) return <IconButton size="small" aria-label={label} title={label} disabled={busy || dirty}
      onClick={() => { setEditor(section); setNotice(''); setError(''); }}>
      <EditOutlined fontSize="small" />
    </IconButton>;
    return <Stack {...row}>
      <Button disabled={busy} onClick={cancel}>Cancel</Button>
      <Button variant="contained" disabled={busy || invalid} onClick={save}>
        {isLayout ? 'Save Layout' : 'Save Rooms'}
      </Button>
    </Stack>;
  }
  function feedback(section) {
    return <>
      {notice?.editor === section && <Alert severity="success">{notice.message}</Alert>}
      {editor === section && error && <Alert severity="error">{error}</Alert>}
    </>;
  }
  return <div className="uo-config">
    <section className="uo-card" aria-label="Property Layout">
      <div className="uo-heading">
        <h2>Property Layout</h2>
        {actions('layout')}
      </div>
      {feedback('layout')}
      {(!revision || process.env.NODE_ENV !== 'production') && (
        <Typography variant="body2" color="text.secondary">
          {!revision ? 'Review the suggestions. Saving either card makes Configuration the source for layout and beds.'
            : 'Saved locally. Edit layout and beds here.'}
        </Typography>
      )}
      <div className="uo-fields">
        {select('type','Unit type',numbers(maxBedrooms).map((_, i) => unitType(i)),true)}
        {editing ? <TextField size="small" label="Guest capacity" error={invalidCapacity} helperText={invalidCapacity ? "Enter 1 to 999 guests" : null} type="number" disabled={busy} value={layout.pax ?? ''}
          inputProps={{ min: 1, max: 999 }} onChange={e => update('pax',e.target.value === '' ? null : Number(e.target.value))} />
          : <div><small>Guest capacity</small><strong>{fieldValue(layout.pax)}</strong></div>}
        {Object.entries(bathCounts).map(([key,label]) => {
          if (!editing) return <div key={key}><small>{label}</small><strong>{fieldValue(layout[key])}</strong></div>;
          const value = key in bathDraft ? bathDraft[key] : layout[key];
          return <TextField key={key} size="small" label={label} type="number" disabled={busy}
            value={value ?? ''} placeholder="Unknown" InputLabelProps={{ shrink: true }}
            inputProps={{ min: 0, max: 50, step: 1 }} error={invalidBath(value)}
            helperText={invalidBath(value) ? 'Enter a whole number from 0 to 50' : null}
            onChange={e => {
              const n = e.target.value === '' ? null : Number(e.target.value);
              setDirty(true);
              // Delay reductions until blur so clearing a digit while typing does not remove rooms.
              if (invalidBath(n) || (n ?? 0) < layout[key]) {
                setBathDraft({ ...bathDraft, [key]: n });
              } else {
                setBathDraft(previous => { const next = { ...previous }; delete next[key]; return next; });
                update(key, n);
              }
            }}
            onBlur={() => {
              if (!(key in bathDraft) || invalidBath(value)) return;
              const next = { ...bathDraft };
              delete next[key];
              setBathDraft(next);
              update(key, value);
            }} />;
        })}
        {select('cooking','Kitchen',choices.cooking)}
        {select('outdoor','Outdoor space',choices.outdoor)}
        {condoParking === 'assigned' && select('parking', 'Parking', ['No', 'Yes'], true)}
        {Object.entries(areas).map(([k,label]) => select(k,label,['No','Yes'],true))}
      </div>
    </section>
    <section className="uo-card" aria-label="Sleeping Arrangements">
      <div className="uo-heading uo-sleep-heading">
        <div>
          <h2>Sleeping Arrangements</h2>
          <strong>{countOf('studio') ? 'Studio' : bedrooms + (bedrooms === 1 ? ' bedroom' : ' bedrooms')} · {bedCount} {bedCount === 1 ? 'bed' : 'beds'} assigned</strong>
        </div>
        {actions('rooms')}
      </div>
      {feedback('rooms')}
      {(editingRooms || (!revision && !bedCount)) && (legacy || source.beds != null) && <Typography variant="body2" color="text.secondary">
        Original unit record · Beds {source.beds ?? 'unknown'} {legacy && '(' + legacy + ')'}
        {!revision && !bedCount && ' · Assign beds to rooms manually. Unassigned beds are excluded after saving.'}
      </Typography>}
      {!sleeping.length && <Typography variant="body2" color="text.secondary">No sleeping spaces configured.</Typography>}
      <fieldset disabled={busy}>
        {sleeping.map(r => <div className="uo-room" role="group" aria-label={nameOf(r)} key={r.id ?? r.key ?? r.type + '-' + r.sequence}>
          <strong>{nameOf(r)}</strong>
          {!editingRooms && r.type !== 'living' && !total(r) && <span className="uo-missing">Missing beds</span>}
          {editingRooms
            ? !!types[r.type].sleep && <BedEditor roomType={r.type} beds={r.beds} types={bedTypes} update={beds => replace(r,{ beds })} />
            : total(r) > 0 && <span>{Object.entries(r.beds).map(([key,n]) => n + ' × ' + bedTypes[key]).join(', ')}</span>}
        </div>)}
      </fieldset>
    </section>
    {pending && <Dialog open onClose={() => setPending(null)}>
      <DialogTitle>Confirm room removal</DialogTitle>
      <DialogContent>
        {pending.remove.map(({code, amount, existing}) => <div key={code}>
          <p>Select {amount} to remove with their assigned beds.</p>
          {existing.map(r => <div key={rooms.indexOf(r)}><FormControlLabel label={nameOf(r) + ' · ' + total(r) + ' beds' + (r.pictures ? ' · linked pictures' : '')}
            control={<Checkbox checked={pending.selected.includes(r)} disabled={!!r.pictures}
              onChange={(_,checked) => setPending({ ...pending, selected: checked ? [...pending.selected,r] : pending.selected.filter(x => x !== r) })} />} /></div>)}
        </div>)}
      </DialogContent>
      <DialogActions><Button onClick={() => setPending(null)}>Cancel</Button>
        <Button color="error" disabled={pending.remove.some(g => pending.selected.filter(r => r.type === g.code).length !== g.amount)}
          onClick={() => { change(pending.next,pending.updated.filter(r => !pending.selected.includes(r))); setPending(null); }}>Remove selected</Button></DialogActions>
    </Dialog>}
  </div>;
}
