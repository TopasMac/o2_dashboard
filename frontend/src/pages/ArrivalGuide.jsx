import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { Check, Close } from '@mui/icons-material';
import api from '../api';
import { mapUrl } from './MapPreview';
import CopyValue from './unitOverview/CopyValue';

export const manualDefault = { manual: { en: `Upon check-in, guests are provided with paper goods, trash bags, shampoo, and body soap. Should more be needed during the stay, it is the responsibility of the guest to replenish them.

Bedding and bath linens, which also include beach towels, are provided.

If you desire replacements, you have the option to request them at the following prices:

Set of Sheets: 150 pesos
Set of Towels: 150 pesos

>> As you prepare to check out, kindly ensure that all towels are accounted for in the apartment. Any missing towels will be subject to a replacement fee based on the listed prices <<

Bath towel: 200 pesos
Hand towel: 100 pesos
Beach towel: 300 pesos

Upon request, a pack and play crib is available. Please note that sheets are not included. The additional cost for the crib is 100 pesos per day.` } };

const present = value => String(value ?? '').trim().length > 0;

const arrival = 'To enter the building, use code {buildingCode}.\n\nYour apartment is located on floor {floor}, unit {unit}.';
const amenities = 'To access the shared amenities, use code {commonAreaCode}.';
export const checkInDefaults = {
  Lockbox: [arrival, "You'll find a lockbox next to the apartment door. Enter code {accessCode} to open it and collect the keys.",
    'Please close the lockbox and scramble the numbers after retrieving the keys.', amenities].join('\n\n'),
  'Smart Lock': [arrival, 'Your apartment is equipped with a smart lock. Enter code {accessCode} on the keypad to unlock the door.',
    amenities].join('\n\n'),
};

const token = /\{(unit|floor|accessCode|buildingCode|commonAreaCode)\}/g;
export const templateHint = 'Use {floor}, {unit} and {accessCode}. Keep {buildingCode} and {commonAreaCode} on separate lines. Lines with missing codes are omitted.';

export function templateError(text) {
  if (!text.includes('{accessCode}')) return 'Include {accessCode} for the apartment.';
  if (/[{}]/.test(text.replace(token, ''))) return 'Check the placeholder names.';
  if (text.split(/\n|[.!?][ \t]+/).some(line => /\{(buildingCode|commonAreaCode)\}/.test(line) &&
    (line.match(token) || []).length > 1)) return 'Give each optional code its own line.';
  return '';
}

export function instructions(number, floor, access, template) {
  const { access_type: method, access_code: code, door_code: building } = access || {};
  if (![number, floor, code].every(present) || !['Lockbox', 'Smart Lock'].includes(method)) return '';
  const fields = { unit: number, floor, accessCode: code, buildingCode: building, commonAreaCode: access.common_area_code };
  let text = (template ?? checkInDefaults[method]).split('\n')
    .map(row => row.split(/(?<=[.!?])[ \t]+/)
      .filter(line => (present(building) || !line.includes('{buildingCode}')) &&
        (present(fields.commonAreaCode) || !line.includes('{commonAreaCode}')))
      .join(' '))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (String(floor).trim() === '0') {
    text = text.replace(/\b(?:the )?floor \{floor\}/gi, 'the ground floor');
    fields.floor = 'ground floor';
  }
  return text.replace(token, (_, key) => fields[key] ?? '');
}

export function checkInTemplate(access, saved, templates) {
  const method = access.access_type;
  const legacy = [method, present(access.door_code), present(access.common_area_code)].join('-');
  const shared = templates?.[method] || checkInDefaults[method];
  const override = saved?.[method] ?? saved?.[legacy];
  const template = override || shared;
  return { template, shared, override };
}

function CheckInCopy({ number, floor, access, state, templates }) {
  const [draft, setDraft] = useState(null);
  const editing = draft !== null;
  const method = access.access_type;
  const { template, shared, override } = checkInTemplate(access, state?.saved, templates);
  async function saveTemplate(next) {
    const saved = { ...state.saved };
    for (const key of Object.keys(saved)) {
      if (key.startsWith(method + '-')) delete saved[key];
    }
    if (next === shared) delete saved[method];
    else saved[method] = next;
    const result = state.persist(saved);
    if (result === true || await result) setDraft(null);
  }
  const text = draft ?? template;
  const value = instructions(number, floor, access, text);
  const changed = editing && text !== template;
  const secrets = [access.access_code, access.door_code, access.common_area_code, access.backup_lockbox,
    access.wifi_password, access.wifi_name].filter(present);
  const invalid = changed && (templateError(text) || (secrets.some(secret =>
    text.replace(token, '').includes(String(secret))) ? 'Use placeholders instead of codes or Wi-Fi details.' : ''));
  function discard() {
    setDraft(null);
    state.close();
  }
  return <Box>
    <Stack direction="row" alignItems="center" spacing={0.5}>
      <Typography variant="subtitle2">Check-in instructions</Typography>
      {(editing || value) && <CopyValue label="Check-in instructions" iconOnly value={value} disabled={!value.trim()} />}
      {editing && <>
        <IconButton size="small" aria-label="Save check-in instructions" disabled={state.saving || !changed || invalid}
          sx={{ color: 'var(--teal, #1c7069)' }}
          onClick={() => saveTemplate(text)}>
          <Check fontSize="small" />
        </IconButton>
        <IconButton size="small" aria-label="Discard check-in instructions" color="error" disabled={state.saving} onClick={discard}>
          <Close fontSize="small" />
        </IconButton>
      </>}
    </Stack>
    {editing ? <TextField autoFocus multiline fullWidth disabled={state.saving} size="small" value={text} error={!!invalid}
      inputProps={{ 'aria-label': 'Check-in instructions', spellCheck: false }}
      onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') discard(); }}
      helperText={invalid || templateHint} />
      : value ? <Box component="button" type="button" aria-label="Edit check-in instructions"
          disabled={!state?.saved || state.saving} onClick={() => setDraft(template)}
          sx={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', fontSize: '0.875rem',
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: 'none', border: 0, p: 0, cursor: 'text' }}>
          {value}
        </Box> : <Typography variant="body2" color="error">Check the floor, unit number, access type and code in Configuration.</Typography>}
    {override && !editing && value && <Button size="small" disabled={state.saving} onClick={() => saveTemplate(shared)}>Use HausIn default</Button>}
    {state?.error && <Alert severity="error">{state.error}</Alert>}
  </Box>;
}

function Field({ label, value, missing = 'Missing', copy = true }) {
  return <Box>
    <Typography variant="subtitle2">{label}</Typography>
    {!present(value) ? <Typography variant="body2" color="error">{missing}</Typography>
      : copy ? <CopyValue label={label} value={value} />
      : <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{value}</Typography>}
  </Box>;
}

const hours = Array.from({ length: 48 }, (_, i) =>
  (Math.floor(i / 2) % 12 || 12) + (i % 2 ? ':30' : ':00') + (i < 24 ? ' AM' : ' PM'));
const defaults = { start: '3:00 PM', end: 'Flexible', checkout: '11:00 AM' };

export function arrivalTime(key, saved) {
  const value = saved?.[key];
  return hours.includes(value) || (key === 'end' && value === 'Flexible') ? value : defaults[key];
}

function ArrivalTimes({ times }) {
  function select(key, label) {
    const options = key === 'end' ? ['Flexible', ...hours] : hours;
    return <TextField select fullWidth size="small" label={label} disabled={!times?.saved}
      value={arrivalTime(key, times?.saved)}
      onChange={event => times.persist({ ...times.saved, [key]: event.target.value })}>
      {options.map(time => <MenuItem key={time} value={time}>{time}</MenuItem>)}
    </TextField>;
  }
  return <>
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2">Check-in window</Typography>
        {select('start', 'Start time')}
        {select('end', 'End time')}
      </Stack>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2">Checkout</Typography>
        {select('checkout', 'Checkout time')}
      </Stack>
    </Box>
    {times && !times.saved && <Alert severity="error">Unable to load saved arrival times.</Alert>}
    {times?.error && <Alert severity="error">{times.error}</Alert>}
  </>;
}

export function verifiedDirections(data, condoId) {
  const url = data.condo?.googleMaps?.trim();
  return String(data.condo?.id) === String(condoId) &&
    /^https:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.google\.com\/|(?:www\.)?google\.com(?:\.mx)?\/maps[/?])/i.test(url) ? url : '';
}

export default function ArrivalGuide({ templates, copyState, times, unitId, condoId, pin, number, floor, manual }) {
  const [access, setAccess] = useState(null);
  const [link, setLink] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/api/unit-details/' + unitId + '/cards/access')
      .then(({ data }) => { if (live) setAccess(data || false); })
      .catch(() => { if (live) setAccess(false); });
    return () => { live = false; };
  }, [unitId]);
  useEffect(() => {
    let live = true;
    if (condoId) api.get('/api/admin/condo-details/' + condoId).then(({ data }) => {
      if (live) setLink(verifiedDirections(data, condoId));
    }).catch(() => { /* The verified pin remains available independently. */ });
    return () => { live = false; };
  }, [condoId]);
  const directions = link || (pin ? mapUrl(pin) : '');
  return <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))',
    gap: 2, alignItems: 'start', '& .uo-secret': { display: 'flex', alignItems: 'start', justifyContent: 'space-between',
      whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.875rem' } }}>
    <Stack spacing={2}>
      <Stack className="uo-card" spacing={1.5}>
        <ArrivalTimes times={times} />
      </Stack>
      <Stack component="section" aria-label="Directions & Wi-Fi" className="uo-card" spacing={1.5}>
        <Typography fontWeight={600}>Directions &amp; Wi-Fi</Typography>
        <Field label="Directions" value={directions} missing="Add a Google Maps link or pin in Condo Details." />
        {access === null ? <Typography>Loading Wi-Fi details…</Typography> : !access ?
          <Alert severity="error">Unable to load Wi-Fi details.</Alert> :
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
            <Field label="Wi-Fi network name" value={access.wifi_name} />
            <Field label="Wi-Fi password" value={access.wifi_password} />
          </Box>}
      </Stack>
      <Stack className="uo-card" spacing={1.5}>
        {access === null ? <Typography>Loading access details…</Typography> : !access ?
          <Alert severity="error">Unable to load access details.</Alert> : <>
            <Box sx={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(0, 1fr)', gap: 1.5 }}>
              <Field label="Check-in method" value={access.access_type} copy={false} />
              <Field label="Access code" value={access.access_code} copy={false} />
              {present(access.door_code) && <Field label="Building code" value={access.door_code} copy={false} />}
              {present(access.common_area_code) && <Field label="Common area code" value={access.common_area_code} copy={false} />}
            </Box>
            <CheckInCopy templates={templates} number={number} floor={floor} access={access} state={copyState} />
            <Typography variant="caption">Private guest instructions. Edit access details in Configuration.</Typography>
          </>}
      </Stack>
    </Stack>
    <Stack spacing={2}>
      <Stack className="uo-card" spacing={1}>
        <Field label="House manual" value={manual} />
        <Typography variant="caption">Shared by all units. Edit in HausIn templates.</Typography>
      </Stack>
      <Box className="uo-card"><Field label="Interaction with guests" value="No preference — I follow my guests’ lead." /></Box>
    </Stack>
  </Box>;
}
