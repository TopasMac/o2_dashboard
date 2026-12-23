import HomeTasks from './HomeTasks';
import React, { useCallback, useEffect, useState } from 'react';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Sync from '@mui/icons-material/Sync';
import Login from '@mui/icons-material/Login';
import Logout from '@mui/icons-material/Logout';
import HandymanOutlined from '@mui/icons-material/HandymanOutlined';
import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import NotificationsNone from '@mui/icons-material/NotificationsNone';
import { useTheme } from '@mui/material/styles';
import api from '../api';
import { NOTIFICATION_POLL_MS } from '../components/notifications/useNotifications';
import DashboardQuickActions from '../components/cards/DashboardQuickActions';
import { Link } from 'react-router-dom';
import { mobilePath } from './mobileRoutes';
import useMobilePayments from './useMobilePayments';
import { activityCity, buildDailyActivity } from './activityModel';
import { AgendaControls, cities } from './AgendaControls';
import { fetchBookings, fetchJobs, useSnapshot, useResumeRefresh } from './agendaData';
import { getTodayYmd } from './calendarModel';
import { AgendaEditor, AgendaEntry } from './AgendaEntries';
import UnitLookup from './UnitLookup';
import './MobileV2Home.css';

const sections = [
  { key: 'turnovers', title: 'Cambios', total: 'Cambios', Icon: Sync },
  { key: 'checkins', title: 'Entradas', total: 'Entradas', Icon: Login },
  { key: 'checkouts', title: 'Salidas', total: 'Salidas', Icon: Logout },
  { key: 'services', title: 'Servicios', total: 'Servicios', Icon: HandymanOutlined },
];

function completedCount(key, groups) {
  const items = groups.flatMap(group => group[key]);
  if (key === 'turnovers') return items.filter(unit => unit.checkOuts.every(({ row }) => row.hk_status === 'done')).length;
  return items.filter(item => (item.row ? item.row.hk_status : item.status) === 'done').length;
}

async function fetchDay(date, signal) {
  const [rows, jobs] = await Promise.all([fetchBookings(date, signal), fetchJobs(date, signal)]);
  const { cityGroups } = buildDailyActivity(rows, date);
  const byCity = new Map(cityGroups.map(group => [group.city, { ...group, services: [...group.cleanings] }]));
  // The arrival and departure tiles include both sides of a turnover.
  for (const group of byCity.values()) {
    for (const unit of group.turnovers) {
      const withUnit = event => ({ ...event, unitId: unit.unitId, unitName: unit.unitName });
      group.checkins.push(...unit.checkIns.map(withUnit));
      group.checkouts.push(...unit.checkOuts.map(withUnit));
    }
  }
  for (const job of jobs) {
    const city = activityCity(job.city);
    if (!byCity.has(city)) byCity.set(city, { city, checkins: [], checkouts: [], turnovers: [], services: [], summary: {} });
    byCity.get(city).services.push(job);
  }
  const order = city => cities.includes(city) ? cities.indexOf(city) : cities.length;
  return [...byCity.values()].sort((a, b) => order(a.city) - order(b.city));
}

async function fetchUnread(_, signal) {
  return (await api.get('/api/notifications', { params: { view: 'active', page: 1, limit: 1 }, signal })).data.unread_count;
}

export default function MobileV2Home() {
  const colors = useTheme().hausin.colors;
  const [date, setDate] = useState(() => getTodayYmd());
  const [city, setCity] = useState('Todos');
  const [expanded, setExpanded] = useState(null);
  const [editor, setEditor] = useState(null);
  const [version, setVersion] = useState(0);
  const activity = useSnapshot(fetchDay, date, version);
  const { items, loading: paymentsLoading, error: paymentsError, retryStates } = useMobilePayments(version);
  const [badgeVersion, setBadgeVersion] = useState(0);
  useEffect(() => {
    const updateBadge = () => {
      if (!document.hidden) setBadgeVersion(v => v + 1);
    };
    const timer = setInterval(updateBadge, NOTIFICATION_POLL_MS);
    document.addEventListener('visibilitychange', updateBadge);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', updateBadge);
    };
  }, []);
  const notifications = useSnapshot(fetchUnread, 'unread', version + badgeVersion);
  const loading = activity.loading || paymentsLoading || (notifications.loading && notifications.data == null);
  const refresh = useCallback(() => {
    setVersion(v => v + 1);
    retryStates();
  }, [retryStates]);
  useResumeRefresh(refresh);
  const groups = (activity.data || []).filter(group => city === 'Todos' || city === group.city);
  const count = key => groups.reduce((sum, group) => sum + group[key].length, 0);
  const totals = Object.fromEntries(sections.map(({ key }) => [key, count(key)]));
  const controls = React.useRef(null);
  React.useLayoutEffect(() => {
    const main = controls.current?.closest('main');
    if (main) main.scrollTop = 0;
  }, [expanded, date, city]);
  const toggleSection = key => setExpanded(current => current === key ? null : key);
  return <div className="admin-agenda admin-home" style={{ '--agenda-teal': colors.primaryTeal, '--agenda-border': colors.border }}>
    <div className="home-activity">
      <div ref={controls} className={expanded ? 'agenda-controls pinned' : 'agenda-controls'}>
        <AgendaControls today={getTodayYmd()} title="Inicio" refreshLabel="Actualizar inicio" date={date} setDate={setDate} city={city} setCity={setCity}
          loading={loading} refresh={refresh} sections={sections} activeSection={expanded} toggleSection={toggleSection} totals={activity.data ? totals : {}} />
      </div>
      {activity.error && <p role="alert">No se pudo actualizar la agenda.</p>}
      {expanded && <div className="agenda-card">{sections.filter(section => section.key === expanded).map(({ key, title, Icon }) => <section className="agenda-section" key={key}>
        <button aria-expanded onClick={() => toggleSection(key)}>
          <Icon className={key} />{title} <span>({activity.data ? count(key) : '–'})</span>
          {key !== 'checkins' && <small className="agenda-progress">{activity.data ? completedCount(key, groups) + '/' + count(key) : '–'}</small>}
          <ExpandMore /></button>
        <div className="agenda-details">{groups.filter(g => g[key].length).map(group =>
          <div key={group.city}>{city === 'Todos' && <h3>{group.city} ({group[key].length})</h3>}
            {group[key].map(item => <AgendaEntry type={key} key={(item.row ? 'row' : 'group') + (item.bookingId ?? item.id ?? item.unitId ?? item.unitName)}
              item={item} edit={setEditor} />)}</div>)}
          {activity.data && !count(key) && <small>Sin actividad</small>}</div>
      </section>)}</div>}
    </div>
    <HomeTasks version={version} />
    <DashboardQuickActions mobile isAdmin onSaved={refresh} />
    <UnitLookup version={version} />
    <div className="agenda-shortcuts agenda-card">
      <Link to={mobilePath('/payments')}><AccountBalanceWalletOutlined />Pagos<b>{items?.length ?? '–'}</b></Link>
      <Link to={mobilePath('/notifications')}><NotificationsNone />Notificaciones<b>{notifications.data ?? '–'}</b></Link>
    </div>
    {(paymentsError || notifications.error) && <p role="alert">No se pudieron actualizar todos los contadores.</p>}
    <AgendaEditor editor={editor} close={saved => { setEditor(null); if (saved) refresh(); }} />
  </div>;
}
