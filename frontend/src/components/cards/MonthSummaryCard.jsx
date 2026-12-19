import { Link } from 'react-router-dom';
import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { StarIcon, HomeIcon, CalendarDaysIcon, ChartBarIcon, CurrencyDollarIcon, WalletIcon, ArrowTrendingUpIcon, UsersIcon } from '@heroicons/react/24/outline';
import { StarIcon as FilledStar } from '@heroicons/react/24/solid';
import api from '../../api';
import YearMonthPicker from '../layout/components/YearMonthPicker';
import { CANCUN_TZ } from '../../utils/dateTimeCancun';
export function currentMonth(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: CANCUN_TZ,
    year: 'numeric',
    month: '2-digit'
  }).format(now);
}
const available = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const number = value => available(value) ? Number(value).toLocaleString('en-US') : '—';
const money = value => available(value) ? Number(value).toLocaleString('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0
}) : '—';

// Presentation-only adapter: use the server's values without aggregating or classifying bookings.
export function summaryMetrics(period, city) {
  const all = city === 'all';
  const field = key => period?.[all ? key : key + (city === 'playa' ? 'Playa' : 'Tulum')];
  const commissions = field('commissions');
  const total = period?.commissions;
  const showShare = !all && available(commissions) && available(total) && Number(total) !== 0;
  const share = showShare
    ? `${String(Math.round(100 * commissions / total)).padStart(2, '0')}%`
    : null;
  const occupancy = period?.occupancy?.[all ? 'overall' : city];
  return [{
    label: 'Active Units',
    value: number(field('units')),
    icon: HomeIcon
  }, {
    label: 'Reservations / Guests',
    value: <Stack component="span" direction="row" alignItems="center" justifyContent="center" gap="0.15em">
      <CalendarDaysIcon aria-hidden="true" width="0.85em" />{number(field('reservations'))} / <UsersIcon aria-hidden="true" width="0.85em" />{number(field('guests'))}
    </Stack>,
    icon: CalendarDaysIcon
  }, {
    label: 'Occupancy',
    value: available(occupancy) ? `${Math.round(Number(occupancy) * 100)}%` : '—',
    icon: ChartBarIcon
  }, {
    label: 'Gross Income',
    value: money(field('grossEarnings')),
    icon: CurrencyDollarIcon
  }, {
    label: 'Commissions',
    value: money(commissions),
    share,
    icon: WalletIcon
  }, {
    label: 'Net Result',
    value: money(period?.netResult),
    icon: ArrowTrendingUpIcon,
    companyWide: true
  }];
}
const compactDetailLabel = 'clamp(10px, 1cqw, 11px)';
const compactDetailValue = 'clamp(11px, 1.1cqw, 12px)';
function AirbnbRatings({ ratings, compact, reviewMonth }) {
  const linked = Boolean(reviewMonth && ratings?.byStar);
  const { hausin: { colors } } = useTheme();
  const average = available(ratings?.average) ? Number(ratings.average).toFixed(2) : '—';
  const divider = `1px solid ${colors.border}`;
  return (
    <Box role="group" aria-label="Airbnb Reviews" title="Airbnb Reviews" sx={{
      gridColumn: compact ? 'auto' : 'span 2',
      '@container (min-width: 900px)': { gridColumn: 'auto' },
      display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.5,
      border: divider, borderRadius: '12px', bgcolor: alpha(colors.primaryTeal, 0.025),
      textAlign: 'center', minWidth: 0, px: 0.5, py: 0.5
    }}>
      {compact && <Typography sx={{ fontSize: 12, fontWeight: 600 }}>Reviews</Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', fontWeight: 700,
        fontSize: compact ? 'clamp(16px, 1.7cqw, 19px)' : 23, lineHeight: 1.2 }}>
        <Stack direction="row" alignItems="center" justifyContent="center" gap={0.4}
          role="group" aria-label="Monthly average" title="Monthly average">
          <StarIcon aria-hidden="true" width="1em" color={colors.primaryTeal} />
          <span>{average}</span>
        </Stack>
        <Box role="group" aria-label="Review count" title="Review count" sx={{ borderLeft: divider }}>
          {number(ratings?.count)}
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', borderTop: divider, pt: 0.5 }}>
        {[5, 4, 3, 2, 1].map(stars => (
          <Box key={stars} {...(linked
            ? { component: Link, to: `/bookings-reviews?rating=${stars}&period=${reviewMonth}` }
            : { role: 'group' })} aria-label={stars + (stars === 1 ? ' star' : ' stars')}
            sx={{ color: 'inherit', textDecoration: 'none',
              ...(linked && { '&:hover, &:focus-visible': { bgcolor: alpha(colors.primaryTeal, 0.12) } }),
              borderLeft: stars < 5 ? divider : undefined, fontSize: compact ? compactDetailValue : 12, fontWeight: 600, lineHeight: 1.5 }}>
            <Stack aria-hidden="true" direction="row" justifyContent="center" alignItems="center"
              sx={{ fontSize: compact ? compactDetailLabel : 10, color: colors.primaryTeal, gap: '1px' }}>
              {stars}<FilledStar width={10} />
            </Stack>
            {number(ratings?.byStar?.[stars])}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

export default function MonthSummaryCard({
  refreshKey = 0,
  canOpenReviews = false,
  compact = false
}) {
  const {
    hausin: {
      colors
    }
  } = useTheme();
  const [month, setMonth] = useState(currentMonth);
  const [current, setCurrent] = useState(currentMonth);
  useEffect(() => {
    const timer = setInterval(() => setCurrent(currentMonth()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setResult(null);
    api.get(`/api/month-summary?yearMonth=${encodeURIComponent(month)}`).then(({
      data
    }) => {
      const period = Object.values(data?.periods || {}).find(item => item.label === month);
      if (active) setResult({
        month,
        period: period || null
      });
    }).catch(() => {
      if (active) setError('No se pudo cargar el resumen.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [month, refreshKey, retry]);
  // Do not display a previous month's figures while the new request is pending.
  const period = loading || result?.month !== month ? null : result?.period;
  const visibleMetrics = city => summaryMetrics(period, city).filter(({ label }) =>
    !compact || ['Reservations / Guests', 'Occupancy', 'Commissions'].includes(label)
  );
  const metrics = visibleMetrics('all');
  const cityMetrics = ['playa', 'tulum'].map(visibleMetrics);
  return <Box component="section" aria-label="Month Summary" sx={{
    containerType: 'inline-size',
    bgcolor: 'white',
    border: `1px solid ${colors.border}`,
    borderRadius: '16px',
    ...(compact && { display: 'flex', flexDirection: 'column' }),
    px: compact ? 1 : 2,
    py: compact ? 1 : 2,
    minWidth: 0
  }}>
      <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap" sx={{
      mb: 1.5
    }}>
        <ChartBarIcon width={23} color={colors.primaryTeal} />
        <Typography component="h2" sx={{
        fontSize: compact ? 16 : 20,
        fontWeight: 700,
      }}>Month Summary</Typography>
        <YearMonthPicker value={month} onChange={value => {
          if (value) setMonth(value);
        }} allowClear={false} label="" inputAriaLabel="Month"
          leadingIcon={
            <Box component="span" sx={{ display: 'inline-flex' }} onClick={event => event.stopPropagation()}>
              <IconButton size="small" aria-label="Go to current month" title="Go to current month"
                disabled={month === current} onMouseDown={event => event.preventDefault()}
                onClick={() => setMonth(currentMonth())}>
                <CalendarDaysIcon width={18} aria-hidden="true" />
              </IconButton>
            </Box>
          }
          sx={{
            minWidth: 0, width: 212, maxWidth: '100%',
            '& .MuiInputBase-root': {
              height: 24, px: 0.25, borderRadius: '8px', color: colors.primaryTeal,
              bgcolor: alpha(colors.primaryTeal, 0.07),
            },
            '& .MuiOutlinedInput-notchedOutline': { borderColor: alpha(colors.primaryTeal, 0.18) },
            '& .MuiInputBase-input': { py: 0, px: 0, fontSize: 13, fontWeight: 600, textAlign: 'center' },
            '& .MuiIconButton-root': { p: 0.25, m: 0, color: colors.primaryTeal },
            '& .MuiIconButton-root.Mui-disabled': { opacity: 0.4 },
            '& .MuiInputBase-root > .MuiBox-root': { gap: 0.25, mr: 0 },
          }} />
      </Stack>
      {error && <Alert severity="error" action={<Button onClick={() => setRetry(n => n + 1)}>Retry</Button>} sx={{
      mb: 1
    }}>{error}</Alert>}
      <Box aria-busy={loading} sx={{
      display: 'grid',
      flex: compact ? 1 : undefined,
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
      [compact ? '@container (min-width: 600px)' : '@container (min-width: 680px)']: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' },
      '@container (min-width: 900px)': {
        gridTemplateColumns: compact ? 'repeat(4, minmax(0, 1fr))' : '0.69fr 1.06fr 1.32fr 0.82fr 1.15fr 1.22fr 1fr'
      },
      gap: compact ? 0.75 : 1.25
    }}>
        {metrics.map(({
        label,
        value,
        icon: Icon,
        companyWide
      }, index) => <React.Fragment key={label}>
          {Icon === ChartBarIcon && <AirbnbRatings reviewMonth={canOpenReviews ? month : null} ratings={period?.airbnbRatings} compact={compact} />}
          <Box role="group" aria-label={label} title={compact ? label : undefined} sx={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        gap: compact ? 0.5 : 0.75,
        textAlign: 'center',
        minWidth: 0,
        minHeight: compact ? 72 : 142,
        px: compact ? 0.5 : 1, py: compact ? 0.5 : 1,
        border: `1px solid ${companyWide ? alpha(colors.primaryTeal, 0.3) : colors.border}`,
        borderRadius: '12px',
        bgcolor: alpha(colors.primaryTeal, companyWide ? 0.06 : 0.025),
        '&.Mui-focusVisible': {
          outline: `2px solid ${colors.primaryTeal}`
        }
      }}>
            {compact && <Typography sx={{ fontSize: 12, fontWeight: 600 }}>{label}</Typography>}
            {!compact && <>
              <Icon width={23} height={23} color={colors.primaryTeal} />
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{label}</Typography>
            </>}
            <Stack direction="row" alignItems="center" gap={0.75}>
              {compact && Icon !== CalendarDaysIcon && <Icon width={19} height={19} color={colors.primaryTeal} />}
              <Typography sx={{
            fontSize: compact ? 'clamp(16px, 1.7cqw, 19px)' : { xs: 23, xl: 27 },
            ...(compact && { '& svg': { color: colors.primaryTeal } }),
            lineHeight: 1.2,
            fontWeight: 700,
            overflowWrap: 'anywhere'
          }}>{value}</Typography></Stack>
            {!companyWide ? <Box sx={{
              display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              width: '100%', borderTop: `1px solid ${colors.border}`, mt: compact ? 0 : 0.75, pt: compact ? 0.5 : 1
            }}>
              {['Playa', 'Tulum'].map((name, i) => <Box key={name} sx={{
                px: 0.25, borderLeft: i ? `1px solid ${colors.border}` : undefined
              }}>
                <Typography sx={{ fontSize: compact ? compactDetailLabel : 11, color: colors.textSecondary }}>{name}{cityMetrics[i][index].share && ` (${cityMetrics[i][index].share})`}</Typography>
                <Typography sx={{ fontSize: compact ? compactDetailValue : 13, fontWeight: 600, whiteSpace: label === 'Commissions' ? 'nowrap' : 'normal' }}>
                  {compact && Icon === CalendarDaysIcon
                    ? number(period?.['reservations' + name]) + ' / ' + number(period?.['guests' + name])
                    : cityMetrics[i][index].value}
                </Typography>
              </Box>)}
            </Box> : <Typography sx={{
          fontSize: compact ? 10 : 11,
          color: colors.textSecondary,
          minHeight: 17
        }}>{companyWide ? 'Company-wide' : '\u00a0'}</Typography>}
          </Box>
        </React.Fragment>)}
      </Box>
      {loading && <Typography role="status" sx={{
      fontSize: 12,
      mt: 1,
      color: colors.textSecondary
    }}>Cargando resumen…</Typography>}
    </Box>;
}
