import DeadlinePill, { deadlineLabel } from './DeadlinePill';
import DayList from './DayList';
import { FlagIcon } from '@heroicons/react/24/solid';
import React, { useEffect, useState } from 'react';
import { Button, Snackbar } from '@mui/material';
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import DashboardCardHeader from './DashboardCardHeader';
import DashboardAlertCenterCard from './DashboardAlertCenterCard';
import ActivityCard from './ActivityCard';
import DashboardNotificationsCard from './DashboardNotificationsCard';
import api from '../../api';
import { endpoint, saveTask } from '../../pages/myTasks/taskApi';
import { associationOption } from '../../pages/myTasks/taskFields';
import './MyDay.css';

const todayKey = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Cancun' });
const shift = (key, n) => new Date(Date.parse(key) + n * 86400000).toISOString().slice(0, 10);
const short = key => new Date(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('Sept', 'Sep');
const weekdays = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];

function DayHeader({ today, day, start, select, setAlertHost }) {
  const min = shift(today, -5), max = shift(today, 7);
  return <DashboardCardHeader sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr auto', lg: 'auto auto 1fr' }, columnGap: { xs: 1, lg: 3 }, rowGap: 1, height: 'auto', py: 0.5 }}>
    <span className="day-title"><CalendarDaysIcon width={22} />My Day</span>
    <span className="day-nav">
      <button aria-label="Previous day" disabled={day === min} onClick={() => select(shift(day, -1))}><ChevronLeftIcon width={17} /></button>
      {Array.from({ length: 5 }, (_, i) => {
        const key = shift(start, i);
        return <button key={key} aria-pressed={day === key} aria-label={key} title={short(key)} onClick={() => select(key)}>
          <small>{weekdays[new Date(key).getUTCDay()]}</small>{Number(key.slice(-2))}
        </button>;
      })}
      <button aria-label="Next day" disabled={day === max} onClick={() => select(shift(day, 1))}><ChevronRightIcon width={17} /></button>
      <button aria-label="Go to today" title="Go to today" disabled={day === today} onClick={() => select(today)}>
        <CalendarDaysIcon width={20} />
      </button>
      <span className="day-month">
        {new Date(day).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
      </span>
    </span>
    <span className="day-alerts" ref={setAlertHost} />
  </DashboardCardHeader>;
}

function TaskList({ today, day, revision, edit }) {
  const [undated, setUndated] = useState(false);
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState(null);
  const [reload, setReload] = useState(0);
  const label = day === today ? 'Today' : short(day);
  useEffect(() => {
    let active = true;
    setItems(null);
    setError('');
    async function load() {
      const rows = [];
      // Open tasks arrive in due-date order, with undated tasks last.
      for (let page = 1; active; page++) {
        const { data } = await api.get(endpoint, { params: { view: undated ? 'no_due_date' : 'open', page, limit: 25 } });
        if (!active) return;
        const batch = data.items || [];
        rows.push(...batch);
        const last = batch[batch.length - 1];
        if (!last || !data.total || rows.length >= data.total || (!undated && (!last.due_date || last.due_date > shift(today, 7)))) break;
      }
      if (active) setItems(rows.filter(t => ['pending', 'in_progress'].includes(t.status)));
    }
    load().catch(() => { if (active) setError('Could not load tasks.'); });
    return () => { active = false; };
  }, [today, revision, reload, undated]);

  async function complete(task, restore = false) {
    setBusy(true);
    setError('');
    try {
      await saveTask(task.id, { status: restore ? task.status : 'completed' });
      setUndo(restore ? null : task);
      if (restore) setReload(n => n + 1);
      else setItems(rows => rows?.filter(row => row.id !== task.id));
    } catch { setError('Could not update task.'); }
    finally { setBusy(false); }
  }
  function group(title, rows, late = false) {
    if (!undated) rows.sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high'));
    return <DayList title={title} count={rows.length} overdue={late}>
        {!rows.length && !late && <p>{undated ? 'No undated tasks.' : 'No tasks due on this date.'}</p>}
        {rows.map(task => <div key={task.id} className="day-task">
          <button className="day-check" disabled={busy} aria-label={'Complete ' + task.title} onClick={() => complete(task)} />
          <button className="day-edit" disabled={busy} onClick={() => edit(task)}>
            <span title={late ? 'Due ' + short(task.due_date) : undefined}>
              {task.priority === 'high' && <FlagIcon className="day-flag" width={14} aria-hidden="false" aria-label="High priority" title="High priority" />}
              <strong>{task.title}</strong>
              {task.association && <> · {associationOption(task)?.label}</>}
              {task.description && <small>{task.description}</small>}
            </span>
            {late && <DeadlinePill state="overdue">{deadlineLabel(Date.parse(task.due_date))}</DeadlinePill>}
            <ChevronRightIcon width={15} />
          </button>
        </div>)}
      </DayList>;
  }
  return <section className="day-panel">
    <h3><ListBulletIcon width={19} />My Tasks<span className="day-toggle">
      <button aria-pressed={!undated} onClick={() => setUndated(false)}>{label}</button>
      <button aria-pressed={undated} onClick={() => setUndated(true)}>Undated</button>
    </span></h3>
    {error && <div role="alert">{error}<Button onClick={() => setReload(n => n + 1)}>Retry</Button></div>}
    {!items && !error && <p>Loading tasks…</p>}
    {items && (undated ? group('Undated', items.filter(t => !t.due_date)) : <>
      {group('Overdue', items.filter(t => t.due_date && t.due_date < today && t.due_date !== day), true)}
      {group(label, items.filter(t => t.due_date === day))}
    </>)}
    <Snackbar open={Boolean(undo)} key={undo?.id} message={undo?.code + ' completed'} autoHideDuration={6000}
      onClose={() => setUndo(null)} action={<Button disabled={busy} color="inherit" onClick={() => complete(undo, true)}>Undo</Button>} />
  </section>;
}

export default function MyDay({ refreshKey, revision, edit, showAirbnbReviews }) {
  const [today, setToday] = useState(todayKey);
  const [day, setDay] = useState(today);
  const [start, setStart] = useState(() => shift(today, -1));
  const [alertHost, setAlertHost] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => {
      const next = todayKey();
      if (next !== today) { setToday(next); setDay(next); setStart(shift(next, -1)); }
    }, 30000);
    return () => clearInterval(timer);
  }, [today]);
  function select(key) {
    if (!key || key < shift(today, -5) || key > shift(today, 7)) return;
    setDay(key);
    if (key === today || key < start || key > shift(start, 4)) {
      setStart(shift(today, key < shift(today, -1) ? -5 : key > shift(today, 3) ? 3 : -1));
    }
  }
  return <div className="day-layout">
    <section className="day-workspace">
      <DayHeader {...{ today, day, start, select, setAlertHost }} />
      <div className="day-panels">
        <section className="day-panel day-agenda">
          <ActivityCard homepage showServiceJobs refreshKey={refreshKey} selectedDate={day} startDate={start} />
        </section>
        <TaskList {...{ today, day, revision, edit }} />
        <div className="day-sidebar">
          <DashboardAlertCenterCard homepage myDay alertHost={alertHost} showAirbnbReviews={showAirbnbReviews} refreshKey={refreshKey} />
          <DashboardNotificationsCard threeRows />
        </div>
      </div>
    </section>
  </div>;
}
