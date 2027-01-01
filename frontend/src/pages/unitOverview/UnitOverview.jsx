import ListingLinks, { listingUrl } from '../ListingLinks';
import React, { useEffect, useState } from 'react';
import { Link, useBlocker, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert, Breadcrumbs, Button, CircularProgress, Tab, Tabs, useTheme,
} from '@mui/material';
import {
  CalendarMonth, ChevronRight,
} from '@mui/icons-material';
import { UnitContent, UnitAmenities } from '../AirbnbContent';
import api from '../../api';
import PropertySelector from '../PropertySelector';
import AppDrawer from '../../components/common/AppDrawer';
import UnitEditFormRHF from '../../components/forms/UnitEditFormRHF';
import PageScaffold from '../../components/layout/PageScaffold';
import { usePictures } from './pictureWorkspace';
import { Configuration, useRoomPlan } from './Rooms';
import { ConfigurationCards, Status, Summary } from './OverviewCards';
import UnitCardDialog from './UnitCardDialog';
import ListingPhotos from './ListingPhotos';
import { ListingDraftStore, WithListingDrafts } from '../ListingDraftStore';
import PictureManager from './PictureManager';
import './UnitOverview.css';

function CalendarBadge({ sync }) {
  if (!sync) return null;
  return <span className="uo-status" data-active={sync.enabled}
    style={sync.enabled ? undefined : { color: '#854d0e', background: '#fef3c7' }}>
    Airbnb · {sync.enabled ? 'Sync on' : 'Sync off'}
  </span>;
}

function Workspace({ unit, edit, canManage, listingSection }) {
  const [sync, setSync] = useState(unit.calendar_sync);
  const calendarBadge = canManage && <CalendarBadge sync={sync} />;
  const [params, setParams] = useSearchParams();
  const [startAll, setStartAll] = useState(false);
  const [dirty, setDirty] = useState(false);
  const library = usePictures(unit.id, canManage);
  const plan = useRoomPlan(unit.id, canManage, library.data);
  const [saving, setSaving] = useState(false);
  const manageRooms = () => setTab('Configuration', true);
  useEffect(() => {
    if (!dirty && !library.busy && !saving) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, library.busy, saving]);
  const tabs = canManage ? ['Overview', 'Configuration', 'Pictures', 'Airbnb Listing'] : ['Overview'];
  const tabKey = name => name === 'Airbnb Listing' ? 'airbnb' : name.toLowerCase();
  const tab = tabs.find(t => tabKey(t) === params.get('tab')) || 'Overview';
  const planReady = !!plan.data;
  const resetSection = listingSection?.[1];
  useEffect(() => {
    setDirty(false);
    if (tab !== 'Airbnb Listing') resetSection?.('checklist');
  }, [tab, resetSection]);
  useEffect(() => {
    if (tab === 'Configuration' && params.get('section') === 'layout' && planReady) {
      document.querySelector('.uo-layout-row')?.scrollIntoView?.({ block: 'start' });
    }
  }, [tab, params, planReady]);
  function guardExit(event) {
    if (saving || library.busy || (dirty && !window.confirm('Discard unsaved changes?'))) event.preventDefault();
  }
  function setTab(next, layout = false) {
    if (next === tab || saving || library.busy || (dirty && !window.confirm('Discard unsaved changes?'))) return;
    setDirty(false);
    const query = new URLSearchParams(params);
    if (next === 'Overview') query.delete('tab');
    else query.set('tab', tabKey(next));
    if (layout) query.set('section', 'layout');
    else query.delete('section');
    setParams(query);
  }
  const photoStatus = library.error ? <Alert severity="error" action={<Button onClick={library.refresh}>Retry</Button>}>{library.error}</Alert>
    : <CircularProgress aria-label="Loading pictures" />;
  return <>
    <header className="uo-card">
      <div className="uo-head">
        <div className="uo-identity">
          <Breadcrumbs separator={<ChevronRight fontSize="small" />} aria-label="Breadcrumb">
            <Link onClick={guardExit} to="/units">Units</Link>
            <h1><PropertySelector type="unit" id={unit.id} name={unit.unit_name} tab={tabKey(tab)}
              busy={saving || library.busy} dirty={dirty} /><Status value={unit.status} />{calendarBadge}</h1>
          </Breadcrumbs>
          <span>{[unit.city, unit.condo_name].filter(Boolean).join(' · ') || '—'}</span>
        </div>
        <div className="uo-buttons">
          {canManage && tab === 'Overview' && <WithListingDrafts>
            <ListingLinks unitId={unit.id} listing={sync?.listing ?? listingUrl(unit)} />
          </WithListingDrafts>}
          <Button component={Link} onClick={guardExit} to={'/bookings-timeline/unit/' + unit.id} variant="outlined" startIcon={<CalendarMonth />}>View Calendar</Button>
        </div>
      </div>
      <Tabs value={tab} onChange={(_, next) => { setStartAll(false); setTab(next); }} variant="scrollable" scrollButtons="auto" aria-label="Unit sections">
        {tabs.map(name => <Tab key={name} label={name} value={name} id={'unit-tab-' + tabs.indexOf(name)} aria-controls="unit-panel" />)}
      </Tabs>
    </header>
    <div key={tab} id="unit-panel" role="tabpanel" aria-labelledby={'unit-tab-' + tabs.indexOf(tab)}>
      {plan.error && <Alert severity="error">{plan.error}</Alert>}
      {tab === 'Overview' ? (
        <Summary calendarBadge={calendarBadge} viewTour={() => { setStartAll(false); setTab('Pictures'); }} unit={unit} plan={plan.data} library={canManage ? library : null} viewAll={() => { setStartAll(true); setTab('Pictures'); }} />
      ) : tab === 'Configuration' ? (
        <ConfigurationCards unit={unit} edit={edit} locked={saving || dirty}>
          {plan.data ? <Configuration condoParking={library.data?.condoParking} unitParking={unit.parking} plan={plan} dirty={dirty} setDirty={setDirty} busy={saving} setBusy={setSaving} onSaved={library.refresh} />
            : !plan.error && <CircularProgress aria-label="Loading configuration" />}
          <WithListingDrafts><UnitAmenities key={unit.id} id={unit.id} rooms={plan.options} dining={plan.data?.configuration?.layout?.dining} locked={saving || dirty} /></WithListingDrafts>
        </ConfigurationCards>
      ) : tab === 'Airbnb Listing' ? (
        <WithListingDrafts><UnitContent listingSection={listingSection} onSync={setSync} editManagement={() => edit('listingManagement')} plan={plan.data} setDirty={setDirty} key={unit.id} unit={unit} library={library}>
          {library.data ? <ListingPhotos plan={plan.data} library={library} unit={unit} /> : photoStatus}
        </UnitContent></WithListingDrafts>
      ) : library.data ? <PictureManager startAll={startAll} plan={plan} manageRooms={manageRooms} library={library} unit={unit} dirty={dirty} setDirty={setDirty} />
        : photoStatus}
    </div>
  </>;
}

export default function UnitOverview({ canManage = false }) {
  const { id } = useParams();
  const { colors } = useTheme().hausin;
  // Keep only the open listing section across unit changes. All property data remounts by ID.
  const listingSection = useState('checklist');
  const [unit, setUnit] = useState(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    setError(false);
    setUnit(null);
    setEditing(false);
    api.get('/api/unit-details/' + encodeURIComponent(id) + (canManage ? '/admin-overview' : '/overview')).then(({ data }) => {
      if (!live) return;
      if (String(data.id) !== id) { setError(true); return; }
      setUnit(data);
    }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [id, revision, canManage]);

  async function afterCardSave() {
    setEditing(false);
    if (!['management', 'listingManagement'].includes(editing)) {
      setRevision(n => n + 1);
      return;
    }
    // Keep the listing tab and unsaved copy mounted when only management changes.
    try {
      const { data } = await api.get('/api/unit-details/' + encodeURIComponent(id) + '/cards/management');
      setUnit(current => current === unit ? { ...current, ...data } : current);
    } catch { setRevision(n => n + 1); }
  }

  return <PageScaffold sectionKey="management" currentPath="/units" withCard>
    <div className="uo" style={{ '--teal': colors.primaryTeal, '--line': colors.border, '--ink': colors.textPrimary,
      '--muted': colors.textSecondary, '--subtle': colors.subtle }}>
      {error ? <Alert severity="error">Unable to load the unit. <Link to="/units">Back to Units</Link></Alert>
        : String(unit?.id) === id && unit ? (canManage ? <ListingDraftStore useRouteGuard={useBlocker} type="unit" id={id} key={id}><Workspace canManage listingSection={listingSection} unit={unit} edit={setEditing} /></ListingDraftStore> : <Workspace canManage={false} key={id} unit={unit} edit={setEditing} />)
        : <CircularProgress aria-label="Loading unit" />}
      {editing && unit && canManage && !['basic','notes'].includes(editing) &&
        <UnitCardDialog unit={unit} listingOnly={editing === 'listingManagement'}
          card={editing === 'listingManagement' ? 'management' : editing} close={() => setEditing(false)}
          saved={afterCardSave} />}
      {unit && ['basic','notes'].includes(editing) && <AppDrawer open title={'Edit ' + unit.unit_name} formId="unit-edit-form"
        onClose={() => setEditing(false)} showActions>
        <UnitEditFormRHF initialSection={editing} unitId={unit.id} onSuccess={() => { setEditing(false); setRevision(n => n + 1); }} />
      </AppDrawer>}
    </div>
  </PageScaffold>;
}
