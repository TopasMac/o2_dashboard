import React from 'react';
import { Box, Stack, Table, TableBody, TableCell, TableFooter, TableHead, TableRow, Typography } from '@mui/material';

import { money } from '../unitAmenities/SetContents';

export function CostSection({ label, children }) {
  return <Box component="section" aria-label={label} sx={{
    position: 'relative', mt: 2.5, p: 2, border: 1, borderColor: 'divider', borderRadius: 1,
    '&:focus-within': { borderColor: 'primary.main' },
    '&:focus-within > h2': { color: 'primary.main' },
  }}>
    <Typography component="h2" variant="caption" color="text.secondary" sx={{
      position: 'absolute', top: 0, left: '9px', transform: 'translateY(-50%)',
      px: '4px', bgcolor: 'background.paper', fontWeight: 400, lineHeight: 1.45,
    }}>{label}</Typography>
    <Stack spacing={1.5}>{children}</Stack>
  </Box>;
}

export function ItemLabel({ name, detail, unavailable }) {
  const suffix = detail ? ' (' + detail + ')' : '';
  return <Box title={name + suffix} sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
    <Typography component="span" variant="body2" fontWeight={600} color={unavailable ? 'error' : 'text.primary'}>{name}</Typography>
    {detail && <Typography component="span" variant="caption" color="text.secondary">{suffix}</Typography>}
  </Box>;
}

export default function CostItemsTable({ label, subtotal, children }) {
  return <Box sx={{ overflowX: 'auto' }}>
    <Table size="small" aria-label={label} sx={{ tableLayout: 'fixed', minWidth: 590,
      '& th, & td': { px: 1, whiteSpace: 'nowrap' },
      '& td:nth-of-type(n+3)': { fontVariantNumeric: 'tabular-nums' },
      '& tfoot td': { border: 0, pt: 1.25, pb: 0, color: 'text.primary', fontWeight: 600, fontSize: '0.875rem' } }}>
      <TableHead><TableRow>
        <TableCell>Item</TableCell>
        <TableCell sx={{ width: 148 }}>Qty</TableCell>
        <TableCell align="right" sx={{ width: 110 }}>Unit price</TableCell>
        <TableCell align="right" sx={{ width: 112 }}>Amount</TableCell>
      </TableRow></TableHead>
      <TableBody>{children}</TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={2}>Subtotal</TableCell>
          <TableCell colSpan={2} align="right">{subtotal == null ? '—' : money(subtotal) + ' MXN'}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  </Box>;
}
