import { HomeIcon, BriefcaseIcon, EnvelopeIcon, BoltIcon, WifiIcon, FireIcon, BanknotesIcon, BellIcon, CalendarDaysIcon, CurrencyDollarIcon, PencilSquareIcon, SparklesIcon, StarIcon, WrenchScrewdriverIcon } from '@heroicons/react/24/outline';

const TYPES = {
  gignet_invoice: { Icon: WifiIcon },
  cfe_invoice: { Icon: BoltIcon },
  totalplay_statement: { Icon: WifiIcon },
  gas_receipt: { Icon: FireIcon },
  front_desk_booking: { Icon: CalendarDaysIcon, title: 'New Booking' },
  payment_received: { Icon: CurrencyDollarIcon },
  money_sent: { Icon: BanknotesIcon, title: 'Airbnb — Money Sent' },
  review_received: { Icon: PencilSquareIcon, title: 'Guest wrote a review' },
  review_published: { Icon: StarIcon, title: 'New Review' },
  service_job_completed: { Icon: WrenchScrewdriverIcon, title: 'Service job completed' },
  cleaning_completed: { Icon: SparklesIcon, title: 'Cleaning completed' },
  reservation_change_requested: { Icon: CalendarDaysIcon, title: 'Reservation change requested' },
  reservation_confirmed: { Icon: CalendarDaysIcon, title: 'Reservation confirmed' },
};

export function bookingGuest(name) {
  const names = name?.replace(/\s+\([^()]*\)$/, '').trim().split(/\s+/);
  return names?.length > 1 ? names[0] + ' ' + names.at(-1) : names?.[0] || '[nombre]';
}

export function notificationPresentation(item) {
  if (item.notification_type === 'website_inquiry') {
    const kind = item.payload?.kind;
    const Icon = kind === 'proposal' ? HomeIcon : kind === 'broker' ? BriefcaseIcon : EnvelopeIcon;
    return { Icon, key: 'website_inquiry', title: item.title };
  }
  if (['totalplay_statement', 'gignet_invoice'].includes(item.notification_type)) {
    const provider = item.notification_type === 'totalplay_statement' ? 'Totalplay' : 'GigNet';
    const suffix = ' · ' + provider;
    const title = item.title?.endsWith(suffix) ? provider + ' · ' + item.title.slice(0, -suffix.length) : item.title;
    const date = item.payload?.due_date;
    const deadline = date ? date.slice(8, 10) + '/' + date.slice(5, 7) : '—';
    return { ...TYPES[item.notification_type], key: item.notification_type, title,
      bill: { amount: item.payload?.amount_label, due: 'Due: ' + deadline } };
  }
  if (item.notification_type === 'front_desk_booking') {
    const unit = item.payload?.unit_name;
    const graph = item.payload?.xifra_graph;
    const automated = graph || item.payload?.xifra_mailpit;
    const sent = automated && item.payload.deliveries?.length > 0 && item.title === (graph ? 'Xifra · Accepted' : 'Xifra · Sent to Mailpit');
    const status = !automated ? null : sent ? (graph ? 'Email accepted by Microsoft' : 'Email sent to Mailpit')
      : item.title === 'Xifra · Check delivery' ? 'Check email delivery'
      : item.title === 'Xifra · Review guest details' ? 'Review guest details'
      : item.title === 'Xifra · Skipped' ? 'Email skipped' : 'Email pending';
    return { key: item.notification_type, Icon: automated ? EnvelopeIcon : CalendarDaysIcon, status, sent,
      title: unit ? 'New Booking · ' + unit : 'New Booking' };
  }
  const known = Object.prototype.hasOwnProperty.call(TYPES, item.notification_type);
  return known ? { title: item.title, ...TYPES[item.notification_type], key: item.notification_type }
    : { Icon: BellIcon, title: item.title || 'New notification', key: 'default' };
}

export function notificationActionUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function notificationAction(item) {
  const type = item.notification_type;
  if (type === 'website_inquiry' || type === 'front_desk_booking' || type === 'software_expense') return null;
  const href = notificationActionUrl(item.action_url);
  if (!href) return null;
  if (type === 'gignet_invoice' && (item.source !== 'gignet'
    || !/^https:\/\/u111759153\.ct\.sendgrid\.net\/ls\/click\?upn=[A-Za-z0-9._-]{1,1900}$/.test(href))) return null;
  if (type === 'cfe_invoice' && (item.source !== 'cfe'
    || !href.startsWith('https://app.cfe.mx/Aplicaciones/OTROS/ConfirmacionAccesoServicios/DescargaFacturas.aspx?')
    || new URL(href).searchParams.get('ta') !== '1')) return null;
  if (type === 'totalplay_statement' && (item.source !== 'totalplay'
    || !/^https:\/\/click\.campaign\.totalplay\.com\.mx\/\?qs=[A-Za-z0-9_-]{1,1900}$/.test(href))) return null;
  const label = ['review_received', 'reservation_change_requested'].includes(type) ? 'Review'
    : ['review_published', 'money_sent', 'payment_received'].includes(type) ? 'View'
    : item.action_label || 'Open';
  return { href, label };
}

export function notificationActions(item) {
  const primary = notificationAction(item);
  if (!primary) return [];
  if (item.notification_type !== 'gas_receipt') return [primary];

  const base = 'https://www.cancungas.com/gas_ferozo/';
  const prefix = base + 'recibo_buscar_vista_impresion.php?id=';
  const id = primary.href.slice(prefix.length);
  if (item.source !== 'cancun_gas' || !primary.href.startsWith(prefix) || !/^[0-9]{1,20}$/.test(id)) return [];
  const payment = base + 'zona_clientes/welcome_correo.php?id_recibo=' + id;
  const href = item.payload?.payment_url;
  // Preserve the supplier's HTTP link only for this exact path and matching receipt.
  if (href !== payment && href !== payment.replace('https:', 'http:')) return [primary];
  return [primary, { href, label: 'Pay receipt' }];
}
