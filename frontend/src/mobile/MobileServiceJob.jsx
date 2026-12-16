import React from 'react';
import { Alert, Box, Card, CardContent, Chip, IconButton, TextField, ToggleButton, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import VpnKeyRoundedIcon from '@mui/icons-material/VpnKeyRounded';
import ServiceJobIcon from '../components/ServiceJobIcon';
import MobileFormDrawer from '../components/common/mobile/MobileFormDrawer';
import api from '../api';
import useWorkerFormClose from './useWorkerFormClose';

export function formatServiceJobCompletion(job) {
  if (!job?.doneAt) return 'Fecha y autor de finalización no registrados';
  const date = new Date(job.doneAt);
  if (Number.isNaN(date.getTime())) return 'Fecha de finalización no disponible';
  const time = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Cancun', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
  return `${job.doneBy?.name || 'Autor no registrado'} · ${time} (Cancún)`;
}

export function MobileServiceJobCard({ job, onOpenAccess, onOpenJob }) {
  const done = job.status === 'done';
  return (
    <Card variant="outlined" sx={{ borderColor: '#dfe8e5', borderLeft: '4px solid #1E6F68' }}>
      <CardContent sx={{ px: 1.25, py: 1.1, '&:last-child': { pb: 1.1 } }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, mb: 0.85 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: 14, fontWeight: 850 }}>{job.unitName}</Typography>
            <Typography variant="caption" color="text.secondary">{job.city}</Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.35, flexShrink: 0 }}>
            <IconButton size="small" aria-label={`Ver acceso de ${job.unitName} para servicio`} onClick={() => onOpenAccess(job)} sx={{ color: '#1E6F68', p: 0.55 }}>
              <VpnKeyRoundedIcon sx={{ fontSize: 19 }} />
            </IconButton>
            <Chip size="small" variant="outlined" label={job.closed ? 'Cerrado' : done ? 'Completado' : 'Pendiente'}
              aria-label={`Actualizar servicio: ${job.description}`}
              onClick={job.closed ? undefined : () => onOpenJob(job)}
              sx={{ height: 22, color: job.closed ? '#1565c0' : done ? '#2f8f62' : '#c58a16', borderColor: 'currentColor', fontSize: 10.5, fontWeight: 750 }} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
          <ServiceJobIcon job={job} size={18} />
          <Typography sx={{ fontSize: 12.5, fontWeight: 700 }}>Servicio · {job.categoryName}</Typography>
        </Box>
        <Typography sx={{ fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{job.description}</Typography>
        {job.instructions && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, whiteSpace: 'pre-wrap' }}>Instrucciones: {job.instructions}</Typography>}
        {job.workerNotes && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, whiteSpace: 'pre-wrap' }}>Notas: {job.workerNotes}</Typography>}
        {done && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>{formatServiceJobCompletion(job)}</Typography>}
      </CardContent>
    </Card>
  );
}

export function MobileServiceJobPanel({ job, onClose, onSaved, isAdmin = false }) {
  const [notes, setNotes] = React.useState('');
  const [complete, setComplete] = React.useState(false);
  const [reopen, setReopen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    setNotes(job?.workerNotes || ''); setComplete(false); setReopen(false); setError('');
  }, [job]);
  const done = job?.status === 'done';
  const readOnly = !isAdmin && (job?.closed || (done && !job?.canEditNotes));
  const closeForm = useWorkerFormClose(onClose, !isAdmin && !readOnly &&
    (notes !== (job?.workerNotes || '') || complete), saving);
  const save = async (event) => {
    event.preventDefault();
    if (!job || saving || readOnly) return;
    setSaving(true); setError('');
    try {
      const workerNotes = notes.trim();
      await api.patch(`/api/mobile/service-jobs/${job.id}`, done && !isAdmin ? { workerNotes } : { workerNotes, complete, reopen });
      onSaved();
    } catch (requestError) {
      setError('No pudimos guardar el servicio. Puede que haya cambiado su asignación o estado. Actualiza e intenta nuevamente.');
    } finally { setSaving(false); }
  };
  return (
    <MobileFormDrawer open={Boolean(job)} onClose={closeForm} title="Actualizar servicio"
      formId="mobile-service-job-form" showActions={!readOnly}
      actions={{ saveLabel: saving ? 'Guardando…' : 'Guardar', cancelLabel: 'Cancelar', saveDisabled: saving, cancelDisabled: saving }}
      mobileVariant="fullscreen" contentSx={{ p: 2 }}
      headerLink={<IconButton aria-label="Cerrar servicio" onClick={closeForm} disabled={saving} sx={{ color: '#fff' }}><CloseRoundedIcon /></IconButton>}
    >
      <Box component="form" id="mobile-service-job-form" onSubmit={save}>
        <Typography sx={{ color: '#173f3b', fontSize: 17, fontWeight: 850 }}>{job?.unitName}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Servicio · {job?.city}</Typography>
        <Typography sx={{ fontWeight: 750, whiteSpace: 'pre-wrap' }}>{job?.description}</Typography>
        {job?.instructions && <Typography sx={{ mt: 1, mb: 2, whiteSpace: 'pre-wrap' }}>Instrucciones: {job.instructions}</Typography>}
        {error && <Alert severity="error" sx={{ my: 1.5 }}>{error}</Alert>}
        <Box sx={{ mt: 2 }}>
          <Typography component="label" htmlFor="mobile-service-job-notes"
            sx={{ display: 'block', mb: 0.75, fontSize: 13, fontWeight: 600, color: 'text.secondary' }}>
            Notas del servicio
          </Typography>
          <TextField id="mobile-service-job-notes" value={notes} onChange={(event) => setNotes(event.target.value)}
            multiline minRows={4} fullWidth disabled={saving || readOnly} inputProps={{ maxLength: 10000 }} />
        </Box>
        {done ? (
          <Box sx={{ mt: 1.5 }}>
            <Typography sx={{ color: '#2f8f62', fontWeight: 750 }}>Servicio completado</Typography>
            <Typography variant="body2" color="text.secondary">{formatServiceJobCompletion(job)}</Typography>
            {isAdmin && <ToggleButton value="reopen" selected={reopen} disabled={saving} fullWidth sx={{ mt: 1.5 }} onChange={() => setReopen((value) => !value)}>
              {reopen ? 'Se reabrirá al guardar' : 'Reabrir servicio'}
            </ToggleButton>}
          </Box>
        ) : (
          <ToggleButton value="complete" selected={complete} disabled={saving || readOnly} fullWidth onChange={() => setComplete((value) => !value)}
            sx={{
              mt: 1.5,
              minHeight: 46,
              borderRadius: '8px !important',
              border: '1.5px solid #9fb4b0 !important',
              color: '#385b56',
              bgcolor: '#fff',
              fontSize: 13,
              fontWeight: 750,
              gap: 0.75,
              textTransform: 'none',
              '&.Mui-selected': {
                color: '#fff',
                bgcolor: '#2f8f62',
                borderColor: '#2f8f62 !important',
              },
              '&.Mui-selected:hover': { bgcolor: '#287a54' },
            }}>
            <CheckRoundedIcon fontSize="small" />{complete ? 'Completado al guardar' : 'Marcar como completado'}
          </ToggleButton>
        )}
      </Box>
    </MobileFormDrawer>
  );
}
