import React from 'react';
import { Stack, TextField, Typography } from '@mui/material';
import { money } from '../unitAmenities/SetContents';
import { estimate, EstimateError, estimateTotals, photographyCents } from './estimate';
import { missingDetails } from './assessment';
import { requestOptions } from './requested';
import StandardItems from './StandardItems';
import RequestedItems from './RequestedItems';

function SummaryLine({ label, value, total }) {
  return <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={2}
    sx={total ? theme => ({ pt: 1, borderTop: 1, borderColor: 'divider', color: theme.hausin.colors.primaryTeal }) : undefined}>
    <Typography variant={total ? 'subtitle1' : 'body2'} fontWeight={total ? 700 : 400}>{label}</Typography>
    <Typography variant={total ? 'h6' : 'body2'} fontWeight={total ? 700 : 500} align="right">{value}</Typography>
  </Stack>;
}

export default function CostBreakdown({ draft, data, failed, language, photography, onPhotographyChange, update, busy }) {
  // Contact information is only required for the PDF. Show the supplies as soon as the layout is ready.
  const missing = missingDetails({ ...draft, simulation_language: null });
  let quote;
  let message = missing.length ? 'Complete the layout to calculate supplies — ' + missing.join(', ') + '.' : 'Loading supplies…';
  if (data && !missing.length) {
    try {
      quote = estimate({ ...draft, requested_items: [], photography_cents: null }, ...data, language, { editing: true });
    } catch (error) {
      message = error instanceof EstimateError ? error.message : 'Could not calculate standard supplies.';
    }
  }

  const lines = draft.requested_items || [];
  const options = data ? requestOptions(...data, draft) : [];
  const amounts = lines.map(line => {
    const item = options.find(i => i.id === line.item_id);
    const price = item?.ref?.selling_cents ?? (line.priceText == null ? line.quote_cents : photographyCents(line.priceText));
    const valid = item && Number.isInteger(price) && price >= 0 && price <= 2147483647
      && Number.isInteger(line.qty) && line.qty > 0 && line.qty <= 9999;
    return { line, item, price, amount: valid ? price * line.qty : null };
  });
  const fee = photographyCents(photography);
  const totals = amounts.every(a => a.amount != null) ? estimateTotals(quote?.lines || [], amounts, fee) : null;
  const requested = totals?.requestedTotal;
  const total = quote && totals?.total;

  const helpId = React.useId();
  const photographyField = <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.5, sm: 2 }}
    sx={{ mt: 3, alignItems: { sm: 'center' } }}>
    <TextField size="small" label="Professional photography (MXN)" value={photography}
      inputProps={{ inputMode: 'decimal', 'aria-describedby': helpId }} sx={{ width: { xs: '100%', sm: 260 }, flexShrink: 0 }}
      onChange={event => onPhotographyChange(event.target.value)} />
    <Typography id={helpId} variant="caption" color="text.secondary">
      Leave blank for a pending quote, enter 0 for a dash, or enter the amount to add to the total.
    </Typography>
  </Stack>;
  if (failed) return photographyField;

  return <>
    {photographyField}
    <StandardItems draft={draft} update={update} busy={busy} quote={quote} message={message} warning={!!data && !missing.length} />
    <RequestedItems language={language} draft={draft} update={update} busy={busy} options={options}
      amounts={amounts} subtotal={requested} loading={!data} />
    <Stack component="section" aria-label="Cost summary" aria-live="polite" spacing={0.75}
      sx={{ mt: 2, p: 2, border: 1, borderColor: 'divider', borderRadius: 1, fontVariantNumeric: 'tabular-nums' }}>
      <SummaryLine label="Standard" value={money(quote?.standardTotal)} />
      <SummaryLine label="On request" value={requested == null && data ? 'Check quantities and prices' : money(requested)} />
      <SummaryLine label="Professional photography" value={fee === null ? 'Pending quote' : Number.isNaN(fee) ? 'Check amount' : fee === 0 ? '—' : money(fee)} />
      <SummaryLine total label={fee === null ? 'Estimated total excluding photography (MXN)' : 'Estimated total (MXN)'}
        value={Number.isSafeInteger(total) ? money(total) : '—'} />
    </Stack>
  </>;
}
