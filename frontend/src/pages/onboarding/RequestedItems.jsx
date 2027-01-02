import React, { useState } from 'react';
import { Autocomplete, Button, IconButton, Stack, TableCell, TableRow, TextField } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CostItemsTable, { CostSection, ItemLabel } from './CostItemsTable';
import { decimal, money } from '../unitAmenities/SetContents';

export default function RequestedItems({ language, draft, update, busy, options, amounts, subtotal, loading }) {
  const lines = draft.requested_items || [];
  const [expanded, setExpanded] = useState(!!lines.length);
  const [query, setQuery] = useState('');
  const change = requested_items => update({ ...draft, requested_items });
  const patch = (line, values) => change(lines.map(l => l === line ? { ...l, ...values } : l));
  return <CostSection label="On request">
    {!expanded && <Button sx={{ alignSelf: 'flex-end' }} disabled={busy} onClick={() => setExpanded(true)}>+ Add item</Button>}
    {expanded && <Autocomplete size="small" sx={{ width: '100%', maxWidth: 340 }} value={null} disabled={busy} loading={loading}
      forcePopupIcon={false} inputValue={query} open={!!query.trim() && !busy}
      onInputChange={(_, value, reason) => setQuery(reason === 'input' ? value : '')}
      onClose={() => setQuery('')}
      options={options.filter(item => Number.isInteger(item.ref?.selling_cents) && !lines.some(l => l.item_id === item.id))}
      getOptionKey={item => item.id} getOptionLabel={item => [item.en, item.es, item.ref?.set_name].filter(Boolean).join(' · ')}
      onChange={(_, item) => { if (item) change([...lines, { item_id: item.id, qty: item.suggested }]); }}
      renderInput={params => <TextField {...params} label="Add On request item"
        placeholder="Type to search items with current prices" />} />}
    {!loading && amounts.length > 0 && <CostItemsTable label="On request" subtotal={subtotal}>
      {amounts.map(({ line, item, price, amount }) => {
        const label = item ? item[language] : 'Unavailable item #' + line.item_id;
        return <TableRow key={line.item_id}>
          <TableCell>
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
              <ItemLabel name={label} unavailable={!item} />
              <IconButton size="small" aria-label={'Remove ' + label} disabled={busy}
                onClick={() => change(lines.filter(l => l !== line))}><CloseIcon fontSize="small" /></IconButton>
            </Stack>
          </TableCell>
          <TableCell>
            <TextField size="small" type="number" value={line.qty} disabled={busy}
              inputProps={{ min: 1, max: 9999, step: 1, 'aria-label': 'Quantity for ' + label }} sx={{ width: 86, '& input': { py: 0.75, px: 1 } }}
              onChange={e => patch(line, { qty: e.target.value === '' ? '' : Number(e.target.value) })} />
          </TableCell>
          <TableCell align="right">
            {item?.ref ? money(price) :
              <TextField size="small" disabled={busy} placeholder="MXN" fullWidth sx={{ '& input': { textAlign: 'right', py: 0.75, px: 1 } }}
                value={line.priceText ?? decimal(line.quote_cents)} inputProps={{ inputMode: 'decimal', 'aria-label': 'Unit price for ' + label }}
                onChange={e => patch(line, { priceText: e.target.value })} />}
          </TableCell>
          <TableCell align="right">{money(amount)}</TableCell>
        </TableRow>;
      })}
    </CostItemsTable>}
  </CostSection>;
}
