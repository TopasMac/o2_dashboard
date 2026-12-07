export function isMobileHost(hostname = window.location.hostname) {
  return hostname.toLowerCase() === 'app.myhausin.com';
}

export function mobilePath(path, hostname = window.location.hostname) {
  if (isMobileHost(hostname)) return path;
  if (path === '/login') return '/m/login';
  return path === '/' ? '/m/v2' : `/m/v2${path}`;
}

// Only published page paths may be restored after login.
export function mobilePage(target) {
  if (!target) return null;
  const [pathname] = target.split(/[?#]/);
  const path = pathname.replace(/\/$/, '').replace(/^\/m\/v2(?=\/|$)/, '') || '/';
  if (!['/', '/calendar', '/cleanings', '/units'].includes(path)) return null;
  return { path, suffix: target.slice(pathname.length) };
}
