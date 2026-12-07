const credential = value => String(value ?? '').trim() ? String(value) : '';
const clean = (value) => String(value ?? '').trim();

export function normalizeUnit(row) {
  return {
    id: row?.id,
    unitName: clean(row?.unit_name) || 'Unidad',
    city: clean(row?.city),
    status: clean(row?.status),
    unitNumber: clean(row?.unit_number),
    unitFloor: clean(row?.unit_floor),
    accessType: clean(row?.access_type),
    accessCode: credential(row?.access_code),
    wifiName: credential(row?.wifi_name),
    wifiPassword: credential(row?.wifi_password),
    condoName: clean(row?.condo_name),
    condoDoorCode: credential(row?.condo_door_code),
    condoGoogleMaps: clean(row?.condo_google_maps),
  };
}

export function getSafeUrl(value) {
  try {
    const url = new URL(clean(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch (error) {
    return '';
  }
}

// WhatsApp uses single asterisks around bold labels. Empty values
// are omitted instead of leaving blank labels.
export function buildWhatsappText(unit, language = 'es') {
  const labels = language === 'en'
    ? { apartment: 'Apartment', floor: 'Floor', access: 'Access', code: 'Code', building: 'Building code', wifi: 'Wi-Fi' }
    : { apartment: 'Departamento', floor: 'Piso', access: 'Acceso', code: 'Codigo', building: 'Codigo Edificio', wifi: 'Wifi' };
  const groups = [
    [
      unit.condoName && `*Condo:* ${unit.condoName}`,
      getSafeUrl(unit.condoGoogleMaps) && `📍 ${getSafeUrl(unit.condoGoogleMaps)}`,
    ],
    [
      unit.unitNumber && `*${labels.apartment}:* ${unit.unitNumber}`,
      unit.unitFloor && `*${labels.floor}:* ${unit.unitFloor}`,
      unit.accessType && `*${labels.access}:* ${unit.accessType}`,
      unit.accessCode && `*${labels.code}:* ${unit.accessCode}`,
      unit.condoDoorCode && `*${labels.building}:* ${unit.condoDoorCode}`,
    ],
    [
      unit.wifiName && `*${labels.wifi}:* ${unit.wifiName}`,
      unit.wifiPassword && `*Password:* ${unit.wifiPassword}`,
    ],
  ];

  return groups
    .map((lines) => lines.filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}

export function buildWifiText(unit, language) {
  const english = language === 'en';
  const fields = [
    unit.wifiName && `*${english ? 'Network' : 'Red'}:* ${unit.wifiName}`,
    unit.wifiPassword && `*${english ? 'Password' : 'Contraseña'}:* ${unit.wifiPassword}`,
  ].filter(Boolean);
  const title = english ? 'Wi-Fi information' : 'Información de Wi-Fi';
  return fields.length ? `*${title}*\n\n${fields.join('\n')}` : '';
}

export async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  const previous = document.activeElement;
  try {
    input.select();
    if (!document.execCommand('copy')) throw new Error('Copy failed');
  } finally {
    input.remove();
    previous?.focus?.({ preventScroll: true });
  }
}
