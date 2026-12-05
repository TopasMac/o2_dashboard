import React, { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import Link from '@mui/material/Link';
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  ClockIcon,
  XCircleIcon,
} from '@heroicons/react/24/solid';
import api from '../../api';
import DashboardCardHeader from './DashboardCardHeader';
import ServiceJobIcon from '../ServiceJobIcon';
import BookingEditFormRHF from '../forms/BookingEditFormRHF';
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
  return <img src="/images/airbnb.png" alt="Airbnb" title="Airbnb" style={{ width: 20, height: 20, objectFit: 'contain' }} />;
}

function HausInIcon() {
  return <img src="/branding/hausin/icon-512x512.png" alt="HausIn" title="HausIn" style={{ width: 20, height: 20, objectFit: 'contain' }} />;
}

function ReservationSourceIcon({ source }) {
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

function ActivitySection({ icon, iconColor, title, items, emptyMessage, children }) {
  return (
    <details>
      <summary style={{ cursor: 'pointer', color: '#061825' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginInlineStart: 6, verticalAlign: 'middle' }}>
          <span style={{ width: 24, height: 24, color: iconColor }} aria-hidden="true">{icon}</span>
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

function ReservationRow({ item, type, onEdit }) {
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

  return (
    <Row {...buttonProps} style={{ ...ACTIVITY_ROW_STYLE, display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr)', gap: 8 }}>
      <span style={{ display: 'block', paddingTop: 2 }}><ReservationSourceIcon source={item.source} /></span>
      <span style={{ display: 'block', minWidth: 0 }}>
        <span style={{ display: 'block', color: '#071825', fontSize: 14, lineHeight: 1.25 }}>
          <strong>{item.unitName}</strong>
          {type === 'checkOut' && (
            <Button
              size="small" variant="outlined"
              disabled={!(item.cleaningId > 0)}
              onClick={() => onEdit({ item, type })}
              aria-label={`Actualizar limpieza de ${item.unitName}: ${CLEANING_STATUS_LABELS[item.status] || 'Sin limpieza'}`}
              sx={(theme) => ({
                display: 'block', mt: 0.75, minWidth: 0, px: 1, py: 0.25,
                borderRadius: '16px', fontSize: 11, lineHeight: 1.5, textTransform: 'none',
                color: item.status === 'done' ? theme.hausin.colors.success
                  : item.status === 'cancelled' ? theme.hausin.colors.danger : '#c98b0a',
                borderColor: 'currentColor',
              })}
            >
              {item.cleaningId > 0 ? CLEANING_STATUS_LABELS[item.status] : 'Sin limpieza'}
            </Button>
          )}
        </span>
        <span style={{ display: 'block', color: '#4c5964', fontSize: 13, marginTop: 2 }}>{formatGuestName(item.guestName) || '-'}</span>
        {type === 'checkIn' ? (
          <>
            <span style={{ display: 'block', color: '#65717b', fontSize: 12, marginTop: 4 }}>
              Check-out: {formatCheckoutDate(item.checkOut)}{item.nights != null ? ` (${item.nights} noches)` : ''}
            </span>
            <span style={{ display: 'block', color: '#65717b', fontSize: 12, marginTop: 4 }}><strong>Notas:</strong> {item.notes || '-'}</span>
            <span style={{ display: 'block', color: '#65717b', fontSize: 12, marginTop: 2 }}><strong>Notas CheckIn:</strong> {item.checkInNotes || '-'}</span>
          </>
        ) : (
          <>
            <span style={{ display: 'block', color: '#65717b', fontSize: 12, marginTop: 4 }}><strong>Notas CheckOut:</strong> {item.checkOutNotes || '-'}</span>
            <span style={{ display: 'block', color: '#65717b', fontSize: 12, marginTop: 2 }}><strong>Notas Limpieza:</strong> {item.cleaningNotes || '-'}</span>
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
        <div style={{ color: '#65717b', fontSize: 12, marginTop: 4 }}>{item.notes || '-'}</div>
        <div style={{ color: '#65717b', fontSize: 12, marginTop: 2 }}><strong>Notas:</strong> {item.cleanerNotes || '-'}</div>
      </div>
    </div>
  );
}

function ServiceJobRow({ item }) {
  const isDone = item.status === 'done';
  return (
    <div style={{ ...ACTIVITY_ROW_STYLE, display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr)', gap: 8 }}>
      <ServiceJobIcon job={item} />
      <div style={{ color: '#071825', fontSize: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
          <strong>{item.unitName}</strong>
          <Link href={`/service-jobs?job=${item.id}`} aria-label={`${isDone ? 'Done' : 'Pending'} — ver servicio de ${item.unitName}`} underline="none" sx={{
            borderRadius: '10px',
            padding: '1px 6px',
            fontSize: 11,
            fontWeight: 600,
            color: isDone ? '#236047' : '#754b00',
            background: isDone ? '#e4f3e9' : '#fff2cf',
            '&:hover': { color: '#087f80' },
          }}>
            {isDone ? 'Done' : 'Pending'}
          </Link>
        </div>
        <div style={{ color: '#4c5964', marginTop: 2 }}>{item.description}</div>
        {item.notes && <div style={{ color: '#65717b', fontSize: 12, marginTop: 4, whiteSpace: 'pre-wrap' }}><strong>Notas:</strong> {item.notes}</div>}
        {item.providerName && <div style={{ color: '#65717b', fontSize: 12, marginTop: 2 }}><strong>Proveedor:</strong> {item.providerName}</div>}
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

function CityActivityPanel({ cityName, activity, onEditBooking }) {
  return (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h3 style={{ margin: 0, color: '#087f80', fontSize: 17 }}>{cityName}</h3>
      <ActivitySection
        icon={<ArrowRightIcon style={{ width: 24, height: 24 }} />}
        iconColor="#087f80"
        title="CheckIn"
        items={activity.checkIns}
        emptyMessage="No hay entradas hoy"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {activity.checkIns.map((item) => <ReservationRow key={`in-${item.id}`} item={item} type="checkIn" onEdit={onEditBooking} />)}
        </div>
      </ActivitySection>
      <ActivitySection
        icon={<ArrowLeftIcon style={{ width: 24, height: 24 }} />}
        iconColor="#ef5565"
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

function ActivityBookingDialog({ item, onClose, onSaved }) {
  const formId = 'activity-booking-edit-form';
  const [editor, setEditor] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([
      api.get(`/api/bookings/${item.id}`, options),
      api.get('/api/units/options', options),
    ]).then(([{ data: booking }, { data: units }]) => {
      if (controller.signal.aborted) return;
      const unitOptions = units.map((unit) => ({ id: unit.id, label: unit.unit_name }));
      if (booking.unitId && !unitOptions.some((unit) => Number(unit.id) === Number(booking.unitId))) {
        unitOptions.push({ id: booking.unitId, label: booking.unitName || item.unitName });
      }
      setEditor({ booking, unitOptions });
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [item]);

  async function saveBooking(values) {
    if (saving) return;
    setSaveError('');
    setSaving(true);
    try {
      await api.put(`/api/bookings/${item.id}`, values, {
        headers: { 'Content-Type': 'application/json' },
      });
      onSaved();
    } catch (error) {
      setSaveError(error.response?.data?.message || 'No se pudo guardar la reserva.');
      setSaving(false);
    }
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={saving ? undefined : onClose} aria-labelledby="activity-booking-title">
      <DialogTitle id="activity-booking-title">Editar reserva · {item.unitName}</DialogTitle>
      <DialogContent dividers>
        {loadError && <p role="alert">No se pudo cargar la reserva.</p>}
        {saveError && <p role="alert">{saveError}</p>}
        {!editor && !loadError && <p role="status">Cargando reserva…</p>}
        {editor && (
          <BookingEditFormRHF
            formId={formId}
            initialValues={editor.booking}
            unitOptions={editor.unitOptions}
            onSubmit={saveBooking}
          />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button type="submit" form={formId} variant="contained" disabled={!editor || saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ActivityCheckoutDialog({ item, onClose }) {
  const formId = 'activity-checkout-edit-form';
  const [checkOutNotes, setCheckOutNotes] = useState(item.checkOutNotes);
  const [cleaningNotes, setCleaningNotes] = useState(item.cleaningNotes);
  const [status, setStatus] = useState(item.status);
  const [savedCheckoutNotes, setSavedCheckoutNotes] = useState(item.checkOutNotes);
  const [savedCleaning, setSavedCleaning] = useState({ notes: item.cleaningNotes, status: item.status });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmCancellation, setConfirmCancellation] = useState(false);
  const checkoutChanged = checkOutNotes !== savedCheckoutNotes;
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
      <Dialog open fullWidth maxWidth="sm" onClose={saving ? undefined : cancel} aria-labelledby="activity-checkout-title">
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
            <TextField label="Notas Checkout" multiline minRows={2} value={checkOutNotes}
              onChange={(event) => setCheckOutNotes(event.target.value)} disabled={saving} />
            <TextField label="Notas Limpieza" multiline minRows={2} value={cleaningNotes}
              onChange={(event) => setCleaningNotes(event.target.value)} disabled={saving} />
            <div>
              <strong>Notas de la housekeeper</strong>
              <div style={{ whiteSpace: 'pre-wrap' }}>{item.cleanerNotes || 'Sin notas'}</div>
            </div>
            {error && <p role="alert">{error}</p>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={cancel} disabled={saving}>Cancelar</Button>
          <Button type="submit" form={formId} variant="contained" disabled={saving || (!checkoutChanged && !cleaningChanged)}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </DialogActions>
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

export default function ActivityCard({ showServiceJobs = false, refreshKey = 0, homepage = false }) {
  const today = useMemo(() => toDateOnly(new Date()), []);
  const windowFrom = useMemo(() => addDays(today, -1), [today]);
  const windowTo = useMemo(() => addDays(today, 3), [today]);
  const dateOptions = useMemo(() => Array.from({ length: 5 }, (_, index) => addDays(windowFrom, index)), [windowFrom]);
  const [day, setDay] = useState(today);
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

  const currentKey = formatYmdInCancun(day);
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
        const params = { start: formatYmdInCancun(windowFrom), end: formatYmdInCancun(windowTo) };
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
        dateOptions.forEach((date) => {
          days[formatYmdInCancun(date)] = {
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
                unitName: deriveUnitName(row),
                guestName: row.guest || row.guest_name || '',
                source: row.source || '',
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

          if (isManualCleaning(row)) {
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
  }, [dateOptions, windowFrom, windowTo, showServiceJobs, refreshCount, refreshKey]);

  const emptyActivity = { checkIns: [], checkOuts: [], services: [] };
  const current = groupedDays[currentKey] || { playa: emptyActivity, tulum: emptyActivity, other: emptyActivity };
  const totalCheckIns = current.playa.checkIns.length + current.tulum.checkIns.length;
  const totalCheckOuts = current.playa.checkOuts.length + current.tulum.checkOuts.length;
  const totalServices = current.playa.services.length + current.tulum.services.length + current.other.services.length;
  const turnoverUnits = new Set(
    ['playa', 'tulum'].flatMap((city) => {
      const checkIns = new Set(current[city].checkIns.map((item) => item.unitName));
      return current[city].checkOuts.filter((item) => checkIns.has(item.unitName)).map((item) => `${city}-${item.unitName}`);
    }),
  ).size;

  const goPrevious = () => canGoPrevious && setDay((currentDay) => addDays(currentDay, -1));
  const goNext = () => canGoNext && setDay((currentDay) => addDays(currentDay, 1));

  return (
    <div style={{ width: '100%', minHeight: homepage ? 420 : undefined, ...(homepage ? { display: 'flex', flexDirection: 'column' } : {}), border: '1px solid #dce6e7', borderRadius: 16, background: '#fff', boxShadow: '0 2px 8px rgba(6, 24, 37, 0.06)', padding: 14, boxSizing: 'border-box' }}>
      {homepage && <DashboardCardHeader sx={{ mt: '-14px', mx: '-14px', mb: '14px', borderRadius: '15px 15px 0 0' }}>
        {isToday ? 'Actividad hoy' : 'Actividad'} <span>{formatShortDate(day)}</span>
      </DashboardCardHeader>}
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        {!homepage && <h2 style={{ margin: 0, color: '#061825', fontSize: 21, lineHeight: 1.1 }}>
          {isToday ? 'Actividad hoy' : 'Actividad'} <span style={{ color: '#087f80' }}>{formatShortDate(day)}</span>
        </h2>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: '1 1 325px', justifyContent: 'center' }}>
          <button type="button" onClick={goPrevious} disabled={!canGoPrevious || loading} aria-label="Día anterior" style={{ ...dateButtonStyle, opacity: canGoPrevious ? 1 : 0.4 }}><ArrowLeftIcon style={{ width: 18, height: 18 }} /></button>
          {dateOptions.map((date) => {
            const selected = formatYmdInCancun(date) === currentKey;
            return (
              <button
                key={formatYmdInCancun(date)}
                type="button"
                onClick={() => setDay(date)}
                disabled={loading}
                style={{ ...dateButtonStyle, width: 49, height: 49, flexDirection: 'column', background: selected ? '#087f80' : '#f7fafa', color: selected ? '#fff' : '#4c5964', borderColor: selected ? '#087f80' : '#dce6e7' }}
              >
                <span style={{ fontSize: 11, fontWeight: 700 }}>{WEEKDAY_ABBR[date.getDay()]}</span>
                <span style={{ fontSize: 16, fontWeight: 700 }}>{date.getDate()}</span>
              </button>
            );
          })}
          <button type="button" onClick={goNext} disabled={!canGoNext || loading} aria-label="Día siguiente" style={{ ...dateButtonStyle, opacity: canGoNext ? 1 : 0.4 }}><ArrowRightIcon style={{ width: 18, height: 18 }} /></button>
        </div>
        <button type="button" onClick={() => setDay(today)} disabled={loading || isToday} aria-label="Ir a hoy" title="Ir a hoy" style={{ ...dateButtonStyle, borderRadius: '50%', borderColor: '#087f80', color: '#087f80', opacity: isToday ? 0.4 : 1 }}><ArrowPathIcon style={{ width: 19, height: 19 }} /></button>
      </header>

      {loading && <p style={{ color: '#65717b', margin: 0 }}>Cargando actividad...</p>}
      {error && <p style={{ color: '#c62828', margin: 0 }}>{error}</p>}

      {(!loading || groupedDays[currentKey]) && !error && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(80px, 1fr))', border: '1px solid #dce6e7', borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
            <ActivityTotal icon={<ArrowPathIcon />} color="#087f80" value={turnoverUnits} label="Cambios" />
            <ActivityTotal icon={<ArrowRightIcon />} color="#087f80" value={totalCheckIns} label="Entradas" />
            <ActivityTotal icon={<ArrowLeftIcon />} color="#ef5565" value={totalCheckOuts} label="Salidas" />
            <ActivityTotal icon={<ClipboardDocumentListIcon />} color="#e99b00" value={totalServices} label="Servicios" />
          </div>
          {serviceJobsError && <p role="status" style={{ color: '#a33d21', fontSize: 13 }}>No se pudieron cargar los trabajos programados.</p>}
          <div style={{ flexGrow: homepage ? 1 : undefined, border: '1px solid #dce6e7', borderRadius: 12, padding: 14, overflow: 'hidden' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 20 }}>
              <CityActivityPanel cityName="Playa del Carmen" activity={current.playa} onEditBooking={setEditingBooking} />
              <div style={{ minWidth: 0, borderLeft: '2px solid #8bcacb', paddingLeft: 20 }}>
                <CityActivityPanel cityName="Tulum" activity={current.tulum} onEditBooking={setEditingBooking} />
              </div>
            </div>
            {current.other.services.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h3 style={{ margin: '0 0 8px', color: '#087f80', fontSize: 17 }}>Otras ubicaciones</h3>
                <ServicesSection services={current.other.services} />
              </div>
            )}
          </div>
        </>
      )}
      {editingBooking?.type === 'checkIn' && (
        <ActivityBookingDialog
          item={editingBooking.item}
          onClose={() => closeEditor()}
          onSaved={() => closeEditor(true)}
        />
      )}
      {editingBooking?.type === 'checkOut' && (
        <ActivityCheckoutDialog item={editingBooking.item} onClose={closeEditor} />
      )}
    </div>
  );
}

function ActivityTotal({ icon, color, value, label }) {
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
