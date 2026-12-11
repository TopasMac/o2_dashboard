import { formatDateDMY } from '../../utils/formatters';
import React, { useMemo, useState } from 'react';
import { alpha } from '@mui/material/styles';
import { Box, Button, IconButton, Paper, Typography } from '@mui/material';
import Add from '@mui/icons-material/Add';
import FinancialSummary, { money } from './FinancialSummary';
import { FinancialChecks } from './FinancialChecks';
import ChevronRight from '@mui/icons-material/ChevronRight';
import EditOutlined from '@mui/icons-material/EditOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { summarizeSoftwareExpenses } from '../../utils/recurringSoftware';
import { summarizeHausin } from './hausinResults';

const teal = theme => theme.hausin.colors.primaryTeal;
const tealTint = theme => alpha(theme.hausin.colors.primaryTeal, 0.08);
const panel = { minWidth: 0, p: 2, borderRadius: 2 };
const line = { display: 'flex', alignItems: 'center', gap: 1, width: '100%', minWidth: 0 };
const amountStyle = { marginLeft: 'auto', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };

function Branch({ name, total, shareOf, children }) {
  const [open, setOpen] = useState(false);
  const cityRow = shareOf !== undefined;
  const sharedColumns = { display: 'grid', gridTemplateColumns: 'subgrid', gridColumn: '1 / -1' };
  return <Box sx={{ ...(cityRow && sharedColumns), borderBottom: 1, borderColor: 'divider' }}>
    <Button aria-expanded={open} onClick={() => setOpen(!open)} sx={{ ...line, ...(cityRow && sharedColumns), color: 'inherit', textTransform: 'none', textAlign: 'left', py: 1 }}>
      {open ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
      <Box component="span">{name}</Box>
        {cityRow && <Typography component="span" variant="caption" color="text.secondary" sx={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          {shareOf === 0 ? '—' : `${(total / shareOf * 100).toFixed(1)}%`}
        </Typography>}
      <Box component="span" sx={amountStyle}>{money(total)}</Box>
    </Button>
    <Box hidden={!open} sx={{ gridColumn: '1 / -1', pl: 1, bgcolor: 'action.hover' }}>{open && children()}</Box>
  </Box>;
}

function UnitRows({ units }) {
  const ranked = units.filter(u => ![10, 11].includes(u.unit_id) && !['sunrise', 'sunset'].includes((u.unit_name || '').trim().toLowerCase()))
    .sort((a, b) => b.amount - a.amount);
  return units.map(u => {
    const rank = ranked.indexOf(u);
    let band;
    if (rank >= 0) {
      if (rank < 3) band = 'Top three commissions in city';
      else if (rank >= ranked.length - 3) band = 'Bottom three commissions in city';
    }
    return <Box key={u.unit_id ?? u.unit_name} title={band} sx={{ ...line, px: 1, py: 0.6,
      bgcolor: band && (rank < 3 ? '#e8f5e9' : '#ffebee') }}>
      {u.unit_name || `Unit ${u.unit_id ?? '—'}`}<Box component="span" sx={amountStyle}>{money(u.amount)}</Box>
    </Box>;
  });
}

function Transactions({ items, onEdit }) {
  return [...items].sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))).map(tx =>
    <Box key={tx.id ?? `ledger-${tx.ledgerId}`} sx={{ ...line, px: 0.75, py: 0.5, fontSize: 13 }}>
      <Box component="time" dateTime={tx.date} sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{formatDateDMY(tx.date)}</Box>
      <Typography noWrap variant="body2" title={tx.description}>{tx.description || '—'}</Typography>
      <Box component="span" sx={amountStyle}>{money(tx.amount)}</Box>
      {tx.id && <IconButton size="small" aria-label={`Edit transaction ${tx.id}`} onClick={() => onEdit(tx)} sx={{ color: teal }}>
        <EditOutlined fontSize="inherit" /></IconButton>}
    </Box>
  );
}

function ShuttleCentres({ items, onEdit }) {
  const centres = new Map();
  for (const tx of items) {
    const centre = tx.cost_centre?.trim() || 'Unassigned';
    if (!centres.has(centre)) centres.set(centre, []);
    centres.get(centre).push(tx);
  }
  const labels = { Owners2: 'General', Owners2_Playa: 'Playa del Carmen', Owners2_Tulum: 'Tulum', Owners2_General: 'General' };
  return Array.from(centres, ([centre, rows]) =>
    <Branch key={centre} name={labels[centre] || centre} total={rows.reduce((sum, tx) => sum + tx.amount, 0)}>
      {() => <Transactions items={rows} onEdit={onEdit} />}
    </Branch>);
}

function LedgerCard({ title, total, action, children }) {
  return <Paper variant="outlined" sx={panel}>
    <Box sx={{ ...line, minHeight: 48, bgcolor: tealTint, color: teal, borderRadius: 1, p: 1, mb: 1 }}>
      <Typography variant="h4">{title}</Typography>
      <Box component="strong" sx={amountStyle}>{money(total)}</Box>{action}
    </Box>{children}
  </Paper>;
}

function Distribution({ groups, total }) {
  const [all, setAll] = useState(false);
  return <Paper component="section" aria-labelledby="expense-distribution-heading" variant="outlined" sx={panel}>
    <Typography id="expense-distribution-heading" variant="h4" sx={{ mb: 2 }}>Expense distribution</Typography>
    {total === 0 && <Typography color="text.secondary">No expenses to distribute.</Typography>}
    {total > 0 && (all ? groups : groups.slice(0, 5)).map(g => {
      const percent = g.total / total * 100;
      return <Box key={g.name} sx={{ mb: 2 }}>
        <Box sx={{ ...line, flexWrap: 'wrap', fontSize: 13 }}>{g.name}
          <Box component="span" sx={amountStyle}>{money(g.total)} · {percent.toFixed(1)}%</Box>
        </Box>
        <Box sx={{ borderRadius: 5, bgcolor: 'action.selected', height: 7, mt: 0.6, overflow: 'hidden' }}>
          <Box sx={{ width: `${percent}%`, height: '100%', bgcolor: teal, borderRadius: 5 }} />
        </Box>
      </Box>;
    })}
    {total > 0 && groups.length > 5 && <Button size="small" aria-expanded={all} onClick={() => setAll(!all)} sx={{ color: teal }}>
      {all ? 'Show less' : 'Show all categories'}
    </Button>}
  </Paper>;
}

export default function CCO2Results({ report, month, onAdd, onEdit, onBookingSaved }) {
  const data = useMemo(() => summarizeHausin(report), [report]);
  const software = summarizeSoftwareExpenses(month, data.expenseGroups.filter(g => g.name.trim().toLowerCase() === 'software').flatMap(g => g.items));
  const cancelled = report.cancelledBookingsWithAmounts || [];
  return <Box sx={{ display: 'grid', gap: 2 }}>
    <FinancialSummary income={data.income} expenses={data.expenses} />
    <FinancialChecks company="HausIn" month={month} jobs={report.jobWarnings} onSaved={onBookingSaved}
      software={software} cancelled={cancelled} canReviewBookings={report.canReviewCancellationCommission} />
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 35fr) minmax(0, 40fr) minmax(0, 25fr)' }, gap: 1.5, alignItems: 'start' }}>
      <LedgerCard title="Income" total={data.income}>
        <Branch name="Commissions" total={data.commission}>{() => <Box sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) max-content max-content', columnGap: 1 }}>{data.cities.map(city =>
          <Branch key={city.city} shareOf={data.commission} name={city.city === 'Playa' ? 'Playa del Carmen' : city.city} total={city.units.reduce((s, u) => s + u.amount, 0)}>
            {() => <UnitRows units={city.units} />}
          </Branch>)}</Box>}</Branch>
        {data.incomeGroups.map(group => <Branch key={group.name} name={group.name} total={group.total}>
          {() => group.name.trim().toLowerCase() === 'shuttle' ? <ShuttleCentres items={group.items} onEdit={onEdit} /> : <Transactions items={group.items} onEdit={onEdit} />}
        </Branch>)}
      </LedgerCard>
      <LedgerCard title="Expenses" total={data.expenses} action={<IconButton size="small" aria-label="Add transaction" title="Add transaction" onClick={onAdd} sx={{ color: teal }}><Add /></IconButton>}>
        {data.expenseGroups.map(group => <Branch key={group.name} name={group.name} total={group.total}>
          {() => <Transactions items={group.items} onEdit={onEdit} />}
        </Branch>)}
      </LedgerCard>
      <Distribution groups={data.expenseGroups} total={data.expenses} />
    </Box>
  </Box>;
}
