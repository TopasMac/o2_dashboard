export const SHUTTLE_NOTES = '👤 (X pax) ; 📱 ; ✈️ ; 🕐\nStatus:';
const directionLine = /^🔄 (Llegada|Salida)[ \t]*$/m;

export function direction(notes) {
  return notes?.match(directionLine)?.[1] || '';
}

export function withDirection(notes, value) {
  const lines = notes.split(/\r?\n/).filter(line => !directionLine.test(line));
  const insertBefore = (pattern, ...extra) => {
    const index = lines.findIndex(line => pattern.test(line));
    lines.splice(index < 0 ? lines.length : index, 0, ...extra);
  };
  if (value === 'Salida' && !lines.some(line => line.includes('⏰'))) {
    insertBefore(/^(Status:|💰)/i, '⏰ Recogida: ');
  }
  if (!value) {
    return lines.filter(line => !/^💰:\s*$/.test(line) && !/^⏰ Recogida:\s*$/.test(line)).join('\n').trimEnd();
  }
  const price = lines.findIndex(line => line.includes('💰'));
  if (price < 0) {
    insertBefore(/^Status:/i, '💰:', '🔄 ' + value);
  } else {
    lines.splice(price + 1, 0, '🔄 ' + value);
  }
  return lines.filter(line => value === 'Salida' || !/^⏰ Recogida:\s*$/.test(line)).join('\n');
}

export function shuttleDetails(notes) {
  const trip = direction(notes);
  const guest = notes?.match(/👤([^;\r\n]*?\([^;\r\n()]*pax\))/i)?.[1]?.trim();
  if (!trip || !guest) return null;
  const arrival = trip === 'Llegada';
  const time = notes.match(arrival ? /🕐([^;\r\n]*)/ : /⏰[ \t]*(?:Recogida[ \t]*:)?([^;\r\n]*)/i)?.[1]?.trim();
  const status = notes.match(/(?:^|;)[ \t]*Status[ \t]*:([^;\r\n]*)/im)?.[1]?.trim();
  const phone = notes.match(/📱([^;\r\n]*)/)?.[1]?.trim();
  return { guest, arrival, phone: phone || '—', time: time || '—', status: status || '—' };
}

export function shuttleSummary(notes) {
  const details = shuttleDetails(notes);
  if (!details) return null;
  const { guest, arrival, time, status } = details;
  return {
    main: guest + ' · ' + (arrival ? 'Llegada' : 'Recogida'),
    sub: time + ' · Status: ' + status,
  };
}

export function shuttleRoute(unit, trip) {
  if (!trip || !unit?.city) return '';
  const city = unit.city === 'Playa del Carmen' ? 'Playa' : unit.city;
  return trip === 'Llegada' ? 'Aeropuerto -> ' + city : city + ' -> Aeropuerto';
}

export function shuttleMessage({ notes, unit, scheduledDate }) {
  const trip = direction(notes);
  const route = shuttleRoute(unit, trip);
  if (!route) return null;
  const arrival = trip === 'Llegada';
  // Read only driver fields, even when internal notes precede them.
  const fields = notes.split(/[;\r\n]/).map(part => part.split(/status\s*:|💰/i)[0].trim());
  const marked = icon => fields.find(part => part.startsWith(icon));
  const flight = marked('✈');
  const time = marked('🕐');
  const passengers = marked('👤');
  const phone = marked('📱');
  const pickup = marked('⏰')?.replace(/^⏰\s*(?:Recogida\s*:?)?\s*/i, '').trim();
  return [
    `🚐 *${route}*`,
    '📅 ' + scheduledDate.split('-').reverse().join('-'),
    arrival && flight,
    arrival ? time : '⏰ Recogida: ' + (pickup || '?'),
    passengers,
    phone,
    '🚪 ' + unit.name,
    unit.googleMaps && '📍 ' + unit.googleMaps,
    !arrival && [flight, time].filter(Boolean).join(' ; '),
  ].filter(Boolean).join('\n');
}
