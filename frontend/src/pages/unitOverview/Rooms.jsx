import { fieldValue } from './completion';
import { isLegacyBedType } from '../../components/forms/bedTypes';
import React, { useEffect, useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, Menu, MenuItem, Select, ClickAwayListener, TextField, Typography,
} from '@mui/material';
import { Add, Close } from '@mui/icons-material';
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

const quantity = n => Number.isInteger(n) && n >= 1 && n <= 99;
const total = room => Object.values(room.beds).reduce((n, count) => n + Number(count || 0), 0);

function BedEditor({ beds, types, roomType, update, setDirty, invalid, busy }) {
  const [draft, setDraft] = useState(null);
  function reset() {
    setDraft(null);
    setDirty(false);
  }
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
        <input type="number" min={1} max={99} value={draft?.key === key ? draft.value : qty}
          onChange={e => { setDraft({ key, value: e.target.value }); setDirty(true); }}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') reset();
          }}
          onBlur={() => {
            if (draft?.key !== key) return;
            const n = Number(draft.value);
            reset();
            if (!quantity(n)) invalid();
            else if (n !== qty) update({ ...beds, [key]: n });
          }} />
      </label>
      <IconButton size="small" aria-label={'Remove ' + types[key]} onClick={() => remove(key)}><Close /></IconButton>
    </div>)}
    {options.some(([code]) => !(code in beds)) && <>
      {Object.keys(beds).length ? (
        <IconButton size="small" aria-label="Add another bed type" title="Add another bed type"
          aria-haspopup="menu" aria-expanded={!!anchor} onClick={e => setAnchor(e.currentTarget)}><Add fontSize="small" /></IconButton>
      ) : (
        <Button size="small" variant="outlined" disabled={busy} aria-haspopup="menu" aria-expanded={!!anchor}
          onClick={e => setAnchor(e.currentTarget)}>Add bed type</Button>
      )}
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
  dining: [['0','No'], ['2','Dining area'], ['1','Dining room'], ['3','Breakfast bar']],
};
const maxBedrooms = 4;
const bathCounts = { bathroom: 'Bathrooms', half_bath: 'Half-bathrooms' };
const choices = {
  cooking: { none: 'No', kitchen: 'Full kitchen', kitchenette: 'Kitchenette' },
  outdoor: { none: 'No', balcony: 'Balcony', terrace: 'Terrace', patio: 'Patio', both: 'Balcony and terrace' },
};
export const unitType = n => n == null ? '—' : n === 0 ? 'Studio' : n + ' Bdr';

function targets(layout) {
  const result = { bedroom: layout.bedroom ?? 0, studio: Number(layout.bedroom === 0) };
  for (const code of Object.keys(bathCounts)) result[code] = layout[code] ?? 0;
  for (const code of Object.keys(areas)) result[code] = layout[code] ? 1 : 0;
  for (const code of Object.keys(spaceOptions)) {
    result[code] = Number(layout[code] === 1);
    result[alternateType[code]] = Number(layout[code] >= 2);
  }
  for (const code of ['kitchen','kitchenette']) result[code] = Number(layout.cooking === code);
  result.patio = Number(layout.outdoor === 'patio');
  for (const code of ['balcony','terrace']) result[code] = Number([code,'both'].includes(layout.outdoor));
  return result;
}

export function assignedParking(layout, legacy) {
  return layout?.parking ?? ({ Assigned: 1, Yes: 1, No: 0, 'Not Assigned': 0 })[legacy];
}

export function Configuration({ condoParking, unitParking, plan, onSaved, setDirty, busy, setBusy }) {
  const { source, types, bedTypes, rooms: initial, configuration, revision } = plan.data;
  const [activeRoom, setActiveRoom] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [layout, setLayout] = useState(configuration.layout);
  const [rooms, setRooms] = useState(initial);
  const [numberDraft, setNumberDraft] = useState(null);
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
  const bedrooms = countOf('bedroom');
  const sleeping = rooms.filter(r => ['bedroom', 'studio', 'living'].includes(r.type));
  function update(key, value) {
    setActiveRoom(null);
    setError('');
    setNotice('');
    const next = { ...layout, [key]: value };
    if (key === 'dining' && !value) next.dining_seats = null;
    const updated = [...rooms];
    if (spaceOptions[key] && layout[key] && value) {
      const type = value >= 2 ? alternateType[key] : key;
      save(next, rooms.map(r => [key,alternateType[key]].includes(r.type) ? { ...r, type } : r));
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
    } else save(next, updated);
  }
  async function save(next, updated, section = 'layout') {
    setRoomError('');
    setNotice('');
    setBusy(true);
    setError('');
    try {
      const saved = await plan.save(updated, next);
      setRooms(saved.rooms);
      setLayout(saved.configuration.layout);
      setDirty(false);
      setNotice({ editor: section, message: section === 'rooms' ? 'Rooms saved' : 'Layout saved' });
      await onSaved();
    } catch (e) {
      if (section === 'rooms') setRoomError(e.message);
      else setError(e.message);
    }
    finally { setBusy(false); }
  }
  function select(key, label, options, numeric = false) {
    const field = key === 'type' ? 'bedroom' : key;
    const entries = spaceOptions[field] ?? Object.entries(options);
    const value = field === 'parking' ? assignedParking(layout, unitParking)
      : layout[field];
    return <div key={key}>
      <small>{label}</small>
      <Select variant="standard" fullWidth displayEmpty disableUnderline value={value ?? ''}
        inputProps={{ 'aria-label': label }} disabled={busy}
        renderValue={v => fieldValue(Object.fromEntries(entries)[v])}
        onChange={e => update(field, e.target.value === '' ? null : numeric ? Number(e.target.value) : e.target.value)}>
        {!['cooking', 'laundry', 'parking'].includes(key) && <MenuItem value="">Unknown</MenuItem>}
        {entries.map(([code, text]) => <MenuItem key={code} value={code}>{text}</MenuItem>)}
      </Select>
    </div>;
  }
  function numberField(key, label, min = 1, max = 999) {
    const active = numberDraft?.key === key;
    const value = active ? numberDraft.value : layout[key] ?? '';
    const invalid = value !== '' && (!Number.isInteger(+value) || +value < min || +value > max);
    return <label key={key}>
      <small>{label}</small>
      <input aria-label={label} type="number" min={min} max={max} step="1" placeholder="Missing"
        value={value} disabled={busy} aria-invalid={invalid}
        onChange={e => { setNumberDraft({ key, value: e.target.value }); setDirty(true); setError(''); }}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setNumberDraft(null); setDirty(false); setError(''); }
        }}
        onBlur={e => {
          if (!active) return;
          setNumberDraft(null);
          setDirty(false);
          if (invalid || e.target.validity.badInput) {
            setNotice('');
            setError(label + ' must be a whole number from ' + min + ' to ' + max + '.');
            return;
          }
          const next = value === '' ? null : Number(value);
          if (next !== (layout[key] ?? null)) update(key, next);
        }} />
    </label>;
  }
  const numbers = max => Array.from({ length: max + 1 }, (_, i) => String(i));
  const bedCount = rooms.reduce((n, r) => n + total(r), 0);
  const legacy = Array.isArray(source.bedConfig) ? source.bedConfig.filter(b => b?.type)
    .map(b => (b.count ?? 1) + ' × ' + (bedTypes[b.type] || b.type)).join(', ') : '';
  function feedback(section) {
    const message = section === 'rooms' ? roomError : error;
    return <>
      {notice?.editor === section && <Alert severity="success">{notice.message}</Alert>}
      {message && <Alert severity="error">{message}</Alert>}
    </>;
  }
  return <div className="uo-config">
    <section className="uo-card" aria-label="Property Layout">
      <div className="uo-heading">
        <h2>Property Layout</h2>
      </div>
      {feedback('layout')}
      <div className="uo-fields">
        {select('type','Unit type',numbers(maxBedrooms).map((_, i) => unitType(i)),true)}
        {numberField('pax', 'Guest capacity')}
        {Object.entries(bathCounts).map(([key,label]) => numberField(key, label, 0, 50))}
        {select('cooking','Kitchen',choices.cooking)}
        {select('outdoor','Outdoor space',choices.outdoor)}
        {condoParking === 'assigned' && select('parking', 'Parking', ['No', 'Yes'], true)}
        {Object.entries(areas).map(([k,label]) => <React.Fragment key={k}>
          {select(k,label,['No','Yes'],true)}
          {k === 'dining' && !!layout.dining && numberField('dining_seats', 'Dining seats')}
        </React.Fragment>)}
      </div>
    </section>
    <section className="uo-card" aria-label="Sleeping Arrangements">
      <div className="uo-heading uo-sleep-heading">
        <h2>Sleeping Arrangements</h2>
        <strong>{countOf('studio') ? 'Studio' : bedrooms + (bedrooms === 1 ? ' bedroom' : ' bedrooms')} · {bedCount} {bedCount === 1 ? 'bed' : 'beds'} assigned</strong>
      </div>
      {feedback('rooms')}
      {(activeRoom != null || (!revision && !bedCount)) && (legacy || source.beds != null) && <Typography variant="body2" color="text.secondary">
        Original unit record · Beds {source.beds ?? 'unknown'} {legacy && '(' + legacy + ')'}
        {!revision && !bedCount && ' · Assign beds to rooms manually. Unassigned beds are excluded after saving.'}
      </Typography>}
      {!sleeping.length && <Typography variant="body2" color="text.secondary">No sleeping spaces configured.</Typography>}
      <ClickAwayListener onClickAway={() => setActiveRoom(null)}>
        <fieldset disabled={busy}>
          {sleeping.map(r => {
            const name = nameOf(r);
            const roomKey = r.type === 'bedroom' ? name : r.type;
            const active = activeRoom === roomKey;
            return <div className="uo-room" role="group" aria-label={name} key={r.id ?? r.key ?? name}>
              <button type="button" className="uo-room-toggle" aria-expanded={active}
                onClick={() => setActiveRoom(active ? null : roomKey)}>
                <strong>{name}</strong>
                {!active && (total(r) > 0
                  ? <span>{Object.entries(r.beds).map(([key,n]) => n + ' × ' + bedTypes[key]).join(', ')}</span>
                  : r.type !== 'living' && <span className="uo-missing">Missing beds</span>)}
              </button>
              {active && <BedEditor busy={busy} roomType={r.type} beds={r.beds} types={bedTypes} setDirty={setDirty}
                invalid={() => { setNotice(''); setRoomError('Enter a whole number from 1 to 99.'); }}
                update={beds => save(layout, rooms.map(room => room === r ? { ...room, beds } : room), 'rooms')} />}
            </div>;
          })}
        </fieldset>
      </ClickAwayListener>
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
          onClick={() => { save(pending.next,pending.updated.filter(r => !pending.selected.includes(r))); setPending(null); }}>Remove selected</Button></DialogActions>
    </Dialog>}
  </div>;
}
