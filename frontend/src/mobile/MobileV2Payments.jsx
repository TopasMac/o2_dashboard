import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppsRounded from '@mui/icons-material/AppsRounded';
import ArrowBack from '@mui/icons-material/ArrowBack';
import ContentCopy from '@mui/icons-material/ContentCopy';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import { SERVICE_ALERT_STYLES, DEADLINE_PILL_STYLES } from '../components/cards/serviceAlertStyles';
import { copyText } from './unitsModel';
import Refresh from '@mui/icons-material/Refresh';
import { useTheme } from '@mui/material/styles';
import { mobilePath } from './mobileRoutes';
import { useResumeRefresh } from './agendaData';
import useMobilePayments from './useMobilePayments';
import './MobileV2Home.css';

const filters = [
  { label: 'All', icon: AppsRounded, color: 'var(--agenda-teal)' },
  { label: 'Internet', ...SERVICE_ALERT_STYLES.Internet },
  { label: 'CFE', ...SERVICE_ALERT_STYLES.CFE },
  { label: 'Agua', ...SERVICE_ALERT_STYLES.Water },
  { label: 'HOA', ...SERVICE_ALERT_STYLES.HOA },
];

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export default function MobileV2Payments() {
  const colors = useTheme().hausin.colors;
  const [version, setVersion] = useState(0);
  const [service, setService] = useState('All');
  const { items: payments, loading, error, retryStates } = useMobilePayments(version);
  const items = service === 'All' ? payments : payments?.filter(item => item.service === service);
  const refresh = useCallback(() => {
    setVersion(v => v + 1);
    retryStates();
  }, [retryStates]);
  useResumeRefresh(refresh);

  return <div className="admin-agenda compact-top" style={{ '--agenda-teal': colors.primaryTeal, '--agenda-border': colors.border }}>
    <section className="agenda-card mobile-payments">
      <header>
        <Link to={mobilePath('/')} aria-label="Volver a Inicio"><ArrowBack /></Link>
        <h1>Pagos{items && ` (${items.length})`}</h1>
        <button aria-label="Actualizar pagos" disabled={loading} onClick={refresh}><Refresh /></button>
      </header>
      <div className="payment-filters" role="group" aria-label="Filtrar pagos por servicio">
        {filters.map(({ label, icon: Icon, color }) => (
          <button key={label} type="button" aria-pressed={service === label} onClick={() => setService(label)}>
            <Icon fontSize="small" style={{ color: service === label ? 'inherit' : color }} />
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert">No se pudieron actualizar los pagos. Intenta de nuevo.</p>}
      {loading && !items && <p role="status">Cargando pagos…</p>}
      {items?.length === 0 && <p>Sin pagos vencidos ni por vencer en los próximos 7 días.</p>}
      {!!items?.length && <ul>{items.map(item => <PaymentRow key={item.id} item={item} />)}</ul>}
    </section>
  </div>;
}

function PaymentReference({ value, unit }) {
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    try {
      await copyText(value);
      setFeedback('Copiada');
    } catch {
      setFeedback('No se pudo copiar. Selecciona la referencia para copiarla.');
    }
  }

  const display = value.replace(/^(\d{2})(\d{5})(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3 $4 $5');
  return <>
    <div className="payment-reference">
      <strong>{display}</strong>
      <button type="button" aria-label={`Copiar referencia de pago de ${unit}`} onClick={copy}>
        <ContentCopy fontSize="small" />
      </button>
    </div>
    <div role="status">{feedback}</div>
  </>;
}

function PaymentRow({ item }) {
  const internet = item.service === 'Internet';
  const reference = String(item.paymentReference ?? '').replace(/\s/g, '');
  const { color, icon: Icon } = SERVICE_ALERT_STYLES[item.service === 'Agua' ? 'Water' : item.service]
    || { color: '#1E6F68', icon: PaymentsOutlined };
  const pill = DEADLINE_PILL_STYLES[item.deadlineState];
  return <li>
    <div className="payment-heading">
      <span style={{ color, backgroundColor: `${color}18` }}><Icon fontSize="inherit" titleAccess={item.service} /></span>
      {internet && item.amount != null
        ? <div><strong>{item.unitName}</strong> · {money.format(item.amount)}</div>
        : <strong>{item.unitName}</strong>}
      <time dateTime={item.dueDate} style={{ color: pill.color, background: pill.background, borderColor: pill.border }}>
        {item.deadlineLabel}
      </time>
    </div>
    <div className="payment-details">
      {internet && reference && <PaymentReference key={reference} value={reference} unit={item.unitName} />}
      {internet && !reference && item.serviceReference && <div>Referencia de servicio: {item.serviceReference}</div>}
      {!internet && item.detail && (item.service === 'CFE'
        ? <strong className="cfe-reference">{item.serviceReference}</strong>
        : <div>{item.detail}</div>)}
      {!internet && item.amount != null && <div>Monto: {money.format(item.amount)}</div>}
    </div>
  </li>;
}
