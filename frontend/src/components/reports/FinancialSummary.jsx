import React from 'react';
import { Box, Paper, Typography } from '@mui/material';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol' });
export const money = value => currency.format(value);
const teal = theme => theme.hausin.colors.primaryTeal;
const labelStyle = { fontSize: 13, lineHeight: 1.3, color: 'text.secondary' };

const resultColor = value => value > 0 ? teal : value < 0 ? 'error.main' : 'text.primary';
const marginLabel = (net, income) => income && net != null ? `${(net / income * 100).toFixed(1)}% margin` : '— margin';

export default function FinancialSummary({ income, expenses, incomeLabel = 'Total Income', expenseLabel = 'Total Expenses', title = 'Net Result', period, combinedResult, supportingMetrics }) {
  const combined = period !== undefined;
  const net = combined ? combinedResult : income == null || expenses == null ? null : income - expenses;
  const margin = income ? net / income * 100 : null;
  const supporting = supportingMetrics ?? [
    { label: incomeLabel, value: income },
    { label: expenseLabel, value: expenses },
  ];
  return (
    <Paper component="section" aria-label={title === 'Net Result' ? 'Financial summary' : title} variant="outlined" sx={{
      justifySelf: 'start', width: '33.333%', minWidth: 'max-content', minHeight: 84, boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2.5,
      px: 1.75, py: 1, borderRadius: 2, bgcolor: 'background.paper', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
    }}>
      <Box>
        <Typography sx={labelStyle}>{title}</Typography>
        <Typography sx={{ fontSize: 'clamp(28px, 2vw, 32px)', fontWeight: 700, lineHeight: 1.1,
          color: resultColor(net) }}>{net == null ? '—' : money(net)}</Typography>
        <Typography sx={{ fontSize: 12.5, lineHeight: 1.4,
          color: margin == null || margin === 0 ? 'text.secondary' : margin < 0 ? 'error.main' : teal }}>
          {combined ? period : marginLabel(net, income)}
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, textAlign: 'right' }}>
        {supporting.map(({ label, value, marginIncome }) => (
          <Box key={label} sx={{ '&:not(:first-of-type)': { pl: 1.5, borderLeft: 1, borderColor: 'divider' } }}>
            <Typography sx={labelStyle}>{label}</Typography>
            <Typography sx={{ mt: 0.25, fontSize: 16, fontWeight: 600, lineHeight: 1.25, color: combined ? resultColor(value) : undefined }}>{value == null ? '—' : money(value)}</Typography>
            {combined && <Typography sx={{ fontSize: 12.5, lineHeight: 1.4, color: marginIncome ? resultColor(value / marginIncome) : 'text.secondary' }}>
              {marginLabel(value, marginIncome)}
            </Typography>}
          </Box>
        ))}
      </Box>
    </Paper>
  );
}
