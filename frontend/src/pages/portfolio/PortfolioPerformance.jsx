import React, { useState } from 'react';
import { Box, Button, Stack, TableSortLabel, Tooltip, Typography, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
  HiOutlineChartBar,
  HiOutlineCalendar,
  HiOutlineHome,
  HiOutlineExclamation,
  HiOutlineCurrencyDollar,
  HiOutlineChartPie,
} from 'react-icons/hi';
import PageScaffold from '../../components/layout/PageScaffold';
import TableToolbar from '../../components/layout/TableToolbar';
import TableLite from '../../components/layout/TableLite';
import { Model, Utilities } from './Earnings';
import { defaultFilters, overview, prepare, services } from './performance';
import api from '../../api';
import Filters from './Filters';
import { Chart, Donut, format } from './Charts';

const financial = {
  revenue: 'Unit Revenue',
  owner: 'Owner Earnings',
  after: 'Owner Earnings after Utilities',
};
const rates = { occupancy: 'Occupancy', adr: 'ADR', revpar: 'RevPAR' };
const averages = (prefix) =>
  Object.fromEntries(Object.entries(financial).map(([key, label]) => [key, prefix + label]));
const cards = { units: 'Units Analyzed', ...rates, ...averages('Avg. Monthly ') };
const monthlyColumns = {
  month: 'Month',
  units: 'Units',
  ...rates,
  nights: 'Avg. Occupied Nights',
  ...averages('Avg. '),
};
const unitColumns = {
  name: 'Unit name',
  city: 'City',
  type: 'Unit type',
  active: 'Active months',
  ...rates,
  ...averages('Avg. Monthly '),
};
const channelColumns = {
  channel: 'Channel',
  reservations: 'Reservations',
  mix: 'Reservation mix',
  nights: 'Occupied nights',
  stay: 'Avg. stay (nights)',
  adr: 'ADR',
  revenue: 'Total Unit Revenue',
  revenueMix: 'Unit Revenue Mix %',
  owner: 'Total Owner Earnings',
};

function UnitName({ row }) {
  const message = [
    row.estimated && 'Estimated management start ' + row.start,
    row.missingRates > 0 && row.missingRates + ' nights with missing, zero or negative room rates',
    row.missingEarnings > 0 && row.missingEarnings + ' nights missing commission data',
    row.overlaps > 0 && row.overlaps + ' overlapping nights',
  ]
    .filter(Boolean)
    .join('. ');
  if (!message) return row.name;
  return (
    <>
      {row.name}{' '}
      <Tooltip title={message} arrow>
        <Box
          component="span"
          role="img"
          aria-label={message}
          tabIndex={0}
          sx={{ color: 'warning.dark', verticalAlign: 'middle', cursor: 'help', display: 'inline-flex' }}
        >
          <HiOutlineExclamation size={16} aria-hidden="true" />
        </Box>
      </Tooltip>
    </>
  );
}

function ResultsTable({ columns, rows, sortable = false }) {
  const [sort, setSort] = useState({ key: 'name', direction: 'asc' });
  const monthly = columns === monthlyColumns;
  const scrollable = monthly || columns === unitColumns;
  const rowHeight = monthly ? 36 : 42;
  const headerHeight = monthly ? 54 : 70;
  const visibleRows = Math.min(rows.length, monthly ? 5 : 4);
  const sorted = sortable
    ? [...rows].sort((a, b) => {
        const x = a[sort.key],
          y = b[sort.key];
        if (x == null || y == null) return Number(x == null) - Number(y == null);
        return (
          (typeof x === 'string' ? x.localeCompare(y) : x - y) * (sort.direction === 'asc' ? 1 : -1)
        );
      })
    : rows;
  return (
    <Box
      sx={{
        overflowX: 'auto',
        '& table': { tableLayout: 'fixed', width: '100%' },
        '& th, & td': { px: '6px !important', whiteSpace: 'normal !important', lineHeight: 1.25 },
        '& th': { overflowWrap: 'anywhere' },
        '& th .MuiTableSortLabel-root': { display: 'inline', whiteSpace: 'normal' },
        '& th .MuiTableSortLabel-icon': { width: 14, m: 0 },
        '& th span': { whiteSpace: 'normal' },
        '& td': { fontVariantNumeric: 'tabular-nums' },
        ...(scrollable && {
          // Keep the range footer out of the four-row viewport.
          '& div:has(> table)': {
            paddingBottom: 0,
            scrollPaddingBlock: headerHeight + 'px ' + (monthly ? rowHeight : 0) + 'px',
          },
          '& table + div': { display: 'none' },
          '& thead tr': { height: headerHeight },
          '& tbody tr': { height: rowHeight },
          '& tbody td': { py: 0 },
          '& tr[data-row-id="summary"] td': {
            position: 'sticky',
            bottom: 0,
            zIndex: 2,
            bgcolor: (t) => t.hausin.colors.subtle,
            borderTop: 1,
            borderColor: 'divider',
          },
        }),
      }}
    >
      <Box sx={{ minWidth: sortable ? 1220 : columns.month ? 1060 : 880 }}>
        <TableLite
          visualVariant="hausin"
          height={scrollable ? headerHeight + rowHeight * visibleRows : 'auto'}
          rows={sorted}
          columns={Object.entries(columns).map(([key, label]) => ({
            accessor: key,
            width:
              (sortable
                ? [11, 10, 9, 8, 10, 7, 8, 11, 12, 14]
                : columns.month
                  ? [10, 6, 10, 8, 8, 10, 15, 15, 18]
                  : [10, 12, 11, 10, 10, 8, 13, 12, 14])[Object.keys(columns).indexOf(key)] + '%',
            align: ['name', 'city', 'type', 'month', 'channel'].includes(key) ? 'left' : 'right',
            header: sortable ? (
              <TableSortLabel
                active={sort.key === key}
                direction={sort.key === key ? sort.direction : 'asc'}
                onClick={() =>
                  setSort({
                    key,
                    direction: sort.key === key && sort.direction === 'asc' ? 'desc' : 'asc',
                  })
                }
              >
                {label}
              </TableSortLabel>
            ) : (
              label
            ),
            render: (value, row) =>
              key === 'name' ? (
                <UnitName row={row} />
              ) : key === 'after' && row.coverage?.length ? (
                <span
                  title={row.coverage
                    .map(
                      ({ service, months, average }) =>
                        service +
                        ' · ' +
                        format('after', Math.round(average)) +
                        ' · ' +
                        months +
                        '/' +
                        row.active +
                        ' months',
                    )
                    .join('\n')}
                >
                  {format(key, value)}
                  {row.coverage.length < services.length ? ' †' : ''}
                </span>
              ) : row.id === 'summary' ? (
                <strong>{format(key, value)}</strong>
              ) : (
                format(key, value)
              ),
          }))}
        />
      </Box>
    </Box>
  );
}

function Panel({ title, icon: Icon = HiOutlineChartBar, children, action }) {
  return (
    <Box
      component="section"
      sx={{ border: 1, borderColor: 'divider', borderRadius: '12px', p: 1.5, minWidth: 0 }}
    >
      <Stack direction="row" alignItems="center" gap={1} mb={1}>
        <Icon size={20} color={useTheme().hausin.colors.primaryTeal} />
        <Typography component="h2" sx={{ fontWeight: 650, fontSize: 16, flex: 1 }}>
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Box>
  );
}

function Metrics({ summary }) {
  const colors = useTheme().hausin.colors;
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4,minmax(0,1fr))',
        gap: 1,
        '@container (min-width: 1110px)': {
          gridTemplateColumns: '1.25fr .85fr .85fr .95fr 1.2fr 1.2fr 1.35fr',
        },
        '@container (max-width: 720px)': { gridTemplateColumns: 'repeat(2,minmax(0,1fr))' },
      }}
    >
      {Object.entries(cards).map(([key, label]) => {
        const Icon =
          key === 'units'
            ? HiOutlineHome
            : key === 'occupancy'
              ? HiOutlineChartBar
              : HiOutlineCurrencyDollar;
        return (
          <Stack
            key={key}
            sx={{
              p: 1.25,
              borderRadius: '10px',
              background:
                'linear-gradient(120deg,' +
                alpha(colors.primaryTeal, 0.035) +
                ',' +
                alpha(colors.primaryTeal, 0.085) +
                ')',
              border: '1px solid ' + alpha(colors.primaryTeal, 0.15),
            }}
          >
            <Stack direction="row" gap={0.75} alignItems="start">
              <Icon size={19} color={colors.primaryTeal} style={{ flexShrink: 0 }} />
              <Typography sx={{ fontSize: 13, lineHeight: 1.3, fontWeight: 600 }}>{label}</Typography>
            </Stack>
            <Typography sx={{ mt: 'auto', fontSize: 24, fontWeight: 700 }}>
              {format(key, summary[key])}
            </Typography>
            <Typography sx={{ fontSize: 11, color: colors.textSecondary }}>
              {{
                units: summary.full + ' full · ' + summary.partial + ' partial',
                after: summary.after == null ? 'Estimate unavailable' : 'Estimated · Per unit',
                occupancy: 'Of available nights',
                adr: 'Average daily rate',
                revpar: 'Revenue per available night',
              }[key] || 'Per unit'}
            </Typography>
          </Stack>
        );
      })}
    </Box>
  );
}

export default function PortfolioPerformance() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    api
      .get('/api/portfolio-performance', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setData(prepare(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);
  if (data) return <Overview data={data} />;
  return (
    <PageScaffold
      title="Portfolio Performance"
      sectionKey="reports"
      currentPath="/portfolio-performance"
      layout="standard"
    >
      {failed ? (
        <Box role="alert">
          Could not load performance data. <Button onClick={() => retry(attempt + 1)}>Retry</Button>
        </Box>
      ) : (
        <Typography role="status">Loading portfolio…</Typography>
      )}
    </PageScaffold>
  );
}

function Disclosure({ title, summary, warning, children }) {
  const [open, setOpen] = useState(false);
  const id = React.useId();
  return (
    <>
      <Box
        component="button"
        type="button"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        sx={{
          gridRow: 1,
          '@container (max-width: 840px)': { gridRow: 'auto' },
          border: 0,
          background: 'transparent',
          p: 0,
          py: 0.5,
          textAlign: 'left',
          font: 'inherit',
          fontSize: 13,
          fontWeight: 600,
          color: (t) => (warning ? 'warning.dark' : t.hausin.colors.primaryTeal),
          cursor: 'pointer',
          '&::before': {
            content: '""',
            display: 'inline-block',
            borderLeft: '6px solid currentColor',
            borderTop: '4px solid transparent',
            borderBottom: '4px solid transparent',
            mr: 1,
            transform: open ? 'rotate(90deg)' : 'none',
          },
        }}
      >
        {title}
        {summary && (
          <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}>
            {' '}
            · {summary}
          </Box>
        )}
      </Box>
      <Box id={id} hidden={!open} sx={{ gridColumn: '1 / -1', pt: 1 }}>
        {children}
      </Box>
    </>
  );
}

function Overview({ data }) {
  const [values, set] = useState(() => defaultFilters(data));
  const { options, summary, monthly, detail, channels, utilities, error, estimated, missing, overlaps } =
    overview(values, data);
  const controls = { values, set, data, options };
  const share = Number((((100 - values.deduction) * (100 - values.commission)) / 100).toFixed(3));
  const hasWarnings = Boolean(estimated || missing || overlaps || data.skipped);

  const colors = useTheme().hausin.colors;
  return (
    <PageScaffold
      title="Portfolio Performance"
      hideCardTitle
      sectionKey="reports"
      currentPath="/portfolio-performance"
      layout="standard"
    >
      <Stack spacing={1.5} sx={{ containerType: 'inline-size', color: colors.textPrimary }}>
        <Stack
          spacing={1.5}
          sx={{
            position: 'sticky',
            top: 0,
            boxShadow: (theme) => `0 -8px ${theme.palette.background.paper}`,
            zIndex: 5,
            bgcolor: 'background.paper',
            py: 1,
            borderBottom: 1,
            borderColor: colors.border,
            maxHeight: '60vh',
            '& > *': { flexShrink: 0 },
            overflowY: 'auto',
            flexShrink: 0,
          }}
        >
          <TableToolbar
            layout="stacked"
            title={
              <Box
                component="span"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  fontWeight: 700,
                  fontSize: 23,
                }}
              >
                <HiOutlineChartBar color={colors.primaryTeal} />
                Portfolio Performance
              </Box>
            }
            filters={<Filters {...controls} />}
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1.75fr)',
              columnGap: 2,
              alignItems: 'center',
              justifyContent: 'space-between',
              '@container (max-width: 840px)': { gridTemplateColumns: '1fr', rowGap: 0.5 },
            }}
          >
            <Disclosure
              warning={hasWarnings}
              title={hasWarnings ? 'Data notes and warnings' : 'Data notes'}
            >
              <Typography sx={{ fontSize: 13, color: colors.primaryTeal }}>
                <strong>MXN · Cutoff {data.through}</strong> — Monthly averages per active unit. Room
                rates exclude cleaning fees. Owner stays and blocks are excluded from available nights.
              </Typography>
              {hasWarnings && (
                <Typography variant="body2" role="status" color="warning.dark">
                  {estimated > 0 && <>{estimated} estimated starts based on first rental. </>}
                  {data.skipped > 0 && (
                    <>{data.skipped} units excluded for unavailable management dates. </>
                  )}
                  {missing > 0 && (
                    <>
                      Incomplete financial results — {missing} nights with missing, zero or negative
                      rates or missing earnings data. Missing amounts contribute zero. Negative rates
                      reduce revenue.{' '}
                    </>
                  )}
                  {overlaps > 0 && (
                    <>
                      {overlaps} overlapping nights counted once. Owner stays and blocks take priority,
                      then earliest check-in.
                    </>
                  )}
                </Typography>
              )}
            </Disclosure>
            <Disclosure
              title="Earnings model"
              summary={
                <>
                  {values.model}
                  {values.model === 'Standardized projection' && ` · ${share}% of unit revenue`}
                </>
              }
            >
              <Model {...controls} share={share} />
            </Disclosure>
            <Disclosure
              title="Estimated Monthly Utilities"
              summary={
                <>
                  {!utilities
                    ? 'Select a city and unit type'
                    : utilities.total != null
                      ? format('after', utilities.total) + ' per unit'
                      : utilities.items.some((item) => item.covered)
                        ? 'No utilities selected'
                        : 'No data'}
                </>
              }
            >
              <Utilities {...controls} utilities={utilities} />
            </Disclosure>
          </Box>
          {summary && <Metrics summary={summary} />}
        </Stack>
        {error ? (
          <Typography role="status">{error}</Typography>
        ) : (
          <Stack spacing={1.5}>
            <Typography fontWeight={650}>Historical Evolution</Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                gap: 1.5,
                '@container (max-width: 840px)': { gridTemplateColumns: '1fr' },
              }}
            >
              <Panel title="Occupancy Evolution">
                <Chart monthly={monthly} series={{ occupancy: 'Occupancy' }} />
              </Panel>
              <Panel title="Nightly Rate Evolution">
                <Chart monthly={monthly} series={{ adr: 'ADR', revpar: 'RevPAR' }} />
              </Panel>
              <Panel title="Monthly Unit Revenue" icon={HiOutlineCurrencyDollar}>
                <Chart monthly={monthly} bars series={{ revenue: 'Room fee × occupied nights' }} />
              </Panel>
              <Panel title="Monthly Owner Earnings" icon={HiOutlineHome}>
                <Chart
                  monthly={monthly}
                  bars
                  series={
                    utilities?.total == null
                      ? { owner: 'Before Utilities' }
                      : { owner: 'Before Utilities', after: 'After Utilities' }
                  }
                />
              </Panel>
            </Box>
            <Panel title="Monthly Performance" icon={HiOutlineCalendar}>
              <ResultsTable columns={monthlyColumns} rows={[...monthly, summary]} />
            </Panel>
            <Panel title="Reservation Channel Analysis" icon={HiOutlineChartPie}>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: '160px minmax(0,1fr)',
                  alignItems: 'center',
                  gap: 1,
                  '@container (max-width: 950px)': { gridTemplateColumns: '1fr' },
                }}
              >
                <Donut channels={channels} />
                <ResultsTable columns={channelColumns} rows={channels} />
              </Box>
            </Panel>
            <Panel
              title="Individual Unit Comparison"
              icon={HiOutlineHome}
              action={
                <Typography variant="body2" color={colors.primaryTeal} fontWeight={600}>
                  Historical earnings
                </Typography>
              }
            >
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                Hover over or focus an amber warning for unit data issues. Each utility is averaged over
                months with bills for that unit. † Only some utilities were recorded. Hover over a result
                for details. A dash means no bills or missing earnings.
              </Typography>
              <ResultsTable sortable columns={unitColumns} rows={detail} />
            </Panel>
          </Stack>
        )}
      </Stack>
    </PageScaffold>
  );
}
