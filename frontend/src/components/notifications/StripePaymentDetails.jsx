import React from 'react';
import { Box, Tooltip, Typography } from '@mui/material';

export function stripePaymentTitle(payload) {
  return payload?.product_name ? `Stripe payment · ${payload.product_name}` : 'Stripe payment';
}

// For the usual MXN/MXN payment use the local dollar symbol. Keep explicit codes for FX.
function amountLabel(formatted, localPesos) {
  return localPesos ? formatted?.replace(/^MXN /, '$') : formatted;
}

export default function StripePaymentDetails({ payload = {} }) {
  const localPesos = payload.currency === 'mxn' && (!payload.net_currency || payload.net_currency === 'mxn');
  const description = payload.product_description || payload.description;
  const paid = amountLabel(payload.formatted_amount, localPesos);
  const net = amountLabel(payload.formatted_net, localPesos) || 'pending';
  const amounts = `Paid: ${paid} · Net: ${net}`;
  return <Box sx={{ minWidth: 0, color: theme => theme.hausin.colors.textSecondary }}>
    <Tooltip title={description || ''}><Typography noWrap tabIndex={description ? 0 : undefined} sx={{ fontSize: 13, lineHeight: '18px' }}>{description || '—'}</Typography></Tooltip>
    <Typography noWrap title={amounts} sx={{ fontSize: 12, lineHeight: '16px' }}>
      Paid: {paid} · <Box component="span" sx={{ fontWeight: 600, color: theme => theme.hausin.colors.primaryTeal }}>Net: {net}</Box>
    </Typography>
  </Box>;
}
