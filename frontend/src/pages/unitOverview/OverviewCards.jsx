import React, { useEffect, useState } from 'react';
import { Alert, IconButton, Snackbar } from '@mui/material';
import {
  AccountBalanceWalletOutlined, BoltOutlined, CancelOutlined, CheckCircleOutline, ChevronRight, ContentCopy, EditOutlined, HomeOutlined,
  PhotoLibraryOutlined, LockOutlined, NotesOutlined,
} from '@mui/icons-material';
import { Photo } from '../photoLibrary';
import { filePath, orderedPhotos } from './pictureWorkspace';
import api from '../../api';
import { managementDate, serviceLabels } from './UnitCardDialog';
import { unitType } from './Rooms';

export function Status({ value }) {
  return <span className="uo-status" data-active={value?.toLowerCase() === 'active'}>{value || 'Unknown'}</span>;
}

function Card({ locked, title, icon: Icon, edit, action, rows, children }) {
  return <section className="uo-card" aria-label={title}>
    <div className="uo-heading">
      <Icon /><h2>{title}</h2>
      {edit && <IconButton size="small" disabled={locked} aria-label={'Edit ' + title} onClick={edit}><EditOutlined fontSize="small" /></IconButton>}
      {action}
    </div>
    {rows && <dl>{rows.map(([label, value]) => <div key={label}>
      <dt>{label}</dt><dd>{value == null || value === '' ? '—' : value}</dd>
    </div>)}</dl>}
    {children}
  </section>;
}

function CopyValue({ value, label }) {
  const [notice, setNotice] = useState('');
  if (value == null || value === '') return '—';
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(value));
      setNotice(label + ' copied');
    } catch {
      setNotice('Unable to copy');
    }
  }
  return <div className="uo-secret">
    <span>{value}</span>
    <IconButton size="small" aria-label={'Copy ' + label} onClick={copy}><ContentCopy /></IconButton>
    <Snackbar open={!!notice} message={notice} autoHideDuration={2200} onClose={() => setNotice('')} />
  </div>;
}

function AccessCard({ unit, edit, locked }) {
  const [access, setAccess] = useState(null);
  useEffect(() => {
    let live = true;
    api.get('/api/unit-details/' + unit.id + '/cards/access')
      .then(({ data }) => { if (live) setAccess(data); })
      .catch(() => { if (live) setAccess(false); });
    return () => { live = false; };
  }, [unit.id]);
  const copyable = (label, value) => [label, <CopyValue label={label} value={value} />];
  return <Card title="Access & Connectivity" icon={LockOutlined} locked={locked} edit={() => edit('access')} rows={access && [
    ['Access type', access.access_type], copyable('Access code', access.access_code),
    copyable('Backup lockbox', access.backup_lockbox), copyable('Building code (condo)', access.door_code),
    ['Wi-Fi name', access.wifi_name], copyable('Wi-Fi password', access.wifi_password),
  ]}>
    {access === null && 'Loading access details…'}
    {access === false && <Alert severity="error">Unable to load access details.</Alert>}
  </Card>;
}

const fee = n => n == null || n === '' ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function propertyRows(unit, plan) {
  const layout = plan?.revision ? plan.configuration?.layout : null;
  const beds = layout ? plan.rooms.reduce((sum, r) =>
    sum + Object.values(r.beds).reduce((n, qty) => n + qty, 0), 0) : unit.beds;
  const property = [
    ['Unit type', layout ? unitType(layout.bedroom) : unit.type],
    ['Bedrooms', layout ? layout.bedroom : unit.type === 'Studio' ? 0 : unit.type?.match(/^(\d+) Bdr/i)?.[1]],
    ['Bathrooms', layout ? layout.bathroom : unit.baths],
    ...(layout ? [['Half-bathrooms', layout.half_bath]] : []),
    [layout ? 'Beds assigned' : 'Beds', beds],
    ['Guest capacity', layout ? layout.pax : unit.pax],
    ['Parking', unit.parking],
  ];
  if (layout) property.push(
    ['Kitchen', { kitchen: 'Full kitchen', kitchenette: 'Kitchenette', none: 'None' }[layout.cooking]],
    ['Outdoor space', { balcony: 'Balcony', terrace: 'Terrace', both: 'Balcony and terrace', none: 'None' }[layout.outdoor]]);
  return property;
}

export function Summary({ unit, plan, library }) {
  const rows = [
    ['Owner', unit.client_name], ['Management start', managementDate(unit.date_started)], ['Internal unit name', unit.unit_name],
    ...propertyRows(unit, plan),
    ['Condominium', unit.condo_name], ['City', unit.city], ['Status', <Status value={unit.status} />],
  ];
  const pictures = orderedPhotos(library?.data, 'Internal');
  const main = library?.data?.channels.Internal.main;
  pictures.sort((a,b) => Number(b.id === main) - Number(a.id === main));
  return <div className="uo-summary">
    <Card title="Unit Information" icon={HomeOutlined} rows={rows} />
    {library && <Card title="Unit Pictures" icon={PhotoLibraryOutlined} action={<span>{pictures.length}</span>}>
      {pictures.length ? <div className="uo-preview">
        {pictures.slice(0,4).map((picture,i) => <div key={picture.id}>
          <Photo path={filePath(picture)} alt={picture.alt} fill preview={i === 0} />
        </div>)}
      </div> : <div className="uo-no-photo">{library.error || (library.data ? 'No pictures yet' : 'Loading pictures…')}</div>}
    </Card>}
  </div>;
}

function CfeDetails({ unit }) {
  return <dl>
    <div><dt>Account holder</dt><dd>{unit.cfe_name || '—'}</dd></div>
    <div><dt>Reference</dt><dd>{unit.cfe_reference || '—'}</dd></div>
    <div className="uo-billing-row">
      <dt>Period</dt><dd>{unit.cfe_period || '—'}</dd>
      <dt>Day</dt><dd>{unit.cfe_payment_day || '—'}</dd>
      <dt>Starting month</dt><dd>{unit.cfe_starting_month || '—'}</dd>
    </div>
  </dl>;
}

function HoaDetails({ unit }) {
  return <dl>
    <div><dt>Amount</dt><dd>{fee(unit.hoa_amount)}</dd></div>
    <div className="uo-billing-row uo-billing-pair">
      <dt>Bank</dt><dd>{unit.hoa_bank || '—'}</dd>
      <dt>Holder</dt><dd>{unit.hoa_account_name || '—'}</dd>
    </div>
    <div><dt>CLABE</dt><dd>{unit.hoa_account_nr || '—'}</dd></div>
  </dl>;
}

function InternetDetails({ unit }) {
  return <dl>
    <div><dt>ISP</dt><dd>{unit.internet_isp || '—'}</dd></div>
    <div><dt>Client</dt><dd>{unit.internet_reference || '—'}</dd></div>
    <div className="uo-billing-row uo-billing-pair">
      <dt>Amount</dt><dd>{fee(unit.internet_cost)}</dd>
      <dt>Deadline</dt><dd>{unit.internet_deadline ?? '—'}</dd>
    </div>
    <div><dt>Reference</dt><dd>{unit.internet_pago || '—'}</dd></div>
  </dl>;
}

function WaterDetails({ unit }) {
  return <dl>
    <div className="uo-billing-row uo-billing-pair">
      <dt>Reference</dt><dd>{unit.water_reference || '—'}</dd>
      <dt>Deadline</dt><dd>{unit.water_deadline ?? '—'}</dd>
    </div>
  </dl>;
}

const serviceDetails = { cfe: CfeDetails, hoa: HoaDetails, internet: InternetDetails, water: WaterDetails };

export function ConfigurationCards({ unit, edit, locked, children }) {
  const [expandedService, setExpandedService] = useState(null);
  const services = Object.entries(serviceLabels)
    .map(([key, label]) => ({ key, label, Details: serviceDetails[key], pays: unit[key] === true || unit[key] === 1 }))
    .sort((a, b) => Number(b.pays) - Number(a.pays) || a.label.localeCompare(b.label));
  return <div className="uo-settings">
    <Card title="Unit Information" icon={HomeOutlined} locked={locked} edit={() => edit('identity')} rows={[
      ['Unit name', unit.unit_name], ['City', unit.city], ['Condominium', unit.condo_name],
      ['Unit number', unit.unit_number], ['Floor', unit.unit_floor], ['Status', <Status value={unit.status} />], ['Internal ID', unit.id],
    ]} />
    <Card title="Management & Financial" icon={AccountBalanceWalletOutlined} locked={locked} edit={() => edit('management')} rows={[
      ['Client', unit.client_name], ['Management start', managementDate(unit.date_started)],
      ['Management end', managementDate(unit.date_ended)], ['Payment type', unit.payment_type],
        ['Cleaning fee', fee(unit.cleaning_fee)], ['Linens fee', fee(unit.linens_fee)], ['CC email', unit.cc_email],
    ]} />
    <AccessCard key={unit.id} unit={unit} edit={edit} locked={locked} />
    <Card title="Services" icon={BoltOutlined} locked={locked} edit={() => edit('services')}>
      <ul className="uo-services">
        {services.map(({ key, label, pays, Details }) => <li key={key} data-paid={pays}>
          {pays ? <CheckCircleOutline color="success" titleAccess="HausIn pays" />
            : <CancelOutlined color="error" titleAccess="HausIn does not pay" />}
          {Details && pays ? <details open={expandedService === key}>
            <summary onClick={event => {
              event.preventDefault();
              setExpandedService(current => current === key ? null : key);
            }}>{label}<ChevronRight /></summary>
            <Details unit={unit} />
          </details> : <span>{label}</span>}
        </li>)}
      </ul>
    </Card>
    <div className="uo-layout-row">{children}</div>
    <Card title="Internal Notes" icon={NotesOutlined} locked={locked} edit={() => edit('notes')}>
      <div className="uo-notes">{unit.notes?.trim() || 'No internal notes.'}</div>
    </Card>
  </div>;
}
