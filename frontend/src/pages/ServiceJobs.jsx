import { dashboardFormSx, DashboardFormActions } from '../components/layout/DashboardForm';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, darken, useTheme } from '@mui/material/styles';
import TableToolbar from '../components/layout/TableToolbar';

import { CubeIcon, WrenchIcon } from '@heroicons/react/24/outline';

import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { direction, SHUTTLE_NOTES, shuttleMessage, shuttleRoute, withDirection } from '../utils/shuttleMessage';
import api from '../api';
import { SERVICE_JOB_BILL_TO, SHUTTLE_CATEGORY_ID, allocationLabel } from '../utils/serviceJobBilling';
import { formatServiceJobCompletionCell, providerServesUnit, SERVICE_JOB_STATUS_COLORS as STATUS_COLORS } from '../utils/serviceJobPresentation';
import { AllocationDialog } from '../components/forms/AllocationDialog';
import PageScaffoldTable from '../components/layout/PageScaffoldTable';
import TableLite from '../components/layout/TableLite';
import TableLiteTwoLineCell from '../components/layout/TableLiteTwoLineCell';
import YearMonthPicker from '../components/layout/components/YearMonthPicker';

const PATH = '/service-jobs';
const ENDPOINT = '/api/service-jobs';
const monthFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Cancun', year: 'numeric', month: '2-digit',
});
const STATUSES = { pending: 'Pending', done: 'Done', cancelled: 'Cancelled' };
const FILTER_STATUSES = { ...STATUSES, allocated: 'Allocated' };

function displayStatus(job) {
  return job.allocations?.length ? 'allocated' : job.status;
}

const BILL_TO = SERVICE_JOB_BILL_TO;
const CLEANING_TYPES = ['Initial', 'Mid-stay', 'Redo', 'Refresh', 'Other', 'Sofa cleaning', 'Deep cleaning'];
const EMPTY_FORM = {
  scheduledDate: '',
  unitId: '',
  categoryId: '',
  description: '',
  providerId: '',
  status: 'pending',
  bill_to: 'CLIENT',
  notes: '',
};


function categoryBilling(previous, categoryId) {
  if (previous.id) return previous.bill_to;
  if (Number(categoryId) === SHUTTLE_CATEGORY_ID) return 'GUEST';
  if (Number(previous.categoryId) === SHUTTLE_CATEGORY_ID && previous.bill_to === 'GUEST') return EMPTY_FORM.bill_to;
  return previous.bill_to;
}

function categoryNotes(previous, categoryId) {
  if (Number(categoryId) === SHUTTLE_CATEGORY_ID) {
    if (previous.id || previous.notes.includes('👤')) return previous.notes;
    return [SHUTTLE_NOTES, previous.notes].filter(Boolean).join('\n');
  }
  if (Number(previous.categoryId) !== SHUTTLE_CATEGORY_ID) return previous.notes;
  const body = withDirection(previous.notes, '');
  return body === SHUTTLE_NOTES ? '' : body;
}

function compareCategories(a, b) {
  const othersLast = Number(a.id === 15) - Number(b.id === 15);
  return othersLast || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
}

function eligibleProvider(provider, unit, categoryId) {
  return provider && providerServesUnit(provider, unit) && provider.is_active !== false
    && (Number(categoryId) !== SHUTTLE_CATEGORY_ID || provider.occupation === 'Shuttle');
}

function jobForm(job) {
  return job ? {
    id: job.id,
    scheduledDate: job.scheduledDate,
    unitId: job.unit.id,
    categoryId: job.category.id,
    description: job.description,
    providerId: job.provider?.id ?? '',
    status: job.status,
    bill_to: job.bill_to,
    notes: job.notes ?? '',
  } : EMPTY_FORM;
}

export default function ServiceJobs({ dashboard = false, createOnly = false, initialJob, onClose, onSaved }) {
  const dashboardFormId = React.useId();
  const theme = useTheme();
  const tokens = theme.hausin;
  const controlSx = {
    '& .MuiOutlinedInput-root': {
      height: tokens.controls.height,
      borderRadius: `${tokens.controls.borderRadius}px`,
      backgroundColor: theme.palette.common.white,
      fontSize: tokens.controls.fontSize,
      '& .MuiOutlinedInput-notchedOutline': { borderColor: tokens.colors.border },
      '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: tokens.colors.primaryTeal },
      '&.Mui-focused': { boxShadow: `0 0 0 2px ${alpha(tokens.colors.primaryTeal, 0.18)}` },
      '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: tokens.colors.primaryTeal, borderWidth: 1 },
    },
  };
  const filterFieldSx = { display: 'flex', flexDirection: 'column', gap: 0.5, flex: '0 0 auto' };
  const filterLabelSx = {
    color: tokens.colors.textSecondary, fontSize: '0.75rem', fontWeight: 600, lineHeight: 1.25, pl: '1px',
  };
  const buttonSx = {
    height: tokens.controls.height, borderRadius: `${tokens.controls.borderRadius}px`,
    px: 2, fontSize: tokens.controls.fontSize, fontWeight: tokens.controls.fontWeight,
    '&.Mui-focusVisible': { outline: `2px solid ${tokens.colors.primaryTeal}`, outlineOffset: 2 },
  };
  const [defaultMonth] = useState(() => monthFormatter.format(new Date()));
  const [monthFilter, setMonth] = useState(null);
  const [status, setStatus] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState(null);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [form, setForm] = useState(() => createOnly ? jobForm(initialJob) : null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [updatingStatusId, setUpdatingStatusId] = useState(null);
  const [allocation, setAllocation] = useState(null);
  const [attachmentWarning, setAttachmentWarning] = useState('');
  const [statusError, setStatusError] = useState('');
  const linkedJobId = new URLSearchParams(window.location.search).get('job');
  const linkedJob = data?.jobs.find((job) => String(job.id) === linkedJobId);
  const month = monthFilter ?? linkedJob?.scheduledDate.slice(0, 7) ?? defaultMonth;

  useEffect(() => {
    if (linkedJob && monthFilter === null) {
      window.dispatchEvent(new CustomEvent('datatable:highlight', { detail: { id: linkedJob.id } }));
    }
  }, [linkedJob, monthFilter]);

  useEffect(() => {
    let current = true;
    Promise.all([
      createOnly ? Promise.resolve({ data: { jobs: initialJob ? [initialJob] : [] } }) : api.get(ENDPOINT),
      api.get(ENDPOINT + '/options'),
      api.get('/api/service-providers'),
    ]).then(([list, options, directory]) => {
      const { jobs } = list.data;
      const { units, categories, allocationCategories = [] } = options.data;
      const { providers } = directory.data;
      if (![jobs, units, categories, providers, allocationCategories].every(Array.isArray)) {
        throw new Error('Unexpected service jobs response.');
      }
      if (current) setData({ jobs, units, categories, providers, allocationCategories });
    }).catch(() => {
      if (current) setLoadError('Could not load service jobs.');
    });
    return () => { current = false; };
  }, [loadAttempt, createOnly, initialJob]);

  useEffect(() => {
    if (createOnly) return;
    const refreshAllocation = event => {
      if (event.key === 'serviceJobAllocationChanged') setLoadAttempt(attempt => attempt + 1);
    };
    window.addEventListener('storage', refreshAllocation);
    return () => window.removeEventListener('storage', refreshAllocation);
  }, [createOnly]);

  function open(job) {
    setSaveError('');
    setForm(jobForm(job));
  }

  function applySavedJob(response) {
    const job = response.data?.job;
    if (!job?.id) throw new Error('Unexpected save response.');
    setData((previous) => ({
      ...previous,
      jobs: [...previous.jobs.filter((row) => row.id !== job.id), job],
    }));
  }

  async function updateStatus(job, nextStatus) {
    if (updatingStatusId !== null || job.status === nextStatus) return;

    setUpdatingStatusId(job.id);
    setStatusError('');
    try {
      const response = await api.patch(ENDPOINT + '/' + job.id, { status: nextStatus });
      applySavedJob(response);
    } catch (error) {
      setStatusError(error.response?.data?.error || 'Could not update the service job status.');
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError('');
    const { id, ...fields } = form;
    const payload = { ...fields, providerId: fields.providerId || null };
    // A daily activity snapshot can predate changes made by another administrator.
    const original = initialJob && jobForm(initialJob);
    const changes = original ? Object.fromEntries(Object.entries(payload).filter(([key, value]) =>
      value !== (key === 'providerId' ? original.providerId || null : original[key])
    )) : payload;
    try {
      const response = id
        ? await api.patch(ENDPOINT + '/' + id, changes)
        : await api.post(ENDPOINT, payload);
      applySavedJob(response);
      setForm(null);
      if (createOnly) onSaved?.(response.data.job);
    } catch (error) {
      setSaveError(error.response?.data?.error || 'Could not save the service job.');
    } finally {
      setSaving(false);
    }
  }

  function openAllocation(job, line) {
    setAllocation({ job, line });
  }

  function finishAllocation(saved, warning) {
    const { job, line } = allocation;
    setData(previous => ({
      ...previous,
      jobs: previous.jobs.map(row => {
        if (row.id !== job.id) return row;
        const allocations = (row.allocations ?? []).filter(item => item.id !== line?.id && item.id !== saved?.id);
        if (saved) allocations.push(saved);
        allocations.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
        return { ...row, allocations };
      }),
    }));
    setAttachmentWarning(warning || '');
    setAllocation(null);
  }

  const [copyNotice, setCopyNotice] = useState('');
  async function copyShuttle(job) {
    const message = shuttleMessage(job);
    if (!message) {
      setCopyNotice('Check the pickup location, city and Notes icons. Departures need a ⏰ pickup time.');
      return;
    }
    try {
      await navigator.clipboard.writeText(message);
      setCopyNotice(job.unit.googleMaps ? 'WhatsApp message copied.' : 'Copied without a map link. Check the condo details.');
    } catch {
      setCopyNotice('Could not copy. Check browser clipboard permissions.');
    }
  }

  const columns = [
    {
      accessor: 'scheduledDate', header: 'Date', width: 140,
      cellStyle: { py: 1, px: 1.5 },
      render: (date, job) => (
        <TableLiteTwoLineCell
          main={date.split('-').reverse().join('-')}
          sub={`HKSJ${String(job.id).padStart(5, '0')}`}
          subTitle="Edit service job"
          onSubClick={updatingStatusId === job.id ? undefined : () => open(job)}
        />
      ),
    },
    {
      accessor: 'unit', header: 'Unit', width: 170,
      render: (unit, job) => job.category.id === SHUTTLE_CATEGORY_ID ? (
        <Stack direction="row" alignItems="center" spacing={0.5}>
          <Tooltip title="Copy WhatsApp message">
            <IconButton size="small" aria-label="Copy WhatsApp message" sx={{ color: tokens.colors.primaryTeal }}
              onClick={(event) => { event.stopPropagation(); copyShuttle(job); }}>
              <ContentCopyIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <span>{unit.name}</span>
        </Stack>
      ) : unit.name,
    },
    {
      accessor: 'category', header: 'Description', width: 250,
      cellStyle: { py: 1, px: 1.5 },
      render: (category, job) => ({
        primary: job.description,
        meta: `${category.name} * ${BILL_TO[job.bill_to]}`,
      }),
    },
    {
      accessor: 'notes', header: 'Notes', width: 240,
      render: (notes, job) => (
        <TableLiteTwoLineCell
          className="o2-cell-two-line--hausin"
          main={notes?.trim() || '-'}
          sub={job.status === 'done' ? (job.workerNotes?.trim() || <em>sin notas</em>) : '-'}
        />
      ),
    },
    {
      accessor: 'provider', header: 'Provider', width: 210,
      render: (provider, job) => (
        <TableLiteTwoLineCell
          className="o2-cell-two-line--hausin"
          main={provider?.name ?? 'Unassigned'}
          sub={formatServiceJobCompletionCell(job)}
        />
      ),
    },
    {
      accessor: 'status', header: 'Status', width: 140,
      render: (status, job) => displayStatus(job) === 'allocated' ? (
        <Box component="span" sx={{ color: STATUS_COLORS.allocated }}>Allocated</Box>
      ) : (
        <Select
          variant="standard"
          size="small"
          fullWidth
          disableUnderline
          value={status}
          disabled={updatingStatusId !== null}
          onChange={(event) => updateStatus(job, event.target.value)}
          inputProps={{ 'aria-label': `Status for HKSJ${String(job.id).padStart(5, '0')}` }}
          sx={{ color: STATUS_COLORS[status] }}
        >
          {Object.entries(STATUSES).map(([value, label]) => (
            <MenuItem key={value} value={value} sx={{ color: STATUS_COLORS[value] }}>{label}</MenuItem>
          ))}
        </Select>
      ),
    },
    {
      accessor: 'allocations', header: 'Allocation', width: 235,
      render: (allocations = [], job) => {
        const done = job.status === 'done';
        return (
          <Stack direction="row" alignItems="center" spacing={0.5}>
            {done && (
              <Button size="small" sx={{ flexShrink: 0 }} onClick={() => openAllocation(job)}>
                Add
              </Button>
            )}
            {allocations.length > 0 && (
              <Stack direction="row" spacing={0.25} sx={{ minWidth: 0, overflowX: 'auto' }}>
                {allocations.map((line) => {
                  const equipment = line.lineType === 'equipment';
                  const Icon = equipment ? CubeIcon : WrenchIcon;
                  const label = allocationLabel(line);
                  return (
                    <Tooltip key={line.id} title={label}>
                      <span>
                        <IconButton
                          size="small"
                          aria-label={label}
                          disabled={!done}
                          onClick={() => openAllocation(job, line)}
                          sx={{ color: equipment ? 'primary.main' : '#1E6F68' }}
                        >
                          <Icon width={18} height={18} />
                        </IconButton>
                      </span>
                    </Tooltip>
                  );
                })}
              </Stack>
            )}
          </Stack>
        );
      },
    },
  ];

  const visibleJobs = (data?.jobs ?? []).filter((job) =>
    (!month || job.scheduledDate.startsWith(month)) &&
    (!unitFilter || job.unit.id === unitFilter.id) &&
    (!categoryFilter || job.category.id === categoryFilter) &&
    (!status || displayStatus(job) === status)
  ).sort((a, b) =>
    b.scheduledDate.localeCompare(a.scheduledDate) || b.id - a.id
  );
  const filterUnits = Array.from(new Map((data?.jobs ?? []).map((job) => [job.unit.id, job.unit])).values())
    .sort((a, b) => a.name.localeCompare(b.name));
  const filterCategories = Array.from(new Map((data?.jobs ?? []).map(({ category }) => [category.id, category])).values())
    .sort(compareCategories);
  const selectedJob = data?.jobs.find((job) => job.id === form?.id);
  const activeUnits = data?.units ?? [];
  const existingUnit = selectedJob?.unit;
  const units = existingUnit && !activeUnits.some(({ id }) => id === existingUnit.id)
    ? [...activeUnits, { ...existingUnit, inactive: true }]
    : activeUnits;
  const selectedUnit = units.find(({ id }) => id === form?.unitId);
  function routeDescription(job, unit, trip) {
    if (Number(job.categoryId) !== SHUTTLE_CATEGORY_ID) return job.description;
    const current = shuttleRoute(selectedUnit, direction(job.notes));
    return !job.description.trim() || job.description === current ? shuttleRoute(unit, trip) : job.description;
  }

  const activeProviders = data?.providers ?? [];
  const existingProvider = selectedJob?.provider;
  const compatibleProviders = selectedUnit ? activeProviders.filter((provider) => eligibleProvider(provider, selectedUnit, form?.categoryId)) : [];
  const selectedActiveProvider = activeProviders.find(({ id }) => id === form?.providerId);
  const currentProvider = form?.providerId && (selectedActiveProvider || existingProvider);
  // Preserve existing assignments for review/editing, without offering them as new selections.
  const providers = selectedUnit && currentProvider && !compatibleProviders.some(({ id }) => id === currentProvider.id)
    ? [...compatibleProviders, { ...currentProvider, unavailable: true }]
    : compatibleProviders;
  const categories = [...(data?.categories ?? [])].sort(compareCategories);
  const field = (name) => ({
    value: form[name],
    onChange: (event) => {
      const value = event.target.value;
      setForm((previous) => ({ ...previous, [name]: value }));
    },
  });

  function closeForm() {
    setForm(null);
    if (createOnly) onClose?.();
  }

  const billToField = form && (
    <TextField label="Bill To" select required {...field('bill_to')}>
      {Object.entries(BILL_TO).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
    </TextField>
  );

  const jobDialog = (
      <Dialog open={Boolean(form)} onClose={saving ? undefined : closeForm} fullWidth maxWidth="sm"
        sx={dashboard ? dashboardFormSx : createOnly ? { '& .MuiButton-contained': { bgcolor: tokens.colors.primaryTeal }, '& .MuiButton-text': { color: tokens.colors.primaryTeal } } : undefined}
        disableAutoFocus={createOnly ? false : undefined} disableEnforceFocus={createOnly ? false : undefined} disableRestoreFocus={createOnly ? false : undefined}>
        {form && (
          <>
            <DialogTitle sx={{ overflowWrap: 'anywhere' }}>
              {selectedJob
                ? `Edit Service Job . ${selectedJob.unit.name} * ${selectedJob.description}`
                : dashboard ? 'New Service Job' : 'Add Service Job'}
            </DialogTitle>
            <DialogContent><form id={dashboardFormId} onSubmit={save}>
              <Stack spacing={2} sx={{ pt: 1 }}>
                {loadError && <Alert severity="error">{loadError} <Button onClick={() => { setLoadError(''); setLoadAttempt((n) => n + 1); }}>Retry</Button></Alert>}
                {!data && !loadError && <p>Loading form options…</p>}
                {saveError && <Alert severity="error">{saveError}</Alert>}
                <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                  <TextField
                    label="Scheduled Date" type="date" required
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...field('scheduledDate')}
                  />
                  {form.id && (
                    <TextField label="Status" select {...field('status')}>
                      {Object.entries(STATUSES).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                    </TextField>
                  )}
                  <Autocomplete
                    options={units}
                    value={units.find(({ id }) => id === form.unitId) ?? null}
                    getOptionLabel={(unit) => unit.name}
                    getOptionDisabled={(unit) => Boolean(unit.inactive)}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    onChange={(_, unit) => setForm((previous) => {
                      const provider = activeProviders.find(({ id }) => id === previous.providerId);
                      return {
                        ...previous, unitId: unit?.id ?? '',
                        description: routeDescription(previous, unit, direction(previous.notes)),
                        providerId: eligibleProvider(provider, unit, previous.categoryId) ? previous.providerId : '',
                      };
                    })}
                    renderInput={(params) => <TextField {...params} label="Unit" required />}
                  />
                  {form.id && billToField}
                </Box>
                <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                  <TextField label="Category" select required {...field('categoryId')}
                    onChange={(event) => {
                      const categoryId = event.target.value;
                      setForm((previous) => ({
                        ...previous, categoryId,
                        notes: categoryNotes(previous, categoryId),
                        bill_to: categoryBilling(previous, categoryId),
                        providerId: Number(categoryId) === SHUTTLE_CATEGORY_ID && !eligibleProvider(selectedActiveProvider, selectedUnit, categoryId)
                          ? '' : previous.providerId,
                        description: Number(categoryId) === 8 || Number(previous.categoryId) === 8 ? '' : routeDescription(previous, selectedUnit, ''),
                      }));
                    }}>
                    {selectedJob && !categories.some(({ id }) => id === selectedJob.category.id) && (
                      <MenuItem value={selectedJob.category.id}>{selectedJob.category.name}</MenuItem>
                    )}
                    {categories.map((category) => (
                      <MenuItem key={category.id} value={category.id}>
                        {category.name === 'Limpieza_extra' ? 'Limpieza Extra' : category.name === 'Blancos_extra' ? 'Blancos Extra' : category.name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Autocomplete
                    options={providers}
                    disabled={!selectedUnit}
                    value={providers.find(({ id }) => id === form.providerId) ?? null}
                    getOptionLabel={(provider) => provider.unavailable ? provider.name + ' (unavailable)' : provider.name}
                    getOptionDisabled={(provider) => Boolean(provider.unavailable)}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    onChange={(_, provider) => setForm((previous) => ({ ...previous, providerId: provider?.id ?? '' }))}
                    renderInput={(params) => <TextField {...params} label="Assigned Provider" />}
                  />
                </Box>
                {(!form.id || Number(form.categoryId) === SHUTTLE_CATEGORY_ID) && (
                  <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: !form.id && (dashboard || Number(form.categoryId) === SHUTTLE_CATEGORY_ID) ? 'repeat(2, minmax(0, 1fr))' : '1fr' } }}>
                    {!form.id && billToField}
                    {Number(form.categoryId) === SHUTTLE_CATEGORY_ID && (
                      <TextField select label="Pickup location" value={direction(form.notes)}
                        onChange={(event) => setForm({
                          ...form,
                          notes: withDirection(form.notes, event.target.value),
                          description: routeDescription(form, selectedUnit, event.target.value),
                        })}>
                        <MenuItem value="">Not specified</MenuItem>
                        <MenuItem value="Llegada">Airport (arrival)</MenuItem>
                        <MenuItem value="Salida">{selectedUnit?.name || 'Unit'} (departure)</MenuItem>
                      </TextField>
                    )}
                  </Box>
                )}
                {Number(form.categoryId) === 8 ? (
                  <TextField label="Cleaning Type" select required {...field('description')}>
                    {form.description && !CLEANING_TYPES.includes(form.description) && (
                      <MenuItem value={form.description}>{form.description}</MenuItem>
                    )}
                    {CLEANING_TYPES.map((type) => <MenuItem key={type} value={type}>{type}</MenuItem>)}
                  </TextField>
                ) : (
                  <TextField label="Description" required slotProps={{ htmlInput: { maxLength: 255 } }} {...field('description')} />
                )}
                <TextField label="Notes" multiline minRows={2} {...field('notes')} />
                {initialJob?.workerNotes && <TextField label="Notas del proveedor" multiline value={initialJob.workerNotes} slotProps={{ input: { readOnly: true } }} />}
              </Stack>
            </form></DialogContent>
            {dashboard ? <DashboardFormActions formId={dashboardFormId} saving={saving} onCancel={closeForm} disabled={!data} /> : <DialogActions>
              <Button disabled={saving} onClick={closeForm}>Close</Button>
              <Button type="submit" form={dashboardFormId} variant="contained" disabled={saving || !data}>Save</Button>
            </DialogActions>}
          </>
        )}
      </Dialog>
  );
  if (createOnly) return jobDialog;

  return (
    <PageScaffoldTable
      title="Service Jobs"
      sectionKey="housekeepers"
      currentPath={PATH}
      tableToolbar
      stickyHeader={(
        <TableToolbar
          title="Service Jobs"
          layout="stacked"
          actions={(
            <>
              <Button variant="contained" disabled={!data} onClick={() => open()}
                sx={{ ...buttonSx, backgroundColor: tokens.colors.primaryTeal,
                  '&:hover': { backgroundColor: darken(tokens.colors.primaryTeal, 0.12) } }}>
                + Add Service
              </Button>
              {loadError && (
                <Button onClick={() => {
                  setLoadError('');
                  setLoadAttempt((attempt) => attempt + 1);
                }}>Retry</Button>
              )}
            </>
          )}
          filters={(
            <>
              <Box sx={filterFieldSx}>
                <Typography component="span" sx={filterLabelSx}>Month</Typography>
                <YearMonthPicker label="" inputAriaLabel="Month" value={month} onChange={setMonth}
                  sx={{ ...controlSx, width: 260 }} />
              </Box>
              <Box sx={filterFieldSx}>
                <Typography component="span" sx={filterLabelSx}>Unit</Typography>
                <Autocomplete
                  size="small"
                  options={filterUnits}
                  value={unitFilter}
                  onChange={(_, value) => setUnitFilter(value)}
                  getOptionLabel={(unit) => unit.name}
                  isOptionEqualToValue={(option, value) => option.id === value.id}
                  sx={{ ...controlSx, width: 220, flexShrink: 0 }}
                  renderInput={(params) => <TextField {...params} placeholder="All units"
                    inputProps={{ ...params.inputProps, 'aria-label': 'Unit' }} />}
                />
              </Box>
              <Box sx={filterFieldSx}>
                <Typography component="span" sx={filterLabelSx}>Category</Typography>
                <TextField
                  select size="small" value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  sx={{ ...controlSx, width: 180, flexShrink: 0 }}
                  slotProps={{ select: { displayEmpty: true, inputProps: { 'aria-label': 'Category' } } }}
                >
                  <MenuItem value="">All</MenuItem>
                  {filterCategories.map(({ id, name }) => <MenuItem key={id} value={id}>{name.replace(/_/g, ' ')}</MenuItem>)}
                </TextField>
              </Box>
              <Box sx={filterFieldSx}>
                <Typography component="span" sx={filterLabelSx}>Status</Typography>
                <TextField
                  select size="small" value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  sx={{ ...controlSx, width: 150, flexShrink: 0 }}
                  slotProps={{ select: { displayEmpty: true, inputProps: { 'aria-label': 'Status' } } }}
                >
                  <MenuItem value="">All</MenuItem>
                  {Object.entries(FILTER_STATUSES).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                </TextField>
              </Box>
              <Button variant="outlined" disabled={!month && !unitFilter && !categoryFilter && !status}
                sx={{ ...buttonSx, color: tokens.colors.primaryTeal, borderColor: tokens.colors.primaryTeal, flexShrink: 0, alignSelf: 'flex-end' }}
                onClick={() => { setMonth(''); setUnitFilter(null); setCategoryFilter(''); setStatus(''); }}>
                Clear Filters
              </Button>
            </>
          )}
        />
      )}
    >
      <Snackbar open={Boolean(copyNotice)} message={copyNotice} autoHideDuration={4500} onClose={() => setCopyNotice('')} />
      {attachmentWarning && (
        <Alert severity="warning" onClose={() => setAttachmentWarning('')}>{attachmentWarning}</Alert>
      )}
      {statusError && <Alert severity="error" onClose={() => setStatusError('')}>{statusError}</Alert>}
      {data && linkedJobId && !linkedJob && <Alert severity="info">The linked service job could not be found.</Alert>}
      <Box sx={{ display: 'flex', height: '100%', minHeight: 0 }}>
        <TableLite
          columns={columns}
          rows={visibleJobs}
          height="100%"
          showHeaderFilters={false}
          visualVariant="hausin"
          clientPagination
          paginationResetKey={`${month}|${unitFilter?.id ?? ''}|${categoryFilter}|${status}`}
          loading={!data && !loadError}
          error={loadError}
          defaultStringTransform={null}
          emptyText={data?.jobs.length ? "No service jobs match the filters." : "No service jobs scheduled."}
        />
      </Box>

      {allocation && <AllocationDialog {...allocation} categories={data.allocationCategories}
        onClose={() => setAllocation(null)} onComplete={finishAllocation} />}
      {jobDialog}
    </PageScaffoldTable>
  );
}
