import { formatDateDMY } from '../../utils/formatters';
import api from '../../api';
import React, { useState } from 'react';
import { Alert, Box, Divider, IconButton, Link, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import BookingEditDialog from '../forms/BookingEditDialog';

const stayDate = value => formatDateDMY(value) || '—';

function ReviewButton({ reviewed, disabled, toggle }) {
  const label = reviewed ? 'Checked · exclude commission from Financial Results' : 'Unchecked · include commission in Financial Results';
  return <IconButton disabled={disabled} size="small" aria-label={label} title={label} aria-pressed={reviewed} color={reviewed ? 'success' : 'default'} onClick={toggle}>
    {reviewed ? <CheckCircleIcon fontSize="small" /> : <RadioButtonUncheckedIcon fontSize="small" />}
  </IconButton>;
}

export function useBookingReviews(rows, onSaved) {
  const checkedIds = new Set(rows.filter(row => Number(row.cancellation_commission_checked) === 1).map(row => row.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function toggleReview(id) {
    setSaving(true);
    setError('');
    try {
      await api.put(`/api/reports/o2/cancelled-reservations/${id}/commission`, { checked: !checkedIds.has(id) });
      onSaved();
    } catch (e) {
      setError(e.response?.data?.message || 'Could not save the commission decision. Please try again.');
    } finally {
      setSaving(false);
    }
  }
  return { checkedIds, toggleReview, saving, error };
}

export function BookingReviewRows({ rows, checkedIds, toggleReview, saving, error, canReview, onSaved }) {
  const [editing, setEditing] = useState(null);
  return <>
    {error && <Alert severity="error">{error}</Alert>}
        {rows.map((row) => <Box key={row.id} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto auto', alignItems: 'center', columnGap: 1, py: 0.5 }}>
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}><strong>{row.unit_name || 'Unit'}</strong> · {row.guest_name || 'Guest'}</Typography>
          <Link component="button" type="button" onClick={() => setEditing({ id: row.id, unitName: row.unit_name })}>Edit booking</Link>
          <Divider orientation="vertical" flexItem />
          <ReviewButton disabled={saving || !canReview} reviewed={checkedIds.has(row.id)} toggle={() => toggleReview(row.id)} />
          <Typography variant="body2" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
            {stayDate(row.check_in)} → {stayDate(row.check_out)}
          </Typography>
        </Box>)}
    {editing && <BookingEditDialog item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onSaved(); }} />}
  </>;
}

export default function CancelledBookingWarning({ rows = [], onSaved }) {
  const reviews = useBookingReviews(rows, onSaved);
  if (!rows.length) return null;
  return <Alert severity="warning" sx={{ mt: 2, maxWidth: 540 }}>
    <Typography variant="body2" fontWeight={600}>Cancelled reservations with amounts: {rows.length}</Typography>
    <Typography variant="body2" aria-live="polite">{reviews.checkedIds.size} checked · {rows.length - reviews.checkedIds.size} unchecked</Typography>
    <Box component="details"><Box component="summary" sx={{ cursor: 'pointer' }}>Review reservations</Box>
      <BookingReviewRows canReview rows={rows} {...reviews} onSaved={onSaved} />
    </Box>
  </Alert>;
}
