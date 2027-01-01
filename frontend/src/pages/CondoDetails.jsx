import PropertyBackup from './PropertyBackup';
import { readDraft, requireSavedDrafts, ListingDraftStore, WithListingDrafts } from './ListingDraftStore';
import React, { useEffect, useState } from 'react';
import { Link, useBlocker, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert, Box, Breadcrumbs, Button, Checkbox, CircularProgress, ClickAwayListener, Dialog, DialogContent, DialogTitle,
  IconButton, MenuItem, Tab, Tabs, TextField, Typography, useTheme,
} from '@mui/material';
import {
  AccountBalanceOutlined, Add, ApartmentOutlined, ChevronRight, ContactsOutlined,
  DownloadOutlined, EditOutlined, HomeOutlined, OpenInNew, PlaceOutlined, PoolOutlined,
} from '@mui/icons-material';
import api from '../api';
import PropertySelector from './PropertySelector';
import PageScaffold from '../components/layout/PageScaffold';
import { dashboardFormSx, DashboardFormActions } from '../components/layout/DashboardForm';
import CondoEdit from '../components/forms/CondoEdit_DrawerForm';
import ContactNew from '../components/forms/CondoContactNewDrawerForm';
import ContactEdit from '../components/forms/CondoContactEditDrawerForm';
import MapPreview, { mapUrl } from './MapPreview';
import { useListingDownload } from './unitOverview/ListingPhotos';
import AirbnbContent, { CondoNeighborhoodNotes, useDraft, adminGuide } from './AirbnbContent';
import { aboutHausIn } from './unitOverview/airbnbBrief';
import CondoContent from './CondoContent';
import ChatGPTImport from './unitOverview/ChatGPTImport';
import { Gallery } from './PropertyPhotos';
import CopyValue from './unitOverview/CopyValue';
import { blank, fieldValue, condoPhotoAreas, missingAmenities } from './unitOverview/completion';
import { api as photos, request } from './photoLibrary';
import './unitOverview/UnitOverview.css';
import './CondoDetails.css';

const fields = {
  pool: 'Regular pools', rooftopPool: 'Rooftop pools', work: 'Working area', gym: 'Gym',
  kids: "Kids’ Club", spa: 'Spa', parking: 'Parking', security: 'Security', frontDesk: 'Front desk', elevator: 'Elevator', laundryRoom: 'Laundry Room',
  exterior: 'Exterior', gameRoom: 'Game room', garage: 'Garage', hotTub: 'Hot tub',
  movieTheater: 'Movie theater', rooftop: 'Rooftop', patio: 'Patio',
};
const parking = { none: 'None', assigned: 'Assigned', firstCome: 'First come, first served' };
const enabled = value => Boolean(value) && value !== 'none';
const isCount = key => key === 'pool' || key === 'rooftopPool';
const endpoint = id => '/api/admin/condo-details/' + id;

const descriptions = {
  pool: 'Cool off with a swim in the shared pool.',
  rooftopPool: 'Head up to the rooftop for a refreshing swim.',
  work: 'Settle in for a few hours of work in the shared workspace.',
  gym: 'Keep up with your workouts in the building’s gym.',
  kids: 'Children can enjoy the shared play area during your stay.',
  spa: 'Take time to unwind at the on-site spa.',
  parking: 'Available on a first-come, first-served basis.',
  security: 'The building has on-site security.',
  frontDesk: 'A front desk is available in the building.',
  elevator: 'Use the elevator to reach your floor.',
  laundryRoom: 'A shared laundry room is available in the building.',
  exterior: 'Enjoy a break outside in the shared outdoor space.',
  gameRoom: 'Enjoy a game together in the shared game room.',
  hotTub: 'Relax with a soak in the shared hot tub.',
  movieTheater: 'Enjoy a movie in the building’s shared theater.',
  rooftop: 'Enjoy some fresh air on the shared rooftop terrace.',
};

const guestLabels = {
  pool: 'Swimming pool', rooftopPool: 'Rooftop pool', work: 'Workspace', kids: 'Kids’ club',
  rooftop: 'Rooftop terrace', laundryRoom: 'Laundry room', exterior: 'Outdoor areas',
};

// Recognize explicit staffing notes only. Never publish raw notes or infer service from security hours.
const fullDay = /^(?:(?:front desk|reception|recepción)\s*:?\s*)?(?:open\s+|staffed\s+)?(?:24\s*\/\s*7|24\s*[- ]?\s*(?:h|hrs?|hours?|horas)|00:00\s*(?:to|–|-)\s*24:00)\.?$/i;

function guestAccess({ amenities, amenityNotes }) {
  const lines = [];
  for (const [key, description] of Object.entries(descriptions)) {
    const value = amenities[key];
    if (!enabled(value) || (key === 'parking' && value !== 'firstCome')) continue;
    let name = guestLabels[key] || fields[key];
    if (isCount(key) && Number(value) > 1) name = value + ' ' + name.toLowerCase() + 's';
    const aroundClock = key === 'frontDesk' && fullDay.test(amenityNotes?.frontDesk?.trim() || '');
    const sentence = aroundClock ? 'The front desk is staffed 24 hours a day.' : description;
    lines.push('<b>' + name + ':</b> ' + sentence);
  }
  return lines.length ? [
    '🔑 Guests have access to the following amenities:',
    lines.join('\n'),
    'Use of shared amenities is subject to the condominium’s rules and operating hours.',
  ].join('\n\n') : '';
}


const absent = key => isCount(key) ? 0 : key === 'parking' ? 'none' : false;

const invalidAmenities = values => values.parking === 'pending' || ['pool', 'rooftopPool'].some(key =>
    values[key] != null && (!Number.isInteger(values[key]) || values[key] < 0 || values[key] > 99));

function Amenities({ profile, saved, setLocked, gallery }) {
  const [editing, setEditing] = useState(null);
  const [changes, setChanges] = useState(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const values = changes?.amenities ?? Object.fromEntries(
    Object.keys(fields).map(key => [key, profile.amenities[key] ?? absent(key)]));
  const notes = changes?.amenityNotes ?? profile.amenityNotes ?? {};
  const invalid = invalidAmenities(values);
  function update(amenities, amenityNotes = notes) {
    const draft = { revision: changes?.revision ?? profile.revision, amenities, amenityNotes };
    setChanges(draft);
    return draft;
  }
  function toggle(key, checked) {
    if (checked && editing !== key) leave(editing);
    setEditing(checked ? key : null);
    const previous = profile.amenities[key];
    const initial = enabled(previous) ? previous : isCount(key) ? 1 : key === 'parking' ? 'pending' : true;
    const draft = update({ ...values, [key]: checked ? initial : absent(key) });
    if (!checked) setPending(draft);
  }
  function leave(key) {
    if (editing !== key) return;
    setEditing(null);
    if (changes && !invalid) setPending(changes);
  }
  useEffect(() => {
    setLocked(Boolean(changes));
  }, [changes, setLocked]);

  // Serialize writes so another amenity can be edited while the first request finishes.
  useEffect(() => {
    if (!pending || busy || error || invalidAmenities(pending.amenities)) return;
    setBusy(true);
    api.put(endpoint(profile.condo.id), pending).then(({ data }) => {
      saved(data);
      const advance = draft => {
        if (!draft || (draft.amenities === pending.amenities && draft.amenityNotes === pending.amenityNotes)) return null;
        return { ...draft, revision: data.revision };
      };
      setChanges(advance);
      setPending(advance);
    }).catch(e => {
      setPending(null);
      setError(e.response?.status === 409 ? 'Another edit was saved. Reload the page and try again.' : 'Could not save amenities.');
    }).finally(() => setBusy(false));
  }, [pending, busy, error, profile.condo.id, saved]);

  const isChecked = key => enabled(values[key]) || (isCount(key) && values[key] === '');
  const orderedFields = Object.entries(fields)
    .filter(([key]) => key !== 'patio' && key !== 'garage')
    .sort(([a], [b]) => Number(isChecked(b)) - Number(isChecked(a)));

  return <Card className="condo-amenities" icon={<PoolOutlined />} title="Amenities">
    <div className="condo-amenity-grid">
      {orderedFields.map(([key, label]) => {
        const value = values[key];
        const checked = isChecked(key);
        return <div key={key} className="condo-amenity">
          <label>
            <Checkbox size="small" checked={checked}
              inputProps={{ 'aria-label': label }}
              onChange={e => toggle(key, e.target.checked)} />
            {label}
          </label>
          {checked && editing !== key && <button type="button" className="condo-amenity-summary"
            aria-label={'Edit ' + label} onClick={() => { leave(editing); setEditing(key); }}>
            {[isCount(key) ? 'Qty: ' + (value || '—') : key === 'parking' ? parking[value] || 'Choose parking type' : '',
              notes[key]?.trim()].filter(Boolean).join(' · ') || 'Add notes'}
          </button>}
          {checked && editing === key && <ClickAwayListener mouseEvent="onMouseDown" touchEvent="onTouchStart"
            onClickAway={() => leave(key)}>
          <div className="condo-amenity-editor">
            {isCount(key) && <TextField type="number" size="small" label="Qty" InputLabelProps={{ shrink: true }}
              inputProps={{ 'aria-label': label + ' count', min: 1, max: 99 }} value={value}
              onChange={e => update({ ...values, [key]: Number(e.target.value) > 0 ? Number(e.target.value) : '' })} />}
            {key === 'parking' && <TextField select size="small" label="Parking type"
              value={values.parking === 'pending' ? '' : values.parking}
              onChange={e => update({ ...values, parking: e.target.value })}>
              {['assigned','firstCome'].map(mode => <MenuItem key={mode} value={mode}>{parking[mode]}</MenuItem>)}
            </TextField>}
            <TextField size="small" multiline label={label + ' notes'} inputProps={{ maxLength: 500 }}
              value={notes[key] ?? ''} onChange={e => update(values, { ...notes, [key]: e.target.value })} />
          </div></ClickAwayListener>}
        </div>;
      })}
    </div>
    {invalid && <Alert severity="warning">{values.parking === 'pending' ? 'Choose a parking type.' : 'Enter a pool count from 1 to 99.'}</Alert>}
    {error && <Alert severity="error" action={error === 'Could not save amenities.' &&
      <Button disabled={invalid} onClick={() => { setError(''); setPending(changes); }}>Retry</Button>}>{error}</Alert>}
    {Object.values(profile.amenities).some(enabled) && <AmenityWarning gallery={gallery} />}
  </Card>;
}

function Card({ icon, title, action, children, className = '' }) {
  return <section aria-label={title} className={'uo-card ' + className}>
    <div className="uo-heading">{icon}<h2>{title}</h2>{action}</div>
    {children}
  </section>;
}

function Details({ rows }) {
  return <dl>{rows.map(([label, value, optional]) => <div key={label}><dt>{label}</dt>
    <dd>{fieldValue(value, optional)}</dd></div>)}</dl>;
}

function MapLink({ url }) {
  if (blank(url)) return fieldValue(null);
  if (!/^https?:\/\//i.test(url.trim())) return url;
  return <a href={url.trim()} target="_blank" rel="noopener noreferrer">Open in Google Maps <OpenInNew fontSize="inherit" /></a>;
}

function coordinate(raw) {
  const value = String(raw ?? '').trim().replace(',', '.');
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? Number(value) : NaN;
}

function LocationCard({ profile, saved }) {
  const { condo, location } = profile;
  const url = endpoint(condo.id) + '/map';
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => { setDraft(null); setPreview(null); setError(''); };
  const edit = () => setDraft(location || { latitude: '', longitude: '' });
  const pin = { latitude: coordinate(draft?.latitude), longitude: coordinate(draft?.longitude) };
  const valid = draft && draft.latitude !== '' && draft.longitude !== '' &&
    Math.abs(pin.latitude) <= 90 && Math.abs(pin.longitude) <= 180;

  async function lookup() {
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const { data } = await api.post(url);
      if (!data.pin) {
        setError('No exact pin found. Open the saved link and enter the coordinates manually.');
        return;
      }
      const point = { latitude: data.pin[0], longitude: data.pin[1] };
      setDraft(point);
      setPreview(point);
    } catch {
      setError('Could not read the Maps link. Enter the coordinates manually.');
    } finally { setBusy(false); }
  }

  async function save(event) {
    event.preventDefault();
    if (busy || (!valid && !draft.clear)) return;
    setBusy(true);
    try {
      const { data } = await api.put(url, { ...(draft.clear ? { clear: true } : pin), revision: profile.revision });
      saved(data.location, data.revision);
      close();
    } catch { setError('Could not save coordinates.'); }
    finally { setBusy(false); }
  }

  return <Card title="Location" icon={<PlaceOutlined />} action={
    <IconButton aria-label="Edit coordinates" size="small" onClick={edit}><EditOutlined fontSize="small" /></IconButton>}>
    <Box sx={{ display: 'grid', gap: 1, fontSize: '.82rem', textAlign: 'center' }}>
      {location ? <MapPreview pin={location} /> : <>
        <span className="uo-missing">Missing coordinates</span>
        <Button onClick={edit}>Set coordinates</Button>
      </>}
      {location && <a target="_blank" rel="noopener noreferrer"
        href={mapUrl(location)}>Open saved pin ↗</a>}
    </Box>
    {draft && <Dialog open fullWidth sx={dashboardFormSx} onClose={busy ? undefined : close} aria-labelledby="pin-title">
      <DialogTitle id="pin-title">Location · {condo.condoName}</DialogTitle>
      <DialogContent>
        <Box component="form" id="pin-form" onSubmit={save} sx={{ display: 'grid', gap: 2 }}>
          <Typography variant="body2">This pin applies to all units in the condo. Check the entrance before saving.</Typography>
          {draft.clear ? <Alert severity="warning">Saving will remove the shared pin. The original Maps link will stay available.</Alert> : <>
            <Box sx={{ display: 'flex', gap: 2 }}>
              {['latitude', 'longitude'].map((key, i) => {
                const max = i ? 180 : 90;
                const invalid = draft[key] !== '' && !(Math.abs(pin[key]) <= max);
                return <TextField key={key} fullWidth required disabled={busy} error={invalid}
                  helperText={invalid ? 'Enter a number between ' + -max + ' and ' + max : undefined} label={i ? 'Longitude' : 'Latitude'}
                  inputProps={{ inputMode: 'decimal' }} value={draft[key]}
                  onChange={e => { setDraft({ ...draft, [key]: e.target.value }); setPreview(null); setError(''); }} />;
              })}
            </Box>
            <div>
              {condo.googleMaps && <Button disabled={busy} onClick={lookup}>Get pin from Google Maps link</Button>}
              <Button disabled={busy || !valid} href={valid && !busy ? mapUrl(pin) : undefined}
                target="_blank" rel="noopener noreferrer" endIcon={<OpenInNew />} onClick={() => setPreview(pin)}>
                Preview on Google Maps
              </Button>
              {location && <Button disabled={busy} color="error" onClick={() => setDraft({ clear: true })}>Remove pin</Button>}
            </div>
            {preview && <MapPreview pin={preview} />}
          </>}
          {error && <Alert severity="warning">{error}</Alert>}
        </Box>
      </DialogContent>
      <DashboardFormActions formId="pin-form" onCancel={close} saving={busy} disabled={!valid && !draft.clear} />
    </Dialog>}
  </Card>;
}

function AmenityWarning({ gallery }) {
  const [, setParams] = useSearchParams();
  const missing = gallery && missingAmenities(gallery);
  if (missing === false) return <Link to="?tab=pictures">Unable to check photos · Open Pictures</Link>;
  if (!missing?.length) return null;
  return <button type="button" className="uo-photo-warning" title={missing.join(', ')}
    onClick={() => setParams({ tab: 'pictures' })}>
    <span>{missing.length} {missing.length === 1 ? 'amenity' : 'amenities'} missing photos</span> View details →
  </button>;
}

function CondoBrief({ profile, disabled, gallery, setGallery, refresh }) {
  const options = [...new Set([...condoPhotoAreas(gallery), 'Other'])].map(name => ({ id: name, name }));
  const [open, setOpen] = useState(false);
  const id = profile.condo.id;
  const { saved: draft } = useDraft('condo-' + id);
  const closing = aboutHausIn(useDraft('global').saved);
  const hasContent = gallery?.active?.length || gallery?.archive?.length ||
    gallery?.areas?.some(a => a.description || a.descriptionEs) || draft?.access?.en || draft?.neighborhoodOutput || draft?.otherThingsToNote;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setLoading(true);
    setError('');
    try {
      requireSavedDrafts();
      const { condo, location } = profile;
      const draft = JSON.parse(readDraft('hausin:listing:v1:condo-' + condo.id) || '{}');
      const response = await request(photos + '/condo/' + condo.id + '/snapshot', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: 'brief', guestAccess: draft.access?.en || '', city: condo.city, googleMaps: condo.googleMaps || (location && mapUrl(location)),
          coordinates: location && { latitude: location.latitude, longitude: location.longitude },
          neighborhoodNotes: draft.neighborhoodNotes ?? [draft.neighborhood?.en, draft.otherDetails?.en].filter(Boolean).join('\n\n'),
          neighborhoodOutput: draft.neighborhoodOutput || '',
          otherThingsToNote: draft.otherThingsToNote || '', aboutHausIn: closing,
        }),
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = 'HausIn-condo-' + condo.id + '-brief.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch { setError('Could not create the download. Check that all stored photos are available and retry.'); }
    finally { setLoading(false); }
  }
  return <>
    {error && <Alert severity="error">{error}</Alert>}
    <Box display="flex" flexWrap="wrap" alignItems="center" gap={0.5} mt={1}>
      <Button size="small" disabled={disabled || loading || gallery?.previewOnly} variant="outlined" startIcon={<DownloadOutlined />}
        onClick={download}>Download Brief</Button>
      {!!hasContent && <Button size="small" disabled={disabled || loading} onClick={() => setOpen(true)}>Condo Content</Button>}
      <PropertyBackup key={id} type="condo" id={id} disabled={disabled || loading || !gallery || gallery.previewOnly} />
      <ChatGPTImport condo={{ id, name: profile.condo.condoName, exterior: profile.amenities.exterior }} areas={gallery?.areas}
        plan={{ options }} refresh={refresh} disabled={disabled || loading || !gallery || gallery.previewOnly} />
    </Box>
    {open && <CondoContent closing={closing} id={id} gallery={gallery} setGallery={setGallery}
      suggestion={guestAccess(profile)} close={() => setOpen(false)} />}
  </>;
}

function UnitUpdates({ condo, unit, status }) {
  const { download, failure, exportZip } = useListingDownload({ id: unit.id, condoId: condo.id });
  const open = () => exportZip('guide', drafts => adminGuide({
    unitId: unit.id, unitNumber: unit.unitNumber, unitFloor: unit.unitFloor,
    unitName: unit.unitName, city: condo.city, capacity: unit.pax,
    condoId: condo.id, condoName: condo.condoName,
  }, drafts));
  const label = status?.pending ? status.pending + ' pending' + (status.review ? ' · ' + status.review : '')
    : status?.optional ? status.optional + ' optional' : 'Up to date';
  return <div className="condo-unit-row">
    <Link to={'/units/' + unit.id + '/overview'}>
      <strong>{unit.unitName}</strong>
      <span>{[unit.unitNumber && 'Unit ' + unit.unitNumber, unit.unitFloor && 'Floor ' + unit.unitFloor].filter(Boolean).join(' · ')}</span>
      <ChevronRight fontSize="small" />
    </Link>
    {status && <WithListingDrafts><Button size="small" disabled={!!download} onClick={open}
      aria-label={'Open Airbnb Listing Guide for ' + unit.unitName + ' · ' + label}
      sx={{ color: status.pending ? 'warning.dark' : 'var(--teal)' }}>{download ? 'Opening…' : label}</Button></WithListingDrafts>}
    {failure && <Alert severity="error">{failure}</Alert>}
  </div>;
}

function Overview({ profile, busy, edit, saved, saveAmenities, setLocked }) {
  const { condo: c, units, contacts } = profile;
  const [gallery, setGallery] = useState(null);
  const [importRevision, setImportRevision] = useState(0);
  const [updates, setUpdates] = useState(null);
  useEffect(() => {
    if (!units.length) return;
    let version = 0;
    async function load() {
      const current = ++version;
      try {
        const statuses = await (await request(photos + '/condo/' + c.id + '/airbnb-progress')).json();
        if (version === current) setUpdates(statuses);
      } catch {
        if (version === current) setUpdates(false);
      }
    }
    load();
    window.addEventListener('focus', load);
    const timer = setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => { version++; clearInterval(timer); window.removeEventListener('focus', load); };
  }, [c.id, units.length, gallery?.revision, importRevision]);
  useEffect(() => {
    let live = true;
    request(photos + '/condo/' + c.id).then(response => response.json())
      .then(data => { if (live) setGallery(data); })
      .catch(() => { if (live) setGallery(false); });
    return () => { live = false; };
  }, [c.id, profile.revision, importRevision]);
  const pencil = (name, target) => <IconButton size="small" aria-label={'Edit ' + name} onClick={() => edit(target)}>
    <EditOutlined fontSize="small" />
  </IconButton>;
  return <div className="condo-grid">
    <Card icon={<ApartmentOutlined />} title="Condo Information" action={pencil('condo information', 'condo')}>
      <Details rows={[['Name', c.condoName], ['City', c.city], ['Door code', c.doorCode, true],
        ['Google Maps', <MapLink url={c.googleMaps} />], ['Notes', c.notes, true]]} />
      <WithListingDrafts><CondoBrief refresh={updated => {
        if (updated) saveAmenities(updated);
        setImportRevision(n => n + 1);
      }} gallery={gallery} setGallery={setGallery} disabled={busy} profile={profile} /></WithListingDrafts>
    </Card>
    <Card icon={<AccountBalanceOutlined />} title="HOA Payments" action={pencil('HOA payments', 'condo')}>
      <Details rows={[['Bank', c.hoaBank], ['Account name', c.hoaAccountName], ['CLABE', c.hoaAccountNr],
        ['Payment day', c.hoaDueDay], ['Email', blank(c.hoaEmail) ? null : <CopyValue label="HOA email" value={c.hoaEmail} truncate />]]} />
    </Card>
    <Card icon={<HomeOutlined />} title={'Active Units (' + units.length + ')'}>
      {!units.length ? 'No active units.' : <div className="condo-units">
        <Typography variant="caption">Airbnb photo updates</Typography>
        {updates === false && <Alert severity="warning">Photo progress unavailable</Alert>}
        {units.map(u => <UnitUpdates key={u.id} unit={u} condo={c} status={updates?.[u.id]} />)}
      </div>}
    </Card>
    <LocationCard profile={profile} saved={saved} />
    <Amenities gallery={gallery} profile={profile} saved={saveAmenities} setLocked={setLocked} />
    <WithListingDrafts><Card className="condo-neighborhood" icon={<PlaceOutlined />} title="Neighborhood & Other Details">
      <CondoNeighborhoodNotes condoId={c.id} />
    </Card></WithListingDrafts>
    <Card className="condo-contacts" icon={<ContactsOutlined />} title={'Contacts (' + contacts.length + ')'}
      action={<Button size="small" startIcon={<Add />} onClick={() => edit('new')}>Add contact</Button>}>
      {!contacts.length ? 'No contacts yet.' : <div className="condo-directory">
        <table aria-label="Condo contacts"><thead><tr>
          {['Area', 'Name', 'Phone', 'Email', 'Notes', ''].map(label => <th key={label}>{label}</th>)}
        </tr></thead><tbody>{contacts.map(contact => <tr key={contact.id}>
          {['department','name','phone','email','notes'].map(key => <td key={key}>{fieldValue(contact[key], key === 'notes')}</td>)}
          <td>{pencil(contact.name || contact.department, contact)}</td>
        </tr>)}</tbody></table>
      </div>}
    </Card>
  </div>;
}

function CondoPage({ id }) {
  const { colors } = useTheme().hausin;
  const [params, setParams] = useSearchParams();
  const pictures = params.get('tab') === 'pictures';
  const [profile, setProfile] = useState(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, edit] = useState(null);
  const [busy, setBusy] = useState(false);
  const close = () => edit(null);
  const refresh = () => { close(); setReload(n => n + 1); };
  useEffect(() => {
    let live = true;
    setFailed(false);
    api.get(endpoint(id)).then(({ data }) => {
      if (!live) return;
      if (String(data.condo?.id) !== id) setFailed(true);
      else setProfile(data);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id, reload]);

  const condo = profile?.condo;
  return <PageScaffold sectionKey="management" currentPath="/condos" withCard>
    <div className="uo condo-details" style={{ '--teal': colors.primaryTeal, '--line': colors.border,
      '--ink': colors.textPrimary, '--muted': colors.textSecondary, '--subtle': colors.subtle }}>
      {failed ? <Alert severity="error" action={<Button onClick={refresh}>Retry</Button>}>
        Could not load condo details. <Link to="/condos">Back to Condos</Link></Alert> :
        !condo ? <CircularProgress aria-label="Loading condo" /> : <>
          <header className="uo-card">
            <div className="uo-head">
              <div className="uo-identity">
                <Breadcrumbs separator={<ChevronRight fontSize="small" />} aria-label="Breadcrumb">
                  <Link to="/condos" onClick={e => { if (busy) e.preventDefault(); }}>Condos</Link>
                  <h1><PropertySelector type="condo" id={id} name={condo.condoName}
                    tab={pictures ? 'pictures' : 'overview'} busy={busy} /></h1>
                </Breadcrumbs>
                <span>{condo.city}</span>
              </div>
            </div>
            <Tabs value={pictures ? 'pictures' : 'overview'} aria-label="Condo sections"
              onChange={(_, tab) => setParams(tab === 'overview' ? {} : { tab })}>
              <Tab disabled={busy} value="overview" label="Overview" />
              <Tab disabled={busy} value="pictures" label="Pictures" />
            </Tabs>
          </header>
          <div className="condo-panel" key={params.get('tab') || 'overview'}>
            {pictures ? <Box sx={{ pt: 2 }}>
              <Gallery type="condo" ownerId={condo.id} path={photos + '/condo/' + condo.id}
                name={condo.condoName} onBusy={setBusy} />
            </Box> : <>
              <Overview key={condo.id} busy={busy} profile={profile} edit={edit} setLocked={setBusy}
              saveAmenities={data => setProfile(p => ({ ...p, ...data }))} saved={(location, revision) => setProfile(p => ({ ...p, location, revision: revision ?? p.revision }))} />
              {params.get('content') === 'location' && <WithListingDrafts><AirbnbContent condoId={condo.id} condoName={condo.condoName} editCondo
                openContent={params.get('content') === 'location'} suggestion={guestAccess(profile)}
                facts={Object.entries(fields).filter(([key]) => enabled(profile.amenities[key])).map(([key, label]) => {
                  const value = profile.amenities[key];
                  return [label, isCount(key) ? value : parking[value], profile.amenityNotes?.[key]].filter(Boolean).join(' · ');
                }).join(', ') || 'None confirmed'} /></WithListingDrafts>}
            </>}
          </div>
          {editing === 'condo' && <CondoEdit open condo={condo} onClose={close} onUpdated={refresh} />}
          {editing === 'new' && <ContactNew open condoId={condo.id} condoIri={'/api/condos/' + id} onClose={close} onCreated={refresh} />}
          {editing?.id && <ContactEdit open contact={{ ...editing, condo: '/api/condos/' + id }}
            onClose={close} onUpdated={refresh} onDeleted={refresh} />}
        </>}
    </div>
  </PageScaffold>;
}

export default function CondoDetails() {
  const { id } = useParams();
  return <ListingDraftStore useRouteGuard={useBlocker} type="condo" id={id} key={id}><CondoPage id={id} /></ListingDraftStore>;
}
