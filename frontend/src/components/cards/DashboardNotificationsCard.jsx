import React, { useCallback } from 'react';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DashboardCardHeader from './DashboardCardHeader';
import { useNotificationHost } from '../notifications/NotificationHost';

export default function DashboardNotificationsCard({ footerRef }) {
  const host = useNotificationHost();
  const registerCardHeader = host?.registerCardHeader;
  const headerRef = useCallback((element) => registerCardHeader?.(element), [registerCardHeader]);
  const registerCard = host?.registerCard;
  const ref = useCallback((element) => registerCard?.(element), [registerCard]);
  const { hausin: { colors } } = useTheme();
  if (!host?.enabled && !footerRef) return null;
  return <Box component="section" aria-label="Notifications" sx={{ height: footerRef ? '100%' : 420, boxSizing: 'border-box', minWidth: 0, display: 'flex', flexDirection: 'column', border: `1px solid ${colors.border}`, borderRadius: '16px', bgcolor: 'white', overflow: 'hidden' }}>
    <DashboardCardHeader>Notifications<Box component="span" ref={headerRef} sx={{ ml: 'auto', display: 'flex' }} /></DashboardCardHeader>
    <Box ref={ref} sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, m: '14px', border: `1px solid ${colors.border}`, borderRadius: '12px', overflow: 'hidden' }} />
    {footerRef && <div ref={footerRef} />}
  </Box>;
}
