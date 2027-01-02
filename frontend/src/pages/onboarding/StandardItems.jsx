import React from 'react';
import { Alert, TableCell, TableRow, Typography } from '@mui/material';
import CostItemsTable, { CostSection, ItemLabel } from './CostItemsTable';
import { money } from '../unitAmenities/SetContents';

export default function StandardItems({ quote, message, warning }) {
  return <CostSection label="Standard">
    {!quote ? <Alert severity={warning ? 'warning' : 'info'}>{message}</Alert> :
      <CostItemsTable label="Standard" subtotal={quote.standardTotal}>
        {quote.lines.map((line, index) => <TableRow key={index}>
          <TableCell><ItemLabel name={line.name} detail={line.contents} /></TableCell>
          <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }} title={line.rule || undefined}>
            {line.count} {line.rule && <Typography component="span" variant="caption" color="text.secondary">({line.rule})</Typography>}
          </TableCell>
          <TableCell align="right">{money(line.price)}</TableCell>
          <TableCell align="right">{money(line.amount)}</TableCell>
        </TableRow>)}
      </CostItemsTable>}
  </CostSection>;
}
