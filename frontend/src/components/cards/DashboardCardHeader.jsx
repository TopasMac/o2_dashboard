import React from 'react';
import { Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import defaultTheme from '../../theme';

export default function DashboardCardHeader({ children, sx }) {
  const colors = useTheme().hausin?.colors || defaultTheme.hausin.colors;
  return <Typography component="h2" data-testid="dashboard-card-header" sx={{
    m: 0, height: 54, minHeight: 54, boxSizing: 'border-box', flexShrink: 0,
    display: 'flex', alignItems: 'center', gap: 0.5, px: 2,
    '& [role="group"] > button[aria-pressed] + button[aria-pressed]': { ml: '6px' },
    '& [role="group"] > button[aria-pressed] + button[aria-pressed]::before': {
      content: '""', position: 'absolute', left: '-5.5px', top: '50%',
      transform: 'translateY(-50%)', height: 14, width: '1px',
      bgcolor: 'rgba(255,255,255,0.5)', pointerEvents: 'none',
    },
    bgcolor: colors.primaryTeal, color: 'white', fontSize: 20,
    fontWeight: 700, lineHeight: 1.2, ...sx,
  }}>{children}</Typography>;
}
