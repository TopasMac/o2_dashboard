import { formatDateDMY } from '../../utils/formatters';
import { allocationLabel } from '../../utils/serviceJobBilling';
import React from 'react';
import { Box, Button, IconButton, MenuItem, Select, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { CubeIcon, WrenchIcon } from '@heroicons/react/24/outline';

const statuses = { pending: 'Pending', done: 'Done', cancelled: 'Cancelled' };
const payers = { CLIENT: 'Client', OWNERS2: 'O2', GUEST: 'Guest', HOUSEKEEPERS: 'Housekeepers' };
export const reviewDate = (value) => formatDateDMY(value) || '—';

export default function ServiceReviewTable({ rows, saving, onOpen, onStatus, onAllocate }) {
  return <TableContainer><Table size="small" aria-label="Review records" sx={{ tableLayout: 'fixed', minWidth: 700, '& th, & td': { px: 1, py: 1, fontSize: 12, verticalAlign: 'top', overflowWrap: 'anywhere' } }}>
    <colgroup><col style={{ width: '21%' }} /><col style={{ width: '35%' }} /><col style={{ width: '18%' }} /><col style={{ width: '26%' }} /></colgroup>
    <TableHead><TableRow>{['Date / Unit', 'Description', 'Status', 'Allocation'].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
    <TableBody>{rows.map((job) => {
      const allocated = Boolean(job.allocations?.length);
      const done = job.status === 'done';
      return <TableRow key={job.id}>
        <TableCell><Typography variant="body2">{reviewDate(job.scheduledDate)}</Typography><Button size="small" onClick={() => onOpen(job)} sx={{ p: 0, textTransform: 'none', overflowWrap: 'anywhere', textAlign: 'left' }}>{job.unit.name}</Button></TableCell>
        <TableCell><Typography variant="body2">{job.description}</Typography><Typography variant="caption" color="text.secondary">{job.category.name} * {job.provider?.name || 'Unassigned'} * {payers[job.bill_to] || job.bill_to || '—'}</Typography></TableCell>
        <TableCell>{allocated ? <Box component="span" sx={{ color: '#1565C0' }}>Allocated</Box> : <Select variant="standard" size="small" fullWidth disableUnderline value={job.status} disabled={saving} onChange={(event) => onStatus(job, event.target.value)} inputProps={{ 'aria-label': `Status for HKSJ${String(job.id).padStart(5, '0')}` }} sx={{ fontSize: 12 }}>
          {Object.entries(statuses).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </Select>}</TableCell>
        <TableCell><Stack direction="row" spacing={0.25} alignItems="center" sx={{ flexWrap: 'wrap' }}>
          {done && <Button size="small" disabled={saving} onClick={() => onAllocate(job)} sx={{ minWidth: 0 }}>Add</Button>}
          {(job.allocations || []).map((line) => {
            const equipment = line.lineType === 'equipment';
            const Icon = equipment ? CubeIcon : WrenchIcon;
            const label = allocationLabel(line);
            return <Tooltip key={line.id} title={label}><span><IconButton size="small" aria-label={label} disabled={saving || !done} onClick={() => onAllocate(job, line)} sx={{ color: equipment ? 'primary.main' : '#1E6F68' }}><Icon width={18} height={18} /></IconButton></span></Tooltip>;
          })}
        </Stack></TableCell>
      </TableRow>;
    })}</TableBody>
  </Table></TableContainer>;
}
