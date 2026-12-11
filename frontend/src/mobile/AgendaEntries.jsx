import { isCancelledCleaning } from './activityModel';
import React, { useState } from 'react';
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Stack } from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import VacancyBadge from '../components/VacancyBadge';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import { getCleaningTypeLabel } from './cleaningsModel';
import api from '../api';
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

function Arrival({ row, edit, turnover }) {
  return <div className="agenda-phase">
    {edit && <button className="agenda-edit" aria-label={'Editar entrada de ' + row.guest} onClick={() => edit({ type: 'arrival', row })}><EditOutlined /></button>}
    {turnover && <ReservationSourceIcon source={row.source} />}
    {turnover && <><strong>Entrada</strong> · </>}{row.guest}
    {row.guests != null && <> · {row.guests} pax</>} {row.check_in_time}
    <ReservationNote label="Notas CheckIn" value={row.check_in_notes} />
  </div>;
}

function Departure({ row, edit, work, turnover, showCleaning = true }) {
  return <><div className="agenda-phase">{turnover && <ReservationSourceIcon source={row.source} />}
    {turnover && <><strong>Salida</strong> · </>}{row.guest} {row.check_out_time}
    <ReservationNote label="Notas CheckOut" value={row.check_out_notes} /></div>
    {showCleaning && !isCancelledCleaning(row) && <Cleaning row={row} edit={edit} work={work} />}</>;
}

function Cleaning({ row, edit, work, label = 'Limpieza' }) {
  const item = checkoutItem(row);
  return <div className="agenda-phase"><strong>{label}</strong> {!work && row.hk_assigned_to_short_name && <>· {row.hk_assigned_to_short_name}</>}
      <button className={'agenda-status ' + item.status} disabled={!item.cleaningId}
        onClick={() => edit({ type: 'checkout', row })}>{item.cleaningId ? statuses[item.status] || item.status : 'Sin registro'}</button>
      <ReservationNote label="Notas Limpieza" value={item.cleaningNotes} />
      {item.status === 'done' && <ReservationNote label="Notas HK" value={item.cleanerNotes} />}
    </div>;
}

export function AgendaEntry({ type, item, edit, openUnit, worker = false }) {
  const work = Boolean(openUnit);
  // Same-day turnovers have zero vacant days, even if the feed also reports an earlier checkout.
  const vacantDays = type === 'checkins' ? item.row.days_since_last_checkout : null;
  let body;
  if (type === 'turnovers') body = <>{item.checkOuts.map((e, index) => <Departure turnover key={e.bookingId} row={e.row} edit={edit} work={work}
    showCleaning={!work || !e.row.hk_cleaning_id || item.checkOuts.findIndex(out => out.row.hk_cleaning_id === e.row.hk_cleaning_id) === index} />)}
    {!worker && item.checkIns.map(e => <Arrival turnover key={e.bookingId} row={e.row} edit={edit} />)}</>;
  if (type === 'checkins') body = <Arrival row={item.row} edit={edit} />;
  if (type === 'checkouts') body = <Departure row={item.row} edit={edit} />;
  if (type === 'cleanings' && item.row.event_check_out) body = <>
    <Departure row={item.row} edit={edit} work showCleaning={!item.awaitingCleaning} />
    {item.awaitingCleaning && <div className="agenda-phase"><strong>Limpieza</strong> <span className="agenda-status">Por crear</span></div>}
  </>;
  if (type === 'cleanings' && !item.row.event_check_out) body = <>
    {item.row.guest && <div>{item.row.guest} {item.row.check_out_time}</div>}
    <Note label="Notas Checkout" value={item.row.check_out_notes} />
    <Cleaning row={item.row} edit={edit} work label={getCleaningTypeLabel(item.row.hk_cleaning_type) || 'Limpieza'} />
  </>;
  if (type === 'services' && item.row) body = <div>{item.typeLabel} · <ServiceStatus status={item.row.hk_status} />
    <Note label="Notas Limpieza" value={item.row.cleaning_notes} /></div>;
  if (type === 'services' && !item.row) {
    const job = { ...item, unit: { id: item.unitId, name: item.unitName, city: item.city },
      category: { id: item.categoryId, name: item.categoryName },
      provider: item.providerId ? { id: item.providerId, name: item.providerName, area: item.providerArea } : null };
    body = <div>{!work && <button className="agenda-edit" aria-label={'Editar servicio de ' + item.unitName} onClick={() => edit({ type: 'service', job })}><EditOutlined /></button>}
      {item.description}
      {worker && <>
        <Note value={item.instructions} />
        {item.status === 'done' && <Note label="Notas" value={item.workerNotes} />}
      </>}
      <small>{item.categoryName}{!worker && <> · {item.providerName || 'Sin proveedor'}</>} {work ?
        <button className={'agenda-status ' + item.status} onClick={() => edit({ type: 'service', job })}>{item.status === 'done' ? 'Completado' : statuses[item.status] || item.status}</button> :
        <> · <ServiceStatus status={item.status} doneAt={item.doneAt} /></>}</small>
      {!worker && <>
        <Note label={work ? 'Notas' : undefined} value={item.notes} />
        <Note label={work ? 'Notas del proveedor' : 'Notas'} value={item.workerNotes} />
      </>}</div>;
  }
  const bookingRow = type === 'checkins' || type === 'checkouts' || (type === 'cleanings' && item.row.event_check_out);
  return <article className={bookingRow || type === 'turnovers' ? 'agenda-entry agenda-reservation' : 'agenda-entry'}>{work && item.unitId && <button className="agenda-key" aria-label={'Ver acceso de ' + item.unitName}
    onClick={() => openUnit(item)}><KeyOutlined /></button>}<h4><VacancyBadge days={vacantDays} />{bookingRow && <ReservationSourceIcon source={item.row.source} />}{item.unitName}</h4>{body}</article>;
}
