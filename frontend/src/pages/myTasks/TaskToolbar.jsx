import React from 'react';
import { Autocomplete, Box, Button, ButtonBase, InputAdornment, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ChecklistIcon from '@mui/icons-material/Checklist';
import SearchIcon from '@mui/icons-material/Search';
import TableToolbar from '../../components/layout/TableToolbar';
import { optionProps, priorities } from './taskFields';

const views = { open: 'All open', completed: 'Completed', cancelled: 'Cancelled' };
const shortcuts = { open: 'All open', overdue: 'Overdue', today: 'Today', ongoing: 'Ongoing', backlog: 'Backlog' };
const none = { key: 'none', label: 'No association', group: 'Other' };

export default function TaskToolbar({ filters, onChange, options, counts, onNew, onRetry, disabled }) {
  const { colors, controls } = useTheme().hausin;
  const button = {
    height: controls.height, px: 2, borderRadius: controls.borderRadius + 'px',
    fontSize: controls.fontSize, fontWeight: controls.fontWeight,
  };
  function filter(label, width, child) {
    return (
      <Stack spacing={0.5} sx={{
        width, flexShrink: 0,
        '& .MuiOutlinedInput-root': {
          height: controls.height, fontSize: controls.fontSize, borderRadius: controls.borderRadius + 'px',
          '& fieldset': { borderColor: colors.border },
          '&:hover fieldset, &.Mui-focused fieldset': { borderColor: colors.primaryTeal },
        },
      }}>
        <Typography component="span" sx={{ color: colors.textSecondary, fontSize: 12, fontWeight: 600, lineHeight: 1.25 }}>{label}</Typography>
        {child}
      </Stack>
    );
  }
  function select(key, label, width, choices) {
    const dateShortcut = key === 'view' && !Object.hasOwn(views, filters.view);
    return filter(label, width,
      <TextField select size="small" value={dateShortcut ? 'open' : filters[key]} slotProps={{ select: { inputProps: { 'aria-label': label } } }}
        onChange={event => onChange({ ...filters, [key]: event.target.value })}>
        {Object.entries(choices).map(([id, name]) => (
          <MenuItem key={id} value={id}
            onClick={dateShortcut && id === 'open' ? () => onChange({ ...filters, view: 'open' }) : undefined}>
            {name}
          </MenuItem>
        ))}
      </TextField>
    );
  }

  return (
    <TableToolbar layout="stacked" title={(
      <Box component="span" sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
          <ChecklistIcon sx={{ color: colors.primaryTeal }} />My Tasks
        </Box>
        <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', rowGap: 1 }}>
          {Object.entries(shortcuts).map(([key, label]) => (
            <ButtonBase key={key} aria-pressed={filters.view === key}
              onClick={() => onChange({ ...filters, view: key })}
              sx={{
                gap: 1, px: 1.5, minHeight: controls.compactHeight, color: colors.textSecondary,
                fontSize: controls.fontSize, fontWeight: 400, borderLeft: '1px solid ' + colors.border,
                '&:hover': { bgcolor: colors.subtle },
                '&[aria-pressed="true"]': {
                  color: colors.primaryTeal, fontWeight: 600, boxShadow: 'inset 0 -2px ' + colors.primaryTeal,
                },
                '&.Mui-focusVisible': { outline: '2px solid ' + colors.primaryTeal, outlineOffset: -2 },
              }}>
              {label}
              {key !== 'open' && <Box component="strong" sx={{ fontSize: 16, fontWeight: 600,
                color: key === 'overdue' ? colors.danger : colors.textPrimary }}>
                {counts?.[key] == null ? '—' : '(' + counts[key] + ')'}
              </Box>}
            </ButtonBase>
          ))}
        </Box>
      </Box>
    )} actions={(
      <>
        {onRetry && <Button onClick={onRetry}>Retry</Button>}
        <Button variant="contained" onClick={onNew} disabled={disabled}
          sx={{ ...button, bgcolor: colors.primaryTeal }}>+ New Task</Button>
      </>
    )} filters={(
      <>
        {select('view', 'View', 155, views)}
        {filter('Unit / Company', 224,
          <Autocomplete size="small" options={[...options, none]} {...optionProps} value={filters.association}
            onChange={(_, association) => onChange({ ...filters, association })}
            renderInput={params => <TextField {...params} placeholder="All units and companies"
              inputProps={{ ...params.inputProps, 'aria-label': 'Unit / Company' }} />} />
        )}
        {select('priority', 'Priority', 128, { all: 'All', ...priorities })}
        {filter('Search', 305, <TextField size="small" value={filters.q} placeholder="Title, description, notes or code"
          onChange={event => onChange({ ...filters, q: event.target.value })}
          slotProps={{ htmlInput: { 'aria-label': 'Search', maxLength: 500 },
            input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} />)}
        <Button variant="outlined" sx={{ ...button, color: colors.primaryTeal, borderColor: colors.primaryTeal, alignSelf: 'flex-end', flexShrink: 0 }}
          onClick={() => onChange(null)}>Clear Filters</Button>
      </>
    )} />
  );
}
