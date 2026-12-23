import { shuttleSummary, shuttleMessage, withDirection } from './shuttleMessage';

test('departure reverses the route, keeps the guest details and omits missing maps', () => {
  const notes = '👤 (2 pax) ; 📱 555 ; ✈️ AB123 ; 🕐 12:00\nStatus: private\n💰: 800';
  const job = { notes, unit: { city: 'Tulum', name: 'Unit 2' }, scheduledDate: '2026-12-01' };
  expect(shuttleMessage(job)).toBeNull();
  job.notes = withDirection(withDirection(notes, 'Llegada'), 'Salida');
  expect(shuttleMessage(job)).toContain('⏰ Recogida: ?');
  expect(withDirection(job.notes, '')).toBe(notes);
  job.notes = job.notes.replace('⏰ Recogida: ', '⏰ Recogida: 08:30');
  expect(job.notes).toContain('💰: 800\n🔄 Salida');
  const lines = [
    '🚐 *Tulum -> Aeropuerto*', '📅 01-12-2026', '⏰ Recogida: 08:30', '👤 (2 pax)', '📱 555', '🚪 Unit 2',
  ];
  expect(shuttleMessage(job)).toBe([...lines, '✈️ AB123 ; 🕐 12:00'].join('\n'));
  job.unit.googleMaps = 'https://example.org/map';
  expect(shuttleMessage(job)).toBe([...lines, '📍 https://example.org/map', '✈️ AB123 ; 🕐 12:00'].join('\n'));
});

test('new shuttle notes keep status last and WhatsApp uses only driver details', () => {
  const details = '👤 Carlotta (2 pax) ; 📱 555; ✈️ UX63; 🕐 15:20';
  const arrival = withDirection(details + '\nStatus: Confirmado', 'Llegada');
  expect(arrival).toBe(details + '\n💰:\n🔄 Llegada\nStatus: Confirmado');
  expect(shuttleSummary(arrival)).toEqual({ main: 'Carlotta (2 pax) · Llegada', sub: '15:20 · Status: Confirmado' });
  const empty = withDirection(arrival, 'Salida');
  expect(shuttleSummary(empty).sub).toBe('— · Status: Confirmado');
  const departure = empty.replace('Recogida: ', 'Recogida: 09:30').replace('💰:', '💰: 1400');
  expect(shuttleSummary(departure)).toEqual({ main: 'Carlotta (2 pax) · Recogida', sub: '09:30 · Status: Confirmado' });
  const job = { notes: departure, unit: { city: 'Tulum', name: 'Unit 2' }, scheduledDate: '2026-12-01' };
  expect(shuttleMessage(job)).toBe([
    '🚐 *Tulum -> Aeropuerto*', '📅 01-12-2026', '⏰ Recogida: 09:30', '👤 Carlotta (2 pax)',
    '📱 555', '🚪 Unit 2', '✈️ UX63 ; 🕐 15:20',
  ].join('\n'));
  expect(shuttleSummary(details + '\nStatus: Confirmado\n💰: 1400\n⏰ Recogida: 09:30\n🔄 Salida')).toEqual(shuttleSummary(departure));
  expect(shuttleSummary('Unstructured note')).toBeNull();
});

const tripJob = { unit: { city: 'Tulum', name: 'Unit B' }, scheduledDate: '2027-01-02' };

test.each([
  ['⏰ Recogida: 08:30', '08:30'],
  ['⏰ Recogida:  ', '?'],
  ['', '?'],
  ['⏰ Recogida: Pendiente', 'Pendiente'],
])('copies a departure with pickup after internal fields: %s', (pickup, expected) => {
  const notes = ['🔄 Salida', 'Status: private', '📱 555; 🕐 12:00', '💰: 1400', pickup, '✈️ AB123; 👤 Ana (2 pax)'].join('\n');
  expect(shuttleMessage({ ...tripJob, notes })).toBe([
    '🚐 *Tulum -> Aeropuerto*', '📅 02-01-2027', '⏰ Recogida: ' + expected,
    '👤 Ana (2 pax)', '📱 555', '🚪 Unit B', '✈️ AB123 ; 🕐 12:00',
  ].join('\n'));
});

test('arrival uses marked details in any order and excludes internal fields', () => {
  const notes = '💰: 1400\n🔄 Llegada\n🕐 09:30; Status: private; 👤 Ana (2 pax)\n✈️ AB123; 📱 555';
  expect(shuttleSummary(notes).sub).toBe('09:30 · Status: private');
  expect(shuttleMessage({ ...tripJob, notes })).toBe([
    '🚐 *Aeropuerto -> Tulum*', '📅 02-01-2027', '✈️ AB123', '🕐 09:30',
    '👤 Ana (2 pax)', '📱 555', '🚪 Unit B',
  ].join('\n'));
  expect(shuttleMessage({ ...tripJob, notes, unit: {} })).toBeNull();
});
