import { useSearchParams } from 'react-router-dom';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Autocomplete, Box, Button, IconButton, MenuItem, Rating, Stack, TableSortLabel, TextField, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { ArrowTopRightOnSquareIcon, ChatBubbleLeftRightIcon, StarIcon } from '@heroicons/react/24/outline';
import api from '../api';
import PageScaffold from '../components/layout/PageScaffold';
import TableToolbar from '../components/layout/TableToolbar';
import TableLite from '../components/layout/TableLite';
import { formatDateDMY } from '../utils/formatters';
import { CANCUN_TZ } from '../utils/dateTimeCancun';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = date => date ? months[Number(date.slice(5, 7)) - 1] + ' ' + date.slice(0, 4) : '—';
const bookingMonth = row => (row.checkout || row.published).slice(0, 7);
const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const currentMonth = () => new Intl.DateTimeFormat('sv-SE', { timeZone: CANCUN_TZ, year: 'numeric', month: '2-digit' }).format(new Date());
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const initial = { unit: null, booking: 'all', from: '', to: '' };

export function reviewStats(rows) {
  const counts = [0, 0, 0, 0, 0];
  const monthly = new Map();
  let sum = 0;
  for (const row of rows) {
    const { rating } = row;
    counts[rating - 1]++;
    sum += rating;
    const month = bookingMonth(row);
    const bucket = monthly.get(month) || { month, sum: 0, count: 0 };
    bucket.sum += rating;
    bucket.count++;
    monthly.set(month, bucket);
  }
  const trend = Array.from(monthly.values()).sort((a, b) => a.month.localeCompare(b.month));
  return { counts, trend, total: rows.length, average: rows.length ? (sum / rows.length).toFixed(2) : '—' };
}

const columns = [
  { header: 'Date', accessor: 'published', width: '115px', render: (published, row) => ({
    top: monthLabel(bookingMonth(row)),
    bottom: formatDateDMY(published),
  }) },
  { header: 'Unit', accessor: 'unit', width: '165px', render: (unit, row) => ({
    top: unit,
    bottom: row.guest?.trim() || 'Airbnb guest',
  }) },
  { header: 'Rating', accessor: 'rating', minWidth: '134px', render: value => (
    <Rating readOnly value={value} size="small" sx={{ color: theme => theme.hausin.colors.ratingGold, verticalAlign: 'middle' }} />
  ) },
  { header: 'Review', accessor: 'id', width: '95px', align: 'center', render: (id, row) => (
    <IconButton size="small" component="a" target="_blank" rel="noopener noreferrer"
      aria-label={`Open Airbnb review for ${row.unit} published ${formatDateDMY(row.published)}`}
      title="Open review on Airbnb" href={`https://www.airbnb.com/progress/reviews/details/${encodeURIComponent(id)}`}
      sx={{ color: theme => theme.hausin.colors.primaryTeal }}>
      <ArrowTopRightOnSquareIcon width={18} />
    </IconButton>
  ) },
];

function Trend({ trend, colors }) {
  if (!trend.length) return <Typography sx={{ color: colors.textSecondary }}>No ratings for this period</Typography>;
  const points = trend.map(({ month, sum, count }, i) => ({
    month, count, average: sum / count, x: (i + 0.5) * 100 / trend.length, y: (5 - sum / count) * 25,
  }));
  return (
    <Box sx={{ display: 'flex', gap: 1, fontSize: 11, color: colors.textSecondary }}>
      <Stack justifyContent="space-between" sx={{ height: 114, mt: '18px', lineHeight: '14px' }}>
        {[5, 4, 3, 2, 1].map(n => <span key={n}>{n}</span>)}
      </Stack>
      <Box sx={{ flex: 1, minWidth: 0, overflowX: 'auto', pt: '25px', pb: '48px' }}>
        <Box sx={{ position: 'relative', height: 100, minWidth: points.length * 90 }}>
          <svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
            {[0, 25, 50, 75, 100].map(y => <line key={y} x1="0" x2="100" y1={y} y2={y}
              vectorEffect="non-scaling-stroke" stroke={colors.border} strokeDasharray="4 3" />)}
            {points.map(({ x, y, month }, i) => {
              const prev = points[i - 1];
              return prev && monthIndex(month) === monthIndex(prev.month) + 1
                ? <line key={month} x1={prev.x} y1={prev.y} x2={x} y2={y} vectorEffect="non-scaling-stroke"
                    stroke={colors.primaryTeal} strokeWidth={2} /> : null;
            })}
          </svg>
          {points.map(({ month, count, average, x, y }) => (
            <Box key={month} title={count + (count === 1 ? ' review' : ' reviews')}
              sx={{ position: 'absolute', left: x + '%', top: 0, height: '100%', transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}>
              <Box sx={{ position: 'absolute', left: '50%', top: y + '%', transform: 'translate(-50%, -50%)',
                width: 10, height: 10, borderRadius: '50%', bgcolor: colors.primaryTeal, border: '1.5px solid white' }}>
                <Box sx={{ position: 'absolute', bottom: 9, left: '50%', transform: 'translateX(-50%)', fontSize: 12,
                  fontWeight: 700, color: colors.primaryTeal, bgcolor: 'white' }}>{average.toFixed(2)}</Box>
                <Box sx={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
                  px: 0.25, bgcolor: 'white', color: colors.textSecondary }}>
                  {count} {count === 1 ? 'review' : 'reviews'}
                </Box>
              </Box>
              <Box sx={{ mt: '128px' }}>{monthLabel(month)}</Box>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

const percentage = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });

function Overview({ rows }) {
  const { colors } = useTheme().hausin;
  const { counts, trend, average, total } = useMemo(() => reviewStats(rows), [rows]);
  const card = { minWidth: 0, borderRadius: '12px', border: '1px solid ' + colors.border, px: 2, py: 1.25 };
  const heading = { fontSize: 14, fontWeight: 600, color: colors.textPrimary };
  const bars = [colors.danger, colors.danger, colors.warningAccent, alpha(colors.primaryTeal, 0.65), colors.primaryTeal];
  return (
    <Box sx={{ display: 'grid', gap: 1.5, mb: 1.5, gridTemplateColumns: {
      xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1.4fr)', lg: 'minmax(180px, 0.65fr) 1fr 1.65fr',
    } }}>
      <Box sx={{ ...card, bgcolor: alpha(colors.primaryTeal, 0.035), display: 'grid',
        gridColumn: { sm: 'span 2', lg: 'auto' },
        gridTemplateColumns: { xs: '1fr 1fr', lg: '1fr' } }}>
        {[[StarIcon, 'Average rating', average], [ChatBubbleLeftRightIcon, 'Total reviews', total]].map(([Icon, label, value]) => (
          <Box key={label} role="group" aria-label={label} sx={{
            display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center',
            '& + &': {
              borderLeft: { xs: '1px solid ' + colors.border, lg: 0 },
              borderTop: { lg: '1px solid ' + colors.border },
            },
          }}>
            <Typography sx={{ color: colors.textSecondary, fontSize: 13 }}>{label}</Typography>
            <Stack direction="row" alignItems="center" gap={1} sx={{ fontWeight: 700, fontSize: 26 }}>
              <Icon width={23} color={colors.primaryTeal} />{value}
            </Stack>
          </Box>
        ))}
      </Box>
      <Box component="section" aria-label="Rating distribution" sx={card}>
        <Typography component="h2" sx={heading}>Rating distribution</Typography>
        <Stack justifyContent="space-evenly" sx={{ height: 156 }}>
          {[5, 4, 3, 2, 1].map(stars => {
            const count = counts[stars - 1];
            const share = total ? count / total : 0;
            return (
              <Stack direction="row" alignItems="center" key={stars} gap={1}
                sx={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
                <span>{stars} ★</span>
                <Box sx={{ flex: 1, height: 8, bgcolor: colors.subtle, borderRadius: 4 }}>
                  <Box sx={{ height: '100%', width: share * 100 + '%', bgcolor: bars[stars - 1], borderRadius: 4 }} />
                </Box>
                <Box sx={{ minWidth: 26, textAlign: 'right', fontWeight: 600 }}>{count}</Box>
                <Box sx={{ minWidth: 48, textAlign: 'right', color: colors.textSecondary }}>{percentage.format(share)}</Box>
              </Stack>
            );
          })}
        </Stack>
      </Box>
      <Box component="section" aria-label="Monthly rating trend" sx={card}>
        <Typography component="h2" sx={heading}>Monthly rating trend
          <Box component="span" sx={{ ml: 1, fontSize: 12, fontWeight: 400, color: colors.textSecondary }}>By booking month</Box>
        </Typography>
        <Trend trend={trend} colors={colors} />
      </Box>
    </Box>
  );
}

export function recentBookingMonths(current) {
  const index = monthIndex(current);
  return [0, 1, 2, 3].map(offset => {
    const month = index - offset;
    return Math.floor(month / 12) + '-' + String(month % 12 + 1).padStart(2, '0');
  });
}

function UnitAverages({ rows, todayMonth }) {
  const [month, setMonth] = useState('all');
  const { colors } = useTheme().hausin;
  const [sort, setSort] = useState({ key: 'average', direction: 'desc' });
  const listRef = React.useRef(null);
  const units = useMemo(() => {
    const totals = new Map();
    for (const row of rows) {
      const { unit, rating } = row;
      if (month !== 'all' && bookingMonth(row) !== month) continue;
      const entry = totals.get(unit) || { unit, sum: 0, count: 0 };
      entry.sum += rating;
      entry.count++;
      totals.set(unit, entry);
    }
    return Array.from(totals.values(), ({ unit, count, sum }) => ({ unit, count, average: sum / count }))
      .sort((a, b) => {
        const byName = a.unit.localeCompare(b.unit, 'en', { sensitivity: 'base', numeric: true });
        const difference = sort.key === 'unit' ? byName : a[sort.key] - b[sort.key];
        return (sort.direction === 'asc' ? difference : -difference)
          || (sort.key === 'average' ? b.count - a.count : 0)
          || byName;
      });
  }, [rows, sort, month]);
  const sortHeader = (key, label) => {
    const active = sort.key === key;
    const direction = active ? sort.direction : key === 'unit' ? 'asc' : 'desc';
    const next = active ? (direction === 'asc' ? 'desc' : 'asc') : direction;
    const action = key === 'unit' ? (next === 'asc' ? 'A to Z' : 'Z to A')
      : (next === 'asc' ? 'lowest to highest' : 'highest to lowest');
    return (
      <TableSortLabel active={active} direction={direction} title={`Sort ${label}: ${action}`}
        aria-label={`Sort ${label} ${action}`}
        onClick={() => {
          setSort({ key, direction: next });
          listRef.current.scrollTop = 0;
        }}
        sx={{ justifySelf: key === 'unit' ? 'start' : 'end', lineHeight: 'inherit',
          '&.Mui-active': { color: colors.primaryTeal },
          '& .MuiTableSortLabel-icon': { fontSize: 14, ml: 0.25, mr: 0, opacity: active ? 1 : 0.55 },
        }}>
        {label}
      </TableSortLabel>
    );
  };
  const line = {
    display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 74px 78px',
    gap: 1, alignItems: 'center', px: 1.75, py: 1,
  };
  return (
    <Box component="section" aria-label="Average rating by unit" sx={{
      minHeight: 0, minWidth: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr) 41px',
      fontSize: 13, fontVariantNumeric: 'tabular-nums',
    }}>
      <Box ref={listRef} tabIndex={0} sx={{ overflowY: 'auto', overscrollBehavior: 'contain' }}>
        <Box sx={{ ...line, position: 'sticky', top: 0, zIndex: 1, bgcolor: colors.subtle,
            color: colors.textSecondary, fontWeight: 600, lineHeight: 1.4, borderBottom: '1px solid ' + colors.border }}>
          {sortHeader('unit', 'Unit')}
          {sortHeader('count', 'Reviews')}
          {sortHeader('average', 'Average')}
        </Box>
        <Box component="ul" sx={{ m: 0, p: 0 }}>
          {units.map(({ unit, count, average }) => (
            <Box component="li" key={unit} sx={{ ...line, borderBottom: '1px solid ' + colors.border }}>
              <Box sx={{ overflowWrap: 'anywhere' }}>{unit}</Box>
              <Box textAlign="right" color={colors.textSecondary}>{count}</Box>
              <Stack direction="row" alignItems="center" justifyContent="flex-end" gap={0.5} sx={{ fontWeight: 600 }}>
                <StarIcon aria-hidden="true" color={colors.ratingGold} width={15} />{average.toFixed(2)}
              </Stack>
            </Box>
          ))}
        </Box>
        {!units.length && <Typography sx={{ p: 2, color: colors.textSecondary }}>No matching units</Typography>}
      </Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}
        sx={{ px: 1.75, borderTop: '1px solid ' + colors.border }}>
        <Typography component="span" sx={{ color: colors.textSecondary, fontSize: 12, fontWeight: 600 }}>
          Booking Month
        </Typography>
        <TextField select size="small" value={month} SelectProps={{ inputProps: { 'aria-label': 'Unit averages booking month' } }}
          onChange={event => {
            setMonth(event.target.value);
            listRef.current.scrollTop = 0;
          }}
          sx={{ width: 138, '& .MuiOutlinedInput-root': { height: 32, fontSize: 13, borderRadius: '6px' } }}>
          <MenuItem value="all">All months</MenuItem>
          {recentBookingMonths(todayMonth).map(ym => <MenuItem key={ym} value={ym}>{monthLabel(ym)}</MenuItem>)}
        </TextField>
      </Stack>
    </Box>
  );
}

export default function AirbnbReviews() {
  const { colors, controls } = useTheme().hausin;
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [params, setParams] = useSearchParams();
  const [localFilters, setLocalFilters] = useState(initial);
  const { unit, booking, from, to } = localFilters;
  const stars = params.get('rating');
  const rating = /^[1-5]$/.test(stars) ? Number(stars) : 'all';
  const selectedPeriod = params.get('period');
  const period = monthPattern.test(selectedPeriod) || ['current', 'previous', 'custom'].includes(selectedPeriod)
    ? selectedPeriod : 'all';
  const filters = { ...localFilters, rating, period };
  const change = (field, value) => {
    if (field === 'rating' || field === 'period') {
      const next = new URLSearchParams(params);
      if (value === 'all') next.delete(field);
      else next.set(field, value);
      setParams(next, { replace: true });
    } else {
      setLocalFilters(prev => ({ ...prev, [field]: value }));
    }
  };
  useEffect(() => {
    let active = true;
    setFailed(false);
    api.get('/api/airbnb-reviews').then(({ data }) => {
      if (!Array.isArray(data?.items)) throw new Error('Invalid reviews');
      if (active) setItems(data.items);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry]);

  const units = useMemo(() => [...new Set(items?.map(r => r.unit))].sort((a, b) => a.localeCompare(b)), [items]);
  const periods = useMemo(() => {
    const months = new Set(items?.map(r => r.published.slice(0, 7)));
    if (monthPattern.test(period)) months.add(period);
    return [...months].sort().reverse();
  }, [items, period]);
  const bookingMonths = useMemo(() => [...new Set(items?.map(bookingMonth))].sort().reverse(), [items]);
  const todayMonth = currentMonth();
  const invalidRange = period === 'custom' && from && to && from > to;
  const rows = useMemo(() => (items || []).filter(r => {
    if (unit && r.unit !== unit) return false;
    if (rating !== 'all' && r.rating !== rating) return false;
    if (booking !== 'all' && bookingMonth(r) !== booking) return false;
    if (period === 'all') return true;
    if (period === 'custom') return (!from || r.published >= from) && (!to || r.published <= to);
    if (period === 'previous') return monthIndex(r.published) === monthIndex(todayMonth) - 1;
    return r.published.startsWith(period === 'current' ? todayMonth : period);
  }), [items, unit, rating, booking, period, from, to, todayMonth]);

  const field = (label, width, input) => (
    <Stack key={label} gap={0.5} sx={{ width, maxWidth: '100%' }}>
      <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, lineHeight: 1.25, color: colors.textSecondary }}>
        {label}
      </Typography>
      {input}
    </Stack>
  );
  const select = (label, key, width, options) => field(label, width,
    <TextField select size="small" value={filters[key]} onChange={e => change(key, e.target.value)}
      SelectProps={{ inputProps: { 'aria-label': label } }}
      sx={{ '& .MuiSelect-select': { color: filters[key] === 'all' ? colors.muted : colors.textPrimary } }}>
      {options.map(([value, text]) => <MenuItem key={value} value={value}>{text}</MenuItem>)}
    </TextField>
  );
  const toolbar = (
    <TableToolbar layout="stacked" title={
      <Stack component="span" direction="row" alignItems="center" gap={1}>
        <StarIcon aria-hidden="true" width={25} color={colors.primaryTeal} />Airbnb Reviews
      </Stack>
    } filters={
      <Stack direction="row" alignItems="flex-end" flexWrap="wrap" gap={1} sx={{
        width: '100%',
        '& .MuiOutlinedInput-root': {
          height: controls.height, borderRadius: controls.borderRadius + 'px',
          '& .MuiInputBase-input': { fontSize: controls.fontSize, fontWeight: controls.fontWeight },
          '& fieldset': { borderColor: colors.border },
          '&:hover fieldset, &.Mui-focused fieldset': { borderColor: colors.primaryTeal },
          '&.Mui-focused': { boxShadow: '0 0 0 2px ' + alpha(colors.primaryTeal, 0.18) },
        },
      }}>
        {field('Unit', 220, <Autocomplete options={units} value={unit} size="small"
          onChange={(_, value) => change('unit', value)} renderInput={params => (
            <TextField {...params} placeholder="All units" inputProps={{ ...params.inputProps, 'aria-label': 'Unit' }} />
          )} />)}
        {select('Rating', 'rating', 140, [
          ['all', 'All ratings'], ...[5, 4, 3, 2, 1].map(n => [n, n === 1 ? '1 star' : n + ' stars']),
        ])}
        {select('Booking Month', 'booking', 170, [
          ['all', 'All months'], ...bookingMonths.map(ym => [ym, monthLabel(ym)]),
        ])}
        {select('Publication Period', 'period', 185, [
          ['all', 'All time'], ['current', 'Current month'], ['previous', 'Previous month'],
          ['custom', 'Custom dates'], ...periods.map(ym => [ym, monthLabel(ym)]),
        ])}
        {period === 'custom' && ['from', 'to'].map(key => {
          const label = key === 'from' ? 'From' : 'To';
          return field(label, 155, <TextField type="date" size="small" inputProps={{ 'aria-label': label }}
            value={filters[key]} onChange={e => change(key, e.target.value)} />);
        })}
        <Button variant="outlined" disabled={!unit && rating === 'all' && booking === 'all' && period === 'all'}
          onClick={() => { setLocalFilters(initial); setParams({}, { replace: true }); }} sx={{
            height: controls.height, borderRadius: controls.borderRadius + 'px', fontSize: controls.fontSize,
            color: colors.primaryTeal, borderColor: colors.primaryTeal, whiteSpace: 'nowrap',
            '&:hover': { borderColor: colors.primaryTeal, bgcolor: alpha(colors.primaryTeal, 0.08) },
          }}>Clear Filters</Button>
      </Stack>
    } />
  );

  return (
    <PageScaffold title="Airbnb Reviews" sectionKey="bookings" currentPath="/bookings-reviews"
      layout="table" tableToolbar stickyHeader={toolbar}>
      {failed ? <Alert severity="error" action={<Button onClick={() => setRetry(n => n + 1)}>Retry</Button>}>
        Could not load Airbnb reviews.
      </Alert> :
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 }}>
          {invalidRange ? <Alert severity="warning">The end date must be on or after the start date.</Alert>
            : items && <Overview rows={rows} />}
          <Box sx={{ flex: 1, minHeight: 240, display: 'grid', gap: 1.5,
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(320px, 1fr)' },
            gridTemplateRows: { xs: 'minmax(300px, 1fr) 280px', lg: 'minmax(0, 1fr)' },
          }}>
            <Box sx={{ display: 'flex', minWidth: 0, minHeight: 0 }}>
              <TableLite columns={columns} rows={rows} loading={!items} height="100%" visualVariant="hausin"
                clientPagination paginationResetKey={JSON.stringify(filters)} defaultStringTransform={null}
                emptyText="No reviews match these filters." />
            </Box>
            {items && <UnitAverages rows={items} todayMonth={todayMonth} />}
          </Box>
        </Box>}
    </PageScaffold>
  );
}
