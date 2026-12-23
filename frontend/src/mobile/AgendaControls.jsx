import React from 'react';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import Refresh from '@mui/icons-material/Refresh';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { buildActivityDateStrip } from './activityModel';
import { addDaysYmd } from './cleaningsModel';

export const cities = ['Playa del Carmen', 'Tulum'];

export function AgendaHeader({ title, refreshLabel, date, setDate, today, loading, refresh, refreshDisabled = false }) {
  const dateLabel = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date((today ?? date) + 'T12:00:00Z'));
  return (
      <header><h1>{title}</h1>
        {today && <button type="button" className="agenda-today" aria-label="Volver a hoy" title="Volver a hoy"
          disabled={date === today} onClick={() => setDate(today)}><CalendarMonthOutlined /></button>}
        <label className="agenda-calendar">{!today && <CalendarMonthOutlined />}{dateLabel}
        <input aria-label="Seleccionar fecha" type="date" value={date} onChange={e => { if (e.target.value) setDate(e.target.value); }} /></label>
        <button aria-label={refreshLabel} disabled={loading || refreshDisabled} onClick={refresh}><Refresh className={loading ? 'agenda-spin' : ''} /></button>
      </header>
  );
}

export function AgendaControls({ title, refreshLabel, date, setDate, city, setCity, loading, refresh, sections, totals, activeSection, toggleSection, today, allCities = 'Todos' }) {
  return <>
    <section className="agenda-card">
      <AgendaHeader {...{ title, refreshLabel, date, setDate, today, loading, refresh }} />
      <div className="agenda-days"><button aria-label="Día anterior" onClick={() => setDate(addDaysYmd(date, -1))}><ChevronLeft /></button>
        {buildActivityDateStrip(date).map(day => <button key={day.ymd} aria-label={day.ymd} aria-pressed={day.ymd === date} onClick={() => setDate(day.ymd)}>
          {day.weekday}<b>{day.day}</b></button>)}
        <button aria-label="Día siguiente" onClick={() => setDate(addDaysYmd(date, 1))}><ChevronRight /></button></div>
      <div className="agenda-totals">{sections.map(({ key, total, Icon, iconClass = key }) => {
        const content = <><b><Icon className={iconClass} />{totals[key] ?? '–'}</b>{total}</>;
        return toggleSection ? <button key={key} aria-label={total + ' (' + (totals[key] ?? '–') + ')'}
          aria-expanded={activeSection === key} onClick={() => toggleSection(key)}>{content}</button>
          : <div key={key}>{content}</div>;
      })}</div>
    </section>
    {setCity && <div className="agenda-cities" aria-label="Ciudad" role="group">{[allCities, ...cities].map(name =>
      <button key={name} aria-pressed={city === name} onClick={() => setCity(name)}>{name}</button>)}</div>}
  </>;
}
