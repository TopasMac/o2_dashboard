import React, { useEffect, useRef, useState } from 'react';
import { Box, IconButton, Portal, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { XMarkIcon } from '@heroicons/react/24/outline';
import PublishedReviewDetails from './PublishedReviewDetails';
import { notificationPresentation } from './notificationPresentation';

// No API calls: showing, timing out or dismissing this banner never changes inbox state.
export default function NotificationBanner({ item, onDismiss }) {
  const colors = useTheme().hausin.colors;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inactive, setInactive] = useState(document.visibilityState === 'hidden');
  const remaining = useRef(3000);
  const paused = hovered || focused || inactive;
  const { Icon, title } = notificationPresentation(item);
  const context = [item.payload?.guest_name, item.payload?.unit_name, item.payload?.booking_dates].filter(Boolean).join(' · ');
  const accent = item.priority === 'critical' ? colors.danger : item.priority === 'high' ? colors.warningAccent : colors.primaryTeal;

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
      sx={{ position: 'fixed', top: 80, right: 20, zIndex: theme => theme.zIndex.snackbar,
        width: 430, maxWidth: 'calc(100vw - 24px)', bgcolor: '#fff', color: colors.textPrimary,
        border: `1px solid ${colors.border}`, borderLeft: `5px solid ${accent}`, borderRadius: '12px',
        boxShadow: '0 8px 28px rgba(6,24,37,0.14)', overflow: 'hidden', '@media(max-width:600px)': { right: 12 } }}>
      <Box sx={{ display: 'flex', gap: 1.5, p: 2, alignItems: 'flex-start' }}>
        <Box sx={{ width: 40, height: 40, display: 'grid', placeItems: 'center', flexShrink: 0, bgcolor: colors.subtle, color: accent, borderRadius: '10px' }}>
          <Icon width={24} height={24} aria-hidden="true" />
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="div" sx={{ fontSize: 16, fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</Typography>
          {item.notification_type === 'review_published' ? <PublishedReviewDetails item={item} compact />
            : <Typography sx={{ mt: 0.25, fontSize: 13, color: colors.textSecondary, overflowWrap: 'anywhere' }}>{context || item.message}</Typography>}
          {item.notification_type === 'review_received' && <Typography sx={{ fontSize: 13, color: colors.textSecondary }}>wrote a review</Typography>}
        </Box>
        <IconButton size="small" aria-label="Dismiss notification banner" onClick={onDismiss} sx={{ mt: -0.5, mr: -0.5 }}><XMarkIcon width={19} height={19} /></IconButton>
      </Box>
      <Box aria-hidden="true" sx={{ height: 3, bgcolor: colors.subtle }}>
        <Box sx={{ height: '100%', bgcolor: accent, transformOrigin: 'left', animation: 'hausin-banner-countdown 3000ms linear forwards',
          animationPlayState: paused ? 'paused' : 'running', '@keyframes hausin-banner-countdown': { from: { transform: 'scaleX(1)' }, to: { transform: 'scaleX(0)' } },
          '@media(prefers-reduced-motion:reduce)': { animation: 'none' } }} />
      </Box>
    </Box>
  </Portal>;
}
