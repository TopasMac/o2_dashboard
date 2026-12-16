import { isCancelledCleaning } from './activityModel';
import React, { useState } from 'react';
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Stack } from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import VacancyBadge from '../components/VacancyBadge';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import { getCleaningTypeLabel } from './cleaningsModel';
import api from '../api';
import { formatGuestName } from '../utils/airbnbReviewDraft';
import { ActivityCheckoutDialog, ReservationSourceIcon } from '../components/cards/ActivityCard';
import ServiceJobs from '../pages/ServiceJobs';

const completionClock = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Cancun', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const statuses = { pending: 'Pendiente', done: 'Completada', cancelled: 'Cancelada' };

function ServiceStatus({ status, doneAt }) {
  return <span className={'service-state-' + status}>{statuses[status] || status}
    {status === 'done' && doneAt && <> · {completionClock.format(new Date(doneAt))}</>}
  </span>;
}

function Note({ label, value }) {
  return value?.trim() ? <p className="agenda-note">{label && <><strong>{label}</strong> </>}{value}</p> : null;
}

function ArrivalEditor({ row, close }) {
  const [notes, setNotes] = useState(row.notes || '');
  const [checkInNotes, setCheckInNotes] = useState(row.check_in_notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changes = {};
  if (notes !== (row.notes || '')) changes.notes = notes;
  if (checkInNotes !== (row.check_in_notes || '')) changes.checkInNotes = checkInNotes;
  async function save() {
    setSaving(true);
    try {
      await api.put('/api/bookings/' + row.id, changes);
      close(true);
    } catch (failure) {
      setError(failure.response?.data?.message || 'No se pudo guardar la reserva.');
      setSaving(false);
    }
  }
  return <Dialog open fullWidth maxWidth="xs" aria-labelledby="arrival-title" onClose={saving ? undefined : () => close(false)}>
    <DialogTitle id="arrival-title">Editar entrada</DialogTitle>
    <DialogContent dividers><Stack spacing={2}>
      <strong>{row.unit_name} · {row.guest}</strong>
      <TextField label="Notas" multiline value={notes} disabled={saving} onChange={e => setNotes(e.target.value)} />
      <TextField label="Notas CheckIn" multiline value={checkInNotes} disabled={saving} onChange={e => setCheckInNotes(e.target.value)} />
      {error && <span role="alert">{error}</span>}
    </Stack></DialogContent>
    <DialogActions><Button disabled={saving} onClick={() => close(false)}>Cancelar</Button>
      <Button disabled={saving || !Object.keys(changes).length} onClick={save}>Guardar</Button></DialogActions>
  </Dialog>;
}

function checkoutItem(row) {
  return { id: row.id, unitName: row.unit_name, guestName: row.guest,
    cleaningId: row.hk_cleaning_id, status: row.hk_status || 'pending',
    checkOutNotes: row.check_out_notes || '', cleaningNotes: row.cleaning_notes || '',
    cleanerNotes: row.cleaner_notes ?? row.checklist_cleaning_notes ?? '',
    doneAt: row.hk_done_at, doneBy: row.hk_done_by, performedBy: row.hk_performed_by };
}

export function AgendaEditor({ editor, close }) {
  if (!editor) return null;
  if (editor.type === 'arrival') return <ArrivalEditor row={editor.row} close={close} />;
  if (editor.type === 'checkout') return <ActivityCheckoutDialog item={checkoutItem(editor.row)} onClose={close} />;
  return <ServiceJobs createOnly initialJob={editor.job} onClose={() => close(false)} onSaved={() => close(true)} />;
}

function ReservationNote({ label, value }) {
  return <p className="reservation-note"><strong>{label}:</strong> {value?.trim() || '-'}</p>;
}

function Arrival({ row, edit, turnover, guest = row.guest }) {
  return <div className="agenda-phase">
    {edit && <button className="agenda-edit" aria-label={'Editar entrada de ' + guest} onClick={() => edit({ type: 'arrival', row })}><EditOutlined /></button>}
    {turnover && <ReservationSourceIcon source={row.source} />}
    {turnover && <><strong>Entrada</strong> · </>}{guest}
    {row.guests != null && <> · {row.guests} pax</>} {row.check_in_time}
    <ReservationNote label="Notas CheckIn" value={row.check_in_notes} />
  </div>;
}

function Departure({ row, edit, work, worker, guest = row.guest, turnover, statusInHeading, showCleaning = true }) {
  return <>
    {(!worker || row.check_out_time) && <div className="agenda-phase">
      {turnover && !worker && <><ReservationSourceIcon source={row.source} /><strong>Salida</strong> · </>}
      {!worker && guest} {row.check_out_time}
      {!worker && <ReservationNote label="Notas CheckOut" value={row.check_out_notes} />}
    </div>}
    {showCleaning && !isCancelledCleaning(row) && <Cleaning worker={worker} row={row} edit={edit} work={work}
      statusInHeading={statusInHeading} label={worker && turnover ? null : 'Limpieza'} />}
  </>;
}

function CleaningStatus({ row, edit, worker }) {
  if (worker && row.hk_report_status === 'reported') return <span className="agenda-status closed">Cerrado</span>;
  const { cleaningId, status } = checkoutItem(row);
  return <button className={'agenda-status ' + status} disabled={!cleaningId}
    onClick={() => edit({ type: 'checkout', row })}>{cleaningId ? statuses[status] || status : 'Sin registro'}</button>;
}

function Cleaning({ row, edit, worker, work, label = 'Limpieza', statusInHeading = false }) {
  const item = checkoutItem(row);
  return <div className="agenda-phase">
      {!statusInHeading && <>
        {label && <strong>{label}</strong>} {!work && row.hk_assigned_to_short_name && <>· {row.hk_assigned_to_short_name}</>}
        <CleaningStatus worker={worker} row={row} edit={edit} />
      </>}
      <ReservationNote label="Notas Limpieza" value={item.cleaningNotes} />
      {item.status === 'done' && <Note label="Obs:" value={item.cleanerNotes} />}
    </div>;
}

export function AgendaEntry({ type, item, edit, openUnit, worker = false }) {
  const work = Boolean(openUnit);
  const guestLabel = row => work ? row.guest : formatGuestName(row.guest);
  // Same-day turnovers have zero vacant days, even if the feed also reports an earlier checkout.
  const vacantDays = type === 'checkins' ? item.row.days_since_last_checkout : null;
  const cleanerCard = worker && (type === 'turnovers' || type === 'cleanings');
  const headingRow = cleanerCard && (type === 'turnovers' ? item.checkOuts[0]?.row : item.row);
  const cleanerService = worker && type === 'services' && !item.row;
  const workerHeading = cleanerCard || cleanerService;
  const homeService = !work && type === 'services' && !item.row;
  let serviceStatus;
  let body;
  if (type === 'turnovers') body = <>{item.checkOuts.map((e, index) => <Departure worker={worker} turnover key={e.bookingId} row={e.row} guest={guestLabel(e.row)} edit={edit} work={work}
    statusInHeading={e.row === headingRow}
    showCleaning={!work || !e.row.hk_cleaning_id || item.checkOuts.findIndex(out => out.row.hk_cleaning_id === e.row.hk_cleaning_id) === index} />)}
    {!worker && item.checkIns.map(e => <Arrival turnover key={e.bookingId} row={e.row} guest={guestLabel(e.row)} edit={edit} />)}</>;
  if (type === 'checkins') body = <Arrival row={item.row} guest={guestLabel(item.row)} edit={edit} />;
  if (type === 'checkouts') body = <Departure worker={worker} row={item.row} guest={guestLabel(item.row)} edit={edit} />;
  if (type === 'cleanings' && item.row.event_check_out) body =
    <Departure worker={worker} row={item.row} edit={edit} work statusInHeading={worker} showCleaning={!item.awaitingCleaning} />;
  if (type === 'cleanings' && !item.row.event_check_out) body = <>
    {!worker && <>
      {item.row.guest && <div>{item.row.guest} {item.row.check_out_time}</div>}
      <Note label="Notas Checkout" value={item.row.check_out_notes} />
    </>}
    <Cleaning worker={worker} row={item.row} edit={edit} work statusInHeading={worker} label={getCleaningTypeLabel(item.row.hk_cleaning_type) || 'Limpieza'} />
  </>;
  if (type === 'services' && item.row) body = <div>{item.typeLabel} · <ServiceStatus status={item.row.hk_status} />
    <Note label="Notas Limpieza" value={item.row.cleaning_notes} /></div>;
  if (type === 'services' && !item.row) {
    const job = { ...item, unit: { id: item.unitId, name: item.unitName, city: item.city },
      category: { id: item.categoryId, name: item.categoryName },
      provider: item.providerId ? { id: item.providerId, name: item.providerName, area: item.providerArea } : null };
    serviceStatus = worker && item.closed ? <span className="agenda-status closed service">Cerrado</span> : work ?
      <button className={'agenda-status ' + item.status} onClick={() => edit({ type: 'service', job })}>{item.status === 'done' ? 'Completado' : statuses[item.status] || item.status}</button> :
      <> · <ServiceStatus status={item.status} doneAt={item.doneAt} /></>;
    body = <div>{!work && <button className="agenda-edit" aria-label={'Editar servicio de ' + item.unitName} onClick={() => edit({ type: 'service', job })}><EditOutlined /></button>}
      {item.description}
      <Note label="Notas:" value={worker ? item.instructions : item.notes} />
      {item.status === 'done' && <Note label="Obs:" value={item.workerNotes} />}
      {!worker && <small>{work && <>{item.categoryName} · </>}{item.providerName || 'Sin proveedor'}{serviceStatus}</small>}
    </div>;
  }
  const bookingRow = type === 'checkins' || type === 'checkouts' || (type === 'cleanings' && item.row.event_check_out);
  const canOpen = work && Boolean(item.unitId);
  const accessLabel = 'Ver acceso de ' + item.unitName;
  const unitName = workerHeading && canOpen
    ? <button type="button" className="agenda-unit-name" aria-label={accessLabel}
        onClick={() => openUnit(item)}>{item.unitName}</button>
    : item.unitName;
  return <article className={bookingRow || type === 'turnovers' ? 'agenda-entry agenda-reservation' : 'agenda-entry'}>
    {canOpen && !workerHeading && <button className="agenda-key" aria-label={accessLabel}
      onClick={() => openUnit(item)}><KeyOutlined /></button>}
    <h4 className={workerHeading ? 'agenda-worker-heading' : undefined}>
      <VacancyBadge days={vacantDays} />
      {bookingRow && !cleanerCard && <ReservationSourceIcon source={item.row.source} />}
      {cleanerService || homeService ? <>
        <span>{unitName}{item.categoryName && <small> · {item.categoryName}</small>}</span>
        {cleanerService && serviceStatus}
      </> : unitName}
      {headingRow && !isCancelledCleaning(headingRow) && (item.awaitingCleaning
        ? <span className="agenda-status">Por crear</span>
        : <CleaningStatus worker={worker} row={headingRow} edit={edit} />)}
    </h4>
    {body}
  </article>;
}
