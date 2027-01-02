import React from 'react';
import { Stack, TextField, Typography } from '@mui/material';

export const noMatchingItem = 'No matching active item. Add or reactivate it in Items & Categories first.';
export const emptyPart = () => ({ item_id: null, qty: 1, allocation: '', selling: '' });
export const cents = value => Math.round(Number(value) * 100);
export const decimal = value => value == null ? '' : (value / 100).toFixed(2);
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol' });
export const money = value => value == null ? '—' : currency.format(value / 100);

export function priceKeys(row) {
  if (row.unit === 'set') return ['set:' + row.item_id];
  return row.parts?.length ? row.parts.map(p => p.item_id) : [row.item_id];
}

export function setLines(parts, split, setsPerPackage) {
  return parts.map(p => ({
    item_id: p.item_id, qty: Number(p.qty),
    ...(split && {
      allocated_cents: cents(p.allocation),
      selling_cents: p.selling === '' ? Math.round(cents(p.allocation) / (p.qty * setsPerPackage)) : cents(p.selling),
    }),
  }));
}

export default function SetContents({ parts, items, change, remaining, setsPerPackage }) {
  const edit = (index, values) => change(parts.map((p, i) => index === i ? { ...p, ...values } : p));
  return <Stack spacing={1.5}>
    <Typography fontWeight={600}>Contents per set</Typography>
    <Typography variant="body2" color="text.secondary">
      Allocate the full package cost by item type in MXN. Leave a selling price blank to use its unit cost.
    </Typography>
    {parts.map((part, index) => {
      const item = items.find(i => i.id === part.item_id);
      const each = part.qty > 0 && setsPerPackage > 0 && part.allocation !== '' ? cents(part.allocation) / (part.qty * setsPerPackage) : null;
      const field = key => ({ value: part[key], onChange: e => edit(index, { [key]: e.target.value }) });
      return <Stack key={index} spacing={1.5} sx={theme => ({ p: 1.75, border: '1px solid ' + theme.hausin.colors.border, borderRadius: 1 })}>
        <Typography variant="body2">{part.qty} × {item?.en}</Typography>
        <Stack direction="row" spacing={1}>
          <TextField size="small" fullWidth required label="Allocated cost" type="number"
            inputProps={{ min: 0, step: 0.01 }} {...field('allocation')} helperText={'Unit cost ' + money(each)} />
          <TextField size="small" fullWidth label="Selling price per item" type="number" InputLabelProps={{ shrink: true }}
            inputProps={{ min: 0, step: 0.01 }} {...field('selling')} placeholder={each == null ? '' : decimal(Math.round(each))}
            helperText={each > 0 && part.selling !== '' ? 'Markup ' + ((cents(part.selling) / each - 1)*100).toFixed(1) + '%' : ''} />
        </Stack>
      </Stack>;
    })}
    <Typography variant="body2" color={remaining ? 'error' : 'text.secondary'} role="status">
      {remaining === 0 ? 'Fully allocated' : remaining > 0 ? money(remaining) + ' left to allocate' : money(-remaining) + ' over budget'}
    </Typography>
  </Stack>;
}
