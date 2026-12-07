import React, { useState } from 'react';
import { Alert, Box, Divider, IconButton, Link, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import BookingEditDialog from '../forms/BookingEditDialog';

const stayDate = (value) => value ? String(value).slice(0, 10).split('-').reverse().join('-') : '—';

function storageKey(id) {
  const payload = localStorage.getItem('token')?.split('.')[1];
  if (!payload) return null;
  const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  const account = claims.sub || claims.username || claims.email;
  return account && `o2.cancelledBookingReviewed.${account}.${id}`;
}

function savedReview(id) {
  try { return localStorage.getItem(storageKey(id)) === '1'; } catch { return false; }
}

function ReviewButton({ reviewed, toggle }) {
  const label = reviewed ? 'Reviewed · mark as unreviewed' : 'Mark as reviewed';
  return <IconButton size="small" aria-label={label} title={label} aria-pressed={reviewed} color={reviewed ? 'success' : 'default'} onClick={toggle}>
    {reviewed ? <CheckCircleIcon fontSize="small" /> : <RadioButtonUncheckedIcon fontSize="small" />}
  </IconButton>;
}

export default function CancelledBookingWarning({ rows = [], onSaved }) {
  const [editing, setEditing] = useState(null);
  const [reviews, setReviews] = useState({});
  const checkedIds = new Set(rows.filter(({ id }) => reviews[id] ?? savedReview(id)).map(({ id }) => id));
  function toggleReview(id) {
    const next = !checkedIds.has(id);
    try {
      const key = storageKey(id);
      if (key && next) localStorage.setItem(key, '1');
      else if (key) localStorage.removeItem(key);
    } catch { /* Keep the review mark available for this session. */ }
    setReviews((previous) => ({ ...previous, [id]: next }));
  }
  if (!rows.length) return null;
  return <Alert severity="warning" sx={{ mt: 2, maxWidth: 540, '& .MuiAlert-message': { flex: 1 } }}>
    <Typography variant="body2" fontWeight={600}>Cancelled reservations with amounts: {rows.length}</Typography>
    <Typography variant="body2" aria-live="polite">{checkedIds.size} checked · {rows.length - checkedIds.size} unchecked</Typography>
    <Box component="details" sx={{ mt: 1 }}>
      <Box component="summary" sx={{ cursor: 'pointer' }}>Review reservations</Box>
      <Box sx={{ maxHeight: 260, overflowY: 'auto' }}>
        {rows.map((row) => <Box key={row.id} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto auto', alignItems: 'center', columnGap: 1, py: 0.5 }}>
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}><strong>{row.unit_name || 'Unit'}</strong> · {row.confirmation_code || `#${row.id}`}</Typography>
          <Link component="button" type="button" onClick={() => setEditing({ id: row.id, unitName: row.unit_name })}>Edit booking</Link>
          <Divider orientation="vertical" flexItem />
          <ReviewButton reviewed={checkedIds.has(row.id)} toggle={() => toggleReview(row.id)} />
          <Typography variant="body2" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
            {row.guest_name || 'Guest'} · {stayDate(row.check_in)} → {stayDate(row.check_out)}
          </Typography>
        </Box>)}
      </Box>
    </Box>
    {editing && <BookingEditDialog item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onSaved(); }} />}
  </Alert>;
}
