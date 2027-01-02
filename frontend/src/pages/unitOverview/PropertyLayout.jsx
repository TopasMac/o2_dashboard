import React, { useState } from 'react';
import { Alert, Button, IconButton, Menu, MenuItem, Select } from '@mui/material';
import { Add, Close } from '@mui/icons-material';
import { isLegacyBedType } from '../../components/forms/bedTypes';
import { areas, bathCounts, choices, maxBedrooms, spaceOptions, unitType } from './layoutFields';
import { fieldValue } from './completion';

const quantity = n => Number.isInteger(n) && n >= 1 && n <= 99;
export function BedEditor({ beds, types, roomType, update, setDirty, invalid, busy }) {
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

export function assignedParking(layout, legacy) {
  return layout?.parking ?? ({ Assigned: 1, Yes: 1, No: 0, 'Not Assigned': 0 })[legacy];
}

export function PropertyLayout({ compact = false, layout, update, condoParking, unitParking, busy, setDirty, error, setError }) {
  const [numberDraft, setNumberDraft] = useState(null);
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
            setError(label + ' must be a whole number from ' + min + ' to ' + max + '.');
            return;
          }
          const next = value === '' ? null : Number(value);
          if (next !== (layout[key] ?? null)) update(key, next);
        }} />
    </label>;
  }
  const numbers = max => Array.from({ length: max + 1 }, (_, i) => String(i));
  return (
    <section className="uo-card" aria-label="Property Layout">
      <div className="uo-heading">
        <h2>Property Layout</h2>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      <div className="uo-fields">
        {select('type','Unit type',numbers(maxBedrooms).map((_, i) => unitType(i)),true)}
        {numberField('pax', 'Guest capacity')}
        {numberField('bathroom', bathCounts.bathroom, 0, 50)}
        {!compact && <>
          {numberField('half_bath', bathCounts.half_bath, 0, 50)}
          {select('cooking','Kitchen',choices.cooking)}
          {select('outdoor','Outdoor space',choices.outdoor)}
          {condoParking === 'assigned' && select('parking', 'Parking', ['No', 'Yes'], true)}
          {Object.entries(areas).map(([k,label]) => <React.Fragment key={k}>
            {select(k,label,['No','Yes'],true)}
            {k === 'dining' && !!layout.dining && numberField('dining_seats', 'Dining seats')}
          </React.Fragment>)}
        </>}
      </div>
    </section>
  );
}
