import { isMobileHost, mobilePage } from '../mobile/mobileRoutes';

// Compare the hashed CRA entry assets in the last file published by a release.
// Ignore dynamically loaded chunks and development builds without content hashes.
function entryAssets(root) {
  const script = root.querySelector('script[src*="/static/js/main."]')?.getAttribute('src');
  if (!/\/static\/js\/main\.[a-f0-9]+\.js$/.test(script)) return null;
  const style = root.querySelector('link[rel="stylesheet"][href*="/static/css/main."]')?.getAttribute('href');
  return JSON.stringify([script, style]);
}

const pendingKey = 'hausin.refresh.destination';
const attemptKey = 'hausin.refresh.attempt';
const navigate = url => window.location.replace(url);

async function publishedAssets(signal) {
  // CloudFront can ignore query strings. Retry an ordinary edge hit once,
  // then defer if the edge still hasn't checked the origin.
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch('/index.html?_hausinCheck=' + Date.now(), {
      mode: 'same-origin', cache: 'no-store', signal, redirect: 'error',
    });
    if (!response.ok) return null;
    const cache = response.headers?.get('x-cache');
    if (isMobileHost() && !cache) return null;
    if (cache && !/^(Miss|RefreshHit) from cloudfront$/i.test(cache)) {
      if (attempt || !/^Hit from cloudfront$/i.test(cache)) return null;
      await new Promise(resolve => setTimeout(resolve, 1500));
      continue;
    }
    const template = document.createElement('template');
    template.innerHTML = await response.text();
    return entryAssets(template.content);
  }
  return null;
}

export async function refreshAfterLogin(target, replace = navigate, safe = () => true) {
  let timeout;
  try {
    const current = entryAssets(document);
    const destination = new URL(target, window.location.origin);
    const token = localStorage.getItem('token');
    if (!token || !current || destination.origin !== window.location.origin) return false;
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 3000);
    const published = await publishedAssets(controller.signal);
    if (!published || published === current || !safe() || localStorage.getItem('token') !== token) return false;

    const now = Date.now();
    const previous = Number(sessionStorage.getItem(attemptKey));
    if (previous && Math.abs(now - previous) < 60000) return false;
    sessionStorage.setItem(attemptKey, String(now));
    // Use the same document as the probe, avoiding independently cached routes.
    // The destination stays in this tab, never in a public request parameter.
    sessionStorage.setItem(pendingKey, JSON.stringify({ id: String(now), url: destination.href }));
    replace(window.location.origin + '/index.html?_hausinRefresh=' + now);
    return true;
  } catch {
    // Offline, restricted storage and timeouts must never block sign-in.
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function restoreDestination() {
  const { pathname, search, origin } = window.location;
  const id = new URLSearchParams(search).get('_hausinRefresh');
  if (pathname !== '/index.html' || !id) return false;
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey));
    sessionStorage.removeItem(pendingKey);
    if (pending?.id === id && new URL(pending.url).origin === origin) {
      window.history.replaceState(window.history.state, '', pending.url);
    }
  } catch {
    // Leave normal router fallback in control when storage is unavailable.
  }
  return true;
}

// Install once before React Router reads the initial URL.
export function startAppRefresh(replace = navigate) {
  const restored = restoreDestination();
  if (!isMobileHost() && !navigator.standalone && !window.matchMedia?.('(display-mode: standalone)').matches) {
    return () => {};
  }
  let checking = false;
  let stopped = false;
  const edits = new WeakSet();
  const edited = event => {
    if (!event.target.closest?.('.agenda-calendar, .unit-selector')) edits.add(event.target);
  };
  const safe = () => {
    if (stopped || document.hidden) return false;
    const path = window.location.pathname;
    if (!mobilePage(path) || (!isMobileHost() && !path.startsWith('/m/v2'))) return false;
    // Include button-only edits, in-progress saves and blurred fields in drawers.
    const controls = 'form, [role="dialog"], .MuiModal-root, input, textarea, select, [contenteditable]';
    for (const element of document.querySelectorAll(controls)) {
      if (element.closest('.MuiModal-hidden')) continue;
      if (edits.has(element) || element.matches('form, [role="dialog"], .MuiModal-root')) return false;
    }
    return true;
  };
  const check = async () => {
    if (checking || !safe()) return;
    checking = true;
    const target = window.location.href;
    try {
      await refreshAfterLogin(target, replace, () => safe() && window.location.href === target);
    } finally {
      checking = false;
    }
  };
  const pageShow = event => { if (event.persisted) check(); };
  document.addEventListener('input', edited, true);
  document.addEventListener('change', edited, true);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', pageShow);
  if (!restored) check();
  return () => {
    stopped = true;
    document.removeEventListener('input', edited, true);
    document.removeEventListener('change', edited, true);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('pageshow', pageShow);
  };
}
