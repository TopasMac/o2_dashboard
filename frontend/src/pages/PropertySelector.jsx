import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, ButtonBase, Popover, TextField, useAutocomplete, useTheme } from '@mui/material';
import { Check, KeyboardArrowDown, Search } from '@mui/icons-material';
import { alpha } from '@mui/material/styles';
import api from '../api';

function PropertySearch({ type, currentId, close, select }) {
  const { colors } = useTheme().hausin;
  const [query, setQuery] = useState('');
  const searching = Boolean(query.trim());
  const [options, setOptions] = useState([]);
  const [status, setStatus] = useState('loading');
  const label = 'Search ' + type + 's';

  useEffect(() => {
    if (!searching || status !== 'loading') return;
    let live = true;
    const request = type === 'unit'
      ? api.get('/api/unit-list', { params: { lifecycle: 'all', fields: 'id,unit_name,city,status' } })
      : api.get('/api/condos-list');
    request.then(({ data }) => {
      if (!live) return;
      const rows = Array.isArray(data) ? data : data.member ?? data.rows ?? data.items;
      const list = rows.map(row => ({
        id: String(row.id), name: type === 'unit' ? row.unit_name : row.condoName,
        city: row.city, status: row.status,
      })).filter(row => row.name && /^\d+$/.test(row.id));
      list.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
      setOptions(list);
      setStatus('ready');
    }).catch(() => { if (live) setStatus('failed'); });
    return () => { live = false; };
  }, [type, status, searching]);

  const { getRootProps, getInputProps, getListboxProps, getOptionProps, groupedOptions } = useAutocomplete({
    options, open: searching, autoHighlight: true, clearOnBlur: false,
    inputValue: query, onInputChange: (_, value) => setQuery(value),
    getOptionKey: row => row.id,
    getOptionLabel: row => [row.name, row.city].filter(Boolean).join(' · '),
    onChange: (_, row) => { if (row) select(row.id); },
    onClose: (_, reason) => { if (reason === 'escape') close(); },
  });
  const { ref, ...input } = getInputProps();
  return <Box {...getRootProps()} sx={{ p: 1, width: 390, maxWidth: 'calc(100vw - 32px)' }}>
    <TextField autoFocus fullWidth size="small" placeholder={label} inputRef={ref}
      slotProps={{ htmlInput: { ...input, 'aria-label': label },
        input: { startAdornment: <Search fontSize="small" sx={{ mr: 1, color: colors.textSecondary }} /> } }} />
    {searching && (status === 'failed' ? <Box role="alert">Could not load {type}s. <Button onClick={() => setStatus('loading')}>Retry</Button></Box>
      : !groupedOptions.length && <Box role="status" sx={{ p: 1 }}>{status === 'loading' ? 'Loading…' : 'No matches'}</Box>)}
    {!!groupedOptions.length && <Box component="ul" {...getListboxProps()} aria-label={label}
      sx={{ m: 0, p: 0, mt: 0.5, maxHeight: 'min(40vh, 320px)', overflowY: 'auto' }}>
      {groupedOptions.map((option, index) => {
        const { key, ...props } = getOptionProps({ option, index });
        const current = option.id === String(currentId);
        return <Box key={key} component="li" {...props} aria-selected={current}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, cursor: 'pointer', fontSize: 13,
            borderRadius: '6px', bgcolor: current ? alpha(colors.primaryTeal, 0.08) : undefined,
            '&.Mui-focused, &:hover': { outline: '1px solid ' + colors.primaryTeal, outlineOffset: -1 } }}>
          <Box component="strong" sx={{ flex: 1, overflowWrap: 'anywhere' }}>{option.name}</Box>
          <Box component="span" sx={{ color: colors.textSecondary }}>
            {[option.status && !/^active$/i.test(option.status) && option.status, option.city].filter(Boolean).join(' · ')}
          </Box>
          {current && <Check fontSize="small" sx={{ color: colors.primaryTeal }} />}
        </Box>;
      })}
    </Box>}
  </Box>;
}

export default function PropertySelector({ type, id, name, tab, busy, dirty }) {
  const [anchor, setAnchor] = useState(null);
  const navigate = useNavigate();
  const close = () => setAnchor(null);
  function select(next) {
    close();
    if (busy || next === String(id)) return;
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    const search = tab && tab !== 'overview' ? '?tab=' + tab : '';
    navigate('/' + type + 's/' + next + '/overview' + search);
  }
  return <>
    <ButtonBase disabled={busy} aria-haspopup="dialog" aria-expanded={Boolean(anchor)}
      title={'Switch ' + type} onClick={event => setAnchor(event.currentTarget)}
      sx={({ hausin: { colors } }) => ({ font: 'inherit', letterSpacing: 'inherit', color: 'inherit',
        gap: 0.5, px: 1, minHeight: 32, borderRadius: '6px', bgcolor: alpha(colors.primaryTeal, 0.08),
        '&:hover, &.Mui-focusVisible': { outline: '1px solid ' + colors.primaryTeal } })}>
      {name}<KeyboardArrowDown sx={{ color: 'var(--teal)', transform: anchor ? 'rotate(180deg)' : undefined }} />
    </ButtonBase>
    <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': 'Switch ' + type, elevation: 4, sx: { mt: 0.5 } } }}>
      {anchor && <PropertySearch type={type} currentId={id} close={close} select={select} />}
    </Popover>
  </>;
}
