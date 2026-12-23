import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Snackbar } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import api from '../api';
import PageScaffoldTable from '../components/layout/PageScaffoldTable';
import TableLite from '../components/layout/TableLite';
import TaskToolbar from './myTasks/TaskToolbar';
import TaskDialog from './myTasks/TaskDialog';
import taskColumns from './myTasks/taskColumns';
import { useTaskRefresh, endpoint, saveTask, useTaskOptions } from './myTasks/taskApi';

const defaults = { view: 'open', priority: 'all', association: null, q: '' };
const pageSize = 25;

export default function MyTasks() {
  const { colors } = useTheme().hausin;
  const [filters, setFilters] = useState(defaults);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const sync = useTaskRefresh();
  const lastSync = React.useRef(0);
  const [revision, setRevision] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const { options, unitError } = useTaskOptions(attempt);
  const { view, priority, association, q } = filters;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    let active = true;
    const params = { view, page: page + 1, limit: pageSize };
    if (search) params.q = search;
    if (priority !== 'all') params.priority = priority;
    if (association) params.association = association.key;
    const background = lastSync.current !== sync;
    lastSync.current = sync;
    if (!background) setLoading(true);
    setLoadError('');
    api.get(endpoint, { params }).then(({ data: result }) => {
      if (!active) return;
      if (!Array.isArray(result.items)) throw new Error('Invalid task list');
      if (page > 0 && page * pageSize >= result.total) {
        setPage(Math.max(0, Math.ceil(result.total / pageSize) - 1));
        return;
      }
      setData(result);
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setData(null);
      setLoadError('Could not load tasks. Please retry.');
      setLoading(false);
    });
    return () => { active = false; };
  }, [view, priority, association, search, page, revision, attempt, sync]);

  useEffect(() => {
    // Refresh relative labels and counters when the business day changes.
    if (!data?.business_date) return undefined;
    const midnight = Date.parse(data.business_date + 'T00:00:00-05:00') + 86400000;
    const timer = setTimeout(() => setRevision(n => n + 1), Math.max(60000, midnight - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [data]);

  function changeFilters(next) {
    setPage(0);
    setFilters(next || defaults);
    if (!next) setSearch('');
  }

  async function save(fields) {
    setSaving(true);
    try {
      const { data: task } = await saveTask(editor.id, fields);
      setEditor(null);
      setNotice({ message: task.code + (editor.id ? ' updated' : ' created') });
      setRevision(n => n + 1);
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(task, next) {
    if (saving || next === task.status) return;
    if (task.repeat_rule && next === 'cancelled' && task.status !== 'completed') {
      setNotice(null);
      setEditor({ ...task, initialStatus: next });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await api.patch(endpoint + '/' + task.id, { status: next });
      setRevision(n => n + 1);
      if (next === 'completed') {
        setNotice({ message: task.code + ' completed', undo: { ...task, status: next }, previous: task.status });
      }
    } catch (e) {
      setNotice({ error: true, message: e.response?.data?.error || 'Could not update ' + task.code + '. Please try again.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageScaffoldTable title="My Tasks" sectionKey="management" currentPath="/my-tasks" tableToolbar
      stickyHeader={<TaskToolbar filters={filters} onChange={changeFilters} options={options}
        counts={data?.counts} disabled={saving} onNew={() => { setNotice(null); setEditor({}); }}
        onRetry={loadError || unitError ? () => setAttempt(n => n + 1) : undefined} />}>
      {unitError && <Alert severity="warning">{unitError}</Alert>}
      <Box sx={{ display: 'flex', height: '100%', minHeight: 0 }}>
        <TableLite columns={taskColumns({ today: data?.business_date, colors, busy: saving, changeStatus,
          edit: task => { setNotice(null); setEditor(task); } })}
          rows={data?.items || []} height="100%" visualVariant="hausin" showHeaderFilters={false}
          serverPagination page={page} pageSize={pageSize} total={data?.total ?? 0} onPageChange={setPage}
          loading={loading} error={loadError} defaultStringTransform={null}
          emptyText="No tasks match this view." />
      </Box>
      {editor && <TaskDialog onNoteChanged={() => setRevision(n => n + 1)} task={editor} options={options} unitError={unitError}
        saving={saving} onSave={save} onClose={() => setEditor(null)} />}
      <Snackbar open={Boolean(notice)} key={notice?.message} autoHideDuration={6000}
        onClose={(_, reason) => { if (reason !== 'clickaway') setNotice(null); }}>
        <Alert severity={notice?.error ? 'error' : 'success'} onClose={() => setNotice(null)}
          action={notice?.undo && <Button color="inherit" size="small" disabled={saving}
            onClick={() => changeStatus(notice.undo, notice.previous)}>Undo</Button>}>
          {notice?.message}
        </Alert>
      </Snackbar>
    </PageScaffoldTable>
  );
}
