import React, { useEffect, useState } from 'react';
import TaskListIcon from '../components/cards/TaskListIcon';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Flag from '@mui/icons-material/Flag';
import AddCircleOutline from '@mui/icons-material/AddCircleOutline';
import Snackbar from '@mui/material/Snackbar';
import { ArrowPathIcon, ClockIcon } from '@heroicons/react/24/outline';
import { deadlineLabel } from '../components/cards/DeadlinePill';
import ArrowBack from '@mui/icons-material/ArrowBack';
import Refresh from '@mui/icons-material/Refresh';
import { useTheme } from '@mui/material/styles';
import { Link } from 'react-router-dom';
import { mobilePath } from './mobileRoutes';
import api from '../api';
import TaskDialog from '../pages/myTasks/TaskDialog';
import { useTaskRefresh, endpoint, saveTask, useTaskOptions } from '../pages/myTasks/taskApi';
import { associationOption } from '../pages/myTasks/taskFields';
import { useResumeRefresh, useSnapshot } from './agendaData';
import './HomeTasks.css';

async function fetchTasks(view, signal) {
  const limit = 100;
  const items = [];
  for (let page = 1; ; page++) {
    const { data } = await api.get(endpoint, { params: { view, page, limit }, signal });
    if (!Array.isArray(data?.items)) throw new Error('Invalid task list');
    items.push(...data.items.filter(task => !['completed', 'cancelled'].includes(task.status)));
    if (data.items.length < limit || page * limit >= data.total) {
      // Sort after combining pages so a date split across pages stays together.
      items.sort((a, b) => {
        if (!a.due_date || !b.due_date) return Number(!a.due_date) - Number(!b.due_date);
        return a.due_date.localeCompare(b.due_date)
          || Number(b.priority === 'high') - Number(a.priority === 'high');
      });
      return { ...data, items };
    }
  }
}

function NewTaskEditor(props) {
  const options = useTaskOptions();
  return <TaskDialog {...props} {...options} />;
}

function Editor(props) {
  return props.task.id ? <TaskDialog {...props} mobileEdit options={[]} /> : <NewTaskEditor {...props} />;
}

const filters = { open: 'Todas', overdue: 'Vencidas', today: 'Hoy', ongoing: 'Ongoing' };

export function MobileTasksPage() {
  const { colors } = useTheme().hausin;
  const [version, setVersion] = useState(0);
  const refresh = React.useCallback(() => setVersion(v => v + 1), []);
  useResumeRefresh(refresh);
  return <div className="admin-agenda compact-top mobile-task-page" style={{ '--agenda-teal': colors.primaryTeal, '--agenda-border': colors.border }}>
    <HomeTasks version={version} fullPage />
  </div>;
}

export default function HomeTasks({ version, fullPage = false }) {
  const [view, setView] = useState(fullPage ? 'open' : 'today');
  const sync = useTaskRefresh();
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const { data, error, loading } = useSnapshot(fetchTasks, 'open', version + revision + sync);
  const reload = () => setRevision(n => n + 1);
  const day = data?.business_date;
  const groups = React.useMemo(() => {
    if (!data) return null;
    const open = data.items.filter(task => task.due_date);
    return {
      open,
      overdue: open.filter(task => task.due_date < day),
      today: open.filter(task => task.due_date === day),
      ongoing: open.filter(task => ['in_progress', 'waiting'].includes(task.status)),
    };
  }, [data, day]);
  const items = groups?.[view];
  useEffect(() => {
    if (!day) return;
    const midnight = Date.parse(day + 'T00:00:00-05:00') + 86400000;
    const timer = setTimeout(() => setRevision(n => n + 1), Math.max(60000, midnight - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [day, revision]);

  function select(next) {
    setView(next);
    setMessage('');
  }
  async function save(task, fields) {
    setSaving(true);
    setMessage('');
    try {
      await saveTask(task.id, fields);
      setEditor(null);
      setMessage(!task.id ? 'Tarea creada' : fields.status === 'completed' ? 'Tarea completada' : 'Tarea actualizada');
      reload();
    } finally {
      setSaving(false);
    }
  }

  const filterBar = <div className="mobile-task-filters" role="group" aria-label="Filtrar tareas">
    {Object.entries(fullPage ? filters : { today: 'Hoy', overdue: 'Vencidas', ongoing: 'Ongoing' }).map(([key, label]) =>
      <button key={key} aria-pressed={view === key} onClick={() => select(key)}>
        {label} ({groups?.[key].length ?? '–'})
      </button>)}
  </div>;

  return <section className="agenda-card home-tasks" aria-label="Mis Tareas">
    {fullPage ? <>
      <header>
        <Link to={mobilePath('/')} aria-label="Volver a Inicio"><ArrowBack /></Link>
        <h1>Mis Tareas</h1>
        <button aria-label="Actualizar tareas" disabled={loading} onClick={reload}><Refresh /></button>
      </header>
      {filterBar}
    </> : <div className="home-task-heading">
      <h2><TaskListIcon width={18} height={18} /> Mis Tareas</h2>
      {filterBar}
    </div>}
    <div className="task-list" key={view} role="region" aria-label="Lista de tareas" aria-busy={Boolean(loading)}>
      {error ? <button onClick={reload}>No se pudieron cargar las tareas. Reintentar</button>
        : !data ? <p>Cargando tareas…</p> : !items.length ? <p className="task-empty">
          <CheckCircleOutline aria-hidden="true" />
          {view === 'today' ? 'Sin tareas para hoy' : view === 'overdue' ? 'Sin tareas vencidas' : view === 'ongoing' ? 'Sin tareas en curso' : 'Sin tareas pendientes'}
        </p>
        : items.map(task => {
          const label = associationOption(task)?.label;
          return <div key={task.id} className="task-line">
            <input type="checkbox" checked={false} disabled={saving || loading} aria-label={'Completar ' + task.title}
              onChange={() => save(task, { status: 'completed' }).catch(() => setMessage('No se pudo completar la tarea.'))} />
            <button disabled={saving} onClick={() => setEditor(task)}>
              <span className="home-task-copy">
                <span className="home-task-top">
                  {task.priority === 'high' && <Flag className="home-task-flag" titleAccess="Prioridad alta" />}
                  {task.repeat_rule && <ArrowPathIcon className="home-task-repeat" role="img" aria-hidden="false"
                    aria-label="Tarea recurrente" title="Tarea recurrente" />}
                  <b>{label || task.title}</b>
                  {task.status === 'waiting' && <ClockIcon className="home-task-waiting" strokeWidth={2} role="img" aria-hidden="false"
                    aria-label="En espera de respuesta" title="En espera de respuesta" />}
                  {task.due_date && <time dateTime={task.due_date} data-overdue={task.due_date < day}>
                    {deadlineLabel(Date.parse(task.due_date))}
                  </time>}
                </span>
                <small>{label ? task.title : task.description}</small></span>
              <ChevronRight />
            </button>
          </div>;
        })}
    </div>
    <Snackbar open={Boolean(message)} autoHideDuration={3000} onClose={() => setMessage('')}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
      <div className="task-notice" role="status">{message}</div>
    </Snackbar>
    <div className="task-actions">
      {fullPage && <Link to={mobilePath('/')}><ArrowBack /> Regresar</Link>}
      <button disabled={saving} onClick={() => setEditor({})}><AddCircleOutline /> Nueva Tarea</button>
      {!fullPage && <Link to={mobilePath('/tasks')}>Ver todas <ChevronRight /></Link>}
    </div>
    {editor && <Editor task={editor} saving={saving} onClose={() => setEditor(null)}
      onNoteChanged={reload} onSave={fields => save(editor, fields)} />}
  </section>;
}
