import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, Drawer, IconButton, Paper, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import Close from '@mui/icons-material/Close';
import PersonOutline from '@mui/icons-material/PersonOutline';
import api from '../../api';
import { SERVICE_JOB_STATUS_COLORS } from '../../utils/serviceJobPresentation';
import { formatDateDMY } from '../../utils/formatters';
import { AllocationDialog } from '../forms/AllocationDialog';
import CleaningReviewDrawer from './CleaningReviewDrawer';

const ServiceJobs = lazy(() => import('../../pages/ServiceJobs'));
export const teal = theme => theme.hausin.colors.primaryTeal;
export const assignee = row => row.assignee || (row.assigned_to_id ? `Employee #${row.assigned_to_id}` : 'Unassigned');

export function OperationalPill({ status }) {
  const done = status === 'done';
  return <Chip size="small" label={done ? 'Done' : 'Pending'} sx={{ justifySelf: 'start', fontWeight: 500,
    bgcolor: alpha(SERVICE_JOB_STATUS_COLORS[status] || SERVICE_JOB_STATUS_COLORS.pending, 0.16),
    color: done ? teal : 'warning.dark' }} />;
}

function JobAction({ action, onClose, onSaved }) {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    Promise.all([api.get(`/api/service-jobs/${action.row.id}`),
      action.kind === 'allocate' ? api.get('/api/service-jobs/options') : null])
      .then(([result, options]) => {
        if (live) setContext({ job: result.data.job, categories: options?.data.allocationCategories });
      }).catch(() => { if (live) setError('Could not load the Service Job.'); });
    return () => { live = false; };
  }, [action]);
  if (!context) return <Drawer anchor="right" open onClose={onClose} slotProps={{ paper: { sx: { p: 2 } } }}>
    {error ? <Alert severity="error">{error}</Alert> : 'Loading Service Job…'}<Button onClick={onClose}>Back to review</Button>
  </Drawer>;
  return action.kind === 'allocate'
    ? <AllocationDialog {...context} onClose={onClose} onComplete={(_, warning) => onSaved(warning)} />
    : <Suspense fallback={<span role="status">Loading editor…</span>}><ServiceJobs createOnly initialJob={context.job}
      onClose={onClose} onSaved={() => onSaved()} /></Suspense>;
}

export default function WarningReview({ group, month, company, onSaved, onClose }) {
  const [action, setAction] = useState(null);
  const [lastAllocation, setLastAllocation] = useState(null);
  const [notice, setNotice] = useState('');
  const jobs = group.key === 'services';
  const sorted = [...group.rows].sort((a, b) => Number(a.status !== 'pending') - Number(b.status !== 'pending')
    || String(a.date).localeCompare(String(b.date)) || a.id - b.id);
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01T00:00:00Z'));
  function saved(message) {
    if (action.kind === 'allocate') setLastAllocation(action.row);
    setNotice(message || '');
    setAction(null);
    onSaved();
  }
  if (action?.kind === 'cleaning') return <CleaningReviewDrawer month={month} review={action.review}
    onClose={() => setAction(null)} onPartialSave={onSaved} onSaved={() => saved()} />;
  if (action) return <JobAction action={action} onClose={() => setAction(null)} onSaved={saved} />;

  return <Drawer open anchor="right" onClose={onClose} slotProps={{ paper: { role: 'dialog', 'aria-label': 'Review ' + group.label,
    sx: { width: 540, maxWidth: '100vw' } } }}>
    <Box sx={{ position: 'sticky', top: 0, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', zIndex: 1, px: 2.5, py: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h4">Review {group.label} ({sorted.length})</Typography>
        <IconButton aria-label="Close review" onClick={onClose}><Close /></IconButton>
      </Box><Typography color="text.secondary">{monthLabel} · {company}</Typography>
    </Box>
    <Box sx={{ display: 'grid', gap: 1, p: 2 }}>
      {notice && <Alert severity="warning">{notice}</Alert>}
      {!sorted.length && <Typography role="status">No outstanding {group.label.toLowerCase()}.</Typography>}
      {sorted.map(row => <Paper variant="outlined" key={row.id} sx={{ p: 1.5, borderRadius: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          <strong style={{ overflowWrap: 'anywhere' }}><Box component="span" sx={{ color: teal }}>{row.unit_name || 'Unassigned unit'}</Box></strong>
          <Typography variant="body2" color="text.secondary" noWrap>{formatDateDMY(row.date)}</Typography>
        </Box>
        <Typography sx={{ my: 0.75, overflowWrap: 'anywhere' }}>{row.description}</Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}><PersonOutline fontSize="small" />{assignee(row)}</Box>
        <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <OperationalPill status={row.status} />
          <Typography variant="body2" color="text.secondary">{jobs ? (Number(row.allocated) ? 'Allocated' : 'Not allocated') : (row.report_status === 'needs_review' ? 'Needs review' : 'Not reported')}</Typography>
          <Button size="small" sx={{ ml: 'auto', color: teal }} onClick={() => setAction(jobs ? { kind: 'edit', row }
            : { kind: 'cleaning', review: { id: row.id, city: row.city, kind: 'cleanings', filter: 'all' } })}>
            {jobs ? 'Edit' : 'Review cleaning'}</Button>
          {jobs && row.status === 'done' && <Button variant="contained" size="small" sx={{ bgcolor: teal }}
            onClick={() => setAction({ kind: 'allocate', row })}>Allocate</Button>}
        </Box>
      </Paper>)}
      {lastAllocation && <Button sx={{ color: teal }} onClick={() => setAction({ kind: 'allocate', row: lastAllocation })}>
        Add another allocation · {lastAllocation.unit_name || lastAllocation.description}
      </Button>}
    </Box>
  </Drawer>;
}
