export const SHUTTLE_NOTES = '👤 (X pax) ; 📱 ; ✈️ ; 🕐\nStatus:';
const directionLine = /^🔄 (Llegada|Salida)[ \t]*$/m;

export function direction(notes) {
  return notes?.match(directionLine)?.[1] || '';
}

export function withDirection(notes, value) {
  let body = notes.replace(directionLine, '').trimEnd();
  if (value === 'Salida' && !body.split(/status\s*:/i)[0].includes('⏰')) {
    const pickup = '⏰ Recogida: ';
    body = /^Status:/im.test(body)
      ? body.replace(/^Status:/im, pickup + '\n$&')
      : body + '\n' + pickup;
  } else if (value !== 'Salida') {
    body = body.replace(/^⏰ Recogida:[ \t]*(?:\n|$)/m, '').trimEnd();
  }
  if (value && !body.includes('💰')) body += '\n💰:';
  if (!value) body = body.replace(/^💰:[ \t]*$/m, '').trimEnd();
  return value ? body + '\n🔄 ' + value : body;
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
  // Only marked values before Status belong in the driver's message.
  const fields = notes.split(/status\s*:|💰/i)[0].split(/[;\n]/).map(part => part.trim());
  const details = ['✈', '🕐', '👤', '📱'].map(icon => fields.find(part => part.startsWith(icon)));
  if (details.some(value => !value)) return null;
  const [flight, time, passengers, phone] = details;
  const pickup = fields.find(part => part.startsWith('⏰'));
  if (!arrival && (!pickup || !/\d/.test(pickup))) return null;
  return [
    `🚐 *${route}*`,
    '📅 ' + scheduledDate.split('-').reverse().join('-'),
    arrival && flight,
    arrival ? time : pickup,
    passengers,
    phone,
    '🚪 ' + unit.name,
    unit.googleMaps && '📍 ' + unit.googleMaps,
    !arrival && flight + ' ; ' + time,
  ].filter(Boolean).join('\n');
}
