import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert, Breadcrumbs, Button, CircularProgress, Tab, Tabs, useTheme,
} from '@mui/material';
import {
  CalendarMonth, ChevronRight, EditOutlined,
} from '@mui/icons-material';
import api from '../../api';
import AppDrawer from '../../components/common/AppDrawer';
import UnitEditFormRHF from '../../components/forms/UnitEditFormRHF';
import PageScaffold from '../../components/layout/PageScaffold';
import { usePictures } from './pictureWorkspace';
import { Configuration, useRoomPlan } from './Rooms';
import { ConfigurationCards, Status, Summary } from './OverviewCards';
import UnitCardDialog from './UnitCardDialog';
import { UnitGuide } from '../CondoGuide';
import PictureManager from './PictureManager';
import './UnitOverview.css';

function Workspace({ unit, edit, canManage }) {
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
  const tabs = canManage ? ['Overview', 'Configuration', 'Pictures', 'Airbnb Guide'] : ['Overview'];
  const tabKey = name => name === 'Airbnb Guide' ? 'airbnb' : name.toLowerCase();
  const tab = tabs.find(t => tabKey(t) === params.get('tab')) || 'Overview';
  const planReady = !!plan.data;
  useEffect(() => { setDirty(false); }, [tab]);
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
  return <>
    <header className="uo-card">
      <div className="uo-head">
        <div className="uo-identity">
          <Breadcrumbs separator={<ChevronRight fontSize="small" />} aria-label="Breadcrumb">
            <Link onClick={guardExit} to="/units">Units</Link>
            <h1>{unit.unit_name} <Status value={unit.status} /></h1>
          </Breadcrumbs>
          <span>{[unit.city, unit.condo_name].filter(Boolean).join(' · ') || '—'}</span>
        </div>
        <div className="uo-buttons">
          <Button component={Link} onClick={guardExit} to={'/bookings-timeline/unit/' + unit.id} variant="outlined" startIcon={<CalendarMonth />}>View Calendar</Button>
          {tab === 'Configuration' && <Button disabled={saving || dirty} onClick={() => edit('basic')} variant="outlined" startIcon={<EditOutlined />}>Edit Unit</Button>}
        </div>
      </div>
      <Tabs value={tab} onChange={(_, next) => { setStartAll(false); setTab(next); }} variant="scrollable" scrollButtons="auto" aria-label="Unit sections">
        {tabs.map(name => <Tab key={name} label={name} value={name} id={'unit-tab-' + tabs.indexOf(name)} aria-controls="unit-panel" />)}
      </Tabs>
    </header>
    <div key={tab} id="unit-panel" role="tabpanel" aria-labelledby={'unit-tab-' + tabs.indexOf(tab)}>
      {plan.error && <Alert severity="error">{plan.error}</Alert>}
      {tab === 'Overview' ? (
        <Summary viewTour={() => { setStartAll(false); setTab('Pictures'); }} unit={unit} plan={plan.data} library={canManage ? library : null} viewAll={() => { setStartAll(true); setTab('Pictures'); }} />
      ) : tab === 'Configuration' ? (
        <ConfigurationCards unit={unit} edit={edit} locked={saving || dirty}>
          {plan.data ? <Configuration condoParking={library.data?.condoParking} unitParking={unit.parking} plan={plan} dirty={dirty} setDirty={setDirty} busy={saving} setBusy={setSaving} onSaved={library.refresh} />
            : !plan.error && <CircularProgress aria-label="Loading configuration" />}
        </ConfigurationCards>
      ) : (
        library.data && tab === 'Airbnb Guide' ? <UnitGuide data={library.data} unit={unit} rooms={plan.options} />
          : library.data ? <PictureManager startAll={startAll} plan={plan} manageRooms={manageRooms} library={library} unit={unit} dirty={dirty} setDirty={setDirty} />
          : library.error ? <Alert severity="error" action={<Button onClick={library.refresh}>Retry</Button>}>{library.error}</Alert>
          : <CircularProgress aria-label="Loading pictures" />
      )}
    </div>
  </>;
}

export default function UnitOverview({ canManage = false }) {
  const { id } = useParams();
  const { colors } = useTheme().hausin;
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

  return <PageScaffold sectionKey="management" currentPath="/units" withCard>
    <div className="uo" style={{ '--teal': colors.primaryTeal, '--line': colors.border, '--ink': colors.textPrimary,
      '--muted': colors.textSecondary, '--subtle': colors.subtle }}>
      {error ? <Alert severity="error">Unable to load the unit. <Link to="/units">Back to Units</Link></Alert>
        : String(unit?.id) === id && unit ? <Workspace canManage={canManage} key={id} unit={unit} edit={setEditing} />
        : <CircularProgress aria-label="Loading unit" />}
      {editing && unit && canManage && !['basic','notes'].includes(editing) &&
        <UnitCardDialog unit={unit} card={editing} close={() => setEditing(false)}
          saved={() => { setEditing(false); setRevision(n => n + 1); }} />}
      {unit && ['basic','notes'].includes(editing) && <AppDrawer open title={'Edit ' + unit.unit_name} formId="unit-edit-form"
        onClose={() => setEditing(false)} showActions>
        <UnitEditFormRHF initialSection={editing} unitId={unit.id} onSuccess={() => { setEditing(false); setRevision(n => n + 1); }} />
      </AppDrawer>}
    </div>
  </PageScaffold>;
}
