import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import HomeOutlined from '@mui/icons-material/HomeOutlined';
import Close from '@mui/icons-material/Close';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import PlaceOutlined from '@mui/icons-material/PlaceOutlined';
import Snackbar from '@mui/material/Snackbar';
import api from '../api';
import UnitSelector from './UnitSelector';
import { buildWhatsappText, buildWifiText, copyText, getSafeUrl, normalizeUnit } from './unitsModel';

const endpoint = '/api/mobile/units-access';

function Field({ label, value, className = '' }) {
  return value ? <div className={'unit-field ' + className}><small>{label}</small><strong>{value}</strong></div> : null;
}

function CopyLanguages({ label, onCopy, disabled = false }) {
  return <div className="unit-copy" role="group" aria-label={label}>
    {['es', 'en'].map(language => <button key={language} disabled={disabled}
      aria-label={label + (language === 'es' ? ' en español' : ' en inglés')}
      onClick={() => onCopy(language)}><ContentCopyOutlined />{language.toUpperCase()}</button>)}
  </div>;
}

export function UnitInformation({ unit }) {
  const [message, setMessage] = useState('');
  async function copy(text, confirmation) {
    try {
      await copyText(text);
      setMessage(confirmation);
    } catch {
      setMessage('No se pudo copiar la información.');
    }
  }
  const map = getSafeUrl(unit.condoGoogleMaps);
  return <div className="unit-details">
    <div className="unit-heading"><div><h3>{unit.unitName}</h3><small>{unit.city}</small>
      {unit.status.toLowerCase() === 'onboarding' && <small>Onboarding</small>}</div>
      <CopyLanguages label="Copiar todo" disabled={!buildWhatsappText(unit)}
        onCopy={language => copy(buildWhatsappText(unit, language), 'Información copiada')} /></div>
    {(unit.condoName || map || unit.unitNumber || unit.unitFloor) && <section><h4>UBICACIÓN</h4>
      <div className="unit-heading"><Field label="Condominio" value={unit.condoName} />
        {map && <button type="button" className="unit-map-copy" aria-label="Copiar enlace de Google Maps"
          onClick={() => copy(map, 'Enlace copiado')}><PlaceOutlined /></button>}</div>
      <div className="unit-location"><Field label="Número de unidad" value={unit.unitNumber} /><Field label="Piso" value={unit.unitFloor} /></div></section>}
    {(unit.accessType || unit.accessCode || unit.condoDoorCode) && <section><h4>ACCESO</h4>
      {unit.accessCode ? <Field className="unit-code" label={unit.accessType || 'Código de acceso'} value={unit.accessCode} /> : <Field label="Tipo" value={unit.accessType} />}
      <Field className="unit-code" label="Código del condominio" value={unit.condoDoorCode} /></section>}
    {(unit.wifiName || unit.wifiPassword) && <section><div className="unit-heading"><h4>WI-FI</h4>
      <CopyLanguages label="Copiar Wi-Fi" onCopy={language => copy(buildWifiText(unit, language), 'Datos Wi-Fi copiados')} /></div>
      <Field label="Red" value={unit.wifiName} /><Field className="unit-password" label="Contraseña" value={unit.wifiPassword} /></section>}
    <Snackbar open={!!message} message={message} autoHideDuration={1800} onClose={() => setMessage('')} />
  </div>;
}

export default function UnitLookup({ version }) {
  const [units, setUnits] = useState([]);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [listError, setListError] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const card = useRef(null);
  const position = useRef(null);
  const selectionId = selected?.id;

  useEffect(() => {
    const controller = new AbortController();
    setListError(false);
    api.get(endpoint, { params: { optionsOnly: 1 }, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setUnits(data.map(normalizeUnit));
    }).catch(() => { if (!controller.signal.aborted) setListError(true); });
    return () => controller.abort();
  }, [version]);

  useEffect(() => {
    if (selectionId == null) return;
    const controller = new AbortController();
    api.get(endpoint, { params: { unitId: selectionId }, signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      if (!data.length) { setSelected(null); setDetail(null); return; }
      setDetail(normalizeUnit(data[0]));
      setDetailError(false);
    }).catch(() => {
      if (!controller.signal.aborted) { setDetail(null); setDetailError(true); }
    });
    return () => controller.abort();
  }, [selectionId, version]);

  function select(unit) {
    if (unit?.id === selectionId) return;
    if (!selected && unit) position.current = card.current.closest('main')?.scrollTop ?? 0;
    setDetail(null);
    setDetailError(false);
    setSelected(unit);
  }
  const visible = detail && selected && detail.id === selectionId;
  useLayoutEffect(() => {
    if (visible) card.current.scrollIntoView?.({ block: 'start' });
    else if (selectionId == null && position.current != null) {
      const main = card.current.closest('main');
      if (main) main.scrollTop = position.current;
      position.current = null;
    }
  }, [visible, selectionId]);

  return <section className="agenda-card unit-lookup" ref={card} aria-label="Unidades">
    <header><HomeOutlined /><h2>Unidades</h2>{selected && <button aria-label="Cerrar unidades" onClick={() => select(null)}><Close /></button>}</header>
    <div className="unit-selector"><UnitSelector inline units={units} selected={selected} onChange={select} /></div>
    {listError && <p role="alert">No se pudo cargar la lista de unidades.</p>}
    {selected && <>{visible ? <UnitInformation key={selectionId} unit={detail} /> :
      <p role="status">{detailError ? 'No se pudo cargar la información. Actualiza el inicio para reintentar.' : 'Cargando información…'}</p>}
      <button className="unit-close" onClick={() => select(null)}>Cerrar información <ExpandLess /></button></>}
  </section>;
}
