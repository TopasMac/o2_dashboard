import React from 'react';
import { CheckCircleIcon } from '@heroicons/react/24/outline';
import { bookingGuest } from './notificationPresentation';
import { Box, Typography } from '@mui/material';
import { reviewStayLabel } from './PublishedReviewDetails';
import { notificationStayLabel } from './notificationStayLabel';

const dayMonth = date => date.slice(8, 10) + '/' + date.slice(5, 7);

export function frontDeskText({ unit_name, guest_name, guests, check_in, check_out }) {
  return [
    '📋 NUEVA RESERVA',
    '',
    `🚪 Unidad: ${unit_name}`,
    `👤 Huésped: ${guest_name || '[nombre]'} (${guests || 'X'} pax)`,
    `🔑 Check-in: ${dayMonth(check_in)}`,
    `👋 Check-out: ${dayMonth(check_out)}`,
    '',
    '¡Gracias!',
  ].join('\n');
}

export default function FrontDeskBooking({ payload, status, sent }) {
  const { guest_name, guests, check_in, check_out } = payload;
  const stay = notificationStayLabel(reviewStayLabel(check_in, check_out)).replace(/([a-z])–/i, '$1 – ');
  const guest = bookingGuest(guest_name);
  if (status) return <Box sx={{ minWidth: 0 }}>
    <Typography noWrap sx={{ fontSize: 12, lineHeight: '17px', color: theme => theme.hausin.colors.textSecondary }}>
      {guest} · {guests || 'X'} pax · {stay}
    </Typography>
    <Typography sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 600, fontSize: 12, lineHeight: '17px',
      color: theme => sent ? theme.hausin.colors.primaryTeal : theme.hausin.colors.warningAccent }}>
      {sent && <CheckCircleIcon width={15} height={15} aria-hidden="true" />}{status}
    </Typography>
  </Box>;
  return <Box sx={{ minWidth: 0 }}>
    <Typography component="div" sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, fontSize: 13, lineHeight: '18px', whiteSpace: 'nowrap' }}>
      <Typography component="span" noWrap title={guest} sx={{ fontSize: 'inherit', lineHeight: 'inherit' }}>{guest}</Typography> · {guests || 'X'} pax
    </Typography>
    <Typography noWrap sx={{ fontSize: 12, lineHeight: '16px', color: theme => theme.hausin.colors.textSecondary }}>
      {stay}
    </Typography>
  </Box>;
}
