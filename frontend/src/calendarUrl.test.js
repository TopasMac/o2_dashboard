import { calendarUrl } from './calendarUrl';

test('calendar links use HausIn on either hosted dashboard and stay local in development', () => {
  const path = '/ical/export/unit/42.ics?token=a%2Bb';
  for (const origin of ['https://dashboard.owners2.com', 'https://dashboard.myhausin.com']) {
    expect(calendarUrl(path, origin)).toBe('https://dashboard.myhausin.com' + path);
  }
  expect(calendarUrl(path, 'http://localhost:3001')).toBe('http://localhost:3001' + path);
  expect(() => calendarUrl('//example.invalid', 'https://dashboard.owners2.com')).toThrow();
});
