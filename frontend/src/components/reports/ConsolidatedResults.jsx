import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Paper, Typography } from '@mui/material';
import HomeOutlined from '@mui/icons-material/HomeOutlined';
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import PeopleOutline from '@mui/icons-material/PeopleOutline';
import BarChartOutlined from '@mui/icons-material/BarChartOutlined';
import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import BedOutlined from '@mui/icons-material/BedOutlined';
import StarOutline from '@mui/icons-material/StarOutline';
import ShowChart from '@mui/icons-material/ShowChart';
import ExpandMore from '@mui/icons-material/ExpandMore';
import api from '../../api';
import FinancialSummary, { money } from './FinancialSummary';
import { formatDateDMY } from '../../utils/formatters';
import './consolidatedResults.css';

const dash = '—';
const cityLabel = city => city === 'Playa del Carmen' ? 'Playa' : city;
const number = n => n == null ? dash : n.toLocaleString('en-US');
const cash = n => n == null ? dash : money(n);
const wholePesos = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const formatWholePesos = value => value == null ? dash : wholePesos.format(value);
const percent = n => n == null ? dash : n.toFixed(1) + '%';
const date = month => new Date(month + '-01T12:00:00Z');
const monthName = (month, short = false) => date(month).toLocaleDateString('en-US', { month: short ? 'short' : 'long', year: short ? undefined : 'numeric', timeZone: 'UTC' });
function shift(month, offset) {
  const d = date(month);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
}
function net(company) { return company ? company.income - company.expenses : null; }
function combined(row) { return row?.hausin && row?.housekeepers ? net(row.hausin) + net(row.housekeepers) : null; }
function mix(arrivals) {
  if (!arrivals) return [];
  const total = arrivals.reservations - arrivals.owners;
  const other = total - arrivals.commercial_airbnb - arrivals.commercial_private;
  return [['Airbnb', arrivals.commercial_airbnb], ['HausIn', arrivals.commercial_private], ...(other ? [['Other / unclassified', other]] : [])]
    .map(([name, count]) => ({ name, count, share: total ? count / total * 100 : null }));
}
function activeCount(active, city) {
  if (active == null) return null;
  if (city) return Number(active[city] || 0);
  return Object.values(active).reduce((sum, count) => sum + Number(count), 0);
}

function Trend({ rows, current, occupancy = false }) {
  const series = [
    { label: 'Total', color: 'var(--teal)' },
    { label: 'Playa', city: 'Playa del Carmen', color: '#477ab1' },
    { label: 'Tulum', city: 'Tulum', color: '#956729' },
  ];
  const title = occupancy ? 'Occupancy Evolution' : 'Portfolio Growth';
  function value(row, city) {
    if (!occupancy) return activeCount(row.commercial?.active, city);
    const key = city === 'Tulum' ? 'tulum' : city ? 'playa' : 'overall';
    const fraction = row.commercial?.occupancy?.[key];
    return fraction == null ? null : fraction * 100;
  }
  const peak = Math.max(1, ...rows.flatMap(row => series.map(s => value(row, s.city) || 0)));
  const x = i => 25 + i * 50;
  const plotHeight = occupancy ? 97 : 88;
  const y = count => 112 - count / peak * plotHeight;
  return <Paper variant="outlined"><h3>{title}</h3>
    <svg viewBox="0 0 600 140" role={occupancy ? "group" : "img"} aria-label={title + " by city and in total"} style={{ display: 'block', width: '100%' }}>
      {series.map(({ label, city, color }) => {
        const counts = rows.map(row => value(row, city));
        const interactive = occupancy && counts.some(count => count != null);
        return <g key={label} fill={color} className={interactive ? 'cr-occupancy-series' : undefined}
          tabIndex={interactive ? 0 : undefined} aria-label={interactive ? label : undefined}>{counts.map((count, i) => count != null && <g key={rows[i].month}>
          {occupancy && i > 0 && counts[i - 1] != null &&
            <line x1={x(i - 1)} y1={y(counts[i - 1])} x2={x(i)} y2={y(count)} stroke="transparent" strokeWidth="10" />}
          {i > 0 && counts[i - 1] != null && <line x1={x(i - 1)} y1={y(counts[i - 1])} x2={x(i)} y2={y(count)} stroke={color} strokeWidth="2" />}
          <circle cx={x(i)} cy={y(count)} r="3"><title>{monthName(rows[i].month)} · {label}: {occupancy ? percent(count) : count}</title></circle>
          {occupancy && <text className="cr-occupancy-label" x={x(i)} y={y(count) - 7} textAnchor="middle"
            fontSize="10" stroke="white" strokeWidth="2" paintOrder="stroke">{percent(count)}</text>}
        </g>)}</g>;
      })}
      {!occupancy && rows.map((row, i) => {
        const points = series.map(s => ({ ...s, count: value(row, s.city) }))
          .filter(point => point.count != null)
          .sort((a, b) => b.count - a.count);
        let previousY = 0;
        return points.map(({ label, count, color }, index) => {
          const bottomLimit = 117 - (points.length - index - 1) * 13;
          const labelY = Math.min(bottomLimit, Math.max(previousY + 13, y(count) - 7));
          previousY = labelY;
          return <text key={row.month + label} x={x(i)} y={labelY} textAnchor="middle" fontSize="10"
            fill={color} stroke="white" strokeWidth="2" paintOrder="stroke">{count}</text>;
        });
      })}
      {rows.map((row, i) => <text key={row.month} x={x(i)} y="132" textAnchor="middle" fontSize="10">{monthName(row.month, true)}{row.month === current && '*'}</text>)}
    </svg>
    <small>{series.map(s => <span key={s.label} style={{ color: s.color, marginRight: 10 }}>● {s.label}</span>)}</small>
  </Paper>;
}

function ChannelChart({ rows, current }) {
  const [mode, setMode] = useState('Reservation Mix');
  const isMix = mode === 'Reservation Mix';
  const format = isMix ? percent : mode === 'Gross Earnings' ? formatWholePesos : cash;
  const months = rows.map(row => {
    const entries = isMix
      ? mix(row.commercial?.arrivals).filter(item => item.share != null).map(item => [item.name.split(' ')[0], item.share])
      : row.commercial?.channelAmounts?.map(item => [item.channel === 'Private' ? 'HausIn' : item.channel, Number(mode === 'Gross Earnings' ? item.gross : item.commissions)]) || [];
    return { ...row, entries };
  });
  const sum = (entries, positive) => entries.reduce((n, [, v]) => n + (positive ? Math.max(0, v) : Math.min(0, v)), 0);
  const high = isMix ? 100 : Math.max(0, ...months.map(m => sum(m.entries, true)));
  const low = Math.min(0, ...months.map(m => sum(m.entries, false)));
  const scale = 110 / (high - low || 1);
  const baseline = 120 + low * scale;
  const colors = { Airbnb: '#FF385C', HausIn: 'var(--teal)', Other: '#748489' };
  return <Paper variant="outlined"><header><h3>Reservation Channel Performance</h3>
    <div className="cr-modes">{['Reservation Mix','Gross Earnings','Commissions'].map(m =>
      <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>)}</div></header>
    <svg viewBox="0 0 640 146" role="img" aria-label={mode + ' by month and channel'}>
      {mode !== 'Commissions' && <text x="0" y="12" fontSize="10">{format(high)}</text>}
      <line x1="49" x2="639" y1={baseline} y2={baseline} stroke="#aebbbb" />
      {months.map(({ month, entries }, i) => {
        let up = baseline, down = baseline;
        const x = 51 + i * 49;
        return <g key={month}>{[...entries].sort(([a], [b]) => b.localeCompare(a)).map(([name, v]) => {
          const h = Math.abs(v) * scale;
          const y = v >= 0 ? up - h : down;
          if (v >= 0) up -= h; else down += h;
          return <g key={name}><title>{monthName(month)} · {name}: {format(v)}</title>
            <rect x={x} y={y} width="39" height={h} fill={colors[name]} />
            {isMix && (name === 'Airbnb' || name === 'HausIn') && h >= 11 && <text x={x+19} y={y+h/2+3} fill="white" textAnchor="middle" fontSize="10">{percent(v)}</text>}
          </g>;
        })}<text x={x+19} y="139" textAnchor="middle" fontSize="10">{monthName(month,true)}{month === current && '*'}</text></g>;
      })}
    </svg><small>{Object.entries(colors).filter(([name]) => name !== 'Other' || months.some(m => m.entries.some(([n]) => n === name))).map(([name,color]) => <span key={name} style={{ color, marginRight: 12 }}>● {name}</span>)}</small>
  </Paper>;
}

function History({ rows, current }) {
  const results = rows.map(row => combined(row) ?? 0);
  const scale = 62 / Math.max(1, ...results.map(Math.abs));
  const baseline = 22 + Math.max(0, ...results) * scale;
  const lowest = Math.min(0, ...results);
  const monthLabelY = baseline - lowest * scale + (lowest < 0 ? 34 : 19);
  return <div className="cr-history">
    <Paper variant="outlined"><h3>Financial Evolution</h3><small>Consolidated monthly result</small>
      <svg viewBox={`0 0 720 ${monthLabelY + 6}`} role="img" aria-label="Monthly consolidated results in whole pesos">
        <line x1="0" x2="720" y1={baseline} y2={baseline} stroke="#98a5a5" />
        {rows.map((row, index) => {
          const value = combined(row);
          const label = formatWholePesos(value);
          const x = (index + 0.5) * 60;
          const height = value ? Math.max(2, Math.abs(value) * scale) : 0;
          const negative = value < 0;
          return <g key={row.month}>
            {value != null && <g><title>{monthName(row.month)} · {label}</title>
              <rect x={x - 18} y={negative ? baseline : baseline - height} width="36" height={height}
                fill={negative ? 'var(--negative-result)' : 'var(--teal)'} rx="2" />
              <text x={x} y={negative ? baseline + height + 15 : baseline - height - 6} textAnchor="middle"
                fontSize={Math.min(13, 85 / label.length)} fontWeight="600">{label}</text>
            </g>}
            <text x={x} y={monthLabelY} textAnchor="middle" fontSize="13">{monthName(row.month, true)}{row.month === current && '*'}</text>
          </g>;
        })}
      </svg>
    </Paper>
    <Trend rows={rows} current={current} />
    <ChannelChart rows={rows} current={current} />
    <Trend rows={rows} current={current} occupancy />
  </div>;
}
function Details({ selected, commercial, month, close }) {
  const a = commercial?.arrivals;
  const changes = commercial?.recordedChanges || [];
  return <Paper variant="outlined" className="cr-details"><header><h3>{selected}</h3><Button onClick={close}>Close</Button></header>
    {selected === 'Active Units' && <>
      <p>{commercial?.active ? Object.entries(commercial.active).map(([city, count]) => cityLabel(city) + ' · ' + count).join('　') : 'Historical active counts by city are unavailable.'}</p>

      {changes.map(unit => <div key={unit.unit_name}>{unit.unit_name} · {cityLabel(unit.city)} {['date_started','date_ended'].map(key => unit[key]?.startsWith(month) && <span key={key}> · {key === 'date_started' ? 'Started' : 'Ended'} {formatDateDMY(unit[key])}</span>)}</div>)}
    </>}
    {selected === 'Reservations' && <div className="cr-detail-grid">{mix(a).map(x => <span key={x.name}>{x.name} · {x.count} ({percent(x.share)})</span>)}<span>Owner · {number(a?.owners)}</span><span>Playa · {number(a?.reservationsPlaya)}</span><span>Tulum · {number(a?.reservationsTulum)}</span></div>}
    {selected === 'Average Daily Rate' && <><p>Accommodation revenue basis pending approval.</p><table><thead><tr>{['Unit type','Playa','Tulum','Overall ADR'].map(s => <th key={s}>{s}</th>)}</tr></thead><tbody>{[...(commercial?.unitTypes || []), 'All units'].map(type => <tr key={type}><td>{type}</td><td>{dash}</td><td>{dash}</td><td>{dash}</td></tr>)}</tbody></table></>}
  </Paper>;
}
export default function ConsolidatedResults({ month }) {
  const [rows, setRows] = useState({});
  const [detail, setDetail] = useState(null);
  const current = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Cancun', year: 'numeric', month: '2-digit' }).format(new Date());
  const end = month < current ? month : current;
  const january = month.slice(0, 4) + '-01';
  const months = Array.from({ length: 12 }, (_, i) => shift(january, i));
  useEffect(() => {
    const controller = new AbortController();
    async function load(period) {
      const [year, m] = period.split('-').map(Number);
      let row;
      try {
        const response = await api.get('/api/reports/monthly-results', { params: { year, month: m, scope: 'overview' }, signal: controller.signal });
        row = response.data;
      } catch { row = { error: true }; }
      if (!controller.signal.aborted) setRows(previous => ({ ...previous, [period]: row }));
    }
    const periods = Array.from({ length: 12 }, (_, i) => shift(january, i)).filter(period => period <= end);
    periods.reverse().forEach(load);
    return () => controller.abort();
  }, [end, january]);
  const row = rows[month];
  const c = row?.commercial;
  const a = c?.arrivals;
  const cities = (playa, tulum) => [['Playa', playa], ['Tulum', tulum]];
  const occ = n => n == null ? null : n * 100;
  const cards = [
    ['Active Units', HomeOutlined, activeCount(c?.active), number, cities(number(activeCount(c?.active, 'Playa del Carmen')), number(activeCount(c?.active, 'Tulum'))), true],
    ['Reservations', CalendarTodayOutlined, a?.reservations, number, mix(a).map(x => [x.name, percent(x.share)]), true],
    ['Guests', PeopleOutline, a?.guests, number, [['Airbnb', number(a?.guestsAirbnb)], ['HausIn', number(a?.guestsHausin)]]],
    ['Occupancy', BarChartOutlined, occ(c?.occupancy.overall), percent, cities(percent(occ(c?.occupancy.playa)),percent(occ(c?.occupancy.tulum)))],
    ['Commissions', AccountBalanceWalletOutlined, c?.commissions?.overall, formatWholePesos,
      cities(...['Playa del Carmen', 'Tulum'].map(city => formatWholePesos(c?.commissions ? c.commissions.byCity[city] ?? 0 : null)))],
    ['Gross Earnings', PaymentsOutlined, c?.gross.total, formatWholePesos, cities(formatWholePesos(c?.gross.playa),formatWholePesos(c?.gross.tulum))],
    ['Average Daily Rate', BedOutlined, null, cash, cities(dash,dash), true],
    ['Airbnb Rating', StarOutline, c?.airbnbRatings?.average, n => n == null ? dash : n.toFixed(2),
      [['Reviews', number(c?.airbnbRatings?.count)]]],
  ];
  return <Box className="cr" sx={{ '--teal': t => t.hausin.colors.primaryTeal, '--negative-result': t => t.palette.error.main }}>
    {month >= current && <Alert severity="info">{month === current ? 'Month in progress. Figures include scheduled activity and may change.' : 'Future reporting month. History ends in the current, incomplete month.'}</Alert>}
    {month <= current && !row && <Typography role="status">Loading monthly results…</Typography>}
    {Object.values(rows).some(r => r.error) && <Alert severity="warning">Some monthly results could not be loaded.</Alert>}
    <FinancialSummary title="Consolidated Result" combinedResult={combined(row)} period={monthName(month)}
      supportingMetrics={[{ label: 'HausIn', value: net(row?.hausin), marginIncome: row?.hausin?.income }, { label: 'Housekeepers', value: net(row?.housekeepers), marginIncome: row?.housekeepers?.income }]} />
    <section className="cr-performance"><header><h2><ShowChart /> Portfolio &amp; Commercial Performance</h2></header>
    <div className="cr-cards">{cards.map(([name, Icon, value, format, lines, expandable]) => {
      return <Paper key={name} role="group" aria-label={name} variant="outlined" className="cr-kpi">
        <Icon className="cr-kpi-icon" />
        <div className="cr-kpi-heading">{name === 'Average Daily Rate' ? 'ADR' : name}
        </div>
        {expandable ? <button aria-label={name} aria-expanded={detail === name} onClick={() => setDetail(detail === name ? null : name)}>
          <strong>{format(value)}</strong><ExpandMore fontSize="small" /></button> : <strong>{format(value)}</strong>}
        <dl>{lines.map(([label, val]) => <div key={label}><dt>{label}</dt><dd>{val}</dd></div>)}</dl>
      </Paper>;
    })}</div></section>
    {detail && <Details selected={detail} commercial={c} month={month} close={() => setDetail(null)} />}
    <header><h2>Annual Performance</h2><small>January – December {month.slice(0,4)}</small></header>
    <History rows={months.map(m => ({ ...rows[m], month: m }))} current={month >= current ? current : null} />
    {months.includes(current) && month >= current && <small>* Incomplete month</small>}
  </Box>;
}
