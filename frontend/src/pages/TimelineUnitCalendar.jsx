import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Alert, Autocomplete, Button, CircularProgress, TextField, useTheme } from '@mui/material';
import ArrowBack from '@mui/icons-material/ArrowBack';
import CalendarMonth from '@mui/icons-material/CalendarMonth';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import HomeOutlined from '@mui/icons-material/HomeOutlined';
import api from '../api';
import PageScaffold from '../components/layout/PageScaffold';
import { BOOKING_COLORS, bookingCoversDate, buildCalendarSegments, buildMonthGrid, canCreateRecordOnDate, formatYmd, getBookingColor, getTodayYmd, normalizeBooking } from '../mobile/calendarModel';
import { CalendarDetails, CalendarForm, entryLabel } from './UnitCalendarDetails';
import { formatMoney, ownerStayBarLabel } from '../utils/formatters';
import './TimelineUnitCalendar.css';

const monthTitle = month => new Date(month + '-01T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthOptions = current => Array.from({ length: 9 }, (_, i) => {
  const [year, month] = current.split('-').map(Number);
  return formatYmd(new Date(Date.UTC(year, month - 3 + i, 1))).slice(0, 7);
});
const legend = { reservation: 'HausIn', airbnb: 'Airbnb', hold: 'Hold', block: 'Block' };

const isCancelled = status => ['canceled', 'cancelled'].includes(status.trim().toLowerCase());

export function countAvailableNights(bookings, days) {
  const unavailable = bookings.filter(booking => !booking.isHold && !isCancelled(booking.status));
  return days.filter(day => day.inMonth && !unavailable.some(booking => bookingCoversDate(booking, day.ymd))).length;
}

export function countMonthlyReservations(bookings, month) {
  const [year, number] = month.split('-').map(Number);
  const firstNight = month + '-01';
  const nextMonth = formatYmd(new Date(Date.UTC(year, number, 1)));
  const ids = new Set();
  for (const booking of bookings) {
    const { id, checkIn, checkOut, isHold, isBlock, status } = booking;
    if (id == null || isHold || isBlock || isCancelled(status)) continue;
    if (checkIn && checkOut && checkIn < checkOut && checkIn < nextMonth && checkOut > firstNight) {
      ids.add(String(id));
    }
  }
  return ids.size;
}

function ReservationBarLabel({ booking }) {
  const nights = (Date.parse(booking.checkOut) - Date.parse(booking.checkIn)) / 86400000;
  const name = booking.guestName.trim();
  const guest = name.split(/\s+/)[0] || 'Reservation';
  const payout = formatMoney(booking.payout);
  const label = ownerStayBarLabel(name, nights) ?? `${guest} • ${nights}n${payout ? ' • $' + payout : ''}`;
  const airbnb = booking.source.toLowerCase() === 'airbnb';
  return <span className="uc-bar-label">
    <img src={airbnb ? '/images/airbnb.png' : '/branding/hausin/icon-512x512.png'} alt={airbnb ? 'Airbnb' : 'HausIn'} />
    <span>{label}</span>
  </span>;
}

function MonthGrid({ days, bookings, today, date, selected, chooseDay, chooseEntry }) {
  const gridRef = useRef(null);
  const [fittingRows, setFittingRows] = useState({});
  const segments = useMemo(() => buildCalendarSegments(bookings, days), [bookings, days]);
  const month = days.find(day => day.inMonth).ymd.slice(0, 7);
  const widest = new Map();
  for (const segment of segments) {
    const previous = widest.get(segment.booking.id);
    if (!previous || segment.widthPercent > previous.widthPercent) widest.set(segment.booking.id, segment);
  }

  useLayoutEffect(() => {
    const grid = gridRef.current;
    const measure = () => {
      const widths = new Map();
      const rows = {};
      const bars = grid.querySelectorAll('[data-starts-this-month="true"]');
      for (const bar of bars) {
        const label = bar.querySelector('.uc-bar-label');
        if (label) widths.set(bar.dataset.booking, label.getBoundingClientRect().width);
      }
      for (const bar of bars) {
        const { booking, row } = bar.dataset;
        if (rows[booking] !== undefined) continue;
        const style = getComputedStyle(bar);
        const width = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (widths.get(booking) > 0 && widths.get(booking) <= width) rows[booking] = Number(row);
      }
      setFittingRows(previous => JSON.stringify(previous) === JSON.stringify(rows) ? previous : rows);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(grid);
    grid.ownerDocument.fonts?.addEventListener('loadingdone', measure);
    return () => {
      observer?.disconnect();
      grid.ownerDocument.fonts?.removeEventListener('loadingdone', measure);
    };
  }, [segments, month]);
  const weeks = [];
  for (let index = 0; index < days.length; index += 7) {
    const week = days.slice(index, index + 7);
    const ends = [];
    const bars = segments.filter(segment => segment.row === index / 7).map(segment => {
      let lane = ends.findIndex(end => end <= segment.start);
      if (lane < 0) lane = ends.length;
      ends[lane] = segment.end;
      return { ...segment, lane };
    });
    weeks.push(<div className="uc-week" key={week[0].ymd} style={{ minHeight: 38 + ends.length * 26 }}>
      {week.map(day => <button type="button" key={day.ymd} className="uc-day" data-muted={!day.inMonth}
        aria-label={day.ymd} aria-current={day.ymd === today ? 'date' : undefined}
        aria-pressed={date === day.ymd} onClick={() => chooseDay(day.ymd)}><span>{day.day}</span></button>)}
      {bars.map(bar => <button type="button" className="uc-bar" key={bar.booking.id} aria-label={entryLabel(bar.booking)} title={entryLabel(bar.booking)}
        data-booking={bar.booking.id} data-row={bar.row}
        data-starts-this-month={!bar.booking.isHold && !bar.booking.isBlock && bar.booking.checkIn.startsWith(month)}
        aria-pressed={selected?.id === bar.booking.id} onClick={() => chooseEntry(bar.booking)}
        style={{ left: `calc(${bar.leftPercent}% + 1px)`, width: `calc(${bar.widthPercent}% - 2px)`, top: 32 + bar.lane * 26,
          background: getBookingColor(bar.booking), color: bar.booking.isHold ? '#302000' : undefined,
          borderRadius: `${bar.roundedStart ? 12 : 2}px ${bar.roundedEnd ? 12 : 2}px ${bar.roundedEnd ? 12 : 2}px ${bar.roundedStart ? 12 : 2}px` }}>
        {bar.booking.isHold || bar.booking.isBlock ? entryLabel(bar.booking)
          : (fittingRows[bar.booking.id] ?? widest.get(bar.booking.id).row) === bar.row && <ReservationBarLabel booking={bar.booking} />}</button>)}
    </div>);
  }
  return <><div className="uc-weekdays">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => <span key={d}>{d}</span>)}</div>
    <div ref={gridRef}>{weeks}</div><div className="uc-legend">{Object.entries(legend).map(([kind, label]) => <span key={kind}><i style={{ background: BOOKING_COLORS[kind] }} />{label}</span>)}<span><i className="uc-today-dot" />Today</span></div></>;
}

export default function TimelineUnitCalendar() {
  const { unitId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const colors = useTheme().hausin.colors;
  const today = getTodayYmd();
  const months = monthOptions(today.slice(0, 7));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [date, setDate] = useState(today);
  const [selection, setSelection] = useState(null);
  const [form, setForm] = useState(null);
  const [units, setUnits] = useState(null);
  const [unitError, setUnitError] = useState(false);
  const [result, setResult] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [revision, setRevision] = useState(0);
  const unit = units?.find(u => String(u.id) === unitId);
  const days = useMemo(() => {
    const [year, number] = month.split('-').map(Number);
    const grid = buildMonthGrid(year, number - 1);
    while (!grid.slice(-7).some(d => d.inMonth)) grid.splice(-7);
    return grid;
  }, [month]);
  useEffect(() => {
    let active = true;
    api.get('/api/units/options').then(({ data }) => { if (active) setUnits(data); })
      .catch(() => { if (active) setUnitError(true); });
    return () => { active = false; };
  }, []);
  const key = [unitId, month, revision].join('/');
  useEffect(() => {
    if (!unit) return;
    let active = true;
    api.get('/api/bookings-timeline', { params: { unitId, start: days[0].ymd, end: days[days.length - 1].ymd } })
      .then(({ data }) => {
        if (!active) return;
        const bookings = data.map(row => ({ ...normalizeBooking(row), guestName: row.guest_name || '' }));
        setResult({ key, bookings });
        setSelection(previous => bookings.some(b => previous?.unitId === unitId && b.id === previous.id) ? previous : null);
      }).catch(() => { if (active) setResult({ key, error: true }); });
    return () => { active = false; };
  }, [unit, unitId, key, days]);
  useEffect(() => {
    if (!unit) return;
    let active = true;
    api.get('/api/occupancy-watch', { params: { period: month, city: unit.city } }).then(({ data }) => {
      if (active) setMetrics({ key, row: data.data?.find(r => String(r.unitId) === unitId) });
    }).catch(() => { if (active) setMetrics(null); });
    return () => { active = false; };
  }, [key, month, unit, unitId]);
  const ready = result?.key === key && !result.error;
  const bookings = ready ? result.bookings : [];
  const selected = selection?.unitId === unitId && bookings.find(b => b.id === selection.id);
  const pick = entry => {
    setSelection({ unitId, id: entry.id });
    setDate(null);
  };
  const chooseDay = day => {
    setDate(day);
    setSelection(null);
  };
  const currentMonth = today.slice(0, 7);
  const changeMonth = value => {
    setMonth(value);
    chooseDay(value === currentMonth ? today : value + '-01');
  };
  const index = months.indexOf(month);
  const canCreate = ready && date?.startsWith(month) && canCreateRecordOnDate(bookings, date);
  const stats = metrics?.key === key ? metrics.row : null;
  return <PageScaffold sectionKey="bookings" currentPath="/bookings-timeline" withCard={false}>
    <header className="uc-header">
      <h1><CalendarMonth />Unit Calendar</h1>
      <Button component={Link} to={location.state?.timelineUrl || '/bookings-timeline'}
        state={location.state} startIcon={<ArrowBack />}>Back to timeline</Button>
    </header>
    <div className="uc-layout" style={{ '--uc-teal': colors.primaryTeal, '--uc-border': colors.border }}>
      <section className="uc-card uc-main">
        <div className="uc-toolbar">
          <Autocomplete size="small" options={units || []} value={unit || null} disableClearable
            getOptionLabel={u => [u.unit_name, u.city].filter(Boolean).join(' · ')}
            onChange={(_, u) => {
              setSelection(null);
              setForm(null);
              if (month === currentMonth) setDate(today);
              navigate('/bookings-timeline/unit/' + u.id, { replace: true, state: location.state });
            }}
            renderInput={params => <TextField {...params} label="Unit" />} />
          <div className="uc-month-controls"><button aria-label="Previous month" disabled={index === 0} onClick={() => changeMonth(months[index - 1])}><ChevronLeft /></button>
            <select aria-label="Month" value={month} onChange={e => changeMonth(e.target.value)}>{months.map(m => <option key={m} value={m}>{monthTitle(m)}</option>)}</select>
            <button aria-label="Next month" disabled={index === 8} onClick={() => changeMonth(months[index + 1])}><ChevronRight /></button></div>
          <button onClick={() => { setMonth(today.slice(0,7)); setDate(today); setSelection(null); }}><CalendarMonth fontSize="small" />Today</button>
        </div>
        {unitError || (units && !unit) || (result?.key === key && result.error)
          ? <Alert severity="warning">{unitError ? 'Unable to load units.' : !unit ? 'Unit unavailable.' : 'Unable to load calendar.'}</Alert>
          : ready ? <MonthGrid {...{ days, bookings, today, date, selected, chooseDay }} chooseEntry={pick} /> : <CircularProgress size={24} aria-label="Loading calendar" />}
      </section>
      {unit && <aside className="uc-side"><section className="uc-card uc-unit"><span className="uc-house"><HomeOutlined /></span><div><h2>{unit.unit_name}</h2><span className="uc-city">{unit.city}</span></div></section>
        <section className="uc-card">
          <h2 className="uc-summary-title">{monthTitle(month)}<CalendarMonth fontSize="small" /></h2>
          <dl className="uc-month-metrics">
            <div><dt>Reservations</dt><dd>{ready ? countMonthlyReservations(bookings, month) : '—'}</dd></div>
            <div><dt>Occupied</dt><dd>{stats?.bookedDays ?? '—'}</dd></div>
            <div><dt>Available</dt><dd>{ready ? countAvailableNights(bookings, days) : '—'}</dd></div>
            <div><dt>Occupancy</dt><dd>{stats?.occupancyPercent == null ? '—' : stats.occupancyPercent + '%'}</dd></div>
          </dl>
          {stats?.occupancyPercent != null && <progress className="uc-occupancy-bar" aria-label="Monthly occupancy" max="100" value={stats.occupancyPercent} />}
        </section>
        <section className="uc-card">
          {selected ? <CalendarDetails booking={selected} edit={() => setForm('edit')} /> : <div className="uc-choices uc-create-actions">{['Reservation','Hold','Block'].map(type =>
            <button key={type} disabled={!canCreate} onClick={() => setForm(type)}>New {type === 'Reservation' ? 'reservation' : type}</button>)}</div>}
        </section></aside>}
      {form && unit && <CalendarForm mode={form} unit={unit} units={units} date={date} booking={selected} close={() => setForm(null)} saved={() => { setForm(null); setRevision(r => r + 1); }} />}
    </div></PageScaffold>;
}
