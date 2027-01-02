import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Snackbar, Tooltip, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { ArchiveBoxIcon, ClipboardDocumentIcon, ArrowPathIcon, ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { buildReviewText } from '../../utils/airbnbReviewDraft';
import StripePaymentDetails, { stripePaymentTitle } from './StripePaymentDetails';
import MoneySentDetails, { moneySentTitle } from './MoneySentDetails';
import { notificationStayLabel } from './notificationStayLabel';
import InquiryDialog from './InquiryDialog';
import FrontDeskBooking, { frontDeskText } from './FrontDeskBooking';
import PublishedReviewDetails from './PublishedReviewDetails';
import { dashboardFormSx, DashboardFormActions } from '../layout/DashboardForm';
import { softwareTransaction } from './softwareTransaction';
import { notificationActions, notificationPresentation } from './notificationPresentation';

export { notificationActionUrl } from './notificationPresentation';

const NewO2TransactionForm = React.lazy(() => import('../forms/NewO2TransactionForm'));

function receivedLabel(value, includeYear = true) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', ...(includeYear ? { year: 'numeric' } : {}), timeZone: 'America/Cancun',
  });
}

function NotificationRefreshButton({ controller }) {
  return <Tooltip title="Refresh notifications"><span><IconButton size="small" aria-label="Refresh notifications" onClick={controller.refresh} disabled={controller.loading}>
    <ArrowPathIcon width={17} height={17} />
  </IconButton></span></Tooltip>;
}

export default function NotificationList({ controller, inline = false, highOnly = false, active = true }) {
  const colors = useTheme().hausin.colors;
  const [inquiry, setInquiry] = useState(null);
  const [expenseDialog, setExpenseDialog] = useState(null);
  const [saving, setSaving] = useState(false);
  const closeTransaction = () => {
    if (!saving) setExpenseDialog(null);
  };
  const [copyFeedback, setCopyFeedback] = useState({});

  const [bookingFeedback, setBookingFeedback] = useState('');
  const copyText = async (item, booking = false) => {
    try {
      await navigator.clipboard.writeText(booking ? frontDeskText(item.payload) : buildReviewText(item.payload?.guest_name));
      if (booking) setBookingFeedback('Copied');
      else setCopyFeedback((previous) => ({ ...previous, [item.id]: 'Review text copied' }));
    } catch {
      if (booking) setBookingFeedback('Could not copy. Check clipboard permissions.');
      else setCopyFeedback((previous) => ({ ...previous, [item.id]: 'Could not copy review text. Please copy it from Reseñas Airbnb.' }));
    }
  };
  const [visibility, setVisibility] = useState(0);
  const list = useRef(null);
  const [selectedId, setSelectedId] = useState(null);
  const [displayedIds, setDisplayedIds] = useState([]);
  const selectRow = (id) => {
    setSelectedId(id);
    if (controller.items.find(item => item.id === id)?.notification_type !== 'website_inquiry') markRead([id]);
  };
  const moveSelection = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectRow(Number(event.currentTarget.dataset.notificationId));
      return;
    }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const rows = [...list.current.querySelectorAll('[data-notification-id]')];
    const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      selectRow(Number(next.dataset.notificationId));
      next.focus();
    }
  };
  const { items, total, loading, error, readError, actionError, busy,
    loadMore, retry, markRead, changeArchive, retryReads } = controller;

  const visibleItems = items.filter((item) => inline
    ? !highOnly || item.priority === 'high'
    : !item.read_at || displayedIds.includes(item.id));

  const needsMore = inline ? highOnly && visibleItems.length < controller.highCount
    : controller.unreadCount > 0 && !visibleItems.length;
  useEffect(() => {
    if (active && needsMore && items.length < total && !loading && !error) {
      loadMore();
    }
  }, [active, needsMore, items.length, total, loading, error, loadMore]);

  useEffect(() => {
    if (inline) return undefined;
    const onVisibility = () => setVisibility((value) => value + 1);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [inline]);

  useEffect(() => {
    const root = list.current;
    if (inline || !root || loading || readError || document.visibilityState === 'hidden') return undefined;
    const rows = [...root.querySelectorAll('[data-notification-id]:not([data-inquiry])')];
    const read = (ids) => {
      if (!ids.length || document.visibilityState === 'hidden') return;
      setDisplayedIds((previous) => ids.every((id) => previous.includes(id)) ? previous : [...new Set([...previous, ...ids])]);
      markRead(ids);
    };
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
      if (root.closest('[aria-hidden="true"], [inert]')) return;
      const bounds = root.getBoundingClientRect();
      let top = Math.max(bounds.top, 0);
      let bottom = Math.min(bounds.bottom, window.innerHeight);
      for (let parent = root.parentElement; parent; parent = parent.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(window.getComputedStyle(parent).overflowY)) {
          const clip = parent.getBoundingClientRect();
          top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);
        }
      }
      if (!bounds.height) return;
      read(rows.filter((row) => {
        const box = row.getBoundingClientRect();
        const visible = Math.max(0, Math.min(bottom, box.bottom) - Math.max(top, box.top));
        return box.height > 0 && visible / box.height >= 0.8;
      }).map((row) => Number(row.dataset.notificationId)));
    };
    check(); document.addEventListener('scroll', check, true); root.addEventListener('scroll', check); window.addEventListener('resize', check);
    return () => { document.removeEventListener('scroll', check, true); root.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [items, loading, readError, markRead, visibility, inline]);

  const actionStyle = { color: colors.primaryTeal, fontSize: 12, minWidth: 0, px: 0.5, py: 0.25, gap: 0.5, lineHeight: 1.5 };
  return <>
      {inquiry && <InquiryDialog key={inquiry.id} item={inquiry} busy={busy.includes(inquiry.id)}
        onClose={() => setInquiry(null)} onArchive={() => {
          changeArchive(inquiry.id, 'archive');
          setInquiry(null);
        }} />}
      {expenseDialog && <Dialog open onClose={closeTransaction} fullWidth maxWidth="md"
        sx={dashboardFormSx} aria-labelledby="software-transaction-title">
        <DialogTitle id="software-transaction-title">New HausIn Transaction</DialogTitle>
        <DialogContent>
          <React.Suspense fallback={<CircularProgress size={20} />}>
            <NewO2TransactionForm defaultValues={expenseDialog.defaults} formId="software-transaction-form" onSubmittingChange={setSaving}
              onSaved={() => {
                setSaving(false);
                setExpenseDialog(null);
                changeArchive(expenseDialog.notificationId, 'archive',
                  'Transaction saved. Could not archive the notification. Use Archive to retry without saving again.');
              }} onCancel={closeTransaction} />
          </React.Suspense>
        </DialogContent>
        <DashboardFormActions formId="software-transaction-form" onCancel={closeTransaction} saving={saving} />
      </Dialog>}
      <Snackbar open={Boolean(bookingFeedback)} message={bookingFeedback} autoHideDuration={2500} onClose={() => setBookingFeedback('')} />
      {(error || readError || actionError) && <Box role="alert" sx={{ px: 2, pb: 1, fontSize: 13, color: colors.danger }}>
        {error || readError || actionError}
        {(error || readError) && <Button size="small" onClick={error ? retry : retryReads}>Retry</Button>}
      </Box>}
      <Box ref={list} role="region" aria-label="Active notifications" aria-busy={loading}
        onScroll={(event) => { const el = event.currentTarget; if (!highOnly && !error && !loading && items.length < total && el.scrollHeight - el.scrollTop - el.clientHeight < 100) loadMore(); }}
        sx={{ maxHeight: inline ? undefined : 'min(576px, calc(100dvh - 240px))', minHeight: 96, flex: inline ? 1 : undefined, overflowY: 'auto', overscrollBehavior: 'contain', borderTop: inline ? undefined : `1px solid ${colors.border}` }}>
        {!loading && !error && !visibleItems.length && (items.length >= total || !needsMore) && <Typography sx={{ p: 3, color: colors.textSecondary }}>
          {!inline ? 'No unread notifications' : highOnly ? 'No high-priority notifications' : 'No active notifications'}
        </Typography>}
        <Box sx={inline ? { display: 'grid', gridAutoRows: '1fr' } : undefined}>
        {visibleItems.map((item) => {
          const { Icon, title: presentationTitle, key: iconKey, status: mailStatus, sent, bill } = notificationPresentation(item);
          const booking = item.notification_type === 'front_desk_booking';
          const website = item.notification_type === 'website_inquiry';
          const software = item.notification_type === 'software_expense';
          const transaction = software && softwareTransaction(item.payload);
          const actions = notificationActions(item);
          const hasActions = website || software || actions.length > 0;
          const priority = ['high', 'critical'].includes(item.priority) ? item.priority : null;
          const iconColor = priority === 'critical' ? colors.danger : priority === 'high' ? colors.warningAccent : colors.primaryTeal;
          const publishedReview = item.notification_type === 'review_published';
          const moneySent = item.notification_type === 'money_sent';
          const changeRequest = item.notification_type === 'reservation_change_requested';
          const changes = item.payload || {};
          const stripePayment = item.notification_type === 'payment_received';
          const cfe = item.notification_type === 'cfe_invoice';
          const utility = cfe || bill || item.notification_type === 'gas_receipt';
          const unknown = utility && item.payload?.unit_id === null && item.payload.contract;
          const priorityUnderIcon = website || inline || booking || utility;
          const fixedHeight = website || software || booking || utility || stripePayment;
          const compactDetails = booking || publishedReview || moneySent || stripePayment || (inline && changeRequest);
          const receivedReview = item.notification_type === 'review_received';
          const title = booking || bill ? presentationTitle : stripePayment ? stripePaymentTitle(item.payload) : moneySent ? moneySentTitle(item.payload) : receivedReview && item.payload?.guest_name ? `${item.payload.guest_name} wrote a review` : publishedReview ? presentationTitle : item.title;
          const reviewContext = [item.payload?.unit_name, notificationStayLabel(item.payload?.booking_dates)].filter(Boolean).join(' · ');
          const context = [item.payload?.guest_name, item.payload?.unit_name, notificationStayLabel(item.payload?.booking_dates)].filter(Boolean).join(' · ');
          return <Box component="article" key={item.id} data-inquiry={website || undefined} data-notification-id={item.id} aria-label={title}
            tabIndex={inline ? 0 : undefined}
            onKeyDown={inline ? moveSelection : undefined}
            onClick={inline ? (event) => {
              if (!event.target.closest('button')) selectRow(item.id);
            } : undefined}
            sx={{ bgcolor: inline && item.id === selectedId ? colors.subtle : undefined, cursor: inline ? 'pointer' : undefined, minHeight: 72, ...(fixedHeight ? { height: 72, boxSizing: 'border-box' } : {}), px: 2, py: unknown || bill ? 0.5 : 1, display: 'flex', alignItems: 'flex-start', gap: 1.25, borderBottom: `1px solid ${colors.subtle}` }}>
            <Box sx={{ flexShrink: 0, textAlign: 'center' }}>
            <Box sx={{ mt: 0.25, flexShrink: 0, width: 32, height: 32, display: 'grid', placeItems: 'center', bgcolor: colors.subtle, borderRadius: '8px', color: iconColor }}>
              <Icon width={20} height={20} data-testid={`notification-icon-${iconKey}`} aria-hidden="true" />
            </Box>
            {priorityUnderIcon && priority && <Typography sx={{ fontSize: 12, color: iconColor }}>{priority === 'critical' ? 'Critical' : 'High'}</Typography>}
            </Box>
            <Box sx={{ minWidth: 0, flex: 1, ...(compactDetails ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: 1 } : {}) }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ...(compactDetails ? { gridColumn: '1 / -1' } : {}) }}>
                <Typography component="h3" noWrap={fixedHeight} title={fixedHeight ? title : undefined} sx={{ flex: 1, fontSize: 14, lineHeight: '20px', fontWeight: inline && !item.read_at ? 700 : 600, color: colors.textPrimary, overflowWrap: 'anywhere' }}>
                  {stripePayment && item.payload?.product_name ? <>Stripe payment<Box component="span" sx={{ fontWeight: 400 }}> · {item.payload.product_name}</Box></> : title}
                </Typography>
                {!bill && <Typography component="time" dateTime={item.received_at} sx={{ fontSize: 12, color: colors.textSecondary, flexShrink: 0 }}>{receivedLabel(item.received_at, false)}</Typography>}
                {!item.read_at && <Box component="span" aria-label="Unread" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: colors.primaryTeal, flexShrink: 0 }} />}
              </Box>
              {bill && <Box sx={{ fontSize: 13, lineHeight: '18px', color: colors.textSecondary, whiteSpace: 'nowrap' }}>
                <Box component="strong" sx={{ color: colors.textPrimary }}>{bill.amount}</Box> · {bill.due}
                {unknown && <Box component="span" sx={{ fontSize: 12 }}> · {unknown}</Box>}
              </Box>}
              {unknown && !bill && <Typography sx={{ fontSize: 12, lineHeight: '15px', color: colors.textSecondary }}>
                {cfe ? 'Service' : 'Contract'} {item.payload.contract}
              </Typography>}
              {changeRequest && <Box sx={{ fontSize: 13, color: colors.textSecondary, overflowWrap: 'anywhere' }}>
                <div>{context}</div>
                {changes.has_date_change && <div>Dates: {notificationStayLabel(changes.original_dates)} → {notificationStayLabel(changes.requested_dates)}</div>}
                {changes.has_guest_change && <div>Guests: {changes.original_guests} → {changes.requested_guests}</div>}
              </Box>}
              {booking ? <FrontDeskBooking payload={item.payload} status={mailStatus} sent={sent} /> : stripePayment ? <StripePaymentDetails payload={item.payload} /> : moneySent ? <MoneySentDetails payload={item.payload} /> : item.notification_type === 'review_published' ? <PublishedReviewDetails item={item} bell />
                : !website && !software && !utility && !receivedReview && !changeRequest && <Typography sx={{ fontSize: 13, color: colors.textSecondary, overflowWrap: 'anywhere' }}>{context || item.message}</Typography>}
              {!priorityUnderIcon && priority && <Typography sx={{ fontSize: 12, color: iconColor }}>{priority === 'critical' ? 'Critical' : 'High'}</Typography>}
              <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: website || utility || software ? 'nowrap' : 'wrap', gap: utility || website ? 0.5 : 1, mt: unknown || bill ? 0 : 0.5, ...(compactDetails ? { gridColumn: 2, gridRow: 2, alignSelf: mailStatus || stripePayment || (inline && changeRequest) ? 'end' : 'start', flexWrap: 'nowrap', mt: 0 } : {}) }}>
                {website && <>
                  <Typography noWrap title={item.message} sx={{ flex: 1, minWidth: 0, fontSize: 13, color: colors.textSecondary }}>
                    {item.message}
                  </Typography>
                  <Button aria-haspopup="dialog" sx={{ ...actionStyle, whiteSpace: 'nowrap', flexShrink: 0 }}
                    onClick={() => {
                      setInquiry(item);
                      setSelectedId(item.id);
                      if (!inline) setDisplayedIds(previous => [...new Set([...previous, item.id])]);
                      if (!item.read_at) markRead([item.id]);
                    }}>View inquiry</Button>
                </>}
                {software && <Typography noWrap title={item.message} sx={{ flex: 1, minWidth: 0, fontSize: 13, color: colors.textSecondary }}>
                  {item.message?.replace(' · Automatic payment', ' · Autopay')}
                </Typography>}
                {receivedReview && <Typography sx={{ flex: '1 1 140px', fontSize: 13, color: colors.textSecondary, overflowWrap: 'anywhere' }}>{reviewContext || item.message}</Typography>}
                {booking && !mailStatus && <Button sx={actionStyle} onClick={() => copyText(item, true)}>
                  Copy<ClipboardDocumentIcon width={15} height={15} aria-hidden="true" />
                </Button>}
                {software && <Button aria-haspopup="dialog" aria-label="New HausIn Transaction"
                  disabled={busy.includes(item.id)}
                  onClick={() => setExpenseDialog({ notificationId: item.id, defaults: transaction.defaults })} sx={{ ...actionStyle, whiteSpace: 'nowrap', flexShrink: 0 }}>
                  New transaction
                </Button>}
                {transaction?.billUrl && <IconButton component="a" href={transaction.billUrl} target="_blank" rel="noopener noreferrer"
                  aria-label={`Open AWS bill for ${item.payload.billing_period}`} title="Open AWS bill"
                  onClick={event => event.stopPropagation()} sx={{ p: 0.5, color: colors.primaryTeal }}>
                  <ArrowTopRightOnSquareIcon width={15} height={15} aria-hidden="true" />
                </IconButton>}
                {actions.map(action => <Button key={action.label} component="a" href={action.href} target="_blank" rel="noopener noreferrer"
                  onClick={receivedReview ? () => { copyText(item); } : undefined}
                  title={receivedReview ? copyFeedback[item.id] || 'Copy review text and open Airbnb' : undefined} sx={{ ...actionStyle, ...(bill ? { whiteSpace: 'nowrap', px: 0, py: 0 } : {}), ...(receivedReview ? { ml: 'auto', flexShrink: 0 } : {}) }}>
                  {action.label}<ArrowTopRightOnSquareIcon width={13} height={13} aria-hidden="true" />
                </Button>)}
                {((booking && !mailStatus) || hasActions) && <Box aria-hidden="true" sx={{ width: '1px', height: 16, bgcolor: colors.border, flexShrink: 0, ml: !compactDetails && !receivedReview ? 'auto' : 0 }} />}
                <Button disabled={busy.includes(item.id)} onClick={() => changeArchive(item.id, 'archive')}
                  aria-label={`Archive notification ${item.id}`}
                  title="Archive"
                  sx={{ ...actionStyle, ml: booking || hasActions ? 0 : 'auto', color: colors.textSecondary, width: 28, height: bill ? 24 : 28, flexShrink: 0 }}>
                  <ArchiveBoxIcon width={15} height={15} aria-hidden="true" />

                </Button>
              </Box>
              {receivedReview && copyFeedback[item.id] && <Typography role="status" sx={{ gridColumn: '1 / -1', fontSize: 12, color: colors.textSecondary }}>{copyFeedback[item.id]}</Typography>}
            </Box>
          </Box>;
        })}
        </Box>
        {loading && <Box role="status" aria-label="Loading notifications" sx={{ display: 'flex', justifyContent: 'center', p: 2 }}><CircularProgress size={20} /></Box>}
        {!loading && !error && !highOnly && items.length < total && <Box sx={{ textAlign: 'center', p: 1 }}><Button size="small" onClick={loadMore}>Load more</Button></Box>}
      </Box>
      {!inline && <Box sx={{ px: 2, py: 0, height: 40, boxSizing: 'border-box', flexShrink: 0, bgcolor: colors.subtle, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1 }}>
        <NotificationRefreshButton controller={controller} />
      </Box>}
  </>;
}
