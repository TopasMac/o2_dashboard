import React, { useEffect, useRef, useState } from 'react';
import { Box, IconButton, Portal, Rating, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { moneySentSummary, moneySentTitle } from './MoneySentDetails';
import { reviewStayLabel } from './PublishedReviewDetails';
import { bookingGuest, notificationPresentation } from './notificationPresentation';

// No API calls: showing, timing out or dismissing this banner never changes inbox state.
export default function NotificationBanner({ item, onDismiss, suspended = false }) {
  const colors = useTheme().hausin.colors;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inactive, setInactive] = useState(document.visibilityState === 'hidden');
  const remaining = useRef(3000);
  const paused = suspended || hovered || focused || inactive;
  const { Icon, title: defaultTitle, status } = notificationPresentation(item);
  const payload = item.payload || {};
  const context = [payload.guest_name, payload.unit_name, payload.booking_dates || reviewStayLabel(payload.check_in, payload.check_out)].filter(Boolean).join(' · ');
  const title = item.notification_type === 'money_sent' ? moneySentTitle(payload) : defaultTitle;
  const changeContext = [payload.unit_name, payload.guest_name, payload.has_date_change && 'Dates', payload.has_guest_change && 'Guests'].filter(Boolean).join(' · ');
  const detail = item.notification_type === 'front_desk_booking'
    ? [bookingGuest(payload.guest_name), (payload.guests || 'X') + ' pax', status || reviewStayLabel(payload.check_in, payload.check_out)].filter(Boolean).join(' · ')
    : item.notification_type === 'reservation_change_requested' ? changeContext : item.notification_type === 'money_sent' ? moneySentSummary(payload) : context || item.message || '';
  const rating = item.notification_type === 'review_published' && Number.isInteger(payload.rating) && payload.rating >= 1 && payload.rating <= 5 ? payload.rating : null;
  const accent = item.priority === 'critical' ? colors.danger : item.priority === 'high' ? colors.warningAccent : colors.primaryTeal;

  useEffect(() => {
    if (suspended) { setHovered(false); setFocused(false); }
  }, [suspended]);

  useEffect(() => {
    const blur = () => setInactive(true);
    const focus = () => setInactive(document.visibilityState === 'hidden');
    window.addEventListener('blur', blur); window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      window.removeEventListener('blur', blur); window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, []);

  useEffect(() => {
    if (paused) return undefined;
    const start = Date.now();
    const timer = setTimeout(onDismiss, remaining.current);
    return () => { clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (Date.now() - start)); };
  }, [paused, onDismiss]);

  return <Portal>
    <Box role="status" aria-live="polite" aria-atomic="true" aria-label="New notification"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      sx={{ visibility: suspended ? 'hidden' : 'visible', pointerEvents: suspended ? 'none' : 'auto', position: 'fixed', top: 80, right: 20, zIndex: theme => theme.zIndex.snackbar,
        width: 430, maxWidth: 'calc(100vw - 24px)', bgcolor: '#fff', color: colors.textPrimary,
        border: `1px solid ${colors.border}`, borderLeft: `5px solid ${accent}`, borderRadius: '12px',
        boxShadow: '0 8px 28px rgba(6,24,37,0.14)', overflow: 'hidden', '@media(max-width:600px)': { right: 12 } }}>
      <Box sx={{ display: 'flex', gap: 1.25, px: 1.5, py: 1, alignItems: 'center' }}>
        <Box sx={{ width: 32, height: 32, display: 'grid', placeItems: 'center', flexShrink: 0, bgcolor: colors.subtle, color: accent, borderRadius: '8px' }}>
          <Icon width={20} height={20} aria-hidden="true" />
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="div" noWrap title={title} sx={{ fontSize: 14, lineHeight: '20px', fontWeight: 600 }}>{title}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, height: 18, minWidth: 0 }}>
            {rating !== null && <Rating value={rating} readOnly getLabelText={(value) => `${value} out of 5 stars`}
              sx={{ fontSize: 14, flexShrink: 0, color: colors.ratingGold, '& .MuiRating-iconEmpty': { color: colors.muted } }} />}
            <Typography noWrap title={detail} sx={{ minWidth: 0, fontSize: 13, lineHeight: '18px', color: colors.textSecondary }}>{detail}</Typography>
          </Box>
        </Box>
        <IconButton size="small" aria-label="Dismiss notification banner" onClick={onDismiss} sx={{ alignSelf: 'flex-start', mr: -0.5 }}><XMarkIcon width={19} height={19} /></IconButton>
      </Box>
      <Box aria-hidden="true" sx={{ height: 3, bgcolor: colors.subtle }}>
        <Box sx={{ height: '100%', bgcolor: accent, transformOrigin: 'left', animation: 'hausin-banner-countdown 3000ms linear forwards',
          animationPlayState: paused ? 'paused' : 'running', '@keyframes hausin-banner-countdown': { from: { transform: 'scaleX(1)' }, to: { transform: 'scaleX(0)' } },
          '@media(prefers-reduced-motion:reduce)': { animation: 'none' } }} />
      </Box>
    </Box>
  </Portal>;
}
