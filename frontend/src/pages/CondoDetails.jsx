import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert, Box, Breadcrumbs, Button, CircularProgress, Dialog, DialogContent, DialogTitle,
  IconButton, MenuItem, Tab, Tabs, TextField, Typography, useTheme,
} from '@mui/material';
import {
  AccountBalanceOutlined, Add, ApartmentOutlined, ChevronRight, ContactsOutlined,
  EditOutlined, HomeOutlined, OpenInNew, PlaceOutlined, PoolOutlined,
} from '@mui/icons-material';
import api from '../api';
import PageScaffold from '../components/layout/PageScaffold';
import { dashboardFormSx, DashboardFormActions } from '../components/layout/DashboardForm';
import CondoEdit from '../components/forms/CondoEdit_DrawerForm';
import ContactNew from '../components/forms/CondoContactNewDrawerForm';
import ContactEdit from '../components/forms/CondoContactEditDrawerForm';
import MapPreview, { mapUrl } from './MapPreview';
import AirbnbContent from './AirbnbContent';
import CondoGuide from './CondoGuide';
import { Gallery } from './PropertyPhotos';
import CopyValue from './unitOverview/CopyValue';
import { blank, fieldValue, missingAmenities } from './unitOverview/completion';
import { api as photos, request } from './photoLibrary';
import './unitOverview/UnitOverview.css';
import './CondoDetails.css';

const fields = {
  pool: 'Regular pools', rooftopPool: 'Rooftop pools', work: 'Working area', gym: 'Gym',
  kids: "Kids’ Club", spa: 'Spa', parking: 'Parking', security: 'Security', frontDesk: 'Front desk', laundryRoom: 'Laundry Room',
  exterior: 'Exterior', gameRoom: 'Game room', garage: 'Garage', hotTub: 'Hot tub',
  movieTheater: 'Movie theater', rooftop: 'Rooftop', patio: 'Patio',
};
const parking = { none: 'None', assigned: 'Assigned', firstCome: 'First come, first served' };
const enabled = value => Boolean(value) && value !== 'none';
const isCount = key => key === 'pool' || key === 'rooftopPool';
const endpoint = id => '/api/admin/condo-details/' + id;

function guestAccess({ amenities, amenityNotes }) {
  const lines = [];
  for (const [key, label] of Object.entries(fields)) {
    const value = amenities[key];
    if (!enabled(value) || (key === 'parking' && value !== 'firstCome')) continue;
    const note = amenityNotes?.[key]?.trim() || '';
    // Only structured hours can enter a guest draft. Other notes stay in the editor.
    const hours = /^(?:[01]\d|2[0-3]):[0-5]\d\s*(?:to|–|-)\s*(?:[01]\d|2[0-3]):[0-5]\d$/i.test(note);
    let name = label;
    if (isCount(key)) {
      const pool = key === 'pool' ? 'swimming pool' : 'rooftop pool';
      name = value + ' ' + pool + (Number(value) > 1 ? 's' : '');
    }
    if (key === 'parking') name = 'Parking (first come, first served)';
    lines.push('• ' + name + (hours ? ' · ' + note : ''));
  }
  return lines.length ? '✨ Shared amenities\n' + lines.join('\n') : '';
}

function AmenitiesDialog({ profile, close, saved }) {
  const [draft, setDraft] = useState({ ...profile.amenities });
  const [notes, setNotes] = useState({ ...profile.amenityNotes });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.put(endpoint(profile.condo.id), { revision: profile.revision, amenities: draft, amenityNotes: notes });
      saved(data);
    } catch (e) {
      setError(e.response?.status === 409 ? 'Another edit was saved. Reload the page and try again.' : 'Could not save amenities.');
    } finally { setBusy(false); }
  }
  return <Dialog open fullWidth sx={dashboardFormSx} onClose={busy ? undefined : close} aria-labelledby="amenity-title">
    <DialogTitle id="amenity-title">Amenities · {profile.condo.condoName}</DialogTitle>
    <DialogContent>
      <Typography variant="body2" sx={{ mb: 2 }}>Leave pool counts blank if unknown. Enter zero for none.</Typography>
      <Box component="form" id="amenity-form" onSubmit={save} sx={{ display: 'grid', gridTemplateColumns: 'minmax(155px, 2fr) 3fr', gap: 2 }}>
        {Object.entries(fields).map(([key, label]) => {
          const options = key === 'parking' ? parking : { yes: 'Yes', no: 'No' };
          const value = draft[key];
          return <React.Fragment key={key}>
            {isCount(key) ? <TextField type="number" label={label} value={value ?? ''}
              inputProps={{ min: 0, max: 99, step: 1 }} disabled={busy}
              onChange={e => setDraft({ ...draft, [key]: e.target.value === '' ? null : Number(e.target.value) })} /> :
              <TextField select label={label} disabled={busy}
                value={value == null ? 'unknown' : key === 'parking' ? value : value ? 'yes' : 'no'}
                onChange={e => {
                  const next = e.target.value;
                  setDraft({ ...draft, [key]: next === 'unknown' ? null : key === 'parking' ? next : next === 'yes' });
                }}>
                <MenuItem value="unknown" disabled={key === 'laundryRoom'}>Unknown</MenuItem>
                {Object.entries(options).map(([code, text]) => <MenuItem key={code} value={code}>{text}</MenuItem>)}
              </TextField>}
            {enabled(value) ? <TextField label={label + ' notes'} multiline maxRows={3}
              inputProps={{ maxLength: 500 }} disabled={busy} value={notes[key] ?? ''}
              onChange={e => setNotes({ ...notes, [key]: e.target.value })} /> : <span />}
          </React.Fragment>;
        })}
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
    </DialogContent>
    <DashboardFormActions formId="amenity-form" onCancel={close} saving={busy} />
  </Dialog>;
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

function AmenityWarning({ id }) {
  const [, setParams] = useSearchParams();
  const [missing, setMissing] = useState(null);
  useEffect(() => {
    let live = true;
    request(photos + '/condo/' + id).then(response => response.json())
      .then(data => { if (live) setMissing(missingAmenities(data)); })
      .catch(() => { if (live) setMissing(false); });
    return () => { live = false; };
  }, [id]);
  if (missing === false) return <Link to="?tab=pictures">Unable to check photos · Open Pictures</Link>;
  if (!missing?.length) return null;
  return <button type="button" className="uo-photo-warning" title={missing.join(', ')}
    onClick={() => setParams({ tab: 'pictures' })}>
    <span>{missing.length} {missing.length === 1 ? 'amenity' : 'amenities'} missing photos</span> View details →
  </button>;
}

function Overview({ profile, edit, saved }) {
  const { condo: c, units, contacts, amenities } = profile;
  const pencil = (name, target) => <IconButton size="small" aria-label={'Edit ' + name} onClick={() => edit(target)}>
    <EditOutlined fontSize="small" />
  </IconButton>;
  return <div className="condo-grid">
    <Card icon={<ApartmentOutlined />} title="Condo Information" action={pencil('condo information', 'condo')}>
      <Details rows={[['Name', c.condoName], ['City', c.city], ['Door code', c.doorCode],
        ['Google Maps', <MapLink url={c.googleMaps} />], ['Notes', c.notes, true]]} />
    </Card>
    <Card icon={<AccountBalanceOutlined />} title="HOA Payments" action={pencil('HOA payments', 'condo')}>
      <Details rows={[['Bank', c.hoaBank], ['Account name', c.hoaAccountName], ['CLABE', c.hoaAccountNr],
        ['Payment day', c.hoaDueDay], ['Email', blank(c.hoaEmail) ? null : <CopyValue label="HOA email" value={c.hoaEmail} truncate />]]} />
    </Card>
    <Card icon={<HomeOutlined />} title={'Active Units (' + units.length + ')'}>
      {!units.length ? 'No active units.' : <div className="condo-units">
        {units.map(u => <Link key={u.id} to={'/units/' + u.id + '/overview'}>
          <strong>{u.unitName}</strong>
          <span>{[u.unitNumber && 'Unit ' + u.unitNumber, u.unitFloor && 'Floor ' + u.unitFloor].filter(Boolean).join(' · ')}</span>
          <ChevronRight fontSize="small" />
        </Link>)}
      </div>}
    </Card>
    <LocationCard profile={profile} saved={saved} />
    <Card icon={<PoolOutlined />} title="Amenities" action={pencil('amenities', 'amenities')}>
      <Details rows={Object.entries(fields).map(([key, label]) => {
        const value = amenities[key];
        const display = value == null ? null :
          isCount(key) ? value : key === 'parking' ? parking[value] : value ? 'Yes' : 'No';
        const note = enabled(value) && profile.amenityNotes?.[key];
        return [label, note ? <>{display}<div className="condo-unknown">{note}</div></> : display];
      })} />
      {Object.values(amenities).some(enabled) && <AmenityWarning key={profile.revision} id={c.id} />}
    </Card>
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
  const guide = params.get('tab') === 'airbnb';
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
                  <h1>{condo.condoName}</h1>
                </Breadcrumbs>
                <span>{condo.city}</span>
              </div>
              <div className="uo-buttons">
                <Button disabled={busy} variant="outlined" startIcon={<EditOutlined />} onClick={() => edit('condo')}>Edit Condo</Button>
              </div>
            </div>
            <Tabs value={guide ? 'airbnb' : pictures ? 'pictures' : 'overview'} aria-label="Condo sections"
              onChange={(_, tab) => setParams(tab === 'overview' ? {} : { tab })}>
              <Tab disabled={busy} value="overview" label="Overview" />
              <Tab disabled={busy} value="pictures" label="Pictures" />
              <Tab disabled={busy} value="airbnb" label="Airbnb guide" />
            </Tabs>
          </header>
          <div className="condo-panel" key={params.get('tab') || 'overview'}>
            {guide ? <>
              {process.env.NODE_ENV !== 'production' && <AirbnbContent condoId={condo.id} condoName={condo.condoName} editCondo
                openContent={params.get('content') === 'location'} suggestion={guestAccess(profile)}
                facts={Object.entries(fields).filter(([key]) => enabled(profile.amenities[key])).map(([key, label]) => {
                  const value = profile.amenities[key];
                  return [label, isCount(key) ? value : parking[value], profile.amenityNotes?.[key]].filter(Boolean).join(' · ');
                }).join(', ') || 'None confirmed'} />}
              <CondoGuide id={condo.id} />
            </> : pictures ? <Box sx={{ pt: 2 }}>
              <Gallery type="condo" ownerId={condo.id} path={photos + '/condo/' + condo.id}
                name={condo.condoName} onBusy={setBusy} />
            </Box> : <Overview profile={profile} edit={edit} saved={(location, revision) => setProfile(p => ({ ...p, location, revision: revision ?? p.revision }))} />}
          </div>
          {editing === 'condo' && <CondoEdit open condo={condo} onClose={close} onUpdated={refresh} />}
          {editing === 'new' && <ContactNew open condoId={condo.id} condoIri={'/api/condos/' + id} onClose={close} onCreated={refresh} />}
          {editing?.id && <ContactEdit open contact={{ ...editing, condo: '/api/condos/' + id }}
            onClose={close} onUpdated={refresh} onDeleted={refresh} />}
          {editing === 'amenities' && <AmenitiesDialog profile={profile} close={close}
            saved={data => { setProfile({ ...profile, ...data }); close(); }} />}
        </>}
    </div>
  </PageScaffold>;
}

export default function CondoDetails() {
  const { id } = useParams();
  return <CondoPage key={id} id={id} />;
}
