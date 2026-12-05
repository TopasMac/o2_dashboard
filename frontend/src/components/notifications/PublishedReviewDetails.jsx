import { notificationStayLabel } from './notificationStayLabel';
import React from 'react';
import { Box, Rating, Typography } from '@mui/material';

function parsedDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function reviewDateLabel(value) {
  const date = parsedDate(value);
  return date ? date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
}

export function reviewStayLabel(checkIn, checkOut) {
  const from = parsedDate(checkIn); const to = parsedDate(checkOut);
  if (!from || !to) return '';
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  if (sameYear && from.getUTCMonth() === to.getUTCMonth()) return `${from.getUTCDate()}–${reviewDateLabel(checkOut)}`;
  const start = sameYear ? from.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : reviewDateLabel(checkIn);
  return `${start}–${reviewDateLabel(checkOut)}`;
}

export default function PublishedReviewDetails({ item, compact = false, bell = false }) {
  const payload = item.payload || {};
  const rating = Number.isInteger(payload.rating) && payload.rating >= 1 && payload.rating <= 5 ? payload.rating : null;
  const stay = reviewStayLabel(payload.check_in, payload.check_out);
  if (bell) return <Box sx={{ minWidth: 0 }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
      {rating !== null && <Rating value={rating} readOnly size="small" getLabelText={(value) => `${value} out of 5 stars`}
        sx={{ fontSize: 16, lineHeight: 1, color: theme => theme.hausin.colors.ratingGold, '& .MuiRating-iconEmpty': { color: theme => theme.hausin.colors.muted } }} />}
      <Typography sx={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, overflowWrap: 'anywhere' }}>{payload.unit_name}</Typography>
    </Box>
    <Typography sx={{ fontSize: 12, lineHeight: '16px', color: theme => theme.hausin.colors.textSecondary, overflowWrap: 'anywhere' }}>
      {[payload.guest_name?.trim().split(/\s+/)[0], notificationStayLabel(stay)].filter(Boolean).join(' · ')}
    </Typography>
  </Box>;
  return <Box sx={{ mt: 0.5 }}>
    {rating !== null && <Rating value={rating} readOnly size="small" getLabelText={(value) => `${value} out of 5 stars`}
      sx={{ display: 'flex', width: 'fit-content', color: theme => theme.hausin.colors.ratingGold,
        '& .MuiRating-iconEmpty': { color: theme => theme.hausin.colors.muted } }} />}
    <Typography sx={{ mt: 0.5, fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>{payload.unit_name}</Typography>
    <Typography sx={{ fontSize: 13, color: theme => theme.hausin.colors.textSecondary, overflowWrap: 'anywhere' }}>
      {item.message || `${payload.guest_name || 'A guest'} left a ${rating}-star review.`}
    </Typography>
    {!compact && stay && <Typography sx={{ mt: 0.5, fontSize: 12, color: theme => theme.hausin.colors.textSecondary }}>Stay: {stay}</Typography>}
  </Box>;
}
