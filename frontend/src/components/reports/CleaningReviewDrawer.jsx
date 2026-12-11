import { SERVICE_JOB_BILL_TO, isShuttleAllocation } from '../../utils/serviceJobBilling';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Divider, Drawer, Dialog, DialogTitle, DialogContent, DialogActions, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import api from '../../api';
import ServiceReviewTable, { reviewDate } from './ServiceReviewTable';
import CompactCleaningReviewTable from './CompactCleaningReviewTable';
import HKTransactionNewFormRHF from '../forms/HKTransactionNewFormRHF';

const money = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value ?? 0));
const normal = (value) => String(value ?? '').trim().toLowerCase();

export function matchesCleaningReview(row, review, month) {
  const status = normal(row.status);
  if (review.id != null) {
    if (String(row.id) !== String(review.id)) return false;
    if (review.kind === 'cleanings') return status !== 'cancelled' && (review.reported || normal(row.report_status) !== 'reported');
  }
  if (review.kind === 'services') {
    return normal(row.unit?.city) === normal(review.city) && row.scheduledDate?.slice(0, 7) === month
      && (review.filter === 'all' ? status === 'pending' || (status === 'done' && !row.allocations?.length) : review.filter === 'jobs_pending' ? status === 'pending' : status === 'done' && !row.allocations?.length);
  }
  return normal(row.city) === normal(review.city) && row.service_date?.slice(0, 7) === month
    && (month < '2026-12' || ['checkout', 'owner'].includes(normal(row.cleaning_type)))
    && normal(row.report_status) !== 'reported'
    && (review.filter === 'all' ? ['pending', 'done'].includes(status) : status === (review.filter === 'pending' ? 'pending' : 'done'));
}

export default function CleaningReviewDrawer({ review, month, onClose, onSaved, onPartialSave = onSaved }) {
  const [dirtyRows, setDirtyRows] = useState({});
  const [discardAction, setDiscardAction] = useState(null);
  const onDirtyChange = useCallback((id, dirty) => setDirtyRows((previous) => {
    if (Boolean(previous[id]) === dirty) return previous;
    const next = { ...previous };
    if (dirty) next[id] = true; else delete next[id];
    return next;
  }), []);
  function requestAction(action) {
    if (saving) return;
    if (Object.keys(dirtyRows).length) setDiscardAction(action);
    else if (action === 'close') onClose();
    else setReload((value) => value + 1);
  }
  function discardChanges() {
    setDirtyRows({});
    const action = discardAction;
    setDiscardAction(null);
    if (action === 'close') onClose(); else setReload((value) => value + 1);
  }
  const retainedServiceIds = useRef(new Set());
  const [selectedLine, setSelectedLine] = useState(null);
  const [rows, setRows] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [requestKey, setRequestKey] = useState('');
  const services = review.kind === 'services';

  useEffect(() => {
    let current = true;
    setLoading(true);
    setRows([]);
    setError('');
    setSelected(null);
    const request = services
      ? Promise.all([api.get(review.id ? `/api/service-jobs/${review.id}` : '/api/service-jobs'), api.get('/api/service-jobs/options')])
      : Promise.all([api.get('/api/hk-reconcile/review', { params: { month, city: review.city } })]);
    request.then(([list, options]) => {
      if (!current) return;
      const source = services ? (review.id ? [list.data.job] : list.data.jobs) : list.data.data;
      if (!Array.isArray(source)) throw new Error('Unexpected review response.');
      setRows(source.filter((row) => matchesCleaningReview(row, review, month) || (services && retainedServiceIds.current.has(row.id) && normal(row.unit?.city) === normal(review.city) && row.scheduledDate?.slice(0, 7) === month && row.status === 'done')).sort((a, b) =>
        String(a.service_date || a.scheduledDate).localeCompare(String(b.service_date || b.scheduledDate)) || a.id - b.id));
      setCategories(options?.data?.allocationCategories ?? []);
    }).catch((err) => {
      if (current) setError(err.response?.status === 403 ? 'You do not have permission to review this work.' : 'Could not load review records. Close and reopen the drawer to retry.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [services, review, month, reload]);

  function choose(row) {
    setSelected(row);
    setSelectedLine(null);
    setError('');
    setNotice('');
    setRequestKey(services ? crypto.randomUUID() : '');
    setForm({ cleaning_cost: row.cleaning_cost ?? '0', laundry_cost: row.laundry_cost ?? '0', notes: row.notes ?? '', description: row.description ?? '', scheduledDate: row.scheduledDate ?? '' });
  }
  function openAllocation(job, line = null) {
    choose(job);
    setSelectedLine(line);
  }
  async function updateServiceStatus(job, status) {
    if (saving || status === job.status) return;
    setSaving(true); setError('');
    try {
      await api.patch(`/api/service-jobs/${job.id}`, { status });
      finished();
    } catch (err) { setError(err.response?.data?.error || 'Could not change service status.'); setSaving(false); }
  }
  function finished() {
    setSaving(false);
    setSelected(null);
    setReload((value) => value + 1);
    onSaved?.();
  }
  async function saveInlineCleaning(row, draft) {
    if (saving) return;
    setSaving(true); setError('');
    let completed = false;
    try {
      for (const key of ['cleaning_cost', 'laundry_cost']) {
        if (draft[key] === '' || !Number.isFinite(Number(draft[key])) || Number(draft[key]) < 0) throw new Error('Enter valid non-negative Paid and Laundry amounts.');
      }
      if (row.status !== 'done' && draft.status !== 'pending') {
        const response = await api.post(`/api/hk-cleanings/${row.id}/mark-done`, {});
        completed = true;
        if (response.data?.warning) setNotice(response.data.warning);
      }
      if (row.city === 'Tulum' && row.status !== 'done' && draft.status === 'pending') {
        throw new Error('Mark this cleaning Not reported (Done) or Reported before saving costs.');
      }
      const query = new URLSearchParams({ month, city: review.city });
      await api.put(`/api/hk-reconcile/${row.id}?${query}`, {
        month, city: review.city, unit_id: row.unit_id, service_date: row.service_date,
        cleaning_cost: draft.cleaning_cost, laundry_cost: draft.laundry_cost, notes: draft.notes,
        report_status: draft.status === 'reported' ? 'reported' : 'pending',
      });
      onDirtyChange(row.id, false);
      setRows((previous) => previous.flatMap((item) => {
        if (item.id !== row.id) return [item];
        if (draft.status === 'reported') return [];
        return [{ ...item, cleaning_cost: draft.cleaning_cost, laundry_cost: draft.laundry_cost,
          notes: draft.notes, status: draft.status === 'done' ? 'done' : item.status,
          report_status: 'pending', total_cost: String(Number(draft.cleaning_cost) + Number(draft.laundry_cost)) }];
      }));
      setSaving(false);
      onSaved?.();
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || err.message || 'Could not save cleaning.');
      if (completed) {
        setRows((previous) => previous.map((item) => item.id === row.id ? { ...item, status: 'done' } : item));
        onPartialSave?.();
      }
      setSaving(false);
    }
  }
  async function saveCleaning(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError('');
    try {
      if (review.filter === 'pending') {
        const response = await api.post(`/api/hk-cleanings/${selected.id}/mark-done`, {});
        if (response.data?.warning) setNotice(response.data.warning);
      } else {
        const query = new URLSearchParams({ month, city: review.city });
        await api.put(`/api/hk-reconcile/${selected.id}?${query}`, {
          month, city: review.city, unit_id: selected.unit_id, service_date: selected.service_date,
          cleaning_cost: form.cleaning_cost, laundry_cost: form.laundry_cost, notes: form.notes, report_status: 'reported',
        });
      }
      finished();
    } catch (err) { setError(err.response?.data?.message || err.response?.data?.error || 'Could not save cleaning.'); setSaving(false); }
  }
  async function saveService(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError('');
    try {
      await api.patch(`/api/service-jobs/${selected.id}`, { status: 'done', description: form.description, scheduledDate: form.scheduledDate, notes: form.notes });
      finished();
    } catch (err) { setError(err.response?.data?.error || 'Could not save service.'); setSaving(false); }
  }
  async function allocate(values) {
    if (saving) return null;
    setSaving(true); setError('');
    try {
      const response = await api.put(`/api/service-jobs/${selected.id}/allocations`, { ...values, requestKey, allocationId: selectedLine?.id });
      if (!response.data?.allocation?.id) throw new Error('Unexpected allocation response.');
      retainedServiceIds.current.add(selected.id);
      return response.data.allocation;
    } catch (err) { setError(err.response?.data?.error || 'Could not allocate service.'); setSaving(false); return null; }
  }
  const field = (name) => ({ value: form[name], onChange: (event) => setForm((previous) => ({ ...previous, [name]: event.target.value })) });
  const shuttleAllocation = isShuttleAllocation(selected, selectedLine);
  const cityLabel = review.city === 'Playa del Carmen' ? 'Playa' : review.city;
  const title = `Review ${cityLabel} ${services ? 'Services' : 'Cleanings'}`;
  return (
    <Drawer anchor="right" open onClose={() => requestAction('close')} slotProps={{ paper: { sx: { width: { xs: '100%', sm: services ? 840 : 780 }, maxWidth: '100vw' }, role: 'dialog', 'aria-label': title } }}>
      <Stack spacing={2} sx={{ p: 3 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 2 }}>
          <Box><Typography variant="h6">{title}</Typography><Typography variant="body2" color="text.secondary">{month}</Typography></Box>
          <Button onClick={() => requestAction('close')} disabled={saving}>Close</Button>
        </Box>
        {notice && <Alert severity="warning">{notice}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {loading ? <CircularProgress aria-label="Loading review records" /> : !selected ? (
          <>
            {!error && rows.length === 0 && <Typography>No records to review.</Typography>}
            {!services && review.filter === 'all' && rows.length > 0 && <CompactCleaningReviewTable rows={rows} saving={saving} onSave={saveInlineCleaning} onDirtyChange={onDirtyChange} />}
            {services && rows.length > 0 && <ServiceReviewTable rows={rows} saving={saving} onOpen={choose} onStatus={updateServiceStatus} onAllocate={openAllocation} />}
            {!services && review.filter !== 'all' && rows.length > 0 && <Table size="small" aria-label="Review records" sx={{ tableLayout: 'fixed', '& th, & td': { px: 1, py: 1, fontSize: 12, overflowWrap: 'anywhere' } }}>
              <TableHead><TableRow><TableCell>Date / Unit</TableCell><TableCell>Type</TableCell><TableCell align="right">Charged / Paid / Balance</TableCell>{services && <TableCell>Status</TableCell>}</TableRow></TableHead>
              <TableBody>{rows.map((row) => {
                const charged = row.charged_cost;
                const paid = row.total_cost;
                return <TableRow key={row.id}>
                  <TableCell><Button onClick={() => choose(row)} sx={{ textTransform: 'none', p: 0 }}>{row.unit_name || row.unit?.name || `#${row.unit_id}`}</Button><Typography variant="caption" display="block">{reviewDate(row.service_date || row.scheduledDate)}</Typography></TableCell>
                  <TableCell>{row.cleaning_type || row.description}<Typography variant="caption" display="block">{row.provider?.name}</Typography></TableCell>
                  <TableCell align="right">{services ? 'Not allocated' : <>{money(charged)} / {money(paid)}<Typography variant="caption" display="block">{money(Number(charged) - Number(paid))}</Typography></>}</TableCell>
                  {services && <TableCell><Typography variant="caption" display="block">{row.status === 'pending' ? 'Pending' : 'Not allocated'}</Typography><Button size="small" onClick={() => choose(row)}>{row.status === 'pending' ? 'Review' : 'Allocate'}</Button></TableCell>}
                </TableRow>;
              })}</TableBody>
            </Table>}
          </>
        ) : (
          <>
            <Button onClick={() => setSelected(null)} disabled={saving} sx={{ alignSelf: 'start' }}>Back to list</Button>
            <Typography fontWeight={600}>{selected.unit_name || selected.unit?.name} · {reviewDate(selected.service_date || selected.scheduledDate)}</Typography>
            <Divider />
            {services && (review.filter === 'jobs_done_unallocated' || (review.filter === 'all' && selected.status === 'done')) ? (
              <HKTransactionNewFormRHF
                key={`${selected.id}-${selectedLine?.id || 'new'}`} formId="review-service-allocation" serviceJobAllocation showInlineActions attachmentSlots={2 - (selectedLine?.attachmentCount ?? 0)}
                unitOptions={[{ ...selected.unit, unitName: selected.unit.name }]} categoryOptions={shuttleAllocation ? [selected.category] : categories}
                shuttleJobId={shuttleAllocation ? selected.id : null}
                initialValues={{ jobCategoryId: selected.category.id, date: selected.scheduledDate, unitId: selected.unit.id, city: selected.unit.city, description: selected.description, categoryId: selected.category.id, allocationTarget: SERVICE_JOB_BILL_TO[selected.bill_to] || 'Client', ...selectedLine, comments: selectedLine?.notes }}
                onSubmit={allocate} onSubmitComplete={finished}
                onUploadError={() => { setNotice('Allocation saved, but an attachment failed. Use Service Jobs to retry the attachment.'); finished(); }}
              />
            ) : (
              <Stack component="form" spacing={2} onSubmit={services ? saveService : saveCleaning}>
                {services ? <>
                  <TextField label="Scheduled Date" type="date" required {...field('scheduledDate')} slotProps={{ inputLabel: { shrink: true } }} />
                  <TextField label="Description" required {...field('description')} />
                </> : review.filter === 'done_unreported' ? <>
                  <Typography>Charged: {money(selected.charged_cost)}</Typography>
                  <TextField label="Cleaning cost" type="number" required {...field('cleaning_cost')} slotProps={{ htmlInput: { min: 0, step: '0.01' } }} />
                  <TextField label="Laundry cost" type="number" required {...field('laundry_cost')} slotProps={{ htmlInput: { min: 0, step: '0.01' } }} />
                </> : <Typography>Mark this cleaning Done only after the work has been completed.</Typography>}
                {(services || review.filter === 'done_unreported') && <TextField label="Notes" multiline {...field('notes')} />}
                <Button variant="contained" type="submit" disabled={saving}>{saving ? 'Saving…' : review.filter === 'done_unreported' ? 'Save and mark Reported' : 'Mark Done'}</Button>
              </Stack>
            )}
          </>
        )}
      </Stack>
      <Dialog open={Boolean(discardAction)} onClose={() => setDiscardAction(null)} aria-labelledby="discard-review-title">
        <DialogTitle id="discard-review-title">Unsaved changes</DialogTitle>
        <DialogContent>You have unsaved changes. Discard them and {discardAction === 'refresh' ? 'refresh the list' : 'close the drawer'}?</DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscardAction(null)} autoFocus>Keep editing</Button>
          <Button color="error" onClick={discardChanges}>Discard changes</Button>
        </DialogActions>
      </Dialog>
    </Drawer>
  );
}
