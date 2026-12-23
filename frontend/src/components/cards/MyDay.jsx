import { deadlineLabel } from './DeadlinePill';
import DayList from './DayList';
import { FlagIcon } from '@heroicons/react/24/solid';
import React, { useEffect, useState } from 'react';
import { Button, Snackbar } from '@mui/material';
import { ArrowPathIcon, CalendarDaysIcon, ChatBubbleLeftIcon, ClockIcon, ChevronLeftIcon, ChevronRightIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import DashboardCardHeader from './DashboardCardHeader';
import DashboardAlertCenterCard from './DashboardAlertCenterCard';
import ActivityCard from './ActivityCard';
import DashboardNotificationsCard from './DashboardNotificationsCard';
import api from '../../api';
import { useTaskRefresh, endpoint, saveTask } from '../../pages/myTasks/taskApi';
import { associationOption, statuses } from '../../pages/myTasks/taskFields';
import './MyDay.css';

const noteDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'America/Cancun' });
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

const byPriority = (a, b) => Number(b.priority === 'high') - Number(a.priority === 'high');
const byDate = (a, b) => Number(!a.due_date) - Number(!b.due_date)
  || (a.due_date || '').localeCompare(b.due_date || '');
const oldest = (a, b) => (a.created_at || '').localeCompare(b.created_at || '') || a.id - b.id;
const chronological = (a, b) => byDate(a, b) || byPriority(a, b) || oldest(a, b);
const priorityFirst = (a, b) => byPriority(a, b) || oldest(a, b);
const ongoingOrder = (a, b) => byPriority(a, b) || byDate(a, b) || oldest(a, b);

function TaskList({ today, day, revision, edit }) {
  const [view, setView] = useState('day');
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState(null);
  const sync = useTaskRefresh();
  const [reload, setReload] = useState(0);
  const label = day === today ? 'Today' : short(day);
  useEffect(() => {
    let active = true;
    setError('');
    async function load() {
      const rows = [];
      for (let page = 1; active; page++) {
        const { data } = await api.get(endpoint, { params: { view: 'open', page, limit: 100 } });
        if (!active) return;
        const batch = data.items || [];
        rows.push(...batch);
        if (!batch.length || !data.total || rows.length >= data.total) break;
      }
      if (active) setItems(rows.filter(t => ['pending', 'in_progress', 'waiting'].includes(t.status)));
    }
    load().catch(() => { if (active) setError('Could not load tasks.'); });
    return () => { active = false; };
  }, [today, revision, reload, sync]);

  const open = items || [];
  const late = open.filter(t => t.due_date && t.due_date < today).sort(chronological);
  const selected = open.filter(t => t.due_date === day).sort(priorityFirst);
  const ongoing = open.filter(t => t.status === 'in_progress' || t.status === 'waiting').sort(ongoingOrder);
  const backlog = open.filter(t => t.status === 'pending' && !t.due_date).sort(priorityFirst);
  const groups = { overdue: late, day: selected, ongoing, backlog };
  const total = new Set(Object.values(groups).flat().map(task => task.id)).size;
  const filters = [['overdue', 'Overdue'], ['day', label], ['ongoing', 'Ongoing'], ['backlog', 'Backlog']];
  const rows = groups[view];

  async function complete(task, restore = false) {
    setBusy(true);
    setError('');
    try {
      await saveTask(task.id, { status: restore ? task.status : 'completed' });
      setUndo(restore ? null : task);
      setReload(n => n + 1);
      if (!restore) setItems(rows => rows?.filter(row => row.id !== task.id));
    } catch (e) { setError(e.response?.data?.error || 'Could not update task.'); }
    finally { setBusy(false); }
  }
  const emptyMessages = {
    overdue: 'No overdue tasks.', day: 'No tasks scheduled for this date.',
    backlog: 'No tasks in backlog.', ongoing: 'No ongoing tasks.',
  };
  return <section className="day-panel task-panel">
    <DashboardCardHeader sx={{
      height: 'auto', minHeight: 42, px: 0.5, py: 0.5, gap: 0.25, overflowX: 'auto', whiteSpace: 'nowrap',
      '& button': { minWidth: 0, flexShrink: 0, px: '3px', color: 'inherit', fontSize: 'clamp(11px, 2.7cqi, 12px)' },
      '& button[aria-pressed=true]': { bgcolor: 'rgba(30,111,104,0.14)', fontWeight: 700 },
      '& .task-title': { display: 'inline-flex', alignItems: 'center', px: '3px', fontSize: 'var(--panel-title-size)', fontWeight: 700, gap: 0.5 },
      bgcolor: 'var(--tint)', color: 'var(--teal)',
      '& [role="group"] > button[aria-pressed] + button[aria-pressed]::before': {
        content: '""', position: 'absolute', left: '-4px', height: 14, width: '1px', bgcolor: '#b0cdc9',
      },
    }}>
      <span className="task-title">
        <ListBulletIcon width={15} /><span>My Tasks <small>({items ? total : '–'})</small></span>
      </span>
      <span className="task-filters" role="group" aria-label="Task filters">
        {filters.map(([key, name]) => <Button key={key} size="small" aria-pressed={view === key}
          onClick={() => setView(key)}>
          {name} ({items ? groups[key].length : '–'})
        </Button>)}
      </span>
    </DashboardCardHeader>
    {error && <div role="alert">{error}<Button onClick={() => setReload(n => n + 1)}>Retry</Button></div>}
    {!items && !error && <p>Loading tasks…</p>}
    {items && <DayList key={view}>
      {!rows.length && <p>{emptyMessages[view]}</p>}
      {rows.map(task => <div key={task.id} className="day-task">
        <button className="day-check" disabled={busy} aria-label={'Complete ' + task.title} onClick={() => complete(task)} />
        <button className="day-edit" disabled={busy} onClick={() => edit(task)} title={statuses[task.status]}>
          <span className="task-copy">
            <span className="task-heading">
              <span>
                {task.priority === 'high' && <FlagIcon className="day-flag" width={14} aria-hidden="false" aria-label="High priority" title="High priority" />}
                {task.repeat_rule && <ArrowPathIcon width={14} className="day-repeat" aria-hidden="false"
                  aria-label="Recurring task" title={'Repeats ' + task.repeat_rule} />}
                <strong>{task.title}</strong>
                {associationOption(task)?.label && <> · {associationOption(task).label}</>}
              </span>
              {(task.status === 'waiting' || task.due_date) && <span className="task-timing">
                {task.status === 'waiting' && <ClockIcon width={15} strokeWidth={2} role="img"
                  aria-hidden="false" aria-label="Waiting" title="Waiting" />}
                {task.due_date && <time className="day-due-date" dateTime={task.due_date} data-overdue={task.due_date < today}
                  title={(task.due_date < today ? 'Overdue · ' : '') + task.due_date}>
                  {deadlineLabel(Date.parse(task.due_date))}
                </time>}
              </span>}
            </span>
            {task.description && <small className="task-summary" title={task.description}>{task.description}</small>}
            {task.notes && <small className="task-note" title={task.notes}>
              <ChatBubbleLeftIcon width={13} aria-hidden="false" aria-label="Last note" />
              <span>{task.latest_note_at && <><time dateTime={task.latest_note_at}>
                {noteDate.format(new Date(task.latest_note_at)).replace('Sept', 'Sep').replace(' ', '/').toLowerCase()}
              </time> · </>}{task.notes}</span>
            </small>}
          </span>
          <ChevronRightIcon width={15} />
        </button>
      </div>)}
    </DayList>}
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
