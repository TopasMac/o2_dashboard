import React from 'react';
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

export default function FrontDeskBooking({ payload }) {
  const { unit_name, guest_name, guests, check_in, check_out } = payload;
  const stay = notificationStayLabel(reviewStayLabel(check_in, check_out)).replace(/([a-z])–/i, '$1 – ');
  const names = guest_name?.replace(/\s+\([^()]*\)$/, '').trim().split(/\s+/);
  const guest = names?.length > 1 ? names[0] + ' ' + names.at(-1) : names?.[0] || '[nombre]';
  return <Box sx={{ minWidth: 0 }}>
    <Typography component="div" sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, fontSize: 13, lineHeight: '18px', whiteSpace: 'nowrap' }}>
      <strong>{unit_name}</strong> · <Typography component="span" noWrap title={guest_name} sx={{ fontSize: 'inherit', lineHeight: 'inherit' }}>{guest}</Typography> · {guests || 'X'} pax
    </Typography>
    <Typography noWrap sx={{ fontSize: 12, lineHeight: '16px', color: theme => theme.hausin.colors.textSecondary }}>
      {stay}
    </Typography>
  </Box>;
}
