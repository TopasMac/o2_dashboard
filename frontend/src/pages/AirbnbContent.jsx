import { readDraft, writeDraft } from './ListingDraftStore';
import ChatGPTImport from './unitOverview/ChatGPTImport';
import { roomAmenities, defaultAbout, condoNotes, aboutHausIn } from './unitOverview/airbnbBrief';
import { guideFieldKeys } from './unitOverview/listingGuide';
import { guideProgress, useListingDownload } from './unitOverview/ListingPhotos';
import { flushSync } from 'react-dom';
import ListingSetup from './ListingSetup';
import React, { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, IconButton, FormControlLabel, LinearProgress, Dialog, DialogContent, DialogTitle, MenuItem, Portal, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { mapUrl } from "./MapPreview";
import ArrivalGuide, { instructions, checkInTemplate, arrivalTime, verifiedDirections, manualDefault, checkInDefaults, templateError, templateHint } from "./ArrivalGuide";
import { OpenInNew, Check, Close, KeyOutlined, EditOutlined, ChecklistOutlined, DescriptionOutlined, PhotoLibraryOutlined, ArticleOutlined, RuleOutlined } from '@mui/icons-material';
import { dashboardFormSx, DashboardFormActions } from '../components/layout/DashboardForm';
import api from '../api';
import CopyValue from './unitOverview/CopyValue';

const defaults = {
  interaction: {
    en: 'We respect your privacy and give you space to enjoy your stay. If you need assistance or local recommendations, our team is available during designated support hours.',
    es: 'Respetamos tu privacidad para que disfrutes de tu estancia. Si necesitas ayuda o recomendaciones locales, nuestro equipo está disponible en el horario de atención.',
  },
  about: {
    en: defaultAbout,
    es: 'Tu estancia con HausIn\nSomos un equipo local que recibe huéspedes en la Riviera Maya desde 2017. Desde la preparación de tu departamento hasta la atención durante tu estancia, queremos que te sientas como en casa.',
  },
};
const globalFields = { interaction: 'Interaction with guests', about: 'About HausIn' };
const locationFields = {
  neighborhood: 'Neighborhood', highlights: 'Location highlights',
  attractions: 'Nearby attractions', location: 'Location description',
};
const condoFields = { ...locationFields, access: 'Guest access' };
const locationHints = {
  neighborhood: 'Use the verified local name.',
  highlights: 'Short selling points for titles and summaries, one per line.',
  attractions: 'Include verified distances or travel times and travel mode.',
  location: 'Describe the neighborhood and verified nearby highlights.',
  access: 'Review guest permissions, hours, fees and restrictions before saving.',
};

// Public-facing drafts only. Never serialize the unit, condo profile or access credentials.
function read(key) {
  try {
    const value = JSON.parse(readDraft(key) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

export function useDraft(scope) {
  const key = 'hausin:listing:v1:' + scope;
  const [lastKey, setLastKey] = useState(key);
  const [saved, setSaved] = useState(() => read(key));
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const latest = React.useRef(0);
  // The condo ID may resolve after a unit editor has opened. Reset only that scope.
  if (lastKey !== key) {
    setLastKey(key);
    latest.current++;
    setSaving(false);
    setSaved(read(key));
    setDraft(null);
    setError('');
  }
  useEffect(() => {
    const sync = event => {
      if ((!event.key || event.key === key) && !draft) setSaved(read(key));
    };
    window.addEventListener('storage', sync);
    window.addEventListener('hausin:condo-draft', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('hausin:condo-draft', sync);
    };
  }, [key, draft]);
  const close = () => { setDraft(null); setSaved(read(key)); setError(''); };
  const persist = (value, remaining = null) => {
    if (JSON.stringify(read(key)) !== JSON.stringify(saved)) {
      setError('This draft changed elsewhere. Cancel and reopen to see the latest version.');
      return;
    }
    try {
      const confirmed = writeDraft(key, JSON.stringify(value));
      if (scope.startsWith('condo-')) window.dispatchEvent(new StorageEvent('hausin:condo-draft', { key }));
      // Subsequent edits build on the latest queued value. An acknowledgement
      // can only close the editor for the snapshot that initiated that save.
      setSaved(value);
      setError('');
      if (!confirmed) {
        setDraft(remaining);
        return true;
      }
      const sequence = ++latest.current;
      setSaving(true);
      return confirmed.then(() => {
        if (sequence !== latest.current) return false;
        setSaving(false);
        setDraft(current => current === draft ? remaining : current);
        return true;
      });
    } catch { setError('Could not save. Check available storage.'); }
  };
  const save = event => { event.preventDefault(); persist(draft); };
  return { saved, draft, setDraft, close, save, saving, error, persist, reset: () => persist({}) };
}

export function CondoNeighborhoodNotes({ condoId }) {
  const { saved, draft, setDraft, persist, error, close } = useDraft('condo-' + condoId);
  if (!saved) return unavailable;
  const notes = saved.neighborhoodNotes ?? [saved.neighborhood?.en, saved.otherDetails?.en].filter(Boolean).join('\n\n');
  return <Box display="grid" gap={2} pt={1}>
    <TextField label="Your notes" multiline minRows={4} size="small" fullWidth
      placeholder="Nearby places, transportation, restrictions or other details"
      value={draft?.neighborhoodNotes ?? notes}
      onChange={event => setDraft({ ...saved, neighborhoodNotes: event.target.value })}
      onBlur={() => { if (draft) persist(draft); }} />
    <TextField label="Tool output" multiline minRows={4} size="small" fullWidth
      InputProps={{ readOnly: true }} InputLabelProps={{ shrink: true }}
      placeholder="No tool output yet" value={saved.neighborhoodOutput ?? ''}
      sx={{ '& .MuiInputBase-root': { bgcolor: 'action.hover' } }} />
    {error && <Alert severity="error" action={<Button onClick={close}>Reload draft</Button>}>{error}</Alert>}
    <Typography variant="caption" color="text.secondary">Use guest-facing details.</Typography>
  </Box>;
}

function Editor({ state, title, children, invalid = false }) {
  return <Dialog open fullWidth sx={dashboardFormSx} aria-labelledby="listing-editor-title">
    <DialogTitle id="listing-editor-title">{title}</DialogTitle>
    <DialogContent>
      <Stack component="form" id="listing-editor" spacing={2} onSubmit={invalid || state.saving ? e => e.preventDefault() : state.save}>
        <Typography variant="body2">Keep passwords, access codes and private information out.</Typography>
        {children}
        {state.error && <Alert severity="error">{state.error}</Alert>}
      </Stack>
    </DialogContent>
    <DashboardFormActions formId="listing-editor" disabled={invalid || state.saving} onCancel={state.close} saveLabel={state.saving ? 'Saving…' : 'Save draft'} />
  </Dialog>;
}

const unavailable = <Alert severity="warning">Listing draft unavailable.</Alert>;
const grid = { display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,250px),1fr))' };

const yesNo = { yes: 'Yes', no: 'No' };
function AmenityField({ label, value, change }) {
  return <TextField select fullWidth size="small" label={label} value={value || 'unknown'}
    onChange={e => change(e.target.value === 'unknown' ? '' : e.target.value)}>
    <MenuItem value="unknown">Unknown</MenuItem>
    {Object.entries(yesNo).map(([code, text]) => <MenuItem key={code} value={code}>{text}</MenuItem>)}
  </TextField>;
}

export function UnitAmenities({ id, rooms = [], dining, locked }) {
  const state = useDraft('unit-' + id);
  const { saved, draft, setDraft } = state;
  const [editing, setEditing] = useState(null);
  if (!saved) return unavailable;
  const areas = [
    { id: null, name: 'Unit-wide amenities', fields: { wifi: 'Wi-Fi' }, values: draft || saved },
    ...rooms.filter(room => room.id != null).map(room => ({ ...room, ...roomAmenities(draft || saved, room, dining) }))
      .filter(area => Object.keys(area.fields).length),
  ];
  const current = areas.find(area => area.id === editing);
  const legacy = Object.keys(current?.fields || {}).filter(key =>
    ['tv', 'fan', 'ac', 'blackout'].includes(key) && saved[key] && !current.values[key]);
  return <section className="uo-card" aria-label="Unit amenities">
    <div className="uo-heading"><ChecklistOutlined /><h2>Unit Amenities</h2></div>
    <Box sx={grid}>
      {areas.map(({ id: areaId, name, fields, values }) => {
        const keys = Object.keys(fields);
        const features = keys.filter(k => values[k] === 'yes').map(k => fields[k]);
        const pending = keys.filter(k => !values[k]).length;
        return <Box key={areaId ?? 'unit'}>
          <Stack direction="row" alignItems="center" gap={1}>
            <Typography variant="body2" fontWeight={600}>{name}</Typography>
            <IconButton size="small" color="primary" disabled={locked} aria-label={'Edit ' + name}
              onClick={() => { setEditing(areaId); setDraft(saved); }}><EditOutlined fontSize="small" /></IconButton>
          </Stack>
          <Typography variant="body2">{features.join(' · ') || (pending ? 'To confirm' : 'None')}</Typography>
        </Box>;
      })}
    </Box>
    {!rooms.length && <Typography variant="body2">Save Property Layout to configure room amenities.</Typography>}
    {draft && current && <Editor title={'Amenities · ' + current.name} state={state}>
      {legacy.length > 0 && <Alert severity="info">Previous unit-wide answers · {legacy.map(k => current.fields[k] + ' – ' + yesNo[saved[k]]).join(', ')}. Confirm each area separately.</Alert>}
      <Box sx={grid}>{Object.entries(current.fields).map(([key, label]) =>
        <AmenityField key={key} label={label} value={current.values[key]} change={value => {
          if (editing === null) return setDraft({ ...draft, [key]: value });
          const room = { ...draft.rooms?.[editing], ...current.values, [key]: value };
          setDraft({ ...draft, rooms: { ...draft.rooms, [editing]: room } });
        }} />)}</Box>
    </Editor>}
  </section>;
}

const unitFields = [
  ['title', 'Title', 50, 'Aim for 35-45 characters'],
  ['summary', 'Listing description', 500, 'Aim for 400–450 characters. Lead with the experience. Formatting counts toward the limit.'],
  ['property', 'Your property', null, '🛋️ Enjoy a comfortable stay with the following amenities:'],
  ['access', 'Guest access', null, '🔑 Guests have access to the following amenities:'],
  ['notes', 'Other details to note', null],
];

function slug(text) {
  return String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function listingPrivacy(values, unitName, condoName, unitNumber, city) {
  const compact = text => slug(text).replace(/-/g, '');
  const condo = compact(condoName);
  const unit = compact(unitName);
  const number = slug(unitNumber) || slug(unitName).match(/\d+[a-z]?$/)?.[0] || '';
  function restricted(text, isAlias = false) {
    const clean = slug(text.replace(/<[^>]*>/g, ''));
    const joined = compact(clean);
    if (condo && joined.includes(condo)) return 'condo name';
    if (unit && joined.includes(unit)) return 'internal unit name';
    if (number) {
      const pattern = /^\d/.test(number) ? '(^|[^0-9])' : '(^|-)';
      // A count such as "2 bedrooms" is not a reference to unit 2.
      const candidate = isAlias ? clean : clean.replace(/\b\d+-(?:bedrooms?|beds?|baths?|bathrooms?|guests?|pools?|minutes?|km|people|nights?)\b/g, '');
      if (new RegExp(pattern + number + '($|[^0-9])').test(candidate)) return 'unit number';
    }
    return '';
  }
  const place = slug(city);
  const suffix = place === 'tulum' ? 'tulum' : ['playa-del-carmen', 'playa'].includes(place) ? 'playa' : '';
  if (/^https:\/\/airbnb\.com\/h\/hausin-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.publicAlias)) {
    return { restricted, link: values.publicAlias, reason: '', suffix };
  }
  const alias = slug(values.publicAlias).replace(/^hausin-/, '').replace(/(?:-(?:tulum|playa(?:-del-carmen)?))+$/, '');
  const path = alias + '-' + suffix;
  const reason = restricted(alias, true) || restricted(path, true);
  const link = alias && suffix && !reason && !/airbnb|verified|official/.test(alias)
    ? 'https://airbnb.com/h/hausin-' + path : '';
  return { restricted, link, reason, suffix };
}

// Align labels, content and actions separately so buttons never stretch the inputs.
const listingCell = {
  display: 'grid', gridTemplateRows: 'subgrid', gridTemplateColumns: 'minmax(0, 1fr)',
  minWidth: 0, rowGap: 0,
};

const listingHeader = {
  minHeight: 28, gap: '2px',
  '& .MuiIconButton-root': { p: '4px', flexShrink: 0 },
  '& .MuiIconButton-root svg': { fontSize: 16 },
};

const listingInputStyle = {
  '& .MuiInputBase-root': { fontSize: 14, flex: 1, alignItems: 'flex-start' },
  '& textarea': { lineHeight: 1.5, overflowWrap: 'anywhere' },
};

const compactListingInput = {
  '& .MuiInputBase-root': { fontSize: 14, height: 28 },
  '& input': { py: 0 },
};

const compactImported = {
  height: 28, display: 'flex', alignItems: 'center', py: 0, whiteSpace: 'nowrap', overflowX: 'auto',
};

const importedFieldStyle = {
  whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
  border: 1, borderColor: 'divider', bgcolor: 'action.hover', px: 1.75, py: 1, borderRadius: 1,
  fontSize: 14, lineHeight: 1.5,
};

function resolvedCopy(saved, condoId, condoName, condoCopy, closing) {
  const sharedNotes = condoNotes(condoCopy?.otherThingsToNote, closing);
  const access = condoCopy?.access?.en;
  const inherited = Boolean(condoId || condoName) && String(saved.accessCondo) !== String(condoId ?? null);
  const initialValue = key => {
    if (key === 'notes' && sharedNotes) return sharedNotes;
    if (key === 'access' && inherited) return access || '';
    return saved[key]?.en || '';
  };
  return { sharedNotes, access, initialValue };
}

function UnitCopy({ getGuide, unit, plan, library, toolbar, showDescription, id, unitName, unitNumber, city, condoId, condoName, condoCopy, closing, setDirty }) {
  const { download, failure, exportZip } = useListingDownload(unit, plan, library);
  const { saved, draft, setDraft, close, persist, error, saving } = useDraft('listing-' + id);
  const [importing, setImporting] = useState(false);

  const [active, setActive] = useState(null);
  const editor = React.useRef(null);
  const finish = () => {
    close();
    setActive(null);
    setDirty?.(false);
  };
  useEffect(() => {
    if (!active || saving) return undefined;
    const contains = target => editor.current?.contains(target);
    // Keep focus in the input until the user has decided what to do with their edits.
    function holdFocus(event) {
      if (draft && !contains(event.target)) event.preventDefault();
    }
    function leave(event) {
      if (contains(event.target)) return;
      if (draft && !window.confirm('Discard unsaved changes?')) {
        event.preventDefault();
        event.stopPropagation();
        editor.current?.querySelector('input, textarea')?.focus();
        return;
      }
      // Clear the current edit before the target's focus or navigation handler runs.
      flushSync(() => {
        setActive(null);
        if (draft) {
          close();
          setDirty?.(false);
        }
      });
    }
    document.addEventListener('mousedown', holdFocus, true);
    document.addEventListener('click', leave, true);
    document.addEventListener('focusin', leave, true);
    return () => {
      document.removeEventListener('mousedown', holdFocus, true);
      document.removeEventListener('click', leave, true);
      document.removeEventListener('focusin', leave, true);
    };
  }, [active, draft, close, setDirty, saving]);
  function inputEvents(key) {
    return {
      onFocus: () => setActive(key),
      onClick: event => {
        setActive(key);
        event.target.focus();
      },
    };
  }
  function prepareListing(data) {
    if ((unitFields.some(([key]) => saved[key]?.en) || ((data.publicAlias || data.customLink) && saved.publicAlias)) &&
        !window.confirm('Replace saved listing fields included in this ZIP?')) return null;
    const next = { ...values, imported: data, importedCondo: condoId ?? null };
    for (const [key] of unitFields) {
      if (!(key in data) || (key === 'notes' && sharedNotes)) continue;
      if (key === 'access') next.accessCondo = condoId ?? null;
      next[key] = { ...values[key], en: data[key] };
    }
    if (data.customLink || data.publicAlias) next.publicAlias = data.customLink || data.publicAlias;
    return () => persist(next);
  }
  useEffect(() => { setDirty?.(Boolean(draft) && !saving); }, [draft, saving, setDirty]);
  if (!saved) return unavailable;
  const values = { ...saved, ...draft };
  const importedCondo = saved.importedCondo === undefined ? saved.accessCondo : saved.importedCondo;
  const sameCondo = String(importedCondo ?? null) === String(condoId ?? null);
  function patch(key, value) {
    if (key === 'publicAlias') return { publicAlias: value };
    return { [key]: { ...saved[key], en: value }, ...(key === 'access' ? { accessCondo: condoId ?? null, ...(saved.imported ? { importedCondo: importedCondo ?? null } : {}) } : {}) };
  }
  function change(key, value, initial) {
    setActive(key);
    setDraft(value === initial ? null : patch(key, value));
  }
  function actions(key, label, disabled = false) {
    if (active !== key) return null;
    return <>
      <IconButton size="small" aria-label={'Save ' + label} disabled={saving || !draft || disabled}
        sx={{ color: 'var(--teal, #1c7069)' }}
        onClick={async () => {
          const result = persist({ ...saved, ...draft });
          if (result === true || await result) setActive(null);
        }}>
        <Check fontSize="small" />
      </IconButton>
      <IconButton size="small" color="error" aria-label={'Cancel ' + label} disabled={!draft || saving}
        onClick={finish}><Close fontSize="small" /></IconButton>
    </>;
  }
  const { restricted, link, reason, suffix } = listingPrivacy(values, unitName, condoName, unitNumber, city);
  const { sharedNotes, access, initialValue } = resolvedCopy(saved, condoId, condoName, condoCopy, closing);
  const importedAlias = saved.imported?.customLink || saved.imported?.publicAlias;
  const importedLink = listingPrivacy({ ...saved, publicAlias: importedAlias }, unitName, condoName, unitNumber, city).link;
  const fields = unitFields.map(([key, label, limit, hint]) => {
    const shared = key === 'notes' && Boolean(sharedNotes);
    const initial = initialValue(key);
    const value = draft?.[key]?.en ?? initial;
    const text = value;
    const count = Array.from(text).length;
    return { shared, initial, key, label: shared ? 'Other things to note' : label, limit, hint, value, text, count, conflict: restricted(text), over: limit && count > limit };
  });
  return <Stack spacing={1.5}>
    <Portal container={() => toolbar.current}>
      <Button size="small" disabled={!library?.data || library.data.previewOnly || library.busy || !plan || importing || Boolean(download) || Boolean(draft)}
        onClick={() => exportZip('brief')}>
        {download === 'brief' ? 'Preparing brief…' : 'Download Unit Brief'}
      </Button>
      <ChatGPTImport unit={unit || { id }} areas={library?.data?.areas}
        plan={{ options: plan?.revision ? plan.rooms || [] : [] }} refresh={library?.refresh || (() => {})}
        disabled={library?.data?.previewOnly || library?.busy || Boolean(download) || Boolean(draft)} prepareListing={prepareListing} onListingSaved={showDescription} onBusy={setImporting} />
      <Button size="small" endIcon={<OpenInNew />} title="Opens a private admin guide with check-in codes and Wi-Fi details in a new tab"
        disabled={!library?.data || library.data.previewOnly || library.busy || importing || Boolean(download) || Boolean(draft)}
        onClick={() => exportZip('guide', getGuide)}>
        {download === 'guide' ? 'Opening guide…' : 'Open guide'}
      </Button>
      {failure && <Alert severity="error">{failure}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
    </Portal>
    {error && <Alert severity="error">{error}</Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
      <Typography variant="subtitle2">{access || sharedNotes ? 'ZIP & Condo Content' : 'Imported from ZIP'}</Typography>
      <Typography variant="subtitle2">Your listing</Typography>
    </Box>
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(12, minmax(0, 1fr))', columnGap: 2, rowGap: 0 }}>
      <Box sx={{ gridColumn: '4 / span 3', ...listingCell, gridRow: '1 / span 3' }}>
        <Typography variant="body2" fontWeight={600} minHeight={28}>Custom link</Typography>
        <Box role="region" aria-label="Imported Custom link" sx={{ ...importedFieldStyle, ...compactImported,
          color: importedLink || importedAlias ? 'text.primary' : 'text.secondary' }}>
          {importedLink || importedAlias || '—'}
        </Box>
      </Box>
      {['imported', 'editable'].map(side => fields.map((field, index) => {
        const { shared, initial, key, label, limit, hint, value, count, over, conflict } = field;
        const condoField = key === 'access' || key === 'notes';
        const imported = condoField && !sameCondo ? undefined : values.imported?.[key];
        const original = imported?.trim() ? imported : key === 'access' ? access : shared ? sharedNotes : '';
        const editable = side === 'editable';
        const offset = editable ? 6 : 0;
        const placement = {
          gridColumn: index < 2 ? (offset + 1) + (index === 0 ? ' / span 3' : ' / span 6')
            : (offset + (index - 2) * 2 + 1) + ' / span 2',
          ...listingCell,
          gridRow: (Math.min(index, 2) * 3 + 1) + ' / span 3',
        };
        if (!editable) return <Box key={key} sx={placement}>
          <Typography variant="body2" fontWeight={600} minHeight={28}>{label}</Typography>
          <Box role="region" aria-label={'Imported ' + label} sx={{ ...importedFieldStyle,
            color: original ? 'text.primary' : 'text.secondary',
            ...(key === 'title' ? compactImported : { minHeight: key === 'summary' ? 101 : 185 }) }}>
            {original || '—'}
          </Box>
        </Box>;
        return <React.Fragment key={key}>
          <Box ref={active === key ? editor : null} sx={placement}>
          <Stack direction="row" alignItems="center" sx={listingHeader}>
            <Typography component="label" htmlFor={'listing-' + key} variant="body2" fontWeight={600}>{label}</Typography>
            <CopyValue iconOnly disabled={Boolean(conflict) || !value.trim()} value={value} label={label} />
            {actions(key, label, Boolean(over))}
            <Typography variant="caption" color={over ? 'error' : 'text.secondary'}
              aria-label={count + (limit ? ' of ' + limit : '') + ' characters'}
              sx={{ ml: 'auto', whiteSpace: 'nowrap', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {count}{limit ? ' / ' + limit : ''}{over ? ' · ' + (count - limit) + ' over' : ''}
            </Typography>
          </Stack>
          <TextField {...(shared ? {} : inputEvents(key))} inputProps={{ readOnly: shared || active !== key }} id={'listing-' + key} fullWidth size="small" multiline={key !== 'title'}
            minRows={key === 'title' ? undefined : key === 'summary' ? 4 : 8}
            disabled={importing || saving} error={Boolean(over)} value={value} placeholder={hint}
            sx={key === 'title' ? compactListingInput : listingInputStyle}
            onChange={shared ? undefined : e => change(key, key === 'title' ? e.target.value.replace(/[\r\n]+/g, ' ') : e.target.value, initial)} />
          <Box pb={1.5}>
          {conflict && <Alert severity="warning">Remove the restricted {conflict} before copying this field.</Alert>}
          <Stack direction="row" flexWrap="wrap" justifyContent="flex-end" alignItems="center" gap={0.5} mt={0.5}>
            {shared && <Typography variant="caption" color="text.secondary">Shared from Condo Content · Edit the closing in HausIn templates</Typography>}
            {!shared && original && original !== value && <Button size="small" disabled={importing || saving}
              aria-label={'Restore imported ' + label}
              onClick={() => change(key, original, initial)}>Restore imported</Button>}
          </Stack>
          </Box>
          </Box>
          {key === 'title' && (
            <Box ref={active === 'publicAlias' ? editor : null} sx={{ gridColumn: '10 / span 3', ...listingCell, gridRow: '1 / span 3' }}>
              <Stack direction="row" alignItems="center" sx={listingHeader}>
                <Typography variant="body2" fontWeight={600}>Custom link</Typography>
                <CopyValue iconOnly disabled={!link} label="Custom link" value={link.split('/').pop()} />
                {actions('publicAlias', 'Public alias')}
              </Stack>
              <TextField fullWidth size="small" disabled={importing || saving} {...inputEvents('publicAlias')} inputProps={{ 'aria-label': 'Public alias', readOnly: active !== 'publicAlias' }}
                sx={{ ...compactListingInput, '& input::placeholder': { fontSize: 12 } }}
                placeholder={suffix ? 'hausin-…-' + suffix + ' · Omit condo name and unit number.' : 'Public alias'}
                value={values.publicAlias || ''}
                onChange={e => change('publicAlias', e.target.value.replace(/[\r\n]+/g, ' '), saved.publicAlias || '')} />
              <Box pb={1.5}>
              {(link || reason || !suffix) && <Typography variant="caption" component="div" sx={{ overflowWrap: 'anywhere' }}>
                {link || (reason ? 'Remove the restricted ' + reason + ' from the alias.' : 'Set the unit city to Tulum or Playa del Carmen.')}
              </Typography>}
              {importedAlias && importedAlias !== values.publicAlias && <Button size="small" disabled={importing || saving}
                onClick={() => change('publicAlias', importedAlias, saved.publicAlias || '')}>Restore imported</Button>}
              </Box>
            </Box>
          )}
        </React.Fragment>;
      }))}
    </Box>
  </Stack>;
}

function CopySection({ state, title, fields, editable, facts, suggestion, initial }) {
  const { saved, draft, setDraft } = state;
  if (!saved) return unavailable;
  const values = { ...initial, ...saved };
  function begin() {
    if (!suggestion || values.access?.en?.trim()) return setDraft(values);
    setDraft({ ...values, access: { ...values.access, en: suggestion } });
  }
  return <Box component="section" aria-label={title} sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between">
      <Typography fontWeight={600}>{title}</Typography>
      {editable && <Button size="small" startIcon={<EditOutlined />} onClick={begin}>Edit {title}</Button>}
    </Stack>
    <Box sx={grid}>{Object.entries(fields).map(([key,label]) => {
      const text = values[key]?.en;
      return <Box key={key} sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
        <Typography variant="caption" color="text.secondary">{label}</Typography>
        {typeof text === 'string' && text.trim() ? <CopyValue label={label} value={text} /> : <div>Missing · English</div>}
      </Box>;
    })}</Box>
    {draft && <Editor title={title} state={state}>

      {Object.entries(fields).map(([key,label]) => <Box key={key} sx={grid}>
        {key === 'access' && facts && <Box sx={{ gridColumn: '1 / -1' }}>
          <Alert severity="info">Configured amenities · {facts}. Check fees and hours. Assigned parking varies by unit.</Alert>
          {suggestion && draft.access?.en !== suggestion && <Button size="small" onClick={() => {
            if (!draft.access?.en?.trim() || window.confirm('Replace the English Guest access draft with the current amenities?')) {
              setDraft({ ...draft, access: { ...draft.access, en: suggestion } });
            }
          }}>Use current amenities</Button>}
        </Box>}
        <TextField fullWidth sx={{ gridColumn: '1 / -1' }} multiline={key !== 'neighborhood'}
          minRows={key === 'neighborhood' ? undefined : 3} placeholder={locationHints[key]}
          label={label + ' · English'} value={draft[key]?.en || ''}
          helperText={Array.from(draft[key]?.en || '').length + ' characters'}
          onChange={e => setDraft({ ...draft, [key]: { ...draft[key], en: e.target.value } })} />
      </Box>)}
    </Editor>}
  </Box>;
}

function CheckInTemplates({ state }) {
  const { saved, draft, setDraft } = state;
  if (!saved) return unavailable;
  const values = { ...checkInDefaults, ...saved };
  return <Box component="section" aria-label="Check-in templates">
    <Stack direction="row" alignItems="center" justifyContent="space-between">
      <Typography fontWeight={600}>Check-in templates</Typography>
      <Button size="small" startIcon={<EditOutlined />} onClick={() => setDraft(values)}>Edit check-in templates</Button>
    </Stack>
    <Box sx={grid}>{Object.keys(checkInDefaults).map(method => <Box key={method}>
      <Typography variant="subtitle2">{method}</Typography>
      <Typography variant="body2" whiteSpace="pre-line">{values[method]}</Typography>
    </Box>)}</Box>
    {draft && <Editor state={state} title="Check-in templates"
      invalid={Object.keys(checkInDefaults).some(method => templateError(draft[method]))}>
      <Typography variant="body2">{templateHint}</Typography>
      {Object.entries(checkInDefaults).map(([method, original]) => <Box key={method}>
        <TextField label={method} multiline fullWidth value={draft[method]}
          error={!!templateError(draft[method])} helperText={templateError(draft[method])}
          onChange={e => setDraft({ ...draft, [method]: e.target.value })} />
        <Button size="small" onClick={() => setDraft({ ...draft, [method]: original })}>Reset {method}</Button>
      </Box>)}
    </Editor>}
  </Box>;
}

const ruleDefaults = {
  start: '22:00', end: '08:00',
  lock: 'Before leaving, please make sure all windows and exterior doors are closed and locked, then lock the main entrance.',
  stay: `VISITORS

Only guests included in the reservation may stay overnight. Please request approval before inviting daytime visitors. All visitors must follow the condominium’s access and amenity rules.

CARE OF THE HOME

Please notify us promptly of any damage or maintenance issue so we can assist.

ENERGY USE

Please turn off the lights and air-conditioning units whenever you leave the apartment.

SHARED AREAS

Please follow all posted condominium rules and amenity hours.`,
  checkout: `Before leaving, please turn off all lights, the TV and the air conditioning.

Please leave used bath and hand towels in the bathroom and return all beach towels to the apartment.`,
};
const ruleLabels = { lock: 'Lock up at checkout', stay: 'During the stay', checkout: 'Before checkout' };

function QuietHoursEditor({ state, title, shared }) {
  const { draft, setDraft } = state;
  const invalid = !draft.start || !draft.end || draft.start === draft.end;
  const tooLong = shared && Array.from(draft.lock).length > 140;
  return <Editor state={state} title={title} invalid={invalid || tooLong}>
    <Alert severity="info">{shared ? 'Changes apply to every listing. Condo quiet hours take precedence.'
      : 'These quiet hours apply to every linked unit in this condo.'}</Alert>
    <Box sx={grid}>
      {['start', 'end'].map(key => <TextField key={key} type="time" label={'Quiet hours ' + key}
        InputLabelProps={{ shrink: true }} value={draft[key]} error={invalid}
        onChange={e => setDraft({ ...draft, [key]: e.target.value })} />)}
    </Box>
    {invalid && <Alert severity="warning">Choose a different start and end time.</Alert>}
    {shared && Object.entries(ruleLabels).map(([key, label]) =>
      <TextField key={key} label={label} value={draft[key]} multiline minRows={2} maxRows={10}
        error={key === 'lock' && tooLong}
        helperText={Array.from(draft[key]).length + (key === 'lock' ? ' / 140 characters' : ' characters')}
        onChange={e => setDraft({ ...draft, [key]: e.target.value })} />)}
  </Editor>;
}

function resolvedRules(capacity, condoId, shared, condo) {
  const rules = { ...ruleDefaults, ...shared };
  const override = Boolean(condoId && condo.start && condo.end);
  const { start, end } = override ? condo : rules;
  const guests = Number(capacity);
  const standard = [
    ['Overnight guests', guests > 0 ? 'Up to ' + guests : 'Confirm guest capacity in Configuration'],
    ['Pets', 'Not allowed'], ['Smoking', 'Allowed outdoors only'], ['Events', 'Not allowed'],
    ['Commercial photography', 'Not allowed'], ['Quiet hours', start + ' – ' + end],
  ];
  return { rules, start, end, standard, override };
}

function ruleText(rules, key) {
  const headings = [ruleLabels[key]];
  return rules[key].split(/\r?\n/)
    .filter(line => !headings.some(heading => heading.toLowerCase() === line.trim().replace(/:$/, '').toLowerCase()))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function HouseRules({ capacity, condoId, condoName }) {
  const shared = useDraft('rules');
  const condo = useDraft('quiet-hours-' + condoId);
  if (!shared.saved || (condoId && !condo.saved)) return unavailable;
  const { rules, start, end, standard, override } = resolvedRules(capacity, condoId, shared.saved, condo.saved);
  return <>
    <Stack direction="row" alignItems="center" justifyContent="space-between">
      <Typography fontWeight={600}>Standard house rules</Typography>
      <Button size="small" startIcon={<EditOutlined />} onClick={() => shared.setDraft(rules)}>Edit HausIn defaults</Button>
    </Stack>
    <Box className="uo-card" sx={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1.4fr 1fr 1.6fr 1.1fr', gap: 2, overflowX: 'auto' }}>
      {standard.map(([label, value]) => <Box key={label} sx={{ whiteSpace: 'nowrap' }}>
        <Typography variant="body2" fontWeight={600}>{label}</Typography>
        <Typography variant="body2">{value}</Typography>
      </Box>)}
      <Stack direction="row" alignItems="center" justifyContent="flex-end" gap={1} sx={{ gridColumn: '1 / -1' }}>
        <Typography variant="caption">{override ? condoName || 'Condo' : 'HausIn default'}</Typography>
        {condoId && <Button size="small" onClick={() => condo.setDraft({ start, end })}>Edit condo hours</Button>}
        {override && <Button size="small" onClick={() => {
          if (window.confirm('Restore HausIn quiet hours for all units in this condo?')) condo.reset();
        }}>Use default</Button>}
      </Stack>
    </Box>
    <Box className="uo-card" sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(max-content, 1fr))', gap: 2, overflowX: 'auto' }}>
      {Object.entries(ruleLabels).map(([key, label]) => {
        const body = ruleText(rules, key);
        return <Stack key={key} direction="row" alignItems="center" gap={1}>
          <Typography variant="body2" fontWeight={600}>{label}</Typography>
          <CopyValue iconOnly label={label} value={body} disabled={!body} />
        </Stack>;
      })}
    </Box>
    <Typography variant="caption">Copy these rules into each Airbnb listing manually. Changes here do not publish to Airbnb.</Typography>
    {shared.draft && <QuietHoursEditor state={shared} title="HausIn house rules" shared />}
    {condoId && condo.draft && <QuietHoursEditor state={condo} title={'Quiet hours · ' + (condoName || 'Condo')} />}
    {condo.error && !condo.draft && <Alert severity="error">{condo.error}</Alert>}
  </>;
}

function ListingChecklist({ unitId, cleaningFee, setup, data }) {
  const { scope, photos, photoKeys } = guideProgress(unitId, data);
  const [remote, setRemote] = useState(null);
  const ready = Boolean(unitId && data);
  useEffect(() => {
    if (!ready) return;
    let version = 0;
    async function load() {
      const current = ++version;
      try {
        const result = await api.get('/api/admin/property-photos/unit/' + unitId + '/guide-progress');
        if (current === version && result.data.checks !== undefined) setRemote({ unitId, checks: result.data.checks, hasCode: result.data.hasCommonAreaCode });
      } catch {
        if (current === version) setRemote(previous => ({ ...previous, failed: true }));
      }
    }
    const sync = event => { if (event.key === 'hausin:listing:v1:' + scope) load(); };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 15000);
    window.addEventListener('focus', load);
    window.addEventListener('storage', sync);
    return () => {
      version++;
      clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('storage', sync);
    };
  }, [ready, unitId, scope]);
  const checks = remote?.unitId === unitId ? remote.checks : null;
  const { saved: progress } = useDraft(scope);
  // Each listing field, one task per rules/arrival section and one per photo.
  const removals = Object.keys(checks || {}).filter(key => /^(photo|cover):[^:]+:0$/.test(key) && checks[key] && !photoKeys.includes(key.slice(0, -2))).length;
  const review = Number(Boolean(checks?.['review:cover'] || checks?.['review:first']));
  const fields = guideFieldKeys(remote?.unitId === unitId && remote.hasCode);
  const total = fields.length + photos + removals + review;
  const localDone = progress?.total === total && Number.isInteger(progress.done)
    && progress.done >= 0 && progress.done <= total ? progress.done : 0;
  const done = checks ? fields.filter(key => checks[key]).length
    + photoKeys.filter(key => checks[key + ':0'] && checks[key + ':1']).length : localDone;
  const { saved, error, persist } = useDraft('checklist:' + unitId);
  if (!saved) return unavailable;
  const fee = String(cleaningFee ?? '').trim();
  const tasks = [
    ['guide', 'Listing info', <Stack direction="row" alignItems="center" spacing={1.5}>
      <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{done} of {total} tasks</Typography>
      {remote?.failed && <Typography variant="caption" color="error">Sync unavailable</Typography>}
      <LinearProgress variant="determinate" aria-label="Airbnb guide progress" value={100 * done / total}
        sx={{ flex: 1, maxWidth: 240, height: 6, borderRadius: 3, bgcolor: 'var(--wash)',
          '& .MuiLinearProgress-bar': { bgcolor: 'var(--teal)' } }} />
    </Stack>],
    ['availability', 'Availability', 'Set the booking window to 6 months in advance.'],
    ['cleaning', 'Cleaning fee', fee ? 'Set the Airbnb cleaning fee to ' + fee + ' and check the currency.'
      : 'Add the cleaning fee in Configuration → Management & Financial first.'],
    ['outbound', 'HausIn → Airbnb', 'Copy the live HausIn calendar URL and confirm you imported it in Airbnb.'],
    ['inbound', 'Airbnb → HausIn', 'Automatically checked after the first successful import for this feed.'],
    ['messages', 'Scheduled messages', 'Add this listing to the Airbnb scheduled messages and verify the send times.'],
    ['hosts', 'Co-hosts', 'Invite the clients as co-hosts and confirm their permissions.'],
    ['pricing', 'Dynamic pricing', 'Connect the listing and verify the rates'],
  ];
  const outbound = setup?.private_ical_enabled && setup.export_ready;
  const checked = key => key === 'guide' ? done === total
    : key === 'inbound' ? Boolean(setup?.private_ical_enabled && setup.airbnb_ical && setup.last_success)
    : key === 'outbound' ? Boolean(outbound && saved.outbound === true)
    : key === 'cleaning' ? Boolean(fee) && saved.cleaning === fee : saved[key] === true;
  return <Box className="uo-card">
    <Typography fontWeight={600}>Listing checklist · {tasks.filter(([key]) => checked(key)).length} of {tasks.length}</Typography>
    <Typography variant="caption">Manual checks for this unit. Use only live calendar links when connecting Airbnb.</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {tasks.map(([key, label, detail]) => <Box key={key} sx={{
      display: 'grid', gridTemplateColumns: '180px minmax(0, 1fr)', alignItems: 'center', gap: 1, py: 0.5, borderBottom: '1px solid var(--line)' }}>
      <FormControlLabel sx={{ mr: 0 }} control={<Checkbox size="small" disabled={key === 'guide' || key === 'inbound' || (key === 'outbound' && !outbound) || (key === 'cleaning' && !fee)}
        checked={checked(key)} onChange={(_, done) => persist({ ...saved, [key]: done && (key === 'cleaning' ? fee : true) })} />}
        label={label} />
      {key === 'guide' ? detail : <Typography variant="body2" color="text.secondary">{detail}</Typography>}
    </Box>)}
  </Box>;
}

// Read saved values when opening the guide. Only this allowlist enters the offline admin guide.
export async function adminGuide({ unitId, unitNumber, unitFloor, unitName, city, condoId, condoName, capacity, pin }, drafts) {
  const saved = scope => {
    if (drafts) return drafts[scope]?.value ?? {};
    const value = read('hausin:listing:v1:' + scope);
    if (!value) throw new Error('Unable to read saved listing fields.');
    return value;
  };
  const [{ data: access }, condoResult] = await Promise.all([
    api.get('/api/unit-details/' + unitId + '/cards/access'),
    condoId ? api.get('/api/admin/condo-details/' + condoId) : null,
  ]);
  if (!access) throw new Error('Unable to load arrival details.');
  const directions = (condoResult && verifiedDirections(condoResult.data, condoId)) || (pin ? mapUrl(pin) : '');
  const listing = saved('listing-' + unitId);
  const { initialValue } = resolvedCopy(listing, condoId, condoName, condoId && saved('condo-' + condoId), aboutHausIn(saved('global')));
  const { link, restricted } = listingPrivacy(listing, unitName, condoName, unitNumber, city);
  const info = unitFields.flatMap(([key, label]) => {
    const text = initialValue(key);
    const entry = [label, restricted(text) ? 'Check restricted details in Your listing before copying.' : text];
    if (key !== 'access') return [entry];
    const interaction = saved('global').interaction?.en ?? defaults.interaction.en;
    return [entry, [globalFields.interaction, interaction]];
  });
  const { standard, rules } = resolvedRules(capacity, condoId, saved('rules'), saved('quiet-hours-' + condoId));
  const times = saved('arrival-times-' + unitId);
  const { template } = checkInTemplate(access, saved('arrival-copy-' + unitId + '-' + (condoId ?? 'standalone')), saved('check-in-templates'));
  return {
    listing: [...info, ['Custom link', link]],
    standard,
    rules: Object.entries(ruleLabels).map(([key,label]) => [label, ruleText(rules, key)]),
    arrival: [
      ['Check-in window', arrivalTime('start', times) + ' – ' + arrivalTime('end', times)],
      ['Checkout', arrivalTime('checkout', times)], ['Directions', directions],
      ['Check-in method', access.access_type], ['Check-in instructions', instructions(unitNumber, unitFloor, access, template).replace(/\r?\n(?:[ \t]*\r?\n)+/g, '\n')],
      ['Common area code', access.common_area_code],
      ['Wi-Fi network name', access.wifi_name], ['Wi-Fi password', access.wifi_password],
      ['House manual', saved('manual').manual?.en ?? manualDefault.manual.en],
    ].filter(([label,value]) => label !== 'Common area code' || value?.trim()),
  };
}

export default function AirbnbContent({ listingSection, library, plan, unit, onSync, editManagement, cleaningFee, unitFloor, pin, unitId, unitName, unitNumber, city, capacity, condoId, condoName, facts, suggestion, openContent, editCondo = false, setDirty, children }) {
  const condo = useDraft('condo-' + condoId);
  const global = useDraft('global');
  const manual = useDraft('manual');
  const checkIn = useDraft('check-in-templates');
  const times = useDraft('arrival-times-' + unitId);
  const arrivalCopy = useDraft('arrival-copy-' + unitId + '-' + (condoId ?? 'standalone'));
  const toolbar = React.useRef(null);
  const localSection = useState('checklist');
  const [section, setSection] = listingSection || localSection;
  const standards = (
      <Box component="details">
        <summary>HausIn writing standards</summary>
        <ul>
          <li>Omit condo names and unit numbers from titles and descriptions. Use the approved HausIn sharing link. Review aliases and shared text manually.</li>
          <li>Title · Use sentence case and one verified highlight. Aim for 35–45 characters, maximum 50. Use a single | between highlights when helpful.</li>
          <li>Listing description · Aim for 400–450 characters, maximum 500. Lead with the experience. Keep the full amenities list separate.</li>
          <li>🛋️ Your property · Group verified private features by sleeping arrangements, living spaces and kitchen. Always end with “<b>Linens &amp; toiletries:</b> Bed linens, bath towels, beach towels and essential toiletries are provided.”</li>
          <li>🔑 Guest access · Use one introductory key and a short sentence per bold amenity name. Include fees and restrictions. Omit hours except confirmed 24-hour reception. Confirm parking for each unit.</li>
          <li>Interaction · Use the shared template. 📍 Other things to note · Use the condo’s location highlights and the shared ✨ HausIn closing.</li>
          <li>Keep emoji to those headings. Limit markup to &lt;b&gt; and &lt;br&gt; in descriptions and review the result on Airbnb. Keep interaction plain text.</li>
        </ul>
      </Box>
  );
  const shared = condoId ? <>
        <CopySection state={condo} title={'Condo descriptions · ' + condoName}
          fields={condoFields} editable={editCondo} facts={facts} suggestion={suggestion} />
        {!editCondo && <Typography variant="caption">Shared with linked units. Edit in Condo Details → Overview.</Typography>}
      </> : <Typography variant="body2">{condoName ? 'Condo link unavailable.' : 'No linked condo.'}</Typography>;
  const templates = <CopySection state={global} initial={defaults} title="HausIn templates"
    fields={globalFields} editable />;
  if (unitId) {
    const sections = { checklist: 'Setup & Checklist', description: 'Title & description',
      arrival: 'Arrival guide', photos: 'Photos', rules: 'House rules', templates: 'HausIn templates' };
    const icons = { description: <DescriptionOutlined />, photos: <PhotoLibraryOutlined />, rules: <RuleOutlined />, arrival: <KeyOutlined />, checklist: <ChecklistOutlined />, templates: <ArticleOutlined /> };
    return <Box sx={{ '& summary': { cursor: 'pointer', fontWeight: 600 } }}>
      <Stack direction="row" alignItems="center" gap={1} sx={{ position: 'sticky', top: 0, zIndex: 2,
        bgcolor: 'background.paper', pt: 0.75, mb: 1.5, borderBottom: '1px solid var(--line)' }}>
        <Tabs value={section} onChange={(_, value) => setSection(value)} variant="scrollable"
          aria-label="Airbnb listing sections" sx={{ minWidth: 0, '& .MuiTabs-indicator': { height: 2 },
            '& .MuiTab-root': { minHeight: 38, px: 1.25, mr: 0.75, fontSize: '0.85rem' },
            '& .MuiTab-root svg': { fontSize: 17, color: 'var(--muted)' },
            '& .MuiTab-root.Mui-selected svg': { color: 'inherit' } }}>
          {Object.entries(sections).map(([key,label]) => <Tab key={key} value={key} label={label} icon={icons[key]} iconPosition="start"
            id={'listing-tab-' + key} aria-controls={'listing-panel-' + key} />)}
        </Tabs>
      </Stack>
      {Object.keys(sections).map(key => <Stack key={key} role="tabpanel" hidden={section !== key}
        sx={{ display: section === key ? 'flex' : 'none' }} spacing={2} id={'listing-panel-' + key}
        aria-labelledby={'listing-tab-' + key}>
        {key === 'checklist' && <Stack ref={toolbar} role="group" aria-label="Listing files" direction="row" alignItems="center" gap={1} flexWrap="wrap" />}
        {key === 'description' ? <>
          <UnitCopy getGuide={drafts => adminGuide({ unitId, unitNumber, unitFloor, unitName, city, condoId, condoName, capacity, pin }, drafts)}
            unit={unit} library={library} plan={plan} toolbar={toolbar} showDescription={() => setSection('description')} city={city} key={unitId} id={unitId} unitName={unitName} unitNumber={unitNumber} setDirty={setDirty} condoId={condoId} condoName={condoName} condoCopy={condoId ? condo.saved : null} closing={aboutHausIn(global.saved)} />
          {standards}
        </> : section !== key ? null : key === 'checklist' ?
          <ListingSetup onSync={onSync} key={unitId} unitId={unitId} unit={unit} editManagement={editManagement}>
            {setup => <ListingChecklist data={library?.data} unitId={unitId} cleaningFee={cleaningFee} setup={setup} />}
          </ListingSetup> : key === 'arrival' ?
          <ArrivalGuide templates={checkIn.saved} copyState={arrivalCopy} times={times} key={unitId + '/' + condoId} unitId={unitId} condoId={condoId} pin={pin}
            number={unitNumber} floor={unitFloor} manual={(manual.saved?.manual ?? manualDefault.manual).en} />
          : key === 'photos' ? children : key === 'rules' ?
          <HouseRules capacity={capacity} condoId={condoId} condoName={condoName} /> : <>
          {templates}
          <CheckInTemplates state={checkIn} />
          <CopySection state={manual} initial={manualDefault} title="House manual" fields={{ manual: 'House manual' }}
            editable />
          <Typography variant="caption">Changes apply to all unit drafts.</Typography>
        </>}
      </Stack>)}
    </Box>;
  }
  return <Box component="details" open={openContent} sx={{ my: 2, border: 1, borderColor: 'divider', borderRadius: 2, p: 2,
    '& summary': { cursor: 'pointer', fontWeight: 600 }, '& .uo-secret': { display: 'flex', alignItems: 'start', justifyContent: 'space-between' } }}>
    <summary>Listing content · {process.env.NODE_ENV === 'production' ? 'Shared drafts' : 'Local drafts'}</summary>
    <Stack spacing={2} mt={2}>
      <Stack direction="row" alignItems="center" gap={1}>
        <Typography variant="caption">Nothing is published to Airbnb.</Typography>
      </Stack>
      {standards}
      {shared}
      {templates}
    </Stack>
  </Box>;
}

export function UnitContent({ listingSection, unit, onSync, editManagement, library, children, setDirty, plan }) {
  const [identity, setIdentity] = useState(null);
  const unavailable = Boolean(library.error && !library.data);
  useEffect(() => {
    if (!unavailable) return;
    let live = true;
    api.get('/api/unit-details/' + unit.id + '/cards/identity')
      .then(({ data }) => {
        if (live && String(data.id) === String(unit.id)) setIdentity(data);
      }).catch(() => { if (live) setIdentity(null); });
    return () => { live = false; };
  }, [unavailable, unit.id]);
  return <AirbnbContent listingSection={listingSection} library={library} plan={plan} onSync={onSync} unit={unit} editManagement={editManagement} cleaningFee={unit.cleaning_fee} pin={library.data?.condoLocation} unitFloor={unit.unit_floor} unitName={unit.unit_name} unitNumber={unit.unit_number} city={unit.city} capacity={plan?.revision ? plan.configuration?.layout?.pax : unit.pax} setDirty={setDirty} unitId={unit.id} condoId={unavailable ? identity?.condo_id : library.data?.condoId}
    condoName={unavailable && identity ? identity.condo_name : unit.condo_name}>{children}</AirbnbContent>;
}
