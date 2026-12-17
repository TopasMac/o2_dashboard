import React, { useState } from 'react';
import { Alert, Button } from '@mui/material';
import BlockOutlined from '@mui/icons-material/BlockOutlined';
import EventOutlined from '@mui/icons-material/EventOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import api from '../api';
import AppDrawer from '../components/common/AppDrawer';
import BookingEditFormRHF from '../components/forms/BookingEditFormRHF';
import BlockCalEditFormRHF from '../components/forms/BlockCalEditFormRHF';
import BookingNewFormRHF from '../components/forms/BookingNewFormRHF';
import BlockCalFormRHF from '../components/forms/BlockCalFormRHF';
import { bookingFormToApi, canEditCalendarBooking, getBookingColor, getBookingKind, softCalendarUpdate } from '../mobile/calendarModel';
import { formatDateCancun, formatDateTimeCancun } from '../utils/dateTimeCancun';
import { formatMoney, formatCommissionPercent } from '../utils/formatters';

const missing = '—';
const money = value => value == null || value === '' ? missing : '$' + formatMoney(value);
export function entryLabel(b) {
  if (b.isBlock || b.isHold) return [b.isHold ? 'Hold' : 'Block', b.guestName].filter(Boolean).join(' – ');
  return b.guestName || 'Reservation';
}

function Field({ label, value }) {
  return <div className="uc-field"><dt>{label}</dt><dd>{value === '' || value == null ? missing : value}</dd></div>;
}

export function CalendarDetails({ booking: b, edit }) {
  const type = b.isHold ? 'Hold' : b.isBlock ? 'Block' : 'Reservation';
  const Icon = b.isBlock ? BlockOutlined : EventOutlined;
  const airbnb = getBookingKind(b) === 'airbnb';
  const guests = b.guests === '' || b.guests == null ? missing : b.guests;
  const dates = <div className="uc-pair"><Field label={b.isBlock ? 'Start' : 'Check-in'} value={formatDateCancun(b.checkIn)} />
    <Field label={b.isBlock ? 'End' : 'Check-out'} value={formatDateCancun(b.checkOut)} /></div>;
  const guest = <div className="uc-pair"><Field label="Guest name" value={b.guestName} /><Field label="Guests" value={b.guests} /></div>;
  // Timeline SQL returns a local wall time, while explicitly zoned timestamps are converted to Cancún.
  const expires = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$/.test(b.holdExpiresAt)
    ? formatDateCancun(b.holdExpiresAt.slice(0,10)) + ' ' + b.holdExpiresAt.slice(11,16) : formatDateTimeCancun(b.holdExpiresAt);
  return <><header className="uc-detail-head" style={{ backgroundColor: getBookingColor(b) + '15' }}>
    {b.isHold || b.isBlock ? <><Icon style={{ color: getBookingColor(b) }} /><h2>{type} details</h2></> : <>
      <img className="uc-channel-logo" src={airbnb ? '/images/airbnb.png' : '/branding/hausin/hausin-mark.png'} alt={airbnb ? 'Airbnb' : 'HausIn'} />
      <h2>{b.guestName || missing} · {guests} {Number(guests) === 1 ? 'guest' : 'guests'}</h2>
    </>}
    {canEditCalendarBooking(b) && <Button size="small" startIcon={<EditOutlined />} onClick={edit}>Edit</Button>}</header>
    <dl>{!b.isBlock && <Field label="Status" value={b.status && <strong className={`status-pill ${b.status.toLowerCase() === 'active' ? 'ongoing' : b.status.toLowerCase()}`}>{b.status}</strong>} />}
      {b.isHold && <><Field label="Auto-expire time" value={b.holdPolicy} /><Field label="Expires at" value={expires} /></>}
      {dates}
      {b.isBlock ? <><Field label="Reason" value={b.guestName} /><Field label="Notes" value={b.notes} /></> : <>
        {b.isHold && guest}
        <div className="uc-pair"><Field label="Payout" value={money(b.payout)} />
          {b.isHold ? <Field label="Payment method" value={b.paymentMethod} /> : <Field label="Cleaning fee" value={b.cleaningFeeWaived ? '0.00 · Waived' : money(b.cleaningFee)} />}</div>
        {!b.isHold && <><div className="uc-pair"><Field label="Payment method" value={b.paymentMethod} />
          <Field label="Commission" value={b.commissionPercent == null || b.commissionPercent === '' ? missing : formatCommissionPercent(b.commissionPercent)} /></div>
          <Field label="Notes" value={b.notes} /><Field label="Check-in notes" value={b.checkInNotes} /><Field label="Check-out notes" value={b.checkOutNotes} /></>}
      </>}
    </dl></>;
}

export function CalendarForm({ mode, unit, units, date, booking, close, saved }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const editing = mode === 'edit';
  const soft = editing ? booking?.isHold || booking?.isBlock : mode !== 'Reservation';
  const type = editing ? (booking?.isHold ? 'Hold' : booking?.isBlock ? 'Block' : 'Reservation') : mode;
  const options = units.map(u => ({ id: u.id, label: u.unit_name }));
  const formId = 'unit-calendar-form';
  async function submit(values) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (soft) {
        const payload = softCalendarUpdate(values);
        if (!payload.checkIn || !payload.checkOut || payload.checkOut <= payload.checkIn) {
          setError('Check-out must be after check-in.');
          setSaving(false);
          return;
        }
        await api.put('/api/soft-reservations/' + booking.id, payload);
      } else {
        await api.put('/api/bookings/' + booking.id, bookingFormToApi(values));
      }
      saved();
    } catch (e) {
      setError(e.response?.data?.error || 'Unable to save changes.');
      setSaving(false);
    }
  }
  return <AppDrawer open title={`${editing ? 'Edit' : 'New'} ${type.toLowerCase()}`} formId={formId} showActions actions={{ saveDisabled: saving, cancelDisabled: saving }} onClose={saving ? undefined : close}>
    {error && <Alert severity="error">{error}</Alert>}
    {editing && booking && (soft
      ? <BlockCalEditFormRHF formId={formId} initialValues={{ ...booking, type, reason: booking.guestName, start: booking.checkIn, end: booking.checkOut }}
          showFinancialFields={false} onSubmit={submit} />
      : <BookingEditFormRHF formId={formId} initialValues={{ ...booking, reservationCode: booking.confirmationCode }} unitOptions={options} onSubmit={submit} onCancel={close} />)}
    {!editing && (soft
      ? <BlockCalFormRHF formId={formId} initialType={type} unitOptions={options} defaultUnitId={unit.id} defaultUnitName={unit.unit_name}
          initialStartDate={date} requireEndDateChoice onSuccess={saved} />
      : <BookingNewFormRHF formId={formId} initialUnit={{ id: unit.id, label: unit.unit_name, city: unit.city }} initialCheckIn={date} onSaved={saved} onCancel={close} />)}
  </AppDrawer>;
}
