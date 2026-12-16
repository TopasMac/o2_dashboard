import { shuttleMessage, withDirection } from './shuttleMessage';

test('departure reverses the route, keeps the guest details and omits missing maps', () => {
  const notes = '👤 (2 pax) ; 📱 555 ; ✈️ AB123 ; 🕐 12:00\nStatus: private\n💰: 800';
  const job = { notes, unit: { city: 'Tulum', name: 'Unit 2' }, scheduledDate: '2026-12-01' };
  expect(shuttleMessage(job)).toBeNull();
  job.notes = withDirection(withDirection(notes, 'Llegada'), 'Salida');
  expect(shuttleMessage(job)).toBeNull();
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
