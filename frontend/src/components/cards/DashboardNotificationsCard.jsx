import React, { useCallback } from 'react';
import { BellIcon } from '@heroicons/react/24/outline';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DashboardCardHeader from './DashboardCardHeader';
import { useNotificationHost } from '../notifications/NotificationHost';

export default function DashboardNotificationsCard({ threeRows = false }) {
  const host = useNotificationHost();
  const registerCardHeader = host?.registerCardHeader;
  const headerRef = useCallback((element) => registerCardHeader?.(element), [registerCardHeader]);
  const registerCard = host?.registerCard;
  const ref = useCallback((element) => registerCard?.(element), [registerCard]);
  const { hausin: { colors } } = useTheme();
  if (!host?.enabled) return null;
  const rowStyles = threeRows ? {
    '--notice-row': '72px',
    flex: 'none',
    '& article[data-notification-id]': {
      height: 'var(--notice-row)', minHeight: 0, boxSizing: 'border-box',
      px: 1, py: 0.5, gap: 0.75, overflowY: 'auto',
      '& h3': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
    }
  } : { height: 420 };
  const listStyles = threeRows
    ? { height: 'calc(3 * var(--notice-row))' }
    : { flex: 1, minHeight: 0, m: '14px', border: `1px solid ${colors.border}`, borderRadius: '12px' };
  return <Box component="section" aria-label="Notifications" sx={{
    ...rowStyles, boxSizing: 'border-box', minWidth: 0, display: 'flex', flexDirection: 'column',
    border: `1px solid ${colors.border}`, borderRadius: '16px', bgcolor: 'white', overflow: 'hidden'
  }}>
    <DashboardCardHeader sx={threeRows ? {
      height: 42, minHeight: 42, px: 1, fontSize: 15,
      '& button': { px: 0.5, fontSize: 12 }
    } : undefined}>
      <BellIcon width={17} aria-hidden="true" />Notifications
      <Box component="span" ref={headerRef} sx={{ ml: 'auto', display: 'flex' }} />
    </DashboardCardHeader>
    <Box ref={ref} sx={{ display: 'flex', flexDirection: 'column', ...listStyles, overflow: 'hidden' }} />
  </Box>;
}
