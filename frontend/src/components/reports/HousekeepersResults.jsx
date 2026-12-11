import { formatDateDMY } from '../../utils/formatters';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, IconButton, Paper, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import Add from '@mui/icons-material/Add';
import CleaningServicesOutlined from '@mui/icons-material/CleaningServicesOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import api from '../../api';
import AppDrawer from '../common/AppDrawer';
import HKTransactionNewFormRHF from '../forms/HKTransactionNewFormRHF';
import HKTransactionEditFormRHF from '../forms/HKTransactionEditFormRHF';
import { LinkedAllocationDialog } from '../forms/AllocationDialog';
import CleaningReviewDrawer from './CleaningReviewDrawer';
import FinancialSummary, { money } from './FinancialSummary';
import { FinancialChecks } from './FinancialChecks';

const teal = theme => theme.hausin.colors.primaryTeal;
const emptyRows = [];
const panel = { p: 1.5, minWidth: 0, borderRadius: 2 };
const band = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1,
  bgcolor: 'rgba(30,111,104,.08)', color: teal, px: 1.25, py: 0.75, borderRadius: 1 };
const compact = { '& th, & td': { px: 0.75, py: 0.65 }, '& td:not(:first-of-type)': { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } };
const signColor = value => value === 0 ? 'text.primary' : value < 0 ? 'error.main' : teal;

function groupBy(rows, label) {
  const groups = new Map();
  for (const row of rows) {
    const key = label(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
function billedTo(row) {
  const name = row.allocation_target;
  if (!name) return 'Unspecified';
  if (name.toLowerCase() === 'owners2') return 'HausIn';
  if (/^(client|guest|housekeepers)$/i.test(name)) return name[0].toUpperCase() + name.slice(1).toLowerCase();
  if (name === 'Unit') return 'Client';
  if (['Housekeepers_Both', 'Housekeepers_Playa', 'Housekeepers_Tulum', 'Housekeepers_General'].includes(name)) return 'Housekeepers';
  return name;
}

function Amounts({ rows }) {
  const paid = rows.reduce((sum, r) => sum + Number(r.paid), 0);
  const charged = rows.reduce((sum, r) => sum + Number(r.charged), 0);
  const net = Math.round((charged - paid) * 100) / 100;
  return <><TableCell align="right">{money(paid)}</TableCell><TableCell align="right">{money(charged)}</TableCell>
    <TableCell align="right" sx={{ color: signColor(net) }}>{money(net)}</TableCell></>;
}

function RecordRows({ rows, onEdit }) {
  return rows.map(r => <TableRow key={r.source + r.id}>
    <TableCell><Box sx={{ display: 'flex', alignItems: 'center', pl: 1, gap: 0.5 }}>
      <Box sx={{ overflowWrap: 'anywhere' }}>{r.description || '—'}
        <Typography variant="caption" component="div" color="text.secondary">{[formatDateDMY(r.date), r.unit_name].filter(Boolean).join(' · ')}</Typography>
      </Box>
      {r.source !== 'payroll' && <IconButton size="small" aria-label={`Edit ${r.source} ${r.id}`} onClick={() => onEdit(r)}><EditOutlined fontSize="inherit" /></IconButton>}
    </Box></TableCell><Amounts rows={[r]} />
  </TableRow>);
}

function ExpandableRow({ label, rows, children, nested }) {
  const [open, setOpen] = useState(false);
  return <><TableRow sx={{ '& td': { fontWeight: nested ? 500 : 600 }, bgcolor: nested ? 'action.hover' : undefined }}>
    <TableCell><Button onClick={() => setOpen(!open)} aria-expanded={open} size="small"
      startIcon={open ? <ExpandMore /> : <ChevronRight />} sx={{ textAlign: 'left', textTransform: 'none', color: 'inherit', pl: nested ? 2 : 1 }}>
      {label}</Button></TableCell><Amounts rows={rows} />
  </TableRow>{open && children()}</>;
}

function Category({ name, rows, onEdit }) {
  const [mode, setMode] = useState('Cost centre');
  return <ExpandableRow label={name} rows={rows}>{() => <>
    <TableRow><TableCell colSpan={4}><Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, pl: 1 }}>
      Breakdown by
      <ToggleButtonGroup exclusive size="small" value={mode} aria-label={`Breakdown by for ${name}`}
        onChange={(_, next) => next && setMode(next)} sx={{ '& button': { textTransform: 'none', py: 0.35 },
          '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': { bgcolor: teal, color: 'white' } }}>
        {['Cost centre', 'Billed to', 'Transactions'].map(m => <ToggleButton key={m} value={m}>{m}</ToggleButton>)}
      </ToggleButtonGroup></Box></TableCell></TableRow>
    {mode === 'Transactions' ? <RecordRows rows={rows} onEdit={onEdit} />
      : groupBy(rows, mode === 'Cost centre' ? r => r.cost_centre || 'Unspecified' : billedTo).map(([label, items]) =>
        <ExpandableRow nested key={mode + label} label={label} rows={items}>{() => <RecordRows rows={items} onEdit={onEdit} />}</ExpandableRow>)}
  </>}</ExpandableRow>;
}

function TransactionDrawer({ record, onClose, onSaved, month }) {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  const creating = record.source === 'new';
  useEffect(() => {
    let live = true;
    Promise.all([api.get('/api/hk-transactions/form-options'), creating ? null : api.get(`/api/hk-transactions/${record.id}`)])
      .then(([options, tx]) => live && setContext({ ...options.data, initial: tx && { ...tx.data, date: tx.data.date?.slice(0, 10) } }))
      .catch(() => live && setError('Could not load transaction details.'));
    return () => { live = false; };
  }, [record, creating]);
  const formId = 'financial-hk-transaction';
  function complete() { onClose(); onSaved(); }
  return <AppDrawer open onClose={onClose} showActions formId={formId} title={creating ? 'New HK Transaction' : 'Edit HK Transaction'}
    actions={{ saveLabel: 'Save', cancelLabel: 'Cancel', showDelete: false }}>
    {error && <Alert severity="error">{error}</Alert>}
    {!context && !error && 'Loading…'}
    {context && (creating ? <HKTransactionNewFormRHF formId={formId} initialValues={{ date: month + '-01' }}
      unitOptions={context.units} categoryOptions={context.categories}
      onSave={async payload => (await api.post('/api/hk-transactions', payload)).data}
      resumeAttachmentRetries onSubmitError={e => setError(e.response?.data?.error || e.message)}
      onSubmitComplete={complete} onClose={onClose} />
      : <HKTransactionEditFormRHF formId={formId} initialValues={context.initial} unitOptions={context.units} categoryOptions={context.categories}
        onSave={async payload => {
          try { await api.put(`/api/hk-transactions/${record.id}`, payload); complete(); }
          catch (e) { setError(e.response?.data?.error || 'Could not save the transaction.'); }
        }} />)}
  </AppDrawer>;
}

function CleaningResults({ summary }) {
  const total = Number(summary.playa_cleanings?.result ?? 0) + Number(summary.tulum_cleanings?.result ?? 0);
  return <Paper variant="outlined" sx={panel}>
    <Typography variant="h4" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CleaningServicesOutlined sx={{ color: teal }} />Cleaning Results
      <Box component="strong" sx={{ ml: 'auto', textAlign: 'right' }}>{money(total)}</Box>
    </Typography>
    {[['Playa del Carmen', summary.playa_cleanings], ['Tulum', summary.tulum_cleanings]].map(([city, data]) =>
      <Box key={city} sx={{ mt: 1.5 }}>
        <Box sx={band}><strong>{city}</strong><strong>{money(data?.result ?? 0)}</strong></Box>
        {[[7,'Limpiezas'],[8,'Limpiezas Extra'],[13,'Blancos Extra']].map(([id, label]) =>
          <Box key={id} sx={{ display: 'flex', justifyContent: 'space-between', p: 0.75, borderBottom: 1, borderColor: 'divider' }}>
            <span>{label}{data?.counts?.[id] > 0 && ` (${data.counts[id]})`}</span><span>{money(data?.categories?.[id] ?? 0)}</span>
          </Box>)}
      </Box>)}
  </Paper>;
}

export default function HousekeepersResults({ report, month, onSaved }) {
  const [edit, setEdit] = useState(null);
  const [review, setReview] = useState(null);
  const rows = report.financialLines || emptyRows;
  const categories = useMemo(() => groupBy(rows, r => r.category), [rows]);
  const summary = report.summary || {};
  function openRecord(r) {
    if (r.source === 'cleaning' || r.hk_cleaning_id) {
      setReview({ id: r.hk_cleaning_id || r.id, month: r.cleaning_date?.slice(0, 7) || month, city: r.cleaning_city || r.city, kind: 'cleanings', filter: 'all', reported: true });
    } else setEdit(r);
  }
  return <Box sx={{ display: 'grid', gap: 2 }}>
    <FinancialSummary incomeLabel="Total Charged" expenseLabel="Total Paid" income={report.financialTotals?.income ?? Number(summary.charged || 0)}
      expenses={report.financialTotals?.expenses ?? (Number(summary.paid || 0) + Number(summary.hr_amount || 0))} />
    <FinancialChecks company="Housekeepers" month={month} cleanings={report.cleaningWarnings} jobs={report.jobWarnings} onSaved={onSaved} />
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0,65fr) minmax(0,35fr)' }, alignItems: 'start', gap: 1.5 }}>
      <Paper variant="outlined" sx={panel}>
        <Box sx={band}><Typography variant="h4">Financial breakdown</Typography><IconButton size="small" aria-label="Add transaction" onClick={() => setEdit({ source: 'new' })}><Add /></IconButton></Box>
        <Box sx={{ overflowX: 'auto' }}><Table size="small" aria-label="Housekeepers financial breakdown" sx={compact}>
          <TableHead><TableRow><TableCell>Category</TableCell>{['Paid','Charged','Result'].map(v => <TableCell key={v} align="right">{v}</TableCell>)}</TableRow></TableHead>
          <TableBody>{categories.map(([name, items]) => <Category key={name} name={name} rows={items} onEdit={openRecord} />)}
            <TableRow sx={{ bgcolor: 'action.hover', '& td': { fontWeight: 700 } }}><TableCell>Total</TableCell><Amounts rows={rows} /></TableRow>
          </TableBody></Table></Box>
      </Paper>
      <CleaningResults summary={summary} />
    </Box>
    {review && <CleaningReviewDrawer review={review} month={review.month} onClose={() => setReview(null)} onSaved={onSaved} />}
    {edit && (edit.service_job_id ? <LinkedAllocationDialog jobId={edit.service_job_id} allocationId={edit.id}
      onClose={() => setEdit(null)} onComplete={() => { setEdit(null); onSaved(); }} />
      : <TransactionDrawer record={edit} month={month} onClose={() => setEdit(null)} onSaved={onSaved} />)}
  </Box>;
}
