import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ArrowBack from '@mui/icons-material/ArrowBack';
import Refresh from '@mui/icons-material/Refresh';
import { useTheme } from '@mui/material/styles';
import { ArchiveBoxIcon, ArrowTopRightOnSquareIcon, ClipboardDocumentIcon } from '@heroicons/react/24/outline';
import { moneySentTitle } from '../components/notifications/MoneySentDetails';
import { frontDeskText } from '../components/notifications/FrontDeskBooking';
import { buildReviewText } from '../utils/airbnbReviewDraft';
import { copyText } from './unitsModel';
import { notificationStayLabel } from '../components/notifications/notificationStayLabel';
import { bookingGuest, notificationActions, notificationPresentation } from '../components/notifications/notificationPresentation';
import useNotifications from '../components/notifications/useNotifications';
import InquiryDialog from '../components/notifications/InquiryDialog';
import { mobilePath } from './mobileRoutes';
import './MobileV2Home.css';

const received = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Cancun', day: 'numeric', month: 'short',
});

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function bookingStay(start, end) {
  const valid = value => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value);
  if (!valid(start) || !valid(end)) return '';
  const dayMonth = value => `${value.slice(8)} ${months[Number(value.slice(5, 7)) - 1]}`;
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${sameMonth ? start.slice(8) : dayMonth(start)} - ${dayMonth(end)}`;
}

function notificationStay(payload) {
  const stay = notificationStayLabel(payload.booking_dates);
  if (!stay) return bookingStay(payload.check_in, payload.check_out);
  const parts = stay.match(/^(\d{1,2})( [A-Za-z]+)?\s*[-–—]\s*(\d{1,2}) ([A-Za-z]+)$/);
  if (!parts) return stay;
  const [, start, month = '', end, endMonth] = parts;
  return `${start.padStart(2, '0')}${month} - ${end.padStart(2, '0')} ${endMonth}`;
}

function BookingDetails({ payload, status, sent }) {
  const guest = bookingGuest(payload.guest_name);
  const stay = bookingStay(payload.check_in, payload.check_out);
  const summary = guest + ' · ' + (payload.guests || 'X') + ' pax';
  return <>
    <div>{status ? summary + ' · ' + stay : summary}</div>
    {status ? <div style={{ color: sent ? 'var(--agenda-teal)' : 'inherit' }}>{sent && '✓ '}{status}</div> : <div>{stay}</div>}
  </>;
}

function ReviewDetails({ payload }) {
  const { rating, unit_name, guest_name, check_in, check_out } = payload;
  const guest = guest_name?.trim().split(/\s+/)[0];
  return <>
    <div>{[rating && `${rating}-star`, unit_name].filter(Boolean).join(' · ')}</div>
    {rating >= 4 && <div>{[guest, bookingStay(check_in, check_out)].filter(Boolean).join(' · ')}</div>}
  </>;
}

function NotificationAction({ item, setFeedback }) {
  if (item.notification_type === 'payment_received') return null;
  const booking = item.notification_type === 'front_desk_booking';
  if (booking && (item.payload?.xifra_mailpit || item.payload?.xifra_graph)) return null;
  const review = item.notification_type === 'review_received';
  const actions = notificationActions(item);
  if (!actions.length && !(booking && item.payload?.check_in && item.payload?.check_out)) return null;

  async function copy() {
    try {
      await copyText(booking ? frontDeskText(item.payload) : buildReviewText(item.payload?.guest_name));
      setFeedback(booking ? 'Copiado' : 'Texto de reseña copiado');
    } catch {
      setFeedback('No se pudo copiar. Revisa los permisos del portapapeles.');
    }
  }

  return booking ? <button type="button" onClick={copy}>
      Copy<ClipboardDocumentIcon width={16} height={16} aria-hidden="true" />
    </button> : actions.map(action => <a key={action.label} href={action.href} target="_blank" rel="noopener noreferrer"
      onClick={review ? copy : undefined} title={review ? 'Copiar texto de reseña y abrir Airbnb' : undefined}>
      {action.label}<ArrowTopRightOnSquareIcon width={15} height={15} aria-hidden="true" />
    </a>);
}

function NotificationRow({ item, busy, changeArchive, onRead }) {
  const [feedback, setFeedback] = useState('');
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const inquiry = item.notification_type === 'website_inquiry';
  const colors = useTheme().hausin.colors;
  const { Icon, title, status, sent, bill } = notificationPresentation(item);
  const booking = item.notification_type === 'front_desk_booking' && item.payload;
  const review = item.notification_type === 'review_published' && item.payload;
  const guestReview = item.notification_type === 'review_received' && item.payload;
  const moneySent = item.notification_type === 'money_sent' && item.payload;
  const stayDetails = guestReview || moneySent;
  const stay = stayDetails && notificationStay(stayDetails);
  const receivedAt = Date.parse(item.received_at);
  const heading = guestReview
    ? `${guestReview.guest_name?.trim().split(/\s+/)[0] || 'Guest'} wrote a review`
    : moneySent ? moneySentTitle(moneySent)
    : review ? 'New Airbnb Review' : booking || bill ? title : item.title || title;
  return <li onClick={item.read_at || inquiry ? undefined : () => onRead(item.id)}>
    {item.priority === 'high' ? (
      <div className="notification-high" style={{ color: colors.warningAccent }}>
        <span style={{ backgroundColor: colors.subtle }}><Icon width={20} height={20} aria-hidden="true" /></span>
        High
      </div>
    ) : <Icon width={21} height={21} aria-hidden="true" />}
    <div>
      <div className="notification-heading">
        <strong>{heading}</strong>
        {!bill && Number.isFinite(receivedAt) && <time dateTime={item.received_at}>{received.format(receivedAt)}</time>}
        {!item.read_at && <button type="button" aria-label="Sin leer" disabled={inquiry}
          title={inquiry ? 'Sin leer' : 'Marcar como leída'} />}
      </div>
      <div className="mobile-notification-body" data-type={item.notification_type}>
        <div>
          {bill && <div><strong>{bill.amount}</strong> · {bill.due}
            {item.payload?.unit_id === null && ' · ' + item.payload.contract}</div>}
          {review && <ReviewDetails payload={review} />}
          {booking && <BookingDetails payload={booking} status={status} sent={sent} />}
          {stayDetails && <>
            <div>{stayDetails.unit_name}</div>
            {stay && <div>{stay}</div>}
          </>}
          {!bill && !booking && !review && !stayDetails && item.message && <div>{item.message}</div>}
        </div>
        <div className="mobile-notification-action">
          {inquiry ? <button type="button" aria-haspopup="dialog" onClick={() => {
            setInquiryOpen(true);
            if (!item.read_at) onRead(item.id);
          }}>View inquiry</button> : <NotificationAction item={item} setFeedback={setFeedback} />}
          {inquiryOpen && <InquiryDialog item={item} busy={busy} onClose={() => setInquiryOpen(false)}
            onArchive={() => {
              setInquiryOpen(false);
              changeArchive(item.id, 'archive');
            }} />}
          <button type="button" disabled={busy} aria-label={`Archivar ${heading}`}
            title="Archivar" onClick={event => {
              event.stopPropagation();
              changeArchive(item.id, 'archive');
            }}>
            <ArchiveBoxIcon width={19} height={19} aria-hidden="true" />
          </button>
        </div>
      </div>
      {feedback && <small role="status">{feedback}</small>}
    </div>
  </li>;
}

export default function MobileV2Notifications() {
  const colors = useTheme().hausin.colors;
  const [highOnly, setHighOnly] = useState(false);
  const { items, highCount, unreadCount, total, loading, error, refresh, retry, loadMore, busy, changeArchive,
    actionError, markRead, readError, retryReads } = useNotifications(true, 'active');
  function handleRead(id) {
    if (readError) retryReads();
    markRead([id]);
  }
  const visible = highOnly ? items.filter(item => item.priority === 'high') : items;
  const needsMore = highOnly && visible.length < highCount && items.length < total;
  useEffect(() => {
    if (needsMore && !loading && !error) loadMore();
  }, [needsMore, loading, error, loadMore, items.length]);


  return <div className="admin-agenda compact-top" style={{ '--agenda-teal': colors.primaryTeal, '--agenda-border': colors.border, '--action-divider': colors.muted }}>
    <section className="agenda-card mobile-notifications">
      <header>
        <Link to={mobilePath('/')} aria-label="Volver a Inicio"><ArrowBack /></Link>
        <h1>Notificaciones{!loading && !error && ` (${unreadCount})`}</h1>
        <button aria-label="Actualizar notificaciones" disabled={loading} onClick={refresh}><Refresh /></button>
      </header>
      <div className="notification-filters" role="group" aria-label="Filtrar notificaciones">
        <button type="button" aria-pressed={!highOnly} onClick={() => setHighOnly(false)}>All</button>
        <button type="button" aria-pressed={highOnly} onClick={() => setHighOnly(true)}>High ({!items.length && (loading || error) ? '–' : highCount})</button>
      </div>
      {readError && <p role="alert">No se pudo marcar como leída. Toca la notificación para reintentar.</p>}
      {actionError && <p role="alert">No se pudo archivar la notificación. Intenta de nuevo.</p>}
      {!!visible.length && <ul>{visible.map(item =>
        <NotificationRow key={item.id} item={item} busy={busy.includes(item.id)} changeArchive={changeArchive} onRead={handleRead} />
      )}</ul>}
      {loading && <p role="status">Cargando notificaciones…</p>}
      {error && <p role="alert">No se pudieron cargar las notificaciones.</p>}
      {!loading && !error && !needsMore && !visible.length &&
        <p>{highOnly ? 'No hay notificaciones de prioridad alta.' : 'No hay notificaciones activas.'}</p>}
      {!loading && (error || (!highOnly && items.length < total)) &&
        <button onClick={error ? retry : loadMore}>{error ? 'Reintentar' : 'Ver más'}</button>}
    </section>
  </div>;
}
