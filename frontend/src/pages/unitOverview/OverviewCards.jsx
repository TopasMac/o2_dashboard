import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, IconButton } from '@mui/material';
import {
  AccountBalanceWalletOutlined, BoltOutlined, CancelOutlined, CheckCircleOutline, ChevronRight, EditOutlined, HomeOutlined,
  LockOutlined, NotesOutlined, PlaceOutlined,
} from '@mui/icons-material';
import CopyValue from './CopyValue';
import UnitThumbnail, { unitThumbnail } from './UnitThumbnail';
import { blank, fieldValue, missingPhotoAreas } from './completion';
import MapPreview, { mapUrl } from '../MapPreview';
import api from '../../api';
import { managementDate, serviceLabels } from './UnitCardDialog';
import { assignedParking, unitType } from './Rooms';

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
    {rows && <dl>{rows.map(([label, value, optional]) => <div key={label}>
      <dt>{label}</dt><dd>{fieldValue(value, optional)}</dd>
    </div>)}</dl>}
    {children}
  </section>;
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
  const copyable = (label, value, optional, truncate) => [label, blank(value) ? null : <CopyValue label={label} value={value} truncate={truncate} />, optional];
  return <Card title="Access & Connectivity" icon={LockOutlined} locked={locked} edit={() => edit('access')} rows={access && [
    ['Access type', access.access_type], copyable('Access code', access.access_code),
    copyable('Backup lockbox', access.backup_lockbox, true), copyable('Building code (condo)', access.door_code, !unit.condo_name),
    copyable('Common area code', access.common_area_code, true, true),
    ['Wi-Fi name', access.wifi_name], copyable('Wi-Fi password', access.wifi_password, false, true),
  ]}>
    {access === null && 'Loading access details…'}
    {access === false && <Alert severity="error">Unable to load access details.</Alert>}
  </Card>;
}

const fee = n => blank(n) ? null : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function assignedBeds(plan) {
  const counts = new Map();
  for (const room of plan.rooms) {
    for (const [type, quantity] of Object.entries(room.beds)) {
      if (quantity > 0) counts.set(type, (counts.get(type) || 0) + Number(quantity));
    }
  }
  return Array.from(counts, ([type, count]) => count + ' ' + (plan.bedTypes[type] || type)).join('; ') || 'None';
}

function ownerName(name) {
  const parts = name?.trim().split(/\s+/);
  return parts?.length > 2 ? parts[0] + ' ' + parts[parts.length - 1] : name;
}

export function Summary({ unit, calendarBadge, plan, library, viewAll, viewTour }) {
  const pin = library?.data?.condoLocation;
  const condoId = library?.data?.condoId;
  const condoName = unit.condo_name?.trim().replace(/(?:\s+Condo)?$/i, ' Condo');
  const layout = plan?.revision ? plan.configuration?.layout : null;
  const parking = {
    none: 'No',
    firstCome: <span style={{ whiteSpace: 'nowrap' }}>First come</span>,
    assigned: ['No', 'Yes'][assignedParking(layout, unit.parking)],
  };
  const parkingMode = library?.data?.condoParking;
  const columns = [[
    ['Unit name', unit.unit_name],
    ['Owner', ownerName(unit.client_name)],
    ['Started', managementDate(unit.date_started)],
    ['Unit type', layout ? unitType(layout.bedroom) : unit.type],
    ['Guest capacity', layout ? layout.pax : unit.pax],
    ['Parking', parkingMode ? parking[parkingMode] : unit.parking],
  ], [
    ['Bedrooms', layout ? layout.bedroom : unit.type === 'Studio' ? 0 : unit.type?.match(/^(\d+) Bdr/i)?.[1]],
    ['Bathrooms', layout ? layout.bathroom : unit.baths],
    ...(layout?.half_bath > 0 ? [['Half-bathrooms', layout.half_bath]] : []),
    ['Beds assigned', layout ? assignedBeds(plan) : unit.beds],
    ['Outdoor space', { balcony: 'Balcony', terrace: 'Terrace', patio: 'Patio', both: 'Balcony and terrace', none: 'None' }[layout?.outdoor]],
    ['Office', { 0: 'No', 1: 'Office', 2: 'Office Area' }[layout?.office]],
    ['Laundry Machine', { 0: 'No', 1: 'Yes' }[layout?.laundry]],
    ...(library?.data?.sharedLaundry ? [['Shared Laundry Room', 'Yes']] : []),
  ]];
  const hasPhoto = !!unitThumbnail(library?.data);
  const missing = plan ? missingPhotoAreas(plan.revision ? plan.rooms : [], library?.data).size : 0;
  const warning = missing > 0 && <button type="button" className="uo-photo-warning" onClick={viewTour}>
    <span>{missing} {missing === 1 ? 'area' : 'areas'} missing photos</span> View details →
  </button>;
  return <div className="uo-summary" data-photo={hasPhoto} data-map={!!pin}>
    {hasPhoto ? <div className="uo-feature-stack">
      <UnitThumbnail library={library} viewAll={viewAll} />
      {warning}
    </div> : warning}
    <Card title="Unit Information" icon={HomeOutlined}>
      <div className="uo-info-columns">
        {columns.map((column, i) => <dl key={i}>
          {column.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value == null || value === '' ? '—' : value}</dd></div>)}
        </dl>)}
      </div>
      <div className="uo-info-status">Status <Status value={unit.status} />{calendarBadge}</div>
    </Card>
    {pin && <Card title="Location" icon={PlaceOutlined}
      action={<a href={mapUrl(pin)} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>}>
      <MapPreview pin={pin} />
      <div className="uo-location-caption">
        <PlaceOutlined fontSize="small" />
        <div>
          <strong>{unit.city}</strong><br />
          {condoId && condoName ? <Link to={`/condos/${condoId}/overview`}>{condoName}</Link> : condoName}
        </div>
      </div>
    </Card>}
  </div>;
}

function CfeDetails({ unit }) {
  return <dl>
    <div><dt>Account holder</dt><dd>{fieldValue(unit.cfe_name)}</dd></div>
    <div><dt>Reference</dt><dd>{fieldValue(unit.cfe_reference)}</dd></div>
    <div className="uo-billing-row">
      <dt>Period</dt><dd>{fieldValue(unit.cfe_period)}</dd>
      <dt>Day</dt><dd>{fieldValue(unit.cfe_payment_day)}</dd>
      <dt>Starting month</dt><dd>{fieldValue(unit.cfe_starting_month, unit.cfe_period !== 'BiMonthly')}</dd>
    </div>
  </dl>;
}

function HoaDetails({ unit }) {
  return <dl>
    <div><dt>Amount</dt><dd>{fieldValue(fee(unit.hoa_amount))}</dd></div>
    <div className="uo-billing-row uo-billing-pair">
      <dt>Bank</dt><dd>{fieldValue(unit.hoa_bank)}</dd>
      <dt>Holder</dt><dd>{fieldValue(unit.hoa_account_name)}</dd>
    </div>
    <div><dt>CLABE</dt><dd>{fieldValue(unit.hoa_account_nr)}</dd></div>
  </dl>;
}

function InternetDetails({ unit }) {
  return <dl>
    <div><dt>ISP</dt><dd>{fieldValue(unit.internet_isp)}</dd></div>
    <div><dt>Client</dt><dd>{fieldValue(unit.internet_reference)}</dd></div>
    <div className="uo-billing-row uo-billing-pair">
      <dt>Amount</dt><dd>{fieldValue(fee(unit.internet_cost))}</dd>
      <dt>Deadline</dt><dd>{fieldValue(unit.internet_deadline)}</dd>
    </div>
    <div><dt>Reference</dt><dd>{fieldValue(unit.internet_pago)}</dd></div>
  </dl>;
}

function WaterDetails({ unit }) {
  return <dl>
    <div className="uo-billing-row uo-billing-pair">
      <dt>Reference</dt><dd>{fieldValue(unit.water_reference)}</dd>
      <dt>Deadline</dt><dd>{fieldValue(unit.water_deadline)}</dd>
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
      ['Unit number', unit.unit_number], ['Floor', unit.unit_floor], ['Status', blank(unit.status) ? null : <Status value={unit.status} />], ['Internal ID', unit.id],
    ]} />
    <Card title="Management & Financial" icon={AccountBalanceWalletOutlined} locked={locked} edit={() => edit('management')} rows={[
      ['Client', unit.client_name], ['Management start', managementDate(unit.date_started)],
      ...(unit.date_ended ? [['Management end', managementDate(unit.date_ended)]] : []),
        ['Cleaning fee', fee(unit.cleaning_fee)], ['Linens fee', fee(unit.linens_fee)], ['CC email', unit.cc_email, true],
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
    <div className={process.env.NODE_ENV !== 'production' ? 'uo-layout-row uo-with-amenities' : 'uo-layout-row'}>
      {children}
      <Card title="Internal Notes" icon={NotesOutlined} locked={locked} edit={() => edit('notes')}>
        <div className="uo-notes">{unit.notes?.trim() || 'No internal notes.'}</div>
      </Card>
    </div>
  </div>;
}
