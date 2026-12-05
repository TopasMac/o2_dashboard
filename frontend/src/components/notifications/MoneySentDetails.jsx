import React from 'react';
import { Typography } from '@mui/material';
import { notificationStayLabel } from './notificationStayLabel';
import { formatMoney } from '../../utils/formatters';

export function moneySentSummary(payload = {}) {
  return [payload.unit_name, notificationStayLabel(payload.booking_dates)].filter(Boolean).join(' · ');
}

export function moneySentTitle({ amount, guest_name } = {}) {
  const formattedAmount = formatMoney(amount);
  const firstName = guest_name?.trim().split(/\s+/)[0];
  return formattedAmount && firstName ? `$${formattedAmount} sent to ${firstName}` : 'Airbnb — Money Sent';
}

export default function MoneySentDetails({ payload = {} }) {
  return <Typography sx={{ minWidth: 0, fontSize: 12, lineHeight: '16px', color: theme => theme.hausin.colors.textSecondary, overflowWrap: 'anywhere' }}>
    {moneySentSummary(payload)}
  </Typography>;
}
