import { formatDateDMY } from '../../utils/formatters';
import React, { useEffect, useState } from 'react';
import { Box, Button, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';

const payerLabels = { OWNERS2: 'O2', CLIENT: 'Client', GUEST: 'Guest', HOUSEKEEPERS: 'Housekeepers' };
const money = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value ?? 0));
function CleaningRow({ row, disabled, onSave, onDirtyChange }) {
  const initialStatus = row.report_status === 'reported' ? 'reported' : row.status === 'done' ? 'done' : 'pending';
  const [draft, setDraft] = useState({ cleaning_cost: row.cleaning_cost ?? '0', laundry_cost: row.laundry_cost ?? '0', notes: row.notes ?? '', status: initialStatus });
  useEffect(() => {
    const dirty = Number(draft.cleaning_cost || 0) !== Number(row.cleaning_cost ?? 0)
      || Number(draft.laundry_cost || 0) !== Number(row.laundry_cost ?? 0)
      || draft.status !== initialStatus;
    onDirtyChange?.(row.id, dirty);
  }, [draft, row, initialStatus, onDirtyChange]);
  const field = (name) => ({ value: draft[name], onChange: (event) => {
    const value = event.target.value;
    setDraft((previous) => ({ ...previous, [name]: value,
      ...(['cleaning_cost', 'laundry_cost'].includes(name) && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? { status: 'reported' } : {}),
    }));
  }, onFocus: () => {
    if (['cleaning_cost', 'laundry_cost'].includes(name) && draft[name] !== '' && Number(draft[name]) === 0) {
      setDraft((previous) => ({ ...previous, [name]: '' }));
    }
  }, onBlur: () => {
    if (['cleaning_cost', 'laundry_cost'].includes(name) && draft[name] === '') {
      setDraft((previous) => ({ ...previous, [name]: '0' }));
    }
  }, disabled });
  const paid = Number(draft.cleaning_cost || 0) + Number(draft.laundry_cost || 0);
  const charged = Number(row.charged_cost ?? 0);
  const date = formatDateDMY(row.service_date);
  return <TableRow sx={{ verticalAlign: 'top' }}>
    <TableCell><Typography variant="body2">{date}</Typography><Typography variant="body2" fontWeight={600}>{row.unit_name || `#${row.unit_id}`}</Typography><Typography variant="caption" color="text.secondary">HK-{row.id}</Typography></TableCell>
    <TableCell sx={{ overflowWrap: 'anywhere' }}>
      {row.cleaning_type}
      <Typography variant="caption" display="block" color="text.secondary">{payerLabels[String(row.bill_to ?? '').toUpperCase()] || row.bill_to || '—'}</Typography>
    </TableCell>
    <TableCell>
      <Box sx={{ display: 'flex', gap: 0.75, my: 0.5 }}>
        <TextField label="Paid" type="number" size="small" {...field('cleaning_cost')} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: '0.01', 'aria-label': `Paid for HK-${row.id}` } }} />
        <TextField label="Laundry" type="number" size="small" {...field('laundry_cost')} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: '0.01', 'aria-label': `Laundry for HK-${row.id}` } }} />
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'nowrap', mt: 0.5 }}>
        <Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>Charged: {money(charged)}</Typography>
        <Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>Paid: {money(paid)}</Typography>
        <Typography variant="caption" fontWeight={600} sx={{ whiteSpace: 'nowrap', color: charged - paid > 0 ? '#1E6F68' : charged - paid < 0 ? '#D9534F' : 'text.secondary' }}>Diff: {money(charged - paid)}</Typography>
      </Box>
    </TableCell>

    <TableCell>
      <TextField select size="small" fullWidth {...field('status')} slotProps={{ select: { inputProps: { 'aria-label': `Status for HK-${row.id}` } } }}>
        {row.status !== 'done' && <MenuItem value="pending">Pending</MenuItem>}
        <MenuItem value="done">Not reported</MenuItem>
        <MenuItem value="reported">Reported</MenuItem>
      </TextField>
      <Button size="small" onClick={() => onSave(row, draft)} disabled={disabled} aria-label={`Save HK-${row.id}`}>Save</Button>
    </TableCell>
  </TableRow>;
}

export default function CompactCleaningReviewTable({ rows, saving, onSave, onDirtyChange }) {
  return <TableContainer>
    <Table size="small" aria-label="Cleaning review" sx={{ tableLayout: 'fixed', minWidth: 620, '& th, & td': { px: 1, py: 1, fontSize: 12 }, '& .MuiInputBase-root': { fontSize: 12 }, '& .MuiInputBase-input': { p: 0.75 } }}>
      <colgroup><col style={{ width: '22%' }} /><col style={{ width: '12%' }} /><col style={{ width: '44%' }} /><col style={{ width: '22%' }} /></colgroup>
      <TableHead><TableRow>{['Date / Unit', 'Type', 'Charged / Paid / Balance', 'Status'].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
      <TableBody>{rows.map((row) => <CleaningRow key={row.id} row={row} disabled={saving} onSave={onSave} onDirtyChange={onDirtyChange} />)}</TableBody>
    </Table>
  </TableContainer>;
}
