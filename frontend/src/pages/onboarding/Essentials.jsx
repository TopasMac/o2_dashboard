import React, { useState } from 'react';
import { Alert, Box, MenuItem, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import TableLite from '../../components/layout/TableLite';
import { essentials } from './assessment';

function bilingual(value, subtitle) {
  return <Stack>
    <span>{value}</span>
    <Typography variant="caption" color="text.secondary">{subtitle}</Typography>
  </Stack>;
}

export default function Essentials({ draft, catalog, update, busy }) {
  const [byRoom, setByRoom] = useState(false);
  const [search, setSearch] = useState('');
  const all = essentials(draft, catalog, byRoom);
  const query = search.trim().toLowerCase();
  const rows = all.filter(r => [r.en, r.es, r.category, r.categoryEs, r.group, byRoom && r.location]
    .some(value => value && value.toLowerCase().includes(query)));
  const columns = [
    ...(byRoom ? [{ accessor: 'location', header: 'Room', width: 140, truncate: false }] : []),
    { accessor: 'category', header: 'Category', width: 180, truncate: false, render: (value, row) => bilingual(value, row.categoryEs) },
    { accessor: 'en', header: 'Item name', width: 260, truncate: false, render: (value, row) => {
      if (!byRoom || !/^(studio|bedroom):/.test(row.room)) return bilingual(value, row.es);
      const size = draft.pillow_sizes?.[row.room] || 'standard';
      // The same owner pillow size applies to pillows, protectors and the two linen sets.
      if ([75, 80].includes(row.itemId)) {
        return bilingual(value + (size === 'king' ? ' · King' : ' · Standard'), row.es);
      }
      if (row.itemId !== 85) return bilingual(value, row.es);
      return <Stack spacing={0.75} sx={{ py: 0.5 }}>
        {bilingual(value, row.es)}
        <TextField select size="small" label="Pillow size" disabled={busy}
          SelectProps={{ SelectDisplayProps: { 'aria-label': 'Pillow size · ' + row.location } }}
          value={size}
          onChange={e => update({ ...draft, pillow_sizes: { ...draft.pillow_sizes, [row.room]: e.target.value } })}>
          <MenuItem value="standard">Standard</MenuItem>
          <MenuItem value="king">King</MenuItem>
        </TextField>
      </Stack>;
    } },
    { accessor: 'count', header: 'Minimum', width: 110, align: 'right', truncate: false },
  ];
  if (!all.length) return <Alert severity="warning">No applicable essentials. Check the active catalog in Settings.</Alert>;
  return <Stack spacing={1.5} sx={{ height: '100%', minHeight: 0 }}>
    <Stack direction="row" flexWrap="wrap" gap={1} justifyContent="space-between" alignItems="center">
      <Tabs value={byRoom ? 'rooms' : 'totals'} onChange={(_, mode) => setByRoom(mode === 'rooms')} aria-label="Essentials view">
        <Tab label="Unit totals" value="totals" /><Tab label="By room" value="rooms" />
      </Tabs>
      <TextField size="small" label="Search English or Spanish" sx={{ width: 245 }} value={search} onChange={e => setSearch(e.target.value)} />
    </Stack>
    <Typography variant="body2" color="text.secondary">
      Only essential items are listed. Alternatives share one minimum.
      {byRoom && ' Shared supplies appear once under Whole unit.'}
      {!byRoom && all.some(r => r.itemId === 85) && ' Select By room to choose pillow sizes.'}
    </Typography>
    <Box display="flex" flex={1} minHeight={0}>
      <TableLite key={String(byRoom)} visualVariant="hausin" clientPagination paginationResetKey={search}
        columns={columns} rows={rows} height="100%" emptyText="No matching essentials" />
    </Box>
  </Stack>;
}
