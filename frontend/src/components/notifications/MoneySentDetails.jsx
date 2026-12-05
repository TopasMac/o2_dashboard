import React from 'react';
import { Box, Typography } from '@mui/material';
import { formatMoney } from '../../utils/formatters';

export function moneySentSummary(payload = {}) {
  return [payload.unit_name, payload.guest_name, `${formatMoney(payload.amount)} MXN`, payload.booking_dates].filter(Boolean).join(' · ');
}

export default function MoneySentDetails({ payload = {} }) {
  return <Box sx={{ minWidth: 0 }}>
    <Typography sx={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, overflowWrap: 'anywhere' }}>
      {[payload.unit_name, `${formatMoney(payload.amount)} MXN`].filter(Boolean).join(' · ')}
    </Typography>
    <Typography sx={{ fontSize: 12, lineHeight: '16px', color: theme => theme.hausin.colors.textSecondary, overflowWrap: 'anywhere' }}>
      {[payload.guest_name, payload.booking_dates].filter(Boolean).join(' · ')}
    </Typography>
  </Box>;
}
