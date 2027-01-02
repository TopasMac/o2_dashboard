import React, { useState } from 'react';
import { Alert, Autocomplete, Box, Button, Divider, Drawer, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { bases, bedNames, describe } from './minimum';

const diningRooms = ['dining', 'dining_area'];

function Count({ label, value, change, min = 1, disabled }) {
  return <TextField label={label} required size="small" type="number" value={value ?? ''}
    inputProps={{ min, max: 999, step: 1 }} fullWidth disabled={disabled}
    onChange={e => change(e.target.value === '' ? '' : Number(e.target.value))} />;
}

function Quantity({ rule, set, beds }) {
  const ranges = rule.ranges;
  const editRange = (index, patch) => set({ ranges: ranges.map((r,i) => i === index ? { ...r, ...patch } : r) });
  return <>
    <Divider />
    <Typography variant="subtitle1" fontWeight={600}>{rule.classification === 'optional' ? 'Reference quantity' : 'Minimum quantity'}</Typography>
    <TextField select label="Calculate by" value={rule.basis} onChange={e => {
      const basis = e.target.value;
      set(basis === 'dining_seat' ? { basis, rooms: diningRooms } : { basis });
    }}>
      {Object.entries(bases).map(([key,label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
    </TextField>
    {rule.basis === 'bed' ? <>
      <Typography variant="body2">Count all beds in the unit. Use zero for sizes that do not need this item.</Typography>
      <Box display="grid" gridTemplateColumns="1fr 1fr" gap={2}>
        {beds.map(code => <Count key={code} min={0} label={bedNames[code]} value={rule.beds[code] ?? 0}
          change={n => set({ beds: { ...rule.beds, [code]: n } })} />)}
      </Box>
    </> : rule.basis === 'range' ? <>
      <Typography variant="body2">Each minimum applies until the next guest threshold. The last range has no upper limit. Enter zero when no items are required.</Typography>
      {ranges.map((r,i) => <Stack key={i} direction="row" spacing={1}>
        <Count label="From guests" disabled={!i} value={r.from} min={i ? Number(ranges[i-1].from)+1 : 1}
          change={from => editRange(i,{ from })} />
        <Count label="Minimum" min={0} value={r.qty} change={qty => editRange(i,{ qty })} />
        {i > 0 && <Button onClick={() => set({ ranges: ranges.filter((_,j) => i !== j) })}>Remove</Button>}
      </Stack>)}
      <Button disabled={ranges[ranges.length-1].from >= 999}
        onClick={() => set({ ranges: [...ranges, { from: Number(ranges[ranges.length-1].from)+1, qty: '' }] })}>+ Add range</Button>
    </> : rule.basis === 'guest' ? <>
      <Count label="Quantity per guest" value={rule.qty} change={qty => set({ qty })} />
      <Count label="Additional quantity" min={0} value={rule.additional} change={additional => set({ additional })} />
      <Count label="Minimum total" min={0} value={rule.minimumTotal} change={minimumTotal => set({ minimumTotal })} />
      <Typography variant="body2">Multiply by maximum guests, then add the additional quantity once per unit.
        Use the minimum total if it is higher.</Typography>
    </> : <Count label={'Minimum ' + bases[rule.basis].toLowerCase()} value={rule.qty} change={qty => set({ qty })} />}
  </>;
}

export default function Editor({ row, catalog, close, save }) {
  const [draft, setDraft] = useState(() => row.kind === 'item'
    ? { ...row, procurement: row.procurement ?? 'on_request' } : row);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const item = row.kind === 'item';
  const group = row.kind === 'group';
  const groups = catalog.rows.filter(r => r.kind === 'group' && (r.active || r.id === draft.group_id));
  const selected = item && groups.find(r => r.id === draft.group_id);
  const members = group && row.id ? catalog.rows.filter(r => r.kind === 'item' && r.group_id === row.id && r.active) : [];
  const patch = values => setDraft(current => ({ ...current, ...values }));
  const rule = { classification: 'essential', additional: 0, minimumTotal: 0, basis: group ? 'room' : 'unit', qty: group ? 1 : '', rooms: [], types: [], beds: {}, ranges: [{ from: 1, qty: '' }], ...draft.settings };
  const set = values => patch({ settings: { ...rule, ...values } });
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      // Retain the standalone rule when linking an existing item. New members
      // start with the group's rule as their editable fallback upon unlinking.
      const settings = selected ? (row.settings || selected.settings) : rule;
      await save({ ...draft, settings: item || group ? settings : null });
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save. Check your connection and try again.');
      setBusy(false);
    }
  }
  return <Drawer anchor="right" open onClose={busy ? undefined : close} PaperProps={{ sx: { width: 460, maxWidth: '100%' } }}>
    <Stack component="form" onSubmit={submit} height="100%">
      <Box p={3}>
        <Typography variant="h6">{row.id ? 'Edit' : 'Add'} {group ? 'alternative group' : row.kind}</Typography>
        {row.id && <Typography variant="caption">ID {row.id}</Typography>}
      </Box>
      <Divider />
      <Stack spacing={2.5} p={3} flex={1} overflow="auto">
        {['en','es'].map(language => <TextField key={language} required label={language === 'en' ? 'English name' : 'Spanish name'}
          inputProps={{ maxLength: 120 }} value={draft[language] || ''} onChange={e => patch({ [language]: e.target.value })} />)}
        {item && <>
          <TextField required select label="Category" value={draft.category_id ?? ''} onChange={e => patch({ category_id: e.target.value })}>
            {catalog.rows.filter(r => r.kind === 'category' && (r.active || r.id === draft.category_id))
              .map(r => <MenuItem key={r.id} value={r.id}>{r.en}{!r.active && ' (archived)'}</MenuItem>)}
          </TextField>
          <TextField select label="Procurement type" value={draft.procurement}
            onChange={e => patch({ procurement: e.target.value })}
            helperText="HausIn purchases Standard items during onboarding.">
            <MenuItem value="standard">Standard</MenuItem>
            <MenuItem value="on_request">On request</MenuItem>
          </TextField>
          <TextField select label="Alternative group" value={draft.group_id ?? ''}
            onChange={e => patch({ group_id: e.target.value || null })}
            helperText={groups.length ? 'Choose a group to share its rooms and minimum.' : 'Create a shared requirement in Alternative groups.'}>
            <MenuItem value="">None</MenuItem>
            {groups.map(r => <MenuItem key={r.id} value={r.id}>{r.en}{!r.active && ' (archived)'}</MenuItem>)}
          </TextField>
          {selected && <Alert severity="info">
            {selected.en} · {describe(selected.settings)} · {selected.settings.rooms.map(code => catalog.rooms[code]).join(', ') || 'Whole unit'}.
            {' '}Any combination of active alternatives can meet this minimum. The item has no separate requirement.
          </Alert>}
        </>}
        {group && <Alert severity="info">
          {members.length ? 'Active alternatives: ' + members.map(r => r.en).join(', ') : 'Assign items from the Items table after saving.'}
          {' '}Per-room minimums apply separately in each matching room.
        </Alert>}
        {(group || (item && !selected)) && <>
          <Autocomplete multiple disableCloseOnSelect options={rule.basis === 'dining_seat' ? diningRooms : Object.keys(catalog.rooms)} getOptionLabel={k => catalog.rooms[k]}
            value={rule.rooms} onChange={(_, rooms) => set({ rooms })}
            renderInput={params => <TextField {...params} label="Associated rooms"
              helperText={rule.basis === 'dining_seat' ? 'Dining area includes breakfast bars. Uses the Dining seats field in Unit Configuration.'
                : rule.basis === 'room' ? 'Count every matching room. Select at least one.' : 'Any matching room qualifies. Leave empty for the whole unit.'} />} />
          <TextField select label="Classification" value={rule.classification}
            onChange={e => set({ classification: e.target.value })}
            helperText="Optional quantities are for reference only and do not count toward required minimums.">
            <MenuItem value="essential">Essential</MenuItem>
            <MenuItem value="optional">Optional</MenuItem>
          </TextField>
          <Quantity rule={rule} set={set} beds={catalog.beds} />
        </>}
        <FormControlLabel label={draft.active ? 'Active' : 'Archived'} control={<Switch checked={draft.active}
          onChange={e => patch({ active: e.target.checked })} />} />
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      <Divider />
      <Stack direction="row" spacing={2} justifyContent="flex-end" p={2}>
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={busy} type="submit" variant="contained">Save</Button>
      </Stack>
    </Stack>
  </Drawer>;
}
