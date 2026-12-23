import React, { useCallback, useMemo, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import Logout from '@mui/icons-material/Logout';
import Login from '@mui/icons-material/Login';
import Sync from '@mui/icons-material/Sync';
import CleaningServices from '@mui/icons-material/CleaningServices';
import HandymanOutlined from '@mui/icons-material/HandymanOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import api from '../api';
import { getTodayYmd } from './calendarModel';
import { activityCity, buildDailyActivity, isCancelledCleaning } from './activityModel';
import { AgendaControls, cities } from './AgendaControls';
import { fetchBookings, fetchJobs, useSnapshot, useResumeRefresh } from './agendaData';
import { AgendaEditor, AgendaEntry } from './AgendaEntries';
import { UnitInformation } from './UnitLookup';
import { normalizeUnit } from './unitsModel';
import './MobileV2Home.css';

const turnovers = { key: 'turnovers', title: 'Cambios', total: 'Cambios', Icon: Sync };
const cleanings = { key: 'cleanings', title: 'Otras salidas', total: 'Limpiezas', Icon: CleaningServices };
const arrivals = { key: 'checkins', title: 'Entradas', total: 'Entradas', Icon: Login };
const services = { key: 'services', title: 'Servicios', total: 'Servicios', Icon: HandymanOutlined };
const cleanerSections = [turnovers, cleanings, services];
const adminSections = [turnovers, { ...cleanings, title: 'Salidas', total: 'Salidas', Icon: Logout, iconClass: 'checkouts' }, arrivals, services];
const empty = [];
const complete = item => item.status === 'done';
const progress = items => items.filter(complete).length + '/' + items.length;
function workOrder(a, b) {
  const rank = item => item.status === 'cancelled' ? 2 : Number(complete(item));
  return rank(a) - rank(b) || a.unitName.localeCompare(b.unitName, 'es', { numeric: true });
}

function buildWork(rows, jobs, date, cleanerView) {
  const groups = new Map();
  function group(cityName) {
    const city = activityCity(cityName);
    if (!groups.has(city)) groups.set(city, { city, turnovers: [], cleanings: [], checkins: [], services: [], allCleanings: [], departures: 0, arrivals: 0 });
    return groups.get(city);
  }
  const turnoverCleanings = new Set();
  for (const day of buildDailyActivity(rows, date).cityGroups) {
    if (!cleanerView) {
      const city = group(day.city);
      city.checkins = day.checkins;
      city.departures = day.summary.checkOuts;
      city.arrivals = day.summary.checkIns;
    }
    for (const checkout of day.checkouts) {
      if (isCancelledCleaning(checkout.row)) {
        if (!cleanerView) group(day.city).cleanings.push({ ...checkout, withoutCleaning: true });
      } else if (cleanerView) {
        if (!checkout.row.hk_cleaning_id) {
          group(day.city).cleanings.push({ ...checkout, id: 'checkout-' + checkout.bookingId, awaitingCleaning: true });
        }
      }
    }
    for (const unit of day.turnovers) {
      const active = unit.checkOuts.filter(({ row }) => !isCancelledCleaning(row));
      if (cleanerView && !active.length) continue;
      const done = active.every(({ row }) => row.hk_status === 'done');
      group(day.city).turnovers.push({ ...unit, checkOuts: cleanerView ? active : unit.checkOuts, withoutCleaning: !active.length, status: done ? 'done' : 'pending' });
      unit.checkOuts.forEach(({ row }) => turnoverCleanings.add(row.hk_cleaning_id));
    }
  }
  const seen = new Set();
  for (const row of rows) {
    const id = row.hk_cleaning_id;
    if (!id || seen.has(id) || isCancelledCleaning(row)) continue;
    if (!(row.event_check_out && row.check_out === date) && !(row.event_cleaning_only && row.service_date === date)) continue;
    seen.add(id);
    const city = group(row.city || row.unitCity);
    const item = { id, unitId: row.unit_id, unitName: row.unit_name || 'Unidad', status: row.hk_status, row };
    city.allCleanings.push(item);
    if (!turnoverCleanings.has(id)) city.cleanings.push(item);
  }
  for (const job of jobs) {
    if (job.scheduledDate === date) group(job.city).services.push(job);
  }
  for (const city of groups.values()) {
    adminSections.forEach(({ key }) => city[key].sort(workOrder));
  }
  const rank = name => cities.includes(name) ? cities.indexOf(name) : cities.length;
  return [...groups.values()].sort((a, b) => rank(a.city) - rank(b.city));
}

async function fetchUnit(item, signal) {
  const { data } = await api.get('/api/mobile/units-access', { params: { unitId: item.unitId }, signal });
  if (data.length) return normalizeUnit(data[0]);

  // Historical scheduled work can refer to units outside the active directory.
  // Use the same authorized day records that supply the original agenda's key.
  const row = item.row || item.checkOuts?.[0]?.row;
  if (row) return normalizeUnit({ ...row, id: item.unitId });
  const response = await api.get('/api/mobile/service-jobs', { params: { date: item.scheduledDate }, signal });
  const job = response.data.jobs.find(candidate => candidate.id === item.id && candidate.unitId === item.unitId);
  return job?.access ? { ...job.access, unitName: job.unitName, city: job.city, status: '' } : null;
}
function UnitDialog({ item, close }) {
  const colors = useTheme().hausin.colors;
  const unit = useSnapshot(fetchUnit, item, 0);
  return <Dialog open fullWidth maxWidth="xs" onClose={close} aria-labelledby="work-unit-title">
    <DialogTitle id="work-unit-title">Información de unidad</DialogTitle>
    <DialogContent><div className="admin-agenda" style={{ '--agenda-teal': colors.primaryTeal, '--agenda-border': colors.border }}>{unit.data ? <UnitInformation unit={unit.data} /> :
      <p role="status">{unit.loading ? 'Cargando información…' : 'Información no disponible.'}</p>}</div></DialogContent>
    <DialogActions><Button onClick={close}>Cerrar</Button></DialogActions>
  </Dialog>;
}

export default function AdminWorkAgenda() {
  return <WorkAgenda />;
}

export function WorkAgenda({ loadBookings = fetchBookings, loadJobs = fetchJobs, CleanerDialogs, showCities = true }) {
  const colors = useTheme().hausin.colors;
  const [date, setDate] = useState(() => getTodayYmd());
  const [city, setCity] = useState('Todas');
  const controls = React.useRef(null);
  React.useLayoutEffect(() => {
    const main = controls.current?.closest('main');
    if (main) main.scrollTop = 0;
  }, [date, city]);
  const [collapsed, setCollapsed] = useState({});
  const [editor, setEditor] = useState(null);
  const [unit, setUnit] = useState(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  useResumeRefresh(refresh);
  const sections = CleanerDialogs ? cleanerSections : adminSections;
  const bookings = useSnapshot(loadBookings, date, version);
  const jobs = useSnapshot(loadJobs, date, version);
  const groups = useMemo(() => buildWork(bookings.data || empty, jobs.data || empty, date, Boolean(CleanerDialogs))
    .filter(g => city === 'Todas' || g.city === city), [bookings.data, jobs.data, date, city, CleanerDialogs]);
  const totals = {
    checkins: bookings.data && groups.reduce((sum, g) => sum + g.arrivals, 0),
    turnovers: bookings.data && groups.flatMap(g => g.turnovers).length,
    cleanings: bookings.data && (CleanerDialogs ? progress(groups.flatMap(g => g.allCleanings)) : groups.reduce((sum, g) => sum + g.departures, 0)),
    services: jobs.data && progress(groups.flatMap(g => g.services)),
  };
  return <div className="admin-agenda work-agenda" style={{ '--agenda-teal': colors.primaryTeal, '--agenda-border': colors.border }}>
    <div ref={controls} className="agenda-controls pinned">
      <AgendaControls today={getTodayYmd()} title={CleanerDialogs ? 'Mi agenda' : 'Agenda'} refreshLabel="Actualizar agenda" date={date} setDate={setDate} city={city} setCity={showCities ? setCity : undefined}
        allCities="Todas" refresh={refresh} loading={bookings.loading || jobs.loading} sections={sections} totals={totals} />
    </div>
    {bookings.error && <p role="alert">No se pudieron actualizar las limpiezas.</p>}
    {jobs.error && <p role="alert">No se pudieron actualizar los servicios.</p>}
    {sections.map(({ key, title, Icon, iconClass = key }) => {
      const items = groups.flatMap(g => g[key]);
      const available = key === 'services' ? jobs.data : bookings.data;
      return <section aria-label={title} className="agenda-card agenda-section" key={key}>
        <button aria-expanded={!collapsed[key]} onClick={() => setCollapsed(v => ({ ...v, [key]: !v[key] }))}>
          <Icon className={iconClass} />{title} <span>({available ? items.length : '–'})</span>
          {(key === 'cleanings' || key === 'services' || (key === 'turnovers' && !CleanerDialogs)) && <small className="agenda-progress">{available ? progress(items.filter(item => !item.awaitingCleaning && !item.withoutCleaning)) : '–'}</small>}<ExpandMore /></button>
        {!collapsed[key] && <div className="agenda-details">{groups.filter(g => g[key].length).map(g => <div key={g.city}>
          {!CleanerDialogs && city === 'Todas' && <h3>{g.city} ({g[key].length})</h3>}
          {g[key].map(item => <AgendaEntry key={item.bookingId ?? item.id ?? item.unitId ?? item.unitName} worker={Boolean(CleanerDialogs)} type={key} item={item} edit={setEditor} openUnit={setUnit} />)}
        </div>)}{available && !items.length && <small>Sin actividad</small>}</div>}
      </section>;
    })}
    {CleanerDialogs ? <CleanerDialogs editor={editor} unit={unit} date={date} closeUnit={() => setUnit(null)}
      close={saved => { setEditor(null); if (saved) refresh(); }} /> : <><AgendaEditor editor={editor} close={saved => { setEditor(null); if (saved) refresh(); }} />
    {unit != null && <UnitDialog item={unit} close={() => setUnit(null)} />}</>}
  </div>;
}
