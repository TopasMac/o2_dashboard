import { dashboardFormSx, DashboardFormActions } from '../layout/DashboardForm';
import React, { useEffect, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import api from '../../api';
import BookingEditFormRHF from './BookingEditFormRHF';

export default function BookingEditDialog({ dashboard = false, item, onClose, onSaved }) {
  const formId = 'booking-edit-edit-form';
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
    <Dialog sx={dashboard ? dashboardFormSx : undefined} open fullWidth maxWidth="sm" onClose={saving ? undefined : onClose} aria-labelledby="booking-edit-title">
      <DialogTitle id="booking-edit-title">Editar reserva · {item.unitName}</DialogTitle>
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
      {dashboard ? <DashboardFormActions formId={formId} saving={saving} onCancel={onClose} disabled={!editor} /> : <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button type="submit" form={formId} variant="contained" disabled={!editor || saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </Button>
      </DialogActions>}
    </Dialog>
  );
}
