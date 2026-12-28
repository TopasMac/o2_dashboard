import React, { useEffect, useState } from 'react';
import { Alert, Box, Stack, Typography } from '@mui/material';
import api from '../api';
import { mapUrl } from './MapPreview';
import CopyValue from './unitOverview/CopyValue';

export const manualDefault = { manual: { en: `Upon check-in, guests are provided with paper goods, trash bags, shampoo, and body soap. Should more be needed during the stay, it is the responsibility of the guest to replenish them.

Bedding and bath linens, which also include beach towels, are provided.

If you desire replacements, you have the option to request them at the following prices:

Set of Sheets: 150 pesos
Set of Towels: 150 pesos

>> As you prepare to check out, kindly ensure that all towels are accounted for in the apartment. Any missing towels will be subject to a replacement fee based on the listed prices <<

Bath towel: 200 pesos
Hand towel: 100 pesos
Beach towel: 300 pesos

Upon request, a pack and play crib is available. Please note that sheets are not included. The additional cost for the crib is 100 pesos per day.` } };

const present = value => String(value ?? '').trim().length > 0;

export function instructions(number, floor, access) {
  const { access_type: method, access_code: code, door_code: building } = access || {};
  if (![number, floor, code].every(present) || !['Lockbox', 'Smart Lock'].includes(method)) return '';
  return [
    present(building) && 'Enter ' + building + ' to open the building door.',
    'Your apartment is on floor ' + floor + ', unit ' + number + '.',
    method === 'Lockbox' ? 'Use code ' + code + ' to open the lockbox and collect the keys.'
      : 'Enter ' + code + ' on the smart lock to open the apartment door.',
  ].filter(Boolean).join('\n');
}

function Field({ label, value, missing = 'Missing', children }) {
  return <Box>
    <Typography variant="subtitle2">{label}</Typography>
    {present(value) ? <CopyValue label={label} value={value}>{children}</CopyValue>
      : <Typography variant="body2" color="error">{missing}</Typography>}
  </Box>;
}

export default function ArrivalGuide({ unitId, condoId, pin, number, floor, manual }) {
  const [access, setAccess] = useState(null);
  const [link, setLink] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/api/unit-details/' + unitId + '/cards/access')
      .then(({ data }) => { if (live) setAccess(data || false); })
      .catch(() => { if (live) setAccess(false); });
    return () => { live = false; };
  }, [unitId]);
  useEffect(() => {
    let live = true;
    if (condoId) api.get('/api/admin/condo-details/' + condoId).then(({ data }) => {
      const url = data.condo?.googleMaps?.trim();
      if (live && String(data.condo?.id) === String(condoId) &&
        /^https:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.google\.com\/|(?:www\.)?google\.com(?:\.mx)?\/maps[/?])/i.test(url)) setLink(url);
    }).catch(() => { /* The verified pin remains available independently. */ });
    return () => { live = false; };
  }, [condoId]);
  const directions = link || (pin ? mapUrl(pin) : '');
  return <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))',
    gap: 2, alignItems: 'start', '& .uo-secret': { display: 'flex', alignItems: 'start', justifyContent: 'space-between',
      whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.875rem' } }}>
    <Stack spacing={2}>
      <Stack className="uo-card" spacing={1.5}>
        <Typography fontWeight={600}>Check-in & checkout</Typography>
        <Typography variant="body2">Check-in from 3:00 PM · Flexible end time</Typography>
        <Typography variant="body2">Checkout by 11:00 AM</Typography>
        <Field label="Directions" value={directions} missing="Add a Google Maps link or pin in Condo Details.">
          <a href={directions} target="_blank" rel="noopener noreferrer">{directions}</a>
        </Field>
      </Stack>
      <Stack className="uo-card" spacing={1.5}>
        <Typography fontWeight={600}>Check-in method & Wi-Fi</Typography>
        {access === null ? <Typography>Loading access details…</Typography> : !access ?
          <Alert severity="error">Unable to load access details.</Alert> : <>
            <Field label="Check-in method" value={access.access_type} />
            <Field label="Check-in instructions" value={instructions(number, floor, access)}
              missing="Check the floor, unit number, access type and code in Configuration." />
            <Field label="Wi-Fi network name" value={access.wifi_name} />
            <Field label="Wi-Fi password" value={access.wifi_password} />
            <Typography variant="caption">Private guest instructions. Edit access details in Configuration.</Typography>
          </>}
      </Stack>
      <Box className="uo-card"><Field label="Interaction with guests" value="No preference — I follow my guests’ lead." /></Box>
    </Stack>
    <Stack className="uo-card" spacing={1}>
      <Field label="House manual" value={manual} />
      <Typography variant="caption">Shared by all units. Edit in HausIn templates.</Typography>
    </Stack>
  </Box>;
}
