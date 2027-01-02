import React from 'react';
import { Alert, Button, IconButton, Stack, TableCell, TableRow, TextField, Tooltip, Typography } from '@mui/material';
import RestoreIcon from '@mui/icons-material/Restore';
import CostItemsTable, { CostSection, ItemLabel } from './CostItemsTable';
import { money } from '../unitAmenities/SetContents';

export default function StandardItems({ draft, update, busy, quote, message, warning }) {
  const changes = draft.standard_adjustments || [];
  function change({ item_id, unit, defaultCount }, qty) {
    const next = changes.filter(a => a.item_id !== item_id);
    if (qty !== undefined && qty !== defaultCount) next.push({ item_id, unit, qty });
    update({ ...draft, standard_adjustments: next });
  }
  return <CostSection label="Standard">
    {!quote ? <Alert severity={warning ? 'warning' : 'info'}>{message}</Alert> :
      <CostItemsTable label="Standard" subtotal={quote.standardTotal}>
        {quote.lines.map(line => <TableRow key={line.item_id}>
          <TableCell><ItemLabel name={line.name} detail={line.contents} /></TableCell>
          <TableCell>
            <Stack direction="row" alignItems="center" gap={0.5}>
              <TextField size="small" type="number" value={line.count} disabled={busy} error={line.amount == null}
                inputProps={{ min: 0, max: 9999, step: 1, 'aria-label': 'Quantity for ' + line.name }}
                sx={{ width: 78, flexShrink: 0, '& input': { py: 0.75, px: 1 } }}
                onChange={e => change(line, e.target.value === '' ? '' : Number(e.target.value))} />
              {line.adjusted ? <Tooltip title={'Restore calculated quantity (' + line.defaultCount + ')'}>
                <IconButton size="small" disabled={busy} aria-label={'Reset quantity for ' + line.name}
                  onClick={() => change(line)}><RestoreIcon fontSize="small" /></IconButton>
              </Tooltip> : <Typography variant="caption" color="text.secondary" noWrap title={line.rule}>{line.rule}</Typography>}
            </Stack>
          </TableCell>
          <TableCell align="right">{money(line.price)}</TableCell>
          <TableCell align="right">{money(line.amount)}</TableCell>
        </TableRow>)}
      </CostItemsTable>}
    {quote?.standardTotal === null && <Alert severity="warning">Enter a whole quantity from 0 to 9,999.</Alert>}
    {quote && <Typography variant="caption" color="text.secondary">Set a quantity to 0 to omit the item from the PDF.</Typography>}
    {!!changes.length && <Button size="small" disabled={busy} sx={{ alignSelf: 'flex-end' }}
      onClick={() => update({ ...draft, standard_adjustments: [] })}>Reset Standard</Button>}
  </CostSection>;
}
