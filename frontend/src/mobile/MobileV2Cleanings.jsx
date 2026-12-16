import * as React from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ToggleButton from '@mui/material/ToggleButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import api from '../api';
import useWorkerFormClose from './useWorkerFormClose';
import MobileFormDrawer from '../components/common/mobile/MobileFormDrawer';
import { WorkAgenda } from './AdminWorkAgenda';
import { MobileServiceJobPanel } from './MobileServiceJob';
import { buildDailyCleaningCards, getCleaningTypeLabel } from './cleaningsModel';
import { activityCity } from './activityModel';

function getCityScope(access) {
  const permissions = Array.isArray(access?.permissions) ? access.permissions : [];
  const normalizedCity = String(access?.normCity || '').toLowerCase();
  const canSeeAll = Boolean(
    access?.isAdmin
    || normalizedCity === 'general'
    || permissions.includes('city.all')
    || permissions.includes('city.general')
  );

  if (canSeeAll) return { canSeeAll: true, city: '' };
  if (normalizedCity.includes('tulum') || permissions.includes('city.tulum')) {
    return { canSeeAll: false, city: 'Tulum' };
  }
  return { canSeeAll: false, city: 'Playa del Carmen' };
}

function getSafeMapsUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch (error) {
    return '';
  }
}

function AccessDetail({ label, value, copyable = false, copied = false, onCopy, mapsUrl = '' }) {
  const displayValue = String(value || '').trim() || '–';
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 1, py: 0.9 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: 10.5, lineHeight: 1.2 }}>
          {label}
        </Typography>
        <Typography sx={{ color: '#233936', fontSize: 14, fontWeight: 700, overflowWrap: 'anywhere' }}>
          {displayValue}
        </Typography>
      </Box>
      {copyable && displayValue !== '–' ? (
        <IconButton
          size="small"
          aria-label="Copiar contraseña de Wi-Fi"
          onClick={() => onCopy(displayValue)}
          sx={{ color: copied ? '#2f8f62' : '#1E6F68' }}
        >
          {copied ? <CheckRoundedIcon fontSize="small" /> : <ContentCopyRoundedIcon fontSize="small" />}
        </IconButton>
      ) : null}
      {mapsUrl ? (
        <IconButton
          size="small"
          component="a"
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir en Google Maps"
          sx={{ color: '#1E6F68' }}
        >
          <PlaceOutlinedIcon />
        </IconButton>
      ) : null}
    </Box>
  );
}

function AccessPanel({ card, open, onClose }) {
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  const copyWifiPassword = async (value) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const input = document.createElement('textarea');
        input.value = value;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
    } catch (error) {
      setCopied(false);
    }
  };

  const access = card?.access || {};
  return (
    <MobileFormDrawer
      open={open}
      onClose={onClose}
      title="Acceso a la unidad"
      showActions={false}
      mobileVariant="fullscreen"
      headerLink={(
        <IconButton aria-label="Cerrar información de acceso" onClick={onClose} sx={{ color: '#fff' }}>
          <CloseRoundedIcon />
        </IconButton>
      )}
      contentSx={{ p: 2 }}
    >
      <Box sx={{ mb: 1.5 }}>
        <Typography sx={{ color: '#173f3b', fontSize: 17, fontWeight: 850 }}>{card?.unitName || 'Unidad'}</Typography>
        <Typography variant="body2" color="text.secondary">{card?.city || '–'}</Typography>
      </Box>

      <Typography sx={{ color: '#1E6F68', fontSize: 12, fontWeight: 850 }}>UBICACIÓN</Typography>
      <AccessDetail label="Condominio" value={access.condoName} mapsUrl={getSafeMapsUrl(access.condoGoogleMaps)} />
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 2 }}>
        <AccessDetail label="Número de unidad" value={access.unitNumber} />
        <AccessDetail label="Piso" value={access.unitFloor} />
      </Box>
      <Divider sx={{ my: 0.75 }} />

      <Typography sx={{ color: '#1E6F68', fontSize: 12, fontWeight: 850, mt: 1 }}>ACCESO</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 2 }}>
        <AccessDetail label="Tipo" value={access.accessType} />
        <AccessDetail label="Código" value={access.accessCode} />
      </Box>
      <AccessDetail label="Código del condominio" value={access.condoDoorCode} />
      <Divider sx={{ my: 0.75 }} />

      <Typography sx={{ color: '#1E6F68', fontSize: 12, fontWeight: 850, mt: 1 }}>WI-FI</Typography>
      <AccessDetail label="Red" value={access.wifiName} />
      <AccessDetail
        label={copied ? 'Contraseña · Copiada' : 'Contraseña'}
        value={access.wifiPassword}
        copyable
        copied={copied}
        onCopy={copyWifiPassword}
      />
    </MobileFormDrawer>
  );
}

function CleaningPanel({ card, canEditNotes, open, onClose, onSaved }) {
  const [notes, setNotes] = React.useState('');
  const [markCompleted, setMarkCompleted] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!open) return;
    setNotes(card?.cleanerNotes || '');
    setMarkCompleted(Boolean(card?.cleaningDone));
    setError('');
  }, [card, open]);

  const readOnly = card?.cleaningDone && !canEditNotes;
  const closeForm = useWorkerFormClose(onClose,
    notes !== (card?.cleanerNotes || '') || markCompleted !== Boolean(card?.cleaningDone), saving);
  const save = async () => {
    if (!card?.cleaningId || saving || readOnly) return;
    setSaving(true);
    setError('');
    try {
      if (card.cleaningDone) {
        await api.patch(`/api/hk-cleanings/${card.cleaningId}/worker-notes`, { notes: notes.trim() });
        onSaved();
        return;
      }
      const formData = new FormData();
      formData.append('checklistData', JSON.stringify([]));
      formData.append('notes', notes.trim());

      const action = markCompleted ? 'submit-checklist' : 'save-checklist-draft';
      await api.post(`/api/hk-cleanings/${card.cleaningId}/${action}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      onSaved();
    } catch (requestError) {
      setError('No pudimos guardar los cambios. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileFormDrawer
      open={open}
      onClose={closeForm}
      title="Actualizar limpieza"
      formId="mobile-v2-cleaning-update-form"
      showActions={!readOnly}
      actions={{
        saveLabel: saving ? 'Guardando…' : 'Guardar',
        cancelLabel: 'Cancelar',
        saveDisabled: saving,
        cancelDisabled: saving,
      }}
      mobileVariant="fullscreen"
      headerLink={(
        <IconButton aria-label="Cerrar limpieza" onClick={closeForm} disabled={saving} sx={{ color: '#fff' }}>
          <CloseRoundedIcon />
        </IconButton>
      )}
      contentSx={{ p: 2 }}
    >
      <Box
        component="form"
        id="mobile-v2-cleaning-update-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
      >
      <Box sx={{ mb: 2 }}>
        <Typography sx={{ color: '#173f3b', fontSize: 17, fontWeight: 850 }}>{card?.unitName || 'Unidad'}</Typography>
        <Typography variant="body2" color="text.secondary">
          {getCleaningTypeLabel(card?.cleaningType) || 'Limpieza'} · {card?.city || '–'}
        </Typography>
      </Box>

      {error ? <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert> : null}

      <TextField
        label="Notas limpieza"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        multiline
        minRows={4}
        fullWidth
        disabled={saving || readOnly}
        inputProps={{ maxLength: 10000 }}
      />

      {card?.cleaningDone ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 1.5, color: '#2f8f62' }}>
          <CheckRoundedIcon fontSize="small" />
          <Typography sx={{ fontSize: 13, fontWeight: 750 }}>Limpieza completada</Typography>
        </Box>
      ) : (
        <ToggleButton
          value="completed"
          selected={markCompleted}
          onChange={() => setMarkCompleted((selected) => !selected)}
          disabled={saving}
          fullWidth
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
          }}
        >
          <CheckRoundedIcon fontSize="small" />
          {markCompleted ? 'Completada al guardar' : 'Marcar como completada'}
        </ToggleButton>
      )}

      </Box>
    </MobileFormDrawer>
  );
}

function CleanerDialogs({ editor, unit, date, closeUnit, close }) {
  const row = unit?.row || unit?.checkOuts?.[0]?.row;
  const accessCard = row ? buildDailyCleaningCards([row], date)[0] : unit;
  const cleaning = React.useMemo(() => editor?.row && buildDailyCleaningCards([editor.row], date)[0], [editor, date]);
  return <>
    {unit && <AccessPanel card={accessCard} open onClose={closeUnit} />}
    {cleaning && <CleaningPanel card={cleaning} canEditNotes={editor.row.can_edit_cleaner_notes} open onClose={() => close(false)} onSaved={() => close(true)} />}
    {editor?.job && <MobileServiceJobPanel job={editor.job} isAdmin={false} onClose={() => close(false)} onSaved={() => close(true)} />}
  </>;
}

async function loadAssignedJobs(date, signal) {
  const { data } = await api.get('/api/mobile/service-jobs', { params: { date }, signal });
  return data.jobs;
}

export default function MobileV2Cleanings({ access }) {
  const { city, canSeeAll } = getCityScope(access);
  const loadBookings = React.useCallback(async (date, signal) => {
    const params = { start: date, end: date };
    if (city) params.city = city;
    const { data } = await api.get('/api/bookings/check-activity', { params, signal });
    return data.filter(row => {
      if (city && activityCity(row.city || row.unitCity) !== city) return false;
      if (!row.event_cleaning_only) return true;
      return row.event_check_out || ['checkout', 'owner'].includes(row.hk_cleaning_type);
    });
  }, [city]);
  return <WorkAgenda key={city} loadBookings={loadBookings} loadJobs={loadAssignedJobs}
    CleanerDialogs={CleanerDialogs} showCities={canSeeAll} />;
}
