import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { Badge, Box, Button, IconButton, Popover, Tooltip, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import {
  BellIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import useNotifications from './useNotifications';
import NotificationBanner from './NotificationBanner';

import NotificationList, { NotificationRefreshButton } from './NotificationList';
export { notificationActionUrl } from './NotificationList';

export default function NotificationBell({ toolbarTarget = null, persistent = false, inlineTarget = null, inlineHeaderTarget = null }) {
  const theme = useTheme();
  const colors = theme.hausin.colors;
  const [anchor, setAnchor] = useState(null);
  const [highOnly, setHighOnly] = useState(false);
  const lastRefreshedArrival = useRef(null);
  const open = Boolean(anchor);
  const controller = useNotifications(open || Boolean(inlineTarget), 'active');
  const { unreadCount, arrivals, dismissArrival, refresh } = controller;
  useEffect(() => { if (open && inlineTarget) refresh(); }, [open, inlineTarget, refresh]);

  const latestArrivalId = arrivals[arrivals.length - 1]?.id;
  useEffect(() => {
    if (open || !inlineTarget || !latestArrivalId || latestArrivalId === lastRefreshedArrival.current) return;
    lastRefreshedArrival.current = latestArrivalId;
    refresh();
  }, [open, inlineTarget, latestArrivalId, refresh]);

  useEffect(() => { setAnchor(null); }, [toolbarTarget]);

  const close = () => setAnchor(null);
  const bellButton = (
    <Tooltip title="Notifications">
      <IconButton aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? 'notification-panel' : undefined}
        onClick={(event) => { setAnchor(event.currentTarget); }}
        sx={{ width: 36, height: 36, borderRadius: '8px', color: colors.textSecondary }}>
        <Badge badgeContent={unreadCount} max={99} sx={{ '& .MuiBadge-badge': { bgcolor: colors.primaryTeal, color: '#fff' } }}>
          <BellIcon width={21} height={21} aria-hidden="true" />
        </Badge>
      </IconButton>
    </Tooltip>
  );
  return <>
    {inlineHeaderTarget && createPortal(<Box role="group" aria-label="Filter notifications" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      {[false, true].map((filter) => <Button key={String(filter)} size="small" aria-pressed={highOnly === filter}
        onClick={() => setHighOnly(filter)} sx={{ minWidth: 0, color: 'white', bgcolor: highOnly === filter ? 'rgba(255,255,255,0.2)' : undefined }}>
        {filter ? `High (${controller.highCount})` : 'All'}
      </Button>)}
      <NotificationRefreshButton controller={controller} inHeader />
    </Box>, inlineHeaderTarget)}
    {inlineTarget && createPortal(<NotificationList controller={controller} inline highOnly={highOnly} active={!open} />, inlineTarget)}
    {arrivals.length > 0 && <NotificationBanner key={arrivals[0].id} item={arrivals[0]} onDismiss={dismissArrival} suspended={open} />}
    {toolbarTarget ? createPortal(bellButton, toolbarTarget) : persistent ? <Box sx={{ position: 'fixed', top: 14, right: 20, zIndex: theme => theme.zIndex.appBar }}>{bellButton}</Box> : bellButton}
    <Popover open={open} anchorEl={anchor} onClose={close}
      disableAutoFocus={false} disableEnforceFocus={false} disableRestoreFocus={false} keepMounted={false}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { id: 'notification-panel', role: 'dialog', 'aria-labelledby': 'notification-title',
        sx: { width: 500, maxWidth: 'calc(100vw - 24px)', mt: 1, borderRadius: '14px', border: `1px solid ${colors.border}`, boxShadow: '0 8px 28px rgba(6,24,37,0.12)', overflow: 'hidden' } } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1, bgcolor: colors.primaryTeal, color: '#fff' }}>
        <Typography id="notification-title" component="h2" sx={{ fontSize: 20, fontWeight: 600, color: 'inherit' }}>Notifications</Typography>
        <IconButton aria-label="Close notifications" onClick={close} size="small" sx={{ color: 'inherit', '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' } }}><XMarkIcon width={20} height={20} /></IconButton>
      </Box>
      {open && <NotificationList controller={controller} />}
    </Popover>
  </>;
}
