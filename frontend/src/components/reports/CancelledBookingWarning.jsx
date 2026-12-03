import React from 'react';
import { Alert, Box, Typography } from '@mui/material';

const fields = { payout: 'Payout', cleaning_fee: 'Cleaning fee', tax_amount: 'Tax', net_payout: 'Net payout', commission_value: 'Commission', commission_base: 'Commission base', client_income: 'Client income', o2_total: 'O2 total', room_fee: 'Nightly rate' };
const date = (value) => value ? String(value).slice(0,10).split('-').reverse().join('-') : '—';
export default function CancelledBookingWarning({ rows = [], fmt }) {
  if (!rows.length) return null;
  const format = fmt || ((value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value));
  return <Alert severity="warning" sx={{ mt: 2, maxWidth: 950 }}>
    <Typography variant="body2" fontWeight={600}>Cancelled reservations with amounts: {rows.length}</Typography>
    <Typography variant="body2">Retained cancellation fees may be valid. Please review these amounts.</Typography>
    <Box component="details" sx={{ mt: 1 }}>
      <Box component="summary" sx={{ cursor: 'pointer' }}>Review reservations</Box>
      <Box sx={{ maxHeight: 260, overflowY: 'auto' }}>
        {rows.map((row) => <Box key={row.id} sx={{ mt: 1, py: 0.5 }}>
          <Typography variant="body2" fontWeight={600}>{row.unit_name || 'Unit'} · {row.confirmation_code || `#${row.id}`}</Typography>
          <Typography variant="caption" display="block">{date(row.check_in)} – {date(row.check_out)}</Typography>
          <Typography variant="body2">{Object.entries(fields).filter(([key]) => Math.abs(Number(row[key] ?? 0)) >= 0.005).map(([key, label]) => `${label}: ${format(Number(row[key]))}`).join(' · ')}</Typography>
        </Box>)}
      </Box>
    </Box>
  </Alert>;
}
