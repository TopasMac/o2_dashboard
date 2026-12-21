import React from 'react';
import { Box, Button, Checkbox, FormControlLabel, Popover, TextField, Typography } from '@mui/material';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import { defaultFilters, isFutureThroughMonth, unitScope } from './performance';

function Checklist({ label, plural, options, value, onChange, flex }) {
  const [anchor, setAnchor] = React.useState(null);
  const [search, setSearch] = React.useState('');
  const id = React.useId();
  const selected = value ?? options;
  const all = options.length > 0 && selected.length === options.length;
  const summary = !options.length
    ? 'No eligible ' + plural
    : selected.length === 1
      ? selected[0]
      : all
        ? 'All ' + plural
        : selected.length + ' of ' + options.length + ' ' + plural;
  const visible = options.filter((option) => option.toLowerCase().includes(search.trim().toLowerCase()));
  function toggle(option, checked) {
    const next = checked ? [...selected, option] : selected.filter((item) => item !== option);
    onChange(next.length === options.length ? null : next);
  }
  const open = (element) => {
    setSearch('');
    setAnchor(element);
  };
  return (
    <>
      <TextField
        size="small"
        label={label}
        value={summary}
        sx={{ flex, '& input': { cursor: 'pointer', textOverflow: 'ellipsis' } }}
        onClick={(e) => open(e.currentTarget)}
        onKeyDown={(e) => {
          if (['Enter', ' ', 'ArrowDown'].includes(e.key)) {
            e.preventDefault();
            open(e.currentTarget);
          }
        }}
        slotProps={{
          input: { readOnly: true, endAdornment: <ArrowDropDown color="action" /> },
          htmlInput: {
            'aria-haspopup': 'dialog',
            'aria-expanded': !!anchor,
            'aria-controls': anchor ? id : undefined,
            role: 'combobox',
          },
        }}
      />
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{
          paper: {
            id,
            role: 'dialog',
            'aria-label': label + ' options',
            sx: {
              width: Math.max(260, anchor?.clientWidth || 0),
              p: 1.25,
              mt: 0.5,
              '& .MuiFormControlLabel-root': { display: 'flex', m: 0 },
              '& .MuiCheckbox-root': { p: 0.75 },
              '& .MuiFormControlLabel-label': { fontSize: 14 },
            },
          },
        }}
      >
        <TextField
          autoFocus
          fullWidth
          size="small"
          placeholder={'Search ' + plural}
          slotProps={{ htmlInput: { 'aria-label': 'Search ' + plural } }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <FormControlLabel
          sx={{ borderBottom: 1, borderColor: 'divider', py: 0.5 }}
          label="Select all"
          control={
            <Checkbox
              size="small"
              disabled={!options.length}
              checked={all}
              indeterminate={!all && selected.length > 0}
              onChange={() => onChange(all ? [] : null)}
            />
          }
        />
        <Box sx={{ maxHeight: 'min(310px,45vh)', overflowY: 'auto' }}>
          {visible.map((option) => (
            <FormControlLabel
              key={option}
              label={option}
              control={
                <Checkbox
                  size="small"
                  checked={selected.includes(option)}
                  onChange={(e) => toggle(option, e.target.checked)}
                />
              }
            />
          ))}
          {!visible.length && (
            <Typography variant="body2" sx={{ p: 1 }}>
              No matching {plural}
            </Typography>
          )}
        </Box>
      </Popover>
    </>
  );
}

export default function Filters({ values, set, data, options: unitOptions }) {
  const { units, years } = data;
  function update(key, value) {
    const next = { ...values, [key]: value };
    if (key !== 'unit' && values.unit?.length) {
      const { options, error } = unitScope(next, data);
      if (!error) {
        const retained = values.unit.filter((name) => options.includes(name));
        next.unit = retained.length ? retained : null;
      }
    }
    set(next);
  }
  const field = (key, label, options, width = 110, type) => (
    <TextField
      size="small"
      label={label}
      error={key === 'month' && isFutureThroughMonth(values, data.through)}
      select={!!options}
      type={type}
      sx={{ flex: '1 0 ' + width + 'px' }}
      slotProps={{
        select: { native: true },
        inputLabel: { shrink: true },
        htmlInput:
          type === 'month'
            ? { min: years[years.length - 1] + '-01', max: data.through.slice(0, 7) }
            : undefined,
      }}
      value={values[key]}
      onChange={(e) => update(key, e.target.value)}
    >
      {options?.map((value) => (
        <option key={value}>{value}</option>
      ))}
    </TextField>
  );
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        width: '100%',
        paddingTop: 8,
      }}
    >
      {field('period', 'Period', ['Calendar year', 'Last 12 months', 'Custom period'], 155)}
      {values.period === 'Calendar year' ? (
        field('year', 'Year', years, 86)
      ) : values.period === 'Last 12 months' ? (
        field('month', 'Through month', null, 185, 'month')
      ) : (
        <>
          {field('start', 'From', null, 185, 'month')}
          {field('end', 'To', null, 185, 'month')}
        </>
      )}
      {field('city', 'City', ['All cities', ...new Set(units.map((u) => u.city))], 169)}
      <Checklist
        label="Unit type"
        plural="types"
        options={[...new Set(['Studio', '1 Bedroom', '2 Bedrooms', ...units.map((u) => u.type)])]}
        value={values.type}
        onChange={(v) => update('type', v)}
        flex="1 0 130px"
      />
      <Checklist
        label="Unit"
        plural="units"
        options={unitOptions}
        value={values.unit}
        onChange={(v) => update('unit', v)}
        flex="1.4 0 155px"
      />
      {field('channel', 'Channel', ['All', 'Airbnb', 'Private'])}
      {field('payment', 'Payment type', ['All', 'OWNERS2', 'CLIENT'], 120)}
      {field(
        'eligibility',
        'Portfolio eligibility',
        ['All eligible units', 'Full-period units only'],
        195,
      )}
      <Button onClick={() => set(defaultFilters(data))}>Reset filters</Button>
    </div>
  );
}
