import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, ButtonBase, IconButton, Popover, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { HomeIcon, CalendarDaysIcon, UsersIcon, ChartBarIcon, CurrencyDollarIcon, WalletIcon, ArrowTrendingUpIcon, ChevronDownIcon } from '@heroicons/react/24/outline';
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
  const occupancy = period?.occupancy?.[all ? 'overall' : city];
  return [{
    label: 'Active Units',
    value: '—',
    icon: HomeIcon
  }, {
    label: 'Reservations',
    value: number(all ? period?.reservations : null),
    icon: CalendarDaysIcon,
    breakdown: true
  }, {
    label: 'Guests',
    value: number(all ? period?.guests : null),
    icon: UsersIcon
  }, {
    label: 'Occupancy',
    value: available(occupancy) ? `${Math.round(Number(occupancy) * 100)}%` : '—',
    icon: ChartBarIcon
  }, {
    label: 'Ingreso Bruto',
    value: money(all ? period?.grossEarnings : null),
    icon: CurrencyDollarIcon
  }, {
    label: 'Commissions',
    value: money(all ? period?.commissions : period?.[city === 'playa' ? 'commissionsPlaya' : 'commissionsTulum']),
    icon: WalletIcon
  }, {
    label: 'Resultado Neto',
    value: money(period?.netResult),
    icon: ArrowTrendingUpIcon,
    companyWide: true
  }];
}
export default function MonthSummaryCard({
  refreshKey = 0,
  compact = false
}) {
  const {
    hausin: {
      colors
    }
  } = useTheme();
  const [month, setMonth] = useState(currentMonth);
  const [city, setCity] = useState('all');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [anchor, setAnchor] = useState(null);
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
  return <Box component="section" aria-label="Month Summary" sx={{
    bgcolor: 'white',
    border: `1px solid ${colors.border}`,
    borderRadius: '16px',
    p: compact ? 1.5 : 2,
    minWidth: 0
  }}>
      <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap" sx={{
      mb: 1.5
    }}>
        <ChartBarIcon width={23} color={colors.primaryTeal} />
        <Typography component="h2" sx={{
        fontSize: compact ? 16 : 20,
        fontWeight: 700,
        flexGrow: 1
      }}>Month Summary</Typography>
        <YearMonthPicker value={month} onChange={value => {
        if (value) {
          setMonth(value);
          setAnchor(null);
        }
      }} allowClear={false} />
        <ToggleButtonGroup exclusive value={city} onChange={(_, value) => {
        if (value) setCity(value);
      }} size="small" aria-label="Destination" sx={{
        '& .MuiToggleButton-root': {
          textTransform: 'none',
          px: 2,
          py: 0.6,
          borderColor: colors.border
        },
        '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': {
          bgcolor: colors.primaryTeal,
          color: 'white'
        }
      }}>
          <ToggleButton value="all">All</ToggleButton><ToggleButton value="playa">Playa del Carmen</ToggleButton><ToggleButton value="tulum">Tulum</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      {error && <Alert severity="error" action={<Button onClick={() => setRetry(n => n + 1)}>Retry</Button>} sx={{
      mb: 1
    }}>{error}</Alert>}
      <Box aria-busy={loading} sx={{
      display: 'grid',
      gridTemplateColumns: {
        xs: 'repeat(2, minmax(0, 1fr))',
        sm: 'repeat(4, minmax(0, 1fr))',
        lg: 'repeat(7, minmax(0, 1fr))'
      },
      gap: 1.25
    }}>
        {summaryMetrics(period, city).map(({
        label,
        value,
        icon: Icon,
        breakdown,
        companyWide
      }) => <Box key={label} component={breakdown ? ButtonBase : 'div'} onClick={breakdown ? event => setAnchor(event.currentTarget) : undefined} aria-label={breakdown ? 'Reservations breakdown' : undefined} aria-expanded={breakdown ? Boolean(anchor) : undefined} aria-haspopup={breakdown ? 'dialog' : undefined} sx={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 0.75,
        textAlign: 'center',
        minWidth: 0,
        minHeight: compact ? 110 : 142,
        p: 1,
        border: `1px solid ${companyWide ? alpha(colors.primaryTeal, 0.3) : colors.border}`,
        borderRadius: '12px',
        bgcolor: alpha(colors.primaryTeal, companyWide ? 0.06 : 0.025),
        '&.Mui-focusVisible': {
          outline: `2px solid ${colors.primaryTeal}`
        }
      }}>
            <Icon width={23} height={23} color={colors.primaryTeal} />
            <Typography sx={{
          fontSize: compact ? 12 : 13,
          fontWeight: 500
        }}>{label}</Typography>
            <Stack direction="row" alignItems="center" gap={0.5}><Typography sx={{
            fontSize: {
              xs: compact ? 20 : 23,
              xl: compact ? 22 : 27
            },
            lineHeight: 1.2,
            fontWeight: 700,
            overflowWrap: 'anywhere'
          }}>{value}</Typography>{breakdown && <ChevronDownIcon width={14} />}</Stack>
            <Typography sx={{
          fontSize: compact ? 10 : 11,
          color: colors.textSecondary,
          minHeight: 17
        }}>{companyWide ? 'Company-wide' : '\u00a0'}</Typography>
          </Box>)}
      </Box>
      {loading && <Typography role="status" sx={{
      fontSize: 12,
      mt: 1,
      color: colors.textSecondary
    }}>Cargando resumen…</Typography>}
      <Popover disableAutoFocus={false} disableEnforceFocus={false} disableRestoreFocus={false} open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{
      vertical: 'bottom',
      horizontal: 'center'
    }} transformOrigin={{
      vertical: 'top',
      horizontal: 'center'
    }}>
        <Box role="dialog" aria-label="Reservation status breakdown" sx={{
        p: 1.5,
        minWidth: 200
      }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between"><Typography sx={{
            fontWeight: 600,
            fontSize: 13
          }}>Reservations</Typography><IconButton size="small" aria-label="Close breakdown" onClick={() => setAnchor(null)}>×</IconButton></Stack>
          {[['Completed', 'past'], ['Ongoing', 'ongoing'], ['Upcoming', 'upcoming']].map(([label, key]) => <Stack key={key} direction="row" justifyContent="space-between" gap={3} sx={{
          py: 0.5
        }}><Typography>{label}</Typography><Typography fontWeight={700}>{number(city === 'all' ? period?.status?.[key] : null)}</Typography></Stack>)}
        </Box>
      </Popover>
    </Box>;
}
