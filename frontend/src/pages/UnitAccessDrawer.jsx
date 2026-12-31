import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Divider, IconButton, Snackbar, Stack, Tooltip, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { Close, ContentCopyOutlined, PlaceOutlined } from '@mui/icons-material';
import api from '../api';
import { buildWhatsappText, buildWifiText, copyText, getSafeUrl, normalizeUnit } from '../mobile/unitsModel';

function Field({ label, value, code = false }) {
  const { colors } = useTheme().hausin;
  if (!value) return null;
  return <Box sx={{ flex: 1, minWidth: 0, ...(code && {
    bgcolor: alpha(colors.primaryTeal, 0.08), borderRadius: '10px', px: 1.5, py: 1,
  }) }}>
    <Box sx={{ color: colors.textSecondary, fontSize: 13 }}>{label}</Box>
    <Box sx={{ fontSize: code ? 25 : 17, fontWeight: 700, whiteSpace: 'pre-wrap',
      color: code ? colors.primaryTeal : colors.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{value}</Box>
  </Box>;
}

function CopyActions({ label, unit, format, copy }) {
  return <Stack direction="row" alignItems="center" divider={<Divider orientation="vertical" flexItem sx={{ my: 0.75 }} />}>
    {['es', 'en'].map(language => {
      const action = 'Copy ' + label + ' in ' + (language === 'es' ? 'Spanish' : 'English');
      const text = format(unit, language);
      return <Button key={language} aria-label={action} title={action} size="small" disabled={!text}
        sx={{ minWidth: 52, color: 'inherit' }} startIcon={<ContentCopyOutlined />}
        onClick={() => copy(text)}>{language.toUpperCase()}</Button>;
    })}
  </Stack>;
}

export default function UnitAccessDrawer({ unitId, onClose }) {
  const { colors } = useTheme().hausin;
  const [unit, setUnit] = useState(null);
  const [error, setError] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (error) return;
    const controller = new AbortController();
    api.get('/api/unit-details/' + unitId, { signal: controller.signal }).then(({ data: row }) => {
      if (controller.signal.aborted) return;
      if (String(row?.id) !== String(unitId)) { setError(true); return; }
      setUnit(normalizeUnit({ ...row, condo_door_code: row.door_code }));
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [unitId, error]);

  async function copy(text) {
    try {
      await copyText(text);
      setMessage('Copied to clipboard');
    } catch {
      setMessage('Could not copy. Check clipboard permissions.');
    }
  }

  const close = <IconButton size="small" aria-label="Close unit details" onClick={onClose}><Close /></IconButton>;
  if (!unit) return <Stack direction="row" justifyContent="space-between" alignItems="center">
    {error ? <Alert severity="error" action={<Button onClick={() => setError(false)}>Retry</Button>}>
      Could not load unit details.
    </Alert> : <span role="status">Loading unit details…</span>}{close}
  </Stack>;

  const map = getSafeUrl(unit.condoGoogleMaps);
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 };
  return <>
  <Stack spacing={2} divider={<Divider />} sx={{ color: colors.primaryTeal, overflowWrap: 'anywhere',
    '& h2, & h3': { m: 0, fontWeight: 700 }, '& h2': { fontSize: 22 }, '& h3': { fontSize: 14, textTransform: 'uppercase' } }}>
    <Box sx={row}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <h2>{unit.unitName}</h2>
        <Box sx={{ fontSize: 14, color: colors.textSecondary }}>{unit.city}</Box>
      </Box>
      <CopyActions label="unit details" unit={unit} format={buildWhatsappText} copy={copy} />
      {close}
    </Box>
    {(unit.condoName || map || unit.unitNumber || unit.unitFloor) && <Stack spacing={1}>
      <h3>Location</h3>
      <Box sx={row}>
        <Field label="Condo" value={unit.condoName} />
        {map && <Tooltip title="Copy Google Maps link">
          <IconButton color="inherit" aria-label="Copy Google Maps link" onClick={() => copy(map)}><PlaceOutlined /></IconButton>
        </Tooltip>}
      </Box>
      <Box sx={row}><Field label="Unit number" value={unit.unitNumber} /><Field label="Floor" value={unit.unitFloor} /></Box>
    </Stack>}
    {(unit.accessType || unit.accessCode || unit.condoDoorCode) && <Stack spacing={1}>
      <h3>Access</h3>
      {unit.accessCode ? <Field code label={unit.accessType || 'Access code'} value={unit.accessCode} />
        : <Field label="Access type" value={unit.accessType} />}
      <Field code label="Building code" value={unit.condoDoorCode} />
    </Stack>}
    {(unit.wifiName || unit.wifiPassword) && <Stack spacing={1}>
      <Box sx={row}><h3>Wi-Fi</h3><CopyActions label="Wi-Fi" unit={unit} format={buildWifiText} copy={copy} /></Box>
      <Field label="Network" value={unit.wifiName} />
      <Field label="Password" value={unit.wifiPassword} />
    </Stack>}
  </Stack>
  <Snackbar open={!!message} message={message} autoHideDuration={2000} onClose={() => setMessage('')} />
  </>;
}
