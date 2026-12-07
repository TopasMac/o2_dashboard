import React, { useCallback } from 'react';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DashboardCardHeader from './DashboardCardHeader';
import { useNotificationHost } from '../notifications/NotificationHost';

export default function DashboardNotificationsCard() {
  const host = useNotificationHost();
  const registerCardHeader = host?.registerCardHeader;
  const headerRef = useCallback((element) => registerCardHeader?.(element), [registerCardHeader]);
  const registerCard = host?.registerCard;
  const ref = useCallback((element) => registerCard?.(element), [registerCard]);
  const { hausin: { colors } } = useTheme();
  if (!host?.enabled) return null;
  return <Box component="section" aria-label="Notificaciones" sx={{ gridColumn: { lg: '1 / -1', xl: 'auto' }, height: 420, minWidth: 0, display: 'flex', flexDirection: 'column', border: `1px solid ${colors.border}`, borderRadius: '16px', bgcolor: 'white', overflow: 'hidden' }}>
    <DashboardCardHeader>Notificaciones<Box component="span" ref={headerRef} sx={{ ml: 'auto', display: 'flex' }} /></DashboardCardHeader>
    <Box ref={ref} sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, m: '14px', border: `1px solid ${colors.border}`, borderRadius: '12px', overflow: 'hidden' }} />
  </Box>;
}
