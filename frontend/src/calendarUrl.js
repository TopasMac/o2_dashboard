export function calendarUrl(path, origin = window.location.origin) {
  if (!/^\/ical\/export\/unit\/\d+\.ics\?token=.+$/.test(path)) throw new Error('Invalid calendar link');
  const host = origin === 'https://dashboard.owners2.com' ? 'https://dashboard.myhausin.com' : origin;
  return new URL(path, host).href;
}
