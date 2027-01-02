import { alternateType, spaceOptions, unitType, targets } from './layoutFields';
import { BedEditor, PropertyLayout } from './PropertyLayout';
import React, { useEffect, useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  MenuItem, ClickAwayListener, TextField, Typography,
} from '@mui/material';
import { api, request } from '../photoLibrary';

export { unitType };
export { assignedParking } from './PropertyLayout';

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

const total = room => Object.values(room.beds).reduce((n, count) => n + Number(count || 0), 0);

export function Configuration({ condoParking, unitParking, plan, onSaved, setDirty, busy, setBusy }) {
  const { source, types, bedTypes, rooms: initial, configuration, revision } = plan.data;
  const [activeRoom, setActiveRoom] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [layout, setLayout] = useState(configuration.layout);
  const [rooms, setRooms] = useState(initial);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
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
    setBusy(true);
    setError('');
    try {
      const saved = await plan.save(updated, next);
      setRooms(saved.rooms);
      setLayout(saved.configuration.layout);
      setDirty(false);
      await onSaved();
    } catch (e) {
      if (section === 'rooms') setRoomError(e.message);
      else setError(e.message);
    }
    finally { setBusy(false); }
  }
  const bedCount = rooms.reduce((n, r) => n + total(r), 0);
  const legacy = Array.isArray(source.bedConfig) ? source.bedConfig.filter(b => b?.type)
    .map(b => (b.count ?? 1) + ' × ' + (bedTypes[b.type] || b.type)).join(', ') : '';
  return <div className="uo-config">
    <PropertyLayout layout={layout} update={update} condoParking={condoParking} unitParking={unitParking}
      busy={busy} setDirty={setDirty} error={error} setError={setError} />
    <section className="uo-card" aria-label="Sleeping Arrangements">
      <div className="uo-heading uo-sleep-heading">
        <h2>Sleeping Arrangements</h2>
        <strong>{countOf('studio') ? 'Studio' : bedrooms + (bedrooms === 1 ? ' bedroom' : ' bedrooms')} · {bedCount} {bedCount === 1 ? 'bed' : 'beds'} assigned</strong>
      </div>
      {roomError && <Alert severity="error">{roomError}</Alert>}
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
                invalid={() => setRoomError('Enter a whole number from 1 to 99.')}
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
