import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { Badge, Box, Button, CircularProgress, IconButton, Popover, Tooltip, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import {
  ArchiveBoxIcon, ArrowPathIcon, ArrowTopRightOnSquareIcon, BellIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import useNotifications from './useNotifications';
import { buildReviewText } from '../../utils/airbnbReviewDraft';
import NotificationBanner from './NotificationBanner';
import MoneySentDetails from './MoneySentDetails';
import PublishedReviewDetails from './PublishedReviewDetails';
import { notificationPresentation } from './notificationPresentation';

export function notificationActionUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function receivedLabel(value, includeYear = true) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', ...(includeYear ? { year: 'numeric' } : {}), timeZone: 'America/Cancun',
  });
}

export default function NotificationBell({ toolbarTarget = null, persistent = false }) {
  const theme = useTheme();
  const colors = theme.hausin.colors;
  const [anchor, setAnchor] = useState(null);
  const [copyFeedback, setCopyFeedback] = useState({});

  const copyReview = async (item) => {
    try {
      await navigator.clipboard.writeText(buildReviewText(item.payload?.guest_name));
      setCopyFeedback((previous) => ({ ...previous, [item.id]: 'Review text copied' }));
    } catch {
      setCopyFeedback((previous) => ({ ...previous, [item.id]: 'Could not copy review text. Please copy it from Reseñas Airbnb.' }));
    }
  };
  const [visibility, setVisibility] = useState(0);
  const list = useRef(null);
  const open = Boolean(anchor);
  const { items, total, unreadCount, loading, error, readError, actionError, busy,
    refresh, loadMore, retry, markRead, changeArchive, retryReads, arrivals, dismissArrival } = useNotifications(open, 'active');

  useEffect(() => {
    const onVisibility = () => setVisibility((value) => value + 1);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const root = list.current;
    if (!open || !root || loading || readError || document.visibilityState === 'hidden') return undefined;
    const rows = [...root.querySelectorAll('[data-notification-id]')];
    const read = (ids) => { if (document.visibilityState !== 'hidden') markRead(ids); };
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver((entries) => {
        read(entries.filter((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.8)
          .map((entry) => Number(entry.target.dataset.notificationId)));
      }, { root, threshold: 0.8 });
      rows.forEach((row) => observer.observe(row));
      return () => observer.disconnect();
    }
    // Geometry fallback still marks only genuinely visible rows, never the complete fetched page.
    const check = () => {
      const bounds = root.getBoundingClientRect();
      if (!bounds.height) return;
      read(rows.filter((row) => {
        const box = row.getBoundingClientRect();
        const visible = Math.max(0, Math.min(bounds.bottom, box.bottom) - Math.max(bounds.top, box.top));
        return box.height > 0 && visible / box.height >= 0.8;
      }).map((row) => Number(row.dataset.notificationId)));
    };
    check(); root.addEventListener('scroll', check); window.addEventListener('resize', check);
    return () => { root.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [open, items, loading, readError, markRead, visibility]);

  useEffect(() => { setAnchor(null); }, [toolbarTarget]);

  const close = () => setAnchor(null);
  const actionStyle = { color: colors.primaryTeal, fontSize: 12, minWidth: 0, px: 0.5, py: 0.25, gap: 0.5, lineHeight: 1.5 };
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
      {(error || readError || actionError) && <Box role="alert" sx={{ px: 2, pb: 1, fontSize: 13, color: colors.danger }}>
        {error || readError || actionError}
        {(error || readError) && <Button size="small" onClick={error ? retry : retryReads}>Retry</Button>}
      </Box>}
      <Box ref={list} id="notification-list" role="region" aria-label="Active notifications" aria-busy={loading}
        onScroll={(event) => { const el = event.currentTarget; if (!error && !loading && items.length < total && el.scrollHeight - el.scrollTop - el.clientHeight < 100) loadMore(); }}
        sx={{ maxHeight: 'min(576px, calc(100dvh - 240px))', minHeight: 96, overflowY: 'auto', overscrollBehavior: 'contain', borderTop: `1px solid ${colors.border}` }}>
        {!loading && !error && !items.length && <Typography sx={{ p: 3, color: colors.textSecondary }}>
          No active notifications
        </Typography>}
        {items.map((item) => {
          const { Icon, title: presentationTitle, key: iconKey } = notificationPresentation(item);
          const href = notificationActionUrl(item.action_url);
          const priority = ['high', 'critical'].includes(item.priority) ? item.priority : null;
          const iconColor = priority === 'critical' ? colors.danger : priority === 'high' ? colors.warningAccent : colors.primaryTeal;
          const publishedReview = item.notification_type === 'review_published';
          const moneySent = item.notification_type === 'money_sent';
          const compactDetails = publishedReview || moneySent;
          const receivedReview = item.notification_type === 'review_received';
          const title = receivedReview && item.payload?.guest_name ? `${item.payload.guest_name} wrote a review` : publishedReview ? presentationTitle : item.title;
          const reviewContext = [item.payload?.unit_name, item.payload?.booking_dates].filter(Boolean).join(' · ');
          const context = [item.payload?.guest_name, item.payload?.unit_name, item.payload?.booking_dates].filter(Boolean).join(' · ');
          return <Box component="article" key={item.id} data-notification-id={item.id} aria-label={title}
            sx={{ minHeight: 72, px: 2, py: 1, display: 'flex', alignItems: 'flex-start', gap: 1.25, borderBottom: `1px solid ${colors.subtle}` }}>
            <Box sx={{ mt: 0.25, flexShrink: 0, width: 32, height: 32, display: 'grid', placeItems: 'center', bgcolor: colors.subtle, borderRadius: '8px', color: iconColor }}>
              <Icon width={20} height={20} data-testid={`notification-icon-${iconKey}`} aria-hidden="true" />
            </Box>
            <Box sx={{ minWidth: 0, flex: 1, ...(compactDetails ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: 1 } : {}) }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ...(compactDetails ? { gridColumn: '1 / -1' } : {}) }}>
                <Typography component="h3" sx={{ flex: 1, fontSize: 14, lineHeight: '20px', fontWeight: 600, color: colors.textPrimary, overflowWrap: 'anywhere' }}>{title}</Typography>
                <Typography component="time" dateTime={item.received_at} sx={{ fontSize: 12, color: colors.textSecondary, flexShrink: 0 }}>{receivedLabel(item.received_at, false)}</Typography>
                {!item.read_at && <Box component="span" aria-label="Unread" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: colors.primaryTeal, flexShrink: 0 }} />}
              </Box>
              {moneySent ? <MoneySentDetails payload={item.payload} /> : item.notification_type === 'review_published' ? <PublishedReviewDetails item={item} bell />
                : !receivedReview && <Typography sx={{ fontSize: 13, color: colors.textSecondary, overflowWrap: 'anywhere' }}>{context || item.message}</Typography>}
              {priority && <Typography sx={{ fontSize: 12, color: iconColor }}>{priority === 'critical' ? 'Critical' : 'High'}</Typography>}
              <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 0.5, ...(compactDetails ? { gridColumn: 2, gridRow: 2, alignSelf: 'start', flexWrap: 'nowrap', mt: 0 } : {}) }}>
                {receivedReview && <Typography sx={{ flex: '1 1 140px', fontSize: 13, color: colors.textSecondary, overflowWrap: 'anywhere' }}>{reviewContext || item.message}</Typography>}
                {href && <Button component="a" href={href} target="_blank" rel="noopener noreferrer"
                  onClick={receivedReview ? () => { copyReview(item); } : undefined}
                  title={receivedReview ? copyFeedback[item.id] || 'Copy review text and open Airbnb' : undefined} sx={{ ...actionStyle, ...(receivedReview ? { ml: 'auto', flexShrink: 0 } : {}) }}>
                  {receivedReview ? 'Review' : publishedReview ? 'View' : item.action_label || 'Open'}<ArrowTopRightOnSquareIcon width={13} height={13} aria-hidden="true" />
                </Button>}
                <Button disabled={busy.includes(item.id)} onClick={() => changeArchive(item.id, 'archive')}
                  aria-label={`Archive notification ${item.id}`}
                  title="Archive"
                  sx={{ ...actionStyle, ml: receivedReview ? 0 : 'auto', color: colors.textSecondary, width: 28, height: 28, flexShrink: 0 }}>
                  <ArchiveBoxIcon width={15} height={15} aria-hidden="true" />

                </Button>
              </Box>
              {receivedReview && copyFeedback[item.id] && <Typography role="status" sx={{ fontSize: 12, color: colors.textSecondary }}>{copyFeedback[item.id]}</Typography>}
            </Box>
          </Box>;
        })}
        {loading && <Box role="status" aria-label="Loading notifications" sx={{ display: 'flex', justifyContent: 'center', p: 2 }}><CircularProgress size={20} /></Box>}
        {!loading && !error && items.length < total && <Box sx={{ textAlign: 'center', p: 1 }}><Button size="small" onClick={loadMore}>Load more</Button></Box>}
      </Box>
      <Box sx={{ px: 2, py: 0, height: 40, boxSizing: 'border-box', flexShrink: 0, bgcolor: colors.subtle, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1 }}>
        <Tooltip title="Refresh notifications"><span><IconButton size="small" aria-label="Refresh notifications" onClick={refresh} disabled={loading}><ArrowPathIcon width={15} height={15} /></IconButton></span></Tooltip>
      </Box>
    </Popover>
  </>;
}
