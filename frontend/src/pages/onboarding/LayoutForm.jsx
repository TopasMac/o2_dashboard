import React, { useState } from 'react';
import { Box, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { BedEditor, PropertyLayout } from '../unitOverview/PropertyLayout';
import '../unitOverview/UnitOverview.css';
import { bedNames } from '../unitAmenities/minimum';
import { changeLayout, sleepingRooms, withBeds } from './assessment';

const simulationTypes = Object.fromEntries(Object.entries(bedNames).filter(([key]) => key !== 'sofa_bed'));
const ignoreDirty = () => {};

export default function LayoutForm({ draft, update, language, setLanguage, busy }) {
  const { layout, beds } = draft;
  const [error, setError] = useState('');
  const rooms = sleepingRooms(layout).filter(key => !language || !key.startsWith('living:'));
  function assign(room, values) {
    const next = { ...beds };
    if (Object.keys(values).length) next[room] = values;
    else delete next[room];
    setError('');
    update(withBeds(draft, next));
  }

  return <Stack spacing={2.5} sx={{ pt: 1 }}>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
      <TextField label="Property reference"
        placeholder={language ? 'Required to save or preview' : 'Property name or provisional reference'} size="small"
        inputProps={{ maxLength: 120 }} value={draft.name} onChange={e => update({ ...draft, name: e.target.value })} />
      {language && <TextField select size="small" label="PDF language" value={language}
        onChange={e => setLanguage(e.target.value)} sx={{ width: { sm: 220 } }}>
        <MenuItem value="en">English</MenuItem>
        <MenuItem value="es">Español</MenuItem>
      </TextField>}
    </Stack>
    {language && <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
      {[
        ['client_name', 'Client name', 'text', 160],
        ['email', 'Email', 'email', 254],
        ['phone', 'Phone', 'tel', 40],
      ].map(([key, label, type, maxLength]) => (
        <TextField key={key} label={label} type={type} size="small" fullWidth inputProps={{ maxLength }}
          value={draft[key] ?? ''} onChange={e => update({ ...draft, [key]: e.target.value })} />
      ))}
    </Stack>}
    <Box className="uo" sx={({ hausin: { colors } }) => ({
      '--ink': colors.textPrimary, '--line': colors.border, '--teal': colors.primaryTeal,
      '--muted': colors.textSecondary, height: 'auto', gap: 2,
      ...(draft.cost_simulation && {
        '& > .uo-config': {
          display: 'grid', gap: 2,
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
        },
        '& .uo-config > .uo-card': {
          position: 'relative', borderRadius: 1, px: '13px', py: 2,
          '& > .uo-heading': {
            position: 'absolute', top: 0, left: '9px', transform: 'translateY(-50%)',
            minHeight: 0, m: 0, px: '4px', bgcolor: 'background.paper', color: 'text.secondary',
            '& h2': { typography: 'caption', fontWeight: 400, lineHeight: 1.45 },
          },
          '&:focus-within': { borderColor: 'primary.main' },
          '&:focus-within > .uo-heading': { color: 'primary.main' },
          '& > fieldset, & > .uo-fields': { mt: 0 },
          '& .uo-room:first-child': { borderTop: 0, pt: 0 },
          '& .uo-room:last-child': { pb: 0 },
        },
        '& .uo-fields': { gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 96px), 1fr))' },
      }),
    })}>
      <div className="uo-config">
        <PropertyLayout compact={draft.cost_simulation} layout={layout} busy={busy} error={error} setError={setError} setDirty={ignoreDirty}
          update={(key, value) => { setError(''); update(changeLayout(draft, key, value)); }} />
        <section className="uo-card" aria-label="Sleeping Arrangements">
          <div className="uo-heading uo-sleep-heading"><h2>Sleeping Arrangements</h2></div>
          {layout.bedroom == null && <Typography variant="body2" color="text.secondary">
            Choose a unit type to assign beds.
          </Typography>}
          <fieldset disabled={busy}>
            {rooms.map(room => {
              const [code, index] = room.split(':');
              const title = code === 'bedroom' ? 'Bedroom ' + index : code === 'studio' ? 'Sleeping area' : 'Living room';
              return <div key={room} className="uo-room" role="group" aria-label={title}>
                <strong>{title}</strong>
                <Box sx={{ '& .uo-beds': { minWidth: 0 } }}>
                  {language && !beds[room] && <span className="uo-missing">Missing beds </span>}
                  <BedEditor roomType={code} beds={beds[room] || {}} types={language ? simulationTypes : bedNames}
                    busy={busy} setDirty={ignoreDirty} invalid={() => setError('Enter a whole number from 1 to 99.')}
                    update={values => assign(room, values)} />
                </Box>
              </div>;
            })}
          </fieldset>
        </section>
      </div>
    </Box>
  </Stack>;
}
