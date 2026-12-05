import React from 'react';
import { Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import defaultTheme from '../../theme';

export default function DashboardCardHeader({ children, sx }) {
  const colors = useTheme().hausin?.colors || defaultTheme.hausin.colors;
  return <Typography component="h2" data-testid="dashboard-card-header" sx={{
    m: 0, height: 54, minHeight: 54, boxSizing: 'border-box', flexShrink: 0,
    display: 'flex', alignItems: 'center', gap: 0.5, px: 2,
    bgcolor: colors.primaryTeal, color: 'white', fontSize: 20,
    fontWeight: 700, lineHeight: 1.2, ...sx,
  }}>{children}</Typography>;
}
