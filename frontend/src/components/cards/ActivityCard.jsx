import { dashboardFormSx, DashboardFormActions } from '../layout/DashboardForm';
import { isCancelledCleaning } from '../../mobile/activityModel';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import Link from '@mui/material/Link';
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowRightIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  ClipboardDocumentIcon,
  MinusCircleIcon,
  ClockIcon,
  XCircleIcon,
} from '@heroicons/react/24/solid';
import api from '../../api';
import DashboardCardHeader from './DashboardCardHeader';
import VacancyBadge from '../VacancyBadge';
import { SHUTTLE_CATEGORY_ID } from '../../utils/serviceJobBilling';
import { shuttleDetails } from '../../utils/shuttleMessage';
import ShuttleCopyButton from '../ShuttleCopyButton';
import ServiceJobIcon from '../ServiceJobIcon';
import BookingEditDialog from '../forms/BookingEditDialog';
import { formatServiceJobCompletionCell } from '../../utils/serviceJobPresentation';
import { getCleaningTypeLabel } from '../../mobile/cleaningsModel';

const CLEANING_STATUS_LABELS = { pending: 'Pendiente', done: 'Completada', cancelled: 'Cancelada' };

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_ABBR = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];
const ACTIVITY_ROW_STYLE = {
  background: '#fbfdfd',
  border: '1px solid #dce6e7',
  borderRadius: 10,
  padding: '8px 10px',
  overflowWrap: 'anywhere',
};

const toDateOnly = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const formatYmdInCancun = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Cancun',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(date);
const formatShortDate = (date) => `${String(date.getDate()).padStart(2, '0')}-${MONTH_ABBR[date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
const toLower = (value) => (value == null ? '' : String(value).toLowerCase());

function parseYmd(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatCheckoutDate(value) {
  const date = parseYmd(value);
  return date ? `${String(date.getDate()).padStart(2, '0')}/${MONTH_ABBR[date.getMonth()]}` : '-';
}

function calculateNights(checkIn, checkOut) {
  const start = parseYmd(checkIn);
  const end = parseYmd(checkOut);
  if (!start || !end) return null;
  const nights = Math.round((end.getTime() - start.getTime()) / 86400000);
  return nights >= 0 ? nights : null;
}

function normalizeCityBucket(city) {
  const normalized = toLower(city);
  if (normalized.includes('playa')) return 'playa';
  if (normalized.includes('tulum')) return 'tulum';
  return null;
}

function deriveUnitName(row) {
  return row.unit_name
    || row.unitName
    || row.unit?.name
    || row.listingName
    || row.propertyName
    || '';
}

function formatGuestName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return parts.join(' ');
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

function isPrivateReservation(source) {
  return ['private', 'owners2'].includes(toLower(source));
}

function isManualCleaning(row) {
  const cleaningType = toLower(row.hk_cleaning_type ?? row.hk?.cleaningType).replaceAll('_', '-');
  return Boolean(row.event_cleaning_only && row.service_date && !['checkout', 'owner'].includes(cleaningType));
}

function AirbnbIcon() {
  return <img src="/images/airbnb.png" alt="Airbnb" title="Airbnb" style={{ width: 'var(--reservation-logo-size, 20px)', height: 'var(--reservation-logo-size, 20px)', objectFit: 'contain' }} />;
}

function HausInIcon() {
  return <img src="/branding/hausin/icon-512x512.png" alt="HausIn" title="HausIn" style={{ width: 'var(--reservation-logo-size, 20px)', height: 'var(--reservation-logo-size, 20px)', objectFit: 'contain' }} />;
}

export function ReservationSourceIcon({ source }) {
  if (toLower(source) === 'airbnb') return <AirbnbIcon />;
  if (isPrivateReservation(source)) return <HausInIcon />;
  return null;
}

function CleaningStatusIcon({ status }) {
  const normalizedStatus = toLower(status || 'pending');
  if (normalizedStatus === 'cancelled') {
    return <XCircleIcon title="Cancelled" style={{ width: 24, height: 24, color: '#ef5565' }} />;
  }
  if (normalizedStatus === 'done') {
    return <CheckCircleIcon title="Done" style={{ width: 24, height: 24, color: '#2f8f62' }} />;
  }
  return <ClockIcon title="Pending" style={{ width: 24, height: 24, color: '#e99b00' }} />;
}

const CompactAgenda = React.createContext(false);

function ActivitySection({ icon, iconColor, title, items, emptyMessage, children, initiallyOpen = false }) {
  const compact = React.useContext(CompactAgenda);
  return (
    <details open={initiallyOpen && items.length > 0}>
      <summary style={{ cursor: 'pointer', color: '#061825' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: compact ? 3 : 6, marginInlineStart: compact ? 0 : 6, verticalAlign: 'middle' }}>
          <span style={{ width: compact ? 17 : 24, height: compact ? 17 : 24, color: iconColor }} aria-hidden="true">{compact ? React.cloneElement(icon, { style: { width: 17, height: 17 } }) : icon}</span>
          <strong style={{ fontSize: 15 }}>{title}</strong>
          <span style={{ color: '#65717b', fontSize: 14 }}>({items.length})</span>
        </span>
      </summary>
      <div style={{ marginTop: 8 }}>
        {items.length > 0 ? children : (
          <div style={{ ...ACTIVITY_ROW_STYLE, color: '#7b858d', fontSize: 13, fontStyle: 'italic', minHeight: 42, display: 'flex', alignItems: 'center' }}>
            {emptyMessage}
          </div>
        )}
      </div>
    </details>
  );
}

function NoteLabel({ kind = '' }) {
  const compact = React.useContext(CompactAgenda);
  return compact ? (
    <strong style={{ display: 'inline-flex', gap: 3, alignItems: 'center', verticalAlign: 'middle' }}>
      <ClipboardDocumentIcon width={15} height={15} aria-label="Notas" />{kind && kind + ':'}
    </strong>
  ) : <strong>Notas{kind && ' ' + kind}:</strong>;
}

function ReservationNote({ kind, text }) {
  const compact = React.useContext(CompactAgenda);
  if (!text?.trim()) return null;
  return (
    <span style={{ display: 'block', gridColumn: '1 / -1', color: '#65717b', fontSize: compact ? 13 : 12, marginTop: 2 }}>
      <NoteLabel kind={kind} /> {text}
    </span>
  );
}

function ReservationRow({ item, type, onEdit, turnover = false, grouped = false }) {
  const compact = React.useContext(CompactAgenda);
  const statusLabel = item.cleaningId > 0 ? CLEANING_STATUS_LABELS[item.status] : 'Sin limpieza';
  const StatusIcon = !item.cleaningId ? MinusCircleIcon : item.status === 'done' ? CheckCircleIcon : ClockIcon;
  const editable = Boolean(type === 'checkIn' && onEdit && item.id > 0);
  const Row = editable ? Button : 'div';
  const buttonProps = editable ? {
    type: 'button',
    onClick: () => onEdit({ item, type }),
    'aria-label': `Editar reserva de ${item.unitName}, ${formatGuestName(item.guestName) || 'sin huésped'}`,
    sx: {
      textAlign: 'left',
      textTransform: 'none',
      fontFamily: 'inherit',
      fontWeight: 'inherit',
      lineHeight: 'inherit',
      alignItems: 'start',
      '&:hover': { boxShadow: 'inset 0 0 0 1px #087f80' },
      '&:focus-visible': { outline: '2px solid #087f80', outlineOffset: 2 },
    },
  } : {};

  const guestLine = (
    <span style={{ display: grouped ? 'inline' : 'block', gridColumn: '1 / -1', color: '#4c5964', fontSize: compact && type === 'checkIn' ? 12.5 : compact ? 14 : 13, marginTop: grouped ? 0 : 2 }}>
      {formatGuestName(item.guestName) || '-'}
      {compact && type === 'checkIn' && (
        <span title="Check-out" style={{ whiteSpace: 'nowrap' }}>
          {' · '}<ArrowLeftIcon width={14} height={14} color="#ef5565" style={{ verticalAlign: 'middle' }} />{' '}
          {formatCheckoutDate(item.checkOut)}{item.nights != null ? ` (${item.nights}n)` : ''}
        </span>
      )}
    </span>
  );

  return (
    <Row {...buttonProps} style={{ ...ACTIVITY_ROW_STYLE,
      ...(grouped && { border: 0, borderRadius: 0, borderTop: '1px solid #dce6e7', width: '100%', boxSizing: 'border-box' }),
      display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr)', gap: compact ? '3px 6px' : 8, textAlign: 'left' }}>
      <span style={{ display: 'block', paddingTop: 2 }}><ReservationSourceIcon source={item.source} /></span>
      <span style={{ display: compact ? 'contents' : 'block', minWidth: 0 }}>
        <span style={{ display: type === 'checkOut' ? 'flex' : 'flow-root', alignItems: 'center', flexWrap: compact ? 'nowrap' : 'wrap', minWidth: 0, gap: '2px 8px', color: '#071825', fontSize: compact ? 15 : 14, lineHeight: 1.25 }}>
          {type === 'checkIn' && !turnover && <VacancyBadge days={item.vacantDays} />}
          {grouped ? (
            <span style={{ minWidth: 0 }}>
              <strong style={{ fontSize: 13, color: type === 'checkIn' ? '#087f80' : '#c62828' }}>
                {type === 'checkIn' ? 'Entrada' : 'Salida'}
              </strong>{' '}{guestLine}
            </span>
          ) : <strong>{item.unitName}</strong>}
          {type === 'checkOut' && item.status !== 'cancelled' && (
            <Button
              size="small" variant={compact ? 'text' : 'outlined'}
              title={compact ? statusLabel : undefined}
              disabled={!(item.cleaningId > 0)}
              onClick={() => onEdit({ item, type })}
              aria-label={`Actualizar limpieza de ${item.unitName}: ${CLEANING_STATUS_LABELS[item.status] || 'Sin limpieza'}`}
              sx={(theme) => ({
                ml: 'auto', minWidth: 0, px: 1, py: 0.25,
                borderRadius: '16px', fontSize: 11, lineHeight: 1.5, textTransform: 'none',
                color: item.status === 'done' ? theme.hausin.colors.success
                  : item.status === 'cancelled' ? theme.hausin.colors.danger : '#c98b0a',
                borderColor: 'currentColor',
                ...(compact && { flexShrink: 0, width: 24, height: 24, p: 0 }),
              })}
            >
              {compact ? <StatusIcon width={19} height={19} /> : statusLabel}
            </Button>
          )}
        </span>
        {!grouped && guestLine}
        {type === 'checkIn' ? (
          <>
            {!compact && <span style={{ display: 'block', color: '#65717b', fontSize: 12, marginTop: 4 }}>
              Check-out: {formatCheckoutDate(item.checkOut)}{item.nights != null ? ` (${item.nights} noches)` : ''}
            </span>}
            <ReservationNote text={item.notes} />
            <ReservationNote kind="CheckIn" text={item.checkInNotes} />
          </>
        ) : (
          <>
            <ReservationNote kind="CheckOut" text={item.checkOutNotes} />
            {item.status !== 'cancelled' && <ReservationNote kind="Limpieza" text={item.cleaningNotes} />}
          </>
        )}
      </span>
    </Row>
  );
}

function CleaningRow({ item }) {
  return (
    <div style={{ ...ACTIVITY_ROW_STYLE, display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr)', gap: 8 }}>
      <div style={{ paddingTop: 1 }}><CleaningStatusIcon status={item.status} /></div>
      <div style={{ minWidth: 0 }}>
        <div style={{ color: '#071825', fontSize: 14, lineHeight: 1.25 }}>
          <strong>{item.unitName}</strong>{item.cleaningType ? <span style={{ color: '#4c5964', marginLeft: 8 }}>{item.cleaningType}</span> : null}
        </div>
        {item.notes?.trim() && <div style={{ color: '#65717b', fontSize: 12, marginTop: 4 }}>{item.notes}</div>}
        {item.cleanerNotes?.trim() && <div style={{ color: '#65717b', fontSize: 12, marginTop: 2 }}><NoteLabel /> {item.cleanerNotes}</div>}
      </div>
    </div>
  );
}

function ServiceJobRow({ item }) {
  const compact = React.useContext(CompactAgenda);
  const isDone = item.status === 'done';
  const status = isDone ? 'Done' : 'Pending';
  const StatusIcon = isDone ? CheckCircleIcon : ClockIcon;
  const category = item.categoryName?.replace(/_extra$/i, ' Extra').replace(/_/g, ' ').trim();
  const serviceDetails = [category, item.providerName?.trim()].filter(Boolean).join(' · ');
  const isShuttle = item.categoryId === SHUTTLE_CATEGORY_ID;
  const shuttle = isShuttle ? shuttleDetails(item.notes) : null;
  const route = shuttle && item.unitName && (shuttle.arrival
    ? `Airport - ${item.unitName}`
    : `${item.unitName} - Airport`);
  return (
    <div style={{ ...ACTIVITY_ROW_STYLE, display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr)', gap: compact ? '2px 6px' : 8, textAlign: 'left', fontSize: 14 }}>
      {!isShuttle && <ServiceJobIcon job={item} />}
      <div style={{ display: compact ? 'contents' : 'block', gridColumn: isShuttle ? '1 / -1' : undefined, color: '#071825', fontSize: 14 }}>
        <div style={{ display: 'flex', gridColumn: isShuttle ? '1 / -1' : undefined, justifyContent: 'space-between', alignItems: compact || isShuttle ? 'center' : 'baseline', gap: 8 }}>
          {isShuttle && <ServiceJobIcon job={item} />}
          <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{route || item.unitName}</strong>
          {isShuttle && (
            <div style={{ display: 'flex', marginLeft: 'auto' }}>
              <ShuttleCopyButton job={{
                notes: item.notes,
                scheduledDate: item.scheduledDate,
                unit: { name: item.unitName, city: item.city, googleMaps: item.googleMaps },
              }} />
            </div>
          )}
          <Link href={`/service-jobs?job=${item.id}`} title={compact ? status : undefined} aria-label={`${status} — ver servicio de ${item.unitName}`} underline="none" sx={{
            flexShrink: 0,
            borderRadius: '10px',
            padding: '1px 6px',
            fontSize: 11,
            fontWeight: 600,
            color: isDone ? '#236047' : '#754b00',
            background: isDone ? '#e4f3e9' : '#fff2cf',
            ...(compact && {
              display: 'grid', placeItems: 'center', width: 24, height: 24, p: 0,
              background: 'transparent', color: isDone ? 'success.main' : '#c98b0a',
            }),
            '&:hover': { color: '#087f80' },
          }}>
            {compact ? <StatusIcon width={19} height={19} /> : status}
          </Link>
        </div>
        {route ? (
          <>
            <div style={{ gridColumn: '1 / -1', color: '#4c5964', marginTop: 2, overflowWrap: 'anywhere' }}>
              {shuttle.guest} · {shuttle.phone}
            </div>
            <div style={{ gridColumn: '1 / -1', color: '#65717b', fontSize: 12, marginTop: 2, overflowWrap: 'anywhere' }}>
              {shuttle.time} · Status: {shuttle.status}
            </div>
          </>
        ) : (
          <>
            {serviceDetails && (
              <div style={{ gridColumn: '1 / -1', color: '#65717b', fontSize: 12, marginTop: 2 }}>
                {serviceDetails}
              </div>
            )}
            <div style={{ gridColumn: '1 / -1', color: '#4c5964', marginTop: 2 }}>{item.description}</div>
            {item.notes?.trim() && <div style={{ gridColumn: '1 / -1', color: '#65717b', fontSize: 12, marginTop: 4, whiteSpace: 'pre-wrap' }}><NoteLabel /> {item.notes}</div>}
          </>
        )}
      </div>
    </div>
  );
}

function ServicesSection({ services }) {
  return (
    <ActivitySection
      icon={<ClipboardDocumentListIcon style={{ width: 20, height: 20 }} />}
      iconColor="#e99b00"
      title="Servicios"
      items={services}
      emptyMessage="No hay servicios para este día"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {services.map((item) => item.kind === 'job'
          ? <ServiceJobRow key={`job-${item.id}`} item={item} />
          : <CleaningRow key={`cleaning-${item.id}`} item={item} />)}
      </div>
    </ActivitySection>
  );
}

function splitTurnovers(activity) {
  const units = new Map();
  for (const side of ['checkOuts', 'checkIns']) {
    for (const item of activity[side]) {
      if (!item.unitKey) continue;
      if (!units.has(item.unitKey)) units.set(item.unitKey, { unitName: item.unitName, unitKey: item.unitKey, checkIns: [], checkOuts: [] });
      units.get(item.unitKey)[side].push(item);
    }
  }
  const turnovers = [...units.values()].filter(unit => unit.checkIns.length && unit.checkOuts.length);
  const matched = new Set(turnovers.map(unit => unit.unitKey));
  return {
    ...activity, turnovers,
    checkIns: activity.checkIns.filter(item => !matched.has(item.unitKey)),
    checkOuts: activity.checkOuts.filter(item => !matched.has(item.unitKey)),
  };
}

function CityActivityPanel({ cityName, activity, onEditBooking }) {
  const compact = React.useContext(CompactAgenda);
  const departingUnits = new Set(activity.checkOuts.map(item => item.unitKey));
  return (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: compact ? 12 : 18 }}>
      <h3 style={{ margin: 0, color: '#087f80', fontSize: 17 }}>{cityName}</h3>
      {compact && <ActivitySection icon={<ArrowPathIcon />} iconColor="#087f80" initiallyOpen
        title="Cambios" items={activity.turnovers} emptyMessage="No hay cambios hoy">
        <div style={{ display: 'grid', gap: 8 }}>
          {activity.turnovers.map(unit => <article key={unit.unitKey}
            style={{ ...ACTIVITY_ROW_STYLE, padding: 0, overflow: 'hidden' }}>
            <strong style={{ display: 'block', padding: '7px 10px', fontSize: 15 }}>{unit.unitName}</strong>
            {unit.checkOuts.map(item => <ReservationRow key={`out-${item.id}`} item={item}
              type="checkOut" grouped turnover onEdit={onEditBooking} />)}
            {unit.checkIns.map(item => <ReservationRow key={`in-${item.id}`} item={item}
              type="checkIn" grouped turnover onEdit={onEditBooking} />)}
          </article>)}
        </div>
      </ActivitySection>}
      <ActivitySection
        icon={<ArrowRightIcon style={{ width: 24, height: 24 }} />}
        iconColor="#087f80"
        initiallyOpen={compact}
        title="CheckIn"
        items={activity.checkIns}
        emptyMessage="No hay entradas hoy"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {activity.checkIns.map((item) => <ReservationRow key={`in-${item.id}`} item={item} type="checkIn" turnover={departingUnits.has(item.unitKey)} onEdit={onEditBooking} />)}
        </div>
      </ActivitySection>
      <ActivitySection
        icon={<ArrowLeftIcon style={{ width: 24, height: 24 }} />}
        iconColor="#ef5565"
        initiallyOpen={compact}
        title="CheckOut"
        items={activity.checkOuts}
        emptyMessage="No hay salidas hoy"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {activity.checkOuts.map((item) => <ReservationRow key={`out-${item.id}`} item={item} type="checkOut" onEdit={onEditBooking} />)}
        </div>
      </ActivitySection>
      <ServicesSection services={activity.services} />
    </div>
  );
}

export function ActivityCheckoutDialog({ dashboard = false, item, onClose }) {
  const formId = 'activity-checkout-edit-form';
  const [checkOutNotes, setCheckOutNotes] = useState(item.checkOutNotes);
  const [cleaningNotes, setCleaningNotes] = useState(item.cleaningNotes);
  const [status, setStatus] = useState(item.status);
  const [savedCheckoutNotes, setSavedCheckoutNotes] = useState(item.checkOutNotes);
  const [savedCleaning, setSavedCleaning] = useState({ notes: item.cleaningNotes, status: item.status });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmCancellation, setConfirmCancellation] = useState(false);
  const checkoutChanged = item.id > 0 && checkOutNotes !== savedCheckoutNotes;
  const cleaningChanged = cleaningNotes !== savedCleaning.notes || status !== savedCleaning.status;
  const hasSavedChanges = savedCheckoutNotes !== item.checkOutNotes
    || savedCleaning.notes !== item.cleaningNotes || savedCleaning.status !== item.status;
  const cancel = () => onClose(hasSavedChanges);

  async function save(event, confirmed = false) {
    event?.preventDefault();
    if (saving || (!checkoutChanged && !cleaningChanged)) return;
    if (status === 'cancelled' && status !== savedCleaning.status && !confirmed) {
      setConfirmCancellation(true);
      return;
    }
    setConfirmCancellation(false);
    setSaving(true);
    setError('');
    let checkoutSaved = savedCheckoutNotes !== item.checkOutNotes;
    try {
      if (checkoutChanged) {
        await api.put(`/api/bookings/${item.id}`, { checkOutNotes });
        setSavedCheckoutNotes(checkOutNotes);
        checkoutSaved = true;
      }
      if (cleaningChanged) {
        const changes = {};
        if (cleaningNotes !== savedCleaning.notes) changes.notes = cleaningNotes;
        if (status !== savedCleaning.status) changes.status = status;
        const { data } = await api.put(`/api/hk-cleanings/${item.cleaningId}`, changes);
        setSavedCleaning({ notes: cleaningNotes, status });
        if (data?.warning) {
          setError(data.warning);
          setSaving(false);
          return;
        }
      }
      onClose(true);
    } catch (requestError) {
      const message = requestError.response?.data?.error || requestError.response?.data?.message
        || 'No se pudieron guardar los cambios.';
      setError(checkoutSaved ? `Las notas de check-out ya se guardaron. ${message}` : message);
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog sx={dashboard ? dashboardFormSx : undefined} open fullWidth maxWidth="sm" onClose={saving ? undefined : cancel} aria-labelledby="activity-checkout-title">
        <DialogTitle id="activity-checkout-title">Actualizar limpieza</DialogTitle>
        <DialogContent dividers>
          <Stack component="form" id={formId} onSubmit={save} spacing={2} sx={{ pt: 1 }}>
            <div>
              <div><strong>Unidad</strong> <span>{item.unitName || '—'}</span></div>
              <div><strong>Huésped</strong> <span>{item.guestName || '—'}</span></div>
            </div>
            {item.status === 'done' && (
              <div>
                <div><strong>Limpieza realizada por:</strong> {item.performedBy?.name || '-'}</div>
                <strong>Registrada como completada</strong>
                <div role="group" aria-label="Registro de finalización">{formatServiceJobCompletionCell(item)}</div>
              </div>
            )}
            <TextField select label="Estado de limpieza" value={status}
              onChange={(event) => setStatus(event.target.value)} disabled={saving}>
              {Object.entries(CLEANING_STATUS_LABELS).map(([value, label]) => (
                <MenuItem key={value} value={value}>{label}</MenuItem>
              ))}
            </TextField>
            {item.id > 0 && <TextField label="Notas Checkout" multiline minRows={2} value={checkOutNotes}
              onChange={(event) => setCheckOutNotes(event.target.value)} disabled={saving} />}
            <TextField label="Notas Limpieza" multiline minRows={2} value={cleaningNotes}
              onChange={(event) => setCleaningNotes(event.target.value)} disabled={saving} />
            <div>
              <strong>Notas de la housekeeper</strong>
              <div style={{ whiteSpace: 'pre-wrap' }}>{item.cleanerNotes || 'Sin notas'}</div>
            </div>
            {error && <p role="alert">{error}</p>}
          </Stack>
        </DialogContent>
        {dashboard ? <DashboardFormActions formId={formId} saving={saving} onCancel={cancel} disabled={!checkoutChanged && !cleaningChanged} /> : <DialogActions>
          <Button onClick={cancel} disabled={saving}>Cancelar</Button>
          <Button type="submit" form={formId} variant="contained" disabled={saving || (!checkoutChanged && !cleaningChanged)}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </DialogActions>}
      </Dialog>
      <Dialog open={confirmCancellation} onClose={() => setConfirmCancellation(false)} aria-labelledby="activity-cancel-title">
        <DialogTitle id="activity-cancel-title">¿Cancelar limpieza de {item.unitName}?</DialogTitle>
        <DialogContent>Se eliminarán las transacciones vinculadas y se excluirá la limpieza de los cargos y totales financieros.</DialogContent>
        <DialogActions>
          <Button color="error" onClick={() => setConfirmCancellation(false)}>Volver</Button>
          <Button variant="contained" onClick={() => save(null, true)}>Confirmar</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default function ActivityCard({ showServiceJobs = false, refreshKey = 0, homepage = false, selectedDate, startDate }) {
  const today = useMemo(() => toDateOnly(new Date()), []);
  const windowFrom = useMemo(() => addDays(today, -1), [today]);
  const windowTo = useMemo(() => addDays(today, 3), [today]);
  const dateOptions = useMemo(() => Array.from({ length: 5 }, (_, index) => addDays(windowFrom, index)), [windowFrom]);
  const [localDay, setDay] = useState(today);
  const day = selectedDate ? parseYmd(selectedDate) : localDay;
  const activityKeys = useMemo(() => startDate
    ? Array.from({ length: 5 }, (_, i) => new Date(Date.parse(startDate) + i * 86400000).toISOString().slice(0, 10))
    : dateOptions.map(formatYmdInCancun), [dateOptions, startDate]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [serviceJobsError, setServiceJobsError] = useState(false);
  const [groupedDays, setGroupedDays] = useState({});
  const [editingBooking, setEditingBooking] = useState(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const closeEditor = (refresh = false) => {
    setEditingBooking(null);
    if (refresh) setRefreshCount((count) => count + 1);
  };

  const currentKey = selectedDate || formatYmdInCancun(day);
  const isToday = formatYmdInCancun(day) === formatYmdInCancun(today);
  const canGoPrevious = day.getTime() > windowFrom.getTime();
  const canGoNext = day.getTime() < windowTo.getTime();

  useEffect(() => {
    let cancelled = false;

    async function loadActivity() {
      setLoading(true);
      setError(null);
      setServiceJobsError(false);
      try {
        const params = { start: activityKeys[0], end: activityKeys[4] };
        const [{ data }, jobs] = await Promise.all([
          api.get('/api/bookings/check-activity', { params }),
          showServiceJobs
            ? api.get('/api/service-jobs/activity', { params }).then(({ data }) =>
              Array.isArray(data?.jobs) ? data.jobs : null
            ).catch(() => null)
            : [],
        ]);
        if (cancelled) return;
        setServiceJobsError(jobs === null);

        const days = {};
        activityKeys.forEach(key => {
          days[key] = {
            playa: { checkIns: [], checkOuts: [], services: [] },
            tulum: { checkIns: [], checkOuts: [], services: [] },
            other: { services: [] },
          };
        });

        (Array.isArray(data) ? data : []).forEach((row) => {
          const cityKey = normalizeCityBucket(row.city || row.unitCity);
          if (!cityKey) return;

          if (row.event_check_in && row.check_in) {
            const key = String(row.check_in).slice(0, 10);
            if (days[key]) {
              days[key][cityKey].checkIns.push({
                id: row.id,
                unitKey: String(row.unit_id ?? deriveUnitName(row)),
                unitName: deriveUnitName(row),
                guestName: row.guest || row.guest_name || '',
                source: row.source || '',
                vacantDays: row.days_since_last_checkout,
                checkIn: row.check_in,
                checkOut: row.check_out,
                nights: calculateNights(row.check_in, row.check_out),
                notes: row.notes || '',
                checkInNotes: row.check_in_notes || row.checkInNotes || '',
              });
            }
          }

          if (row.event_check_out && row.check_out) {
            const key = String(row.check_out).slice(0, 10);
            if (days[key]) {
              days[key][cityKey].checkOuts.push({
                id: row.id,
                unitKey: String(row.unit_id ?? deriveUnitName(row)),
                unitName: deriveUnitName(row),
                guestName: row.guest || row.guest_name || '',
                source: row.source || '',
                checkOut: row.check_out,
                checkOutNotes: row.check_out_notes || row.checkOutNotes || '',
                cleanerNotes: row.cleaner_notes ?? row.checklist_cleaning_notes ?? '',
                cleaningId: row.hk_cleaning_id ?? row.hk?.id,
                cleaningNotes: row.cleaning_notes ?? row.hk?.cleaningNotes ?? '',
                status: toLower(row.hk_status ?? row.hk?.status ?? 'pending'),
                doneAt: row.hk_done_at ?? null,
                doneBy: row.hk_done_by ?? null,
                performedBy: row.hk_performed_by ?? null,
              });
            }
          }

          if (isManualCleaning(row) && !isCancelledCleaning(row)) {
            const key = String(row.service_date).slice(0, 10);
            if (days[key]) {
              days[key][cityKey].services.push({
                id: row.hk_cleaning_id ?? row.hk?.id,
                unitName: deriveUnitName(row),
                cleaningType: getCleaningTypeLabel(row.hk_cleaning_type ?? row.hk?.cleaningType ?? ''),
                notes: row.cleaning_notes ?? row.hk?.cleaningNotes ?? '',
                cleanerNotes: row.cleaner_notes ?? row.checklist_cleaning_notes ?? '',
                status: row.hk_status ?? row.hk?.status ?? 'pending',
              });
            }
          }
        });

        (jobs ?? []).forEach((job) => {
          const activity = days[job.scheduledDate];
          if (!activity) return;
          const cityKey = normalizeCityBucket(job.city) ?? 'other';
          activity[cityKey].services.push({ ...job, kind: 'job' });
        });

        Object.values(days).forEach((cityDays) => {
          Object.values(cityDays).forEach((cityActivity) => {
            Object.values(cityActivity).forEach((items) => {
              items.sort((a, b) => (a.unitName || '').localeCompare(b.unitName || '', undefined, { sensitivity: 'base' }));
            });
          });
        });

        setGroupedDays(days);
      } catch (requestError) {
        console.error(requestError);
        setError(requestError?.message || 'Error cargando actividad.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadActivity();
    return () => { cancelled = true; };
  }, [activityKeys, showServiceJobs, refreshCount, refreshKey]);

  const emptyActivity = { checkIns: [], checkOuts: [], services: [] };
  const current = groupedDays[currentKey] || { playa: emptyActivity, tulum: emptyActivity, other: emptyActivity };
  const totalCheckIns = current.playa.checkIns.length + current.tulum.checkIns.length;
  const totalCheckOuts = current.playa.checkOuts.length + current.tulum.checkOuts.length;
  const totalServices = current.playa.services.length + current.tulum.services.length + current.other.services.length;
  const playa = selectedDate ? splitTurnovers(current.playa) : current.playa;
  const tulum = selectedDate ? splitTurnovers(current.tulum) : current.tulum;
  const turnoverUnits = selectedDate ? playa.turnovers.length + tulum.turnovers.length : new Set(
    ['playa', 'tulum'].flatMap((city) => {
      const checkIns = new Set(current[city].checkIns.map((item) => item.unitName));
      return current[city].checkOuts.filter((item) => checkIns.has(item.unitName)).map((item) => `${city}-${item.unitName}`);
    }),
  ).size;

  const goPrevious = () => canGoPrevious && setDay((currentDay) => addDays(currentDay, -1));
  const goNext = () => canGoNext && setDay((currentDay) => addDays(currentDay, 1));

  const navButtonStyle = homepage
    ? { ...dateButtonStyle, width: 26, height: 32, border: 0, background: 'transparent', color: '#fff' }
    : dateButtonStyle;
  const dayControls = (
    <>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, flex: homepage ? '0 1 auto' : '1 1 325px', marginLeft: homepage ? 'auto' : undefined, justifyContent: 'center' }}>
          <button type="button" onClick={goPrevious} disabled={!canGoPrevious || loading} aria-label="Día anterior" style={{ ...navButtonStyle, opacity: canGoPrevious ? 1 : 0.4 }}><ArrowLeftIcon style={{ width: 18, height: 18 }} /></button>
          {dateOptions.map((date) => {
            const selected = formatYmdInCancun(date) === currentKey;
            return (
              <button
                key={formatYmdInCancun(date)}
                type="button"
                aria-pressed={selected}
                title={formatShortDate(date)}
                onClick={() => setDay(date)}
                disabled={loading}
                style={{ ...navButtonStyle, width: homepage ? 34 : 49, height: homepage ? 40 : 49, flexDirection: 'column', background: homepage ? (selected ? 'rgba(255,255,255,0.2)' : 'transparent') : (selected ? '#087f80' : '#f7fafa'), color: homepage || selected ? '#fff' : '#4c5964', borderColor: selected ? '#087f80' : '#dce6e7' }}
              >
                <span style={{ fontSize: 11, fontWeight: 700 }}>{WEEKDAY_ABBR[date.getDay()]}</span>
                <span style={{ fontSize: 16, fontWeight: 700 }}>{date.getDate()}</span>
              </button>
            );
          })}
          <button type="button" onClick={goNext} disabled={!canGoNext || loading} aria-label="Día siguiente" style={{ ...navButtonStyle, opacity: canGoNext ? 1 : 0.4 }}><ArrowRightIcon style={{ width: 18, height: 18 }} /></button>
        </span>
        <button type="button" onClick={() => setDay(today)} disabled={loading || isToday} aria-label="Ir a hoy" title="Ir a hoy" style={{ ...navButtonStyle, borderRadius: '50%', borderColor: homepage ? 'transparent' : '#087f80', color: homepage ? '#fff' : '#087f80', opacity: isToday ? 0.4 : 1 }}><CalendarDaysIcon aria-hidden="true" style={{ width: homepage ? 22 : 19, height: homepage ? 22 : 19, flexShrink: 0 }} /></button>
    </>
  );

  const totals = <>
    <ActivityTotal compact={Boolean(selectedDate)} icon={<ArrowPathIcon />} color="#087f80" value={turnoverUnits} label="Cambios" />
    <ActivityTotal compact={Boolean(selectedDate)} icon={<ArrowRightIcon />} color="#087f80" value={totalCheckIns} label="Entradas" />
    <ActivityTotal compact={Boolean(selectedDate)} icon={<ArrowLeftIcon />} color="#ef5565" value={totalCheckOuts} label="Salidas" />
    <ActivityTotal compact={Boolean(selectedDate)} icon={<ClipboardDocumentListIcon />} color="#e99b00" value={totalServices} label="Servicios" />
  </>;
  return (
    <>
    {selectedDate && <h3>
      <CalendarDaysIcon width={19} />Agenda
      {(!loading || groupedDays[currentKey]) && !error && <span className="day-agenda-totals">{totals}</span>}
    </h3>}
    <div className={selectedDate ? 'day-list' : undefined} style={selectedDate ? { padding: 8 } : { width: '100%', minHeight: homepage ? 420 : undefined, ...(homepage ? { display: 'flex', flexDirection: 'column' } : {}), border: '1px solid #dce6e7', borderRadius: 16, background: '#fff', boxShadow: '0 2px 8px rgba(6, 24, 37, 0.06)', padding: 14, boxSizing: 'border-box' }}>
      {selectedDate ? null : homepage ? <DashboardCardHeader sx={{ mt: '-14px', mx: '-14px', mb: '14px', height: 'auto', flexWrap: 'wrap', py: 0.5, borderRadius: '15px 15px 0 0' }}>
        Agenda{dayControls}
      </DashboardCardHeader> :
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <h2 style={{ margin: 0, color: '#061825', fontSize: 21, lineHeight: 1.1 }}>
          {isToday ? 'Actividad hoy' : 'Actividad'} <span style={{ color: '#087f80' }}>{formatShortDate(day)}</span>
        </h2>
        {dayControls}
      </header>}

      {loading && <p style={{ color: '#65717b', margin: 0 }}>Cargando actividad...</p>}
      {error && <p style={{ color: '#c62828', margin: 0 }}>{error}</p>}

      {(!loading || groupedDays[currentKey]) && !error && (
        <>
          {!selectedDate && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(80px, 1fr))', border: '1px solid #dce6e7', borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
            {totals}
          </div>}
          {serviceJobsError && <p role="status" style={{ color: '#a33d21', fontSize: 13 }}>No se pudieron cargar los trabajos programados.</p>}
          <CompactAgenda.Provider key={selectedDate} value={Boolean(selectedDate)}>
          <div style={{ flexGrow: homepage ? 1 : undefined, border: '1px solid #dce6e7', borderRadius: 12, padding: selectedDate ? 8 : 14, overflow: 'hidden' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: selectedDate ? 8 : 20 }}>
              <CityActivityPanel cityName="Playa del Carmen" activity={playa} onEditBooking={setEditingBooking} />
              <div style={{ minWidth: 0, borderLeft: '2px solid #8bcacb', paddingLeft: selectedDate ? 8 : 20 }}>
                <CityActivityPanel cityName="Tulum" activity={tulum} onEditBooking={setEditingBooking} />
              </div>
            </div>
            {current.other.services.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h3 style={{ margin: '0 0 8px', color: '#087f80', fontSize: 17 }}>Otras ubicaciones</h3>
                <ServicesSection services={current.other.services} />
              </div>
            )}
          </div>
          </CompactAgenda.Provider>
        </>
      )}
      {editingBooking?.type === 'checkIn' && (
        <BookingEditDialog dashboard={homepage}
          item={editingBooking.item}
          onClose={() => closeEditor()}
          onSaved={() => closeEditor(true)}
        />
      )}
      {editingBooking?.type === 'checkOut' && (
        <ActivityCheckoutDialog dashboard={homepage} item={editingBooking.item} onClose={closeEditor} />
      )}
    </div>
    </>
  );
}

function ActivityTotal({ icon, color, value, label, compact }) {
  if (compact) return <span className="agenda-total">
    <span>{React.cloneElement(icon, { width: 16, color })}<strong>{value}</strong></span>
    <small>{label}</small>
  </span>;
  return (
    <div style={{ minWidth: 0, padding: '10px 8px', textAlign: 'center', borderRight: '1px solid #dce6e7' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color }}>
        <span style={{ width: 21, height: 21 }}>{React.cloneElement(icon, { style: { width: 21, height: 21 } })}</span>
        <strong style={{ color: '#061825', fontSize: 20 }}>{value}</strong>
      </div>
      <div style={{ color: '#65717b', fontSize: 12, marginTop: 3 }}>{label}</div>
    </div>
  );
}

const dateButtonStyle = {
  width: 38,
  height: 38,
  border: '1px solid #dce6e7',
  borderRadius: 9,
  background: '#fff',
  color: '#061825',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
};
