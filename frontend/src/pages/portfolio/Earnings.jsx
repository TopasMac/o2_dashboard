import React from 'react';
import { Box, Stack, TextField, Typography, Checkbox, FormControlLabel } from '@mui/material';
import { format } from './Charts';

export function Model({ values, set, share }) {
  const standard = values.model === 'Standardized projection';

  const percent = (key, label) => (
    <TextField
      size="small"
      type="number"
      label={label}
      sx={{ width: 134 }}
      value={values[key]}
      slotProps={{ htmlInput: { min: 0, max: 100, step: 0.1 } }}
      onChange={(e) =>
        set({
          ...values,
          [key]: e.target.value === '' ? '' : Math.min(100, Math.max(0, Number(e.target.value))),
        })
      }
      onBlur={() => {
        if (values[key] === '') set({ ...values, [key]: 0 });
      }}
    />
  );
  return (
    <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1.5} sx={{ py: 1 }}>
      <TextField
        size="small"
        label="Owner earnings model"
        sx={{ width: 244, maxWidth: '100%' }}
        select
        slotProps={{ select: { native: true } }}
        value={values.model}
        onChange={(e) => set({ ...values, model: e.target.value })}
      >
        <option>Standardized projection</option>
        <option>Historical earnings</option>
      </TextField>
      {standard && (
        <>
          {percent('deduction', 'Deduction (%)')}
          {percent('commission', 'Commission (%)')}
        </>
      )}
      <Typography variant="body2" sx={{ flex: '1 1 230px', color: 'text.secondary' }}>
        {standard ? (
          <>
            <strong>{share}% of unit revenue</strong> · Deduction first, then commission.
          </>
        ) : (
          'Recorded commission base minus recorded commission. Utility costs remain estimates.'
        )}
      </Typography>
    </Stack>
  );
}

export function Utilities({ values, set, utilities }) {
  if (!utilities)
    return (
      <Typography variant="body2" color="text.secondary">
        Select a city and unit type to estimate utilities and earnings after utilities.
      </Typography>
    );
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 1 }}>
        {utilities.items.map(({ service, cost, count, covered, selected }) => (
          <Box key={service} sx={{ px: 1.5, py: 1, border: 1, borderColor: 'divider', borderRadius: 2 }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Checkbox
                    size="small"
                    sx={{ p: 0.5, mr: 0.5 }}
                    disabled={!covered}
                    checked={selected}
                    onChange={(e) =>
                      set({
                        ...values,
                        included: e.target.checked
                          ? [...values.included, service]
                          : values.included.filter((s) => s !== service),
                      })
                    }
                  />
                }
                label={service}
              />
              <strong>{format('after', cost)}</strong>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {covered ? (
                <>
                  {count} {count === 1 ? 'unit' : 'units'} · {covered} covered{' '}
                  {covered === 1 ? 'unit-month' : 'unit-months'}
                </>
              ) : (
                'No data · Excluded'
              )}
            </Typography>
          </Box>
        ))}
        <Stack
          justifyContent="center"
          sx={{
            px: 2,
            py: 1,
            bgcolor: (t) => t.hausin.colors.primaryTeal,
            color: 'white',
            borderRadius: 2,
          }}
        >
          <Typography variant="body2">Selected monthly utilities</Typography>
          <strong style={{ fontSize: 21 }}>{format('after', utilities.total)}</strong>
        </Stack>
      </Box>
      <Typography variant="caption" color="text.secondary">
        {values.type[0]} · {values.city} · All comparable active units in this period, regardless of unit
        selection, channel or payment. Managed bills only. Bimonthly CFE is split between the payment
        month and the preceding month.{' '}
        {utilities.total == null
          ? utilities.items.some((item) => item.covered)
            ? 'Select a utility to estimate costs.'
            : 'No utility data for this selection.'
          : 'The period average applies to each active unit-month.'}
      </Typography>
    </>
  );
}
