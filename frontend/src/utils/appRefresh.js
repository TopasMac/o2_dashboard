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
  // Retry once for a fresher edge response. A second hit can still carry
  // a published build newer than the one running on this device.
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch('/index.html?_hausinCheck=' + Date.now(), {
      mode: 'same-origin', cache: 'no-store', signal, redirect: 'error',
    });
    if (!response.ok) return null;
    const cache = response.headers?.get('x-cache');
    if (isMobileHost() && !cache) return null;
    if (cache && !/^(Hit|Miss|RefreshHit) from cloudfront$/i.test(cache)) return null;
    const hit = /^Hit from cloudfront$/i.test(cache);
    if (hit && attempt === 0) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      continue;
    }
    const template = document.createElement('template');
    template.innerHTML = await response.text();
    // Only the final index authorizes activation. A staged asset manifest,
    // stale edge response or pre-versioning document must not downgrade us.
    const running = Number(process.env.REACT_APP_BUILD_TIME);
    const stamp = template.content.querySelector('meta[name="hausin-build"]')?.content;
    if (!Number.isSafeInteger(running) || running <= 0) return null;
    if (!/^\d+$/.test(stamp) || !Number.isSafeInteger(Number(stamp)) || Number(stamp) <= running) return null;
    return entryAssets(template.content);
  }
  return null;
}

async function refreshIfNewer(target, replace, safe) {
  let timeout;
  try {
    const current = entryAssets(document);
    const destination = new URL(target, window.location.origin);
    const token = localStorage.getItem('token');
    if (!token || !current || destination.origin !== window.location.origin) return false;
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 3000);
    const published = await publishedAssets(controller.signal);
    if (!published || published === current || localStorage.getItem('token') !== token || !safe()) return false;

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

export function refreshAfterLogin(target, replace = navigate) {
  const from = window.location.href;
  return refreshIfNewer(target, replace, () => !document.hidden && window.location.href === from);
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
export function startAppRefresh({ replace = navigate, client, getAdapter } = {}) {
  const restored = restoreDestination();
  if (!isMobileHost() && !navigator.standalone && !window.matchMedia?.('(display-mode: standalone)').matches) {
    return () => {};
  }
  // Track the actual lifetime of mobile writes, including rejected and
  // cancelled requests. A save can outlive the drawer that initiated it.
  let submissions = 0;
  const interceptor = client?.interceptors.request.use(config => {
    const adapter = getAdapter(config.adapter, config);
    config.adapter = async request => {
      submissions++;
      try {
        return await adapter(request);
      } finally {
        submissions--;
      }
    };
    return config;
  }, undefined, { runWhen: config => !/^(get|head|options)$/i.test(config.method) });
  let retry;
  let checking = false;
  let stopped = false;
  const edits = new WeakSet();
  const edited = event => {
    if (!event.target.closest?.('.agenda-calendar, .unit-selector')) edits.add(event.target);
  };
  const active = () => {
    const path = window.location.pathname;
    return !stopped && !document.hidden && mobilePage(path) && (isMobileHost() || path.startsWith('/m/v2'));
  };
  const safe = () => {
    if (submissions) return false;
    // Include button-only edits, in-progress saves and blurred fields in drawers.
    const controls = 'form, [role="dialog"], .MuiModal-root, input, textarea, select, [contenteditable]';
    for (const element of document.querySelectorAll(controls)) {
      if (element.closest('.MuiModal-hidden')) continue;
      if (edits.has(element) || element.matches('form, [role="dialog"], .MuiModal-root')) return false;
    }
    return true;
  };
  // Wait locally while busy, then revalidate the published index and use
  // the current route. No network polling while a draft is open.
  const retryWhenSafe = () => {
    if (!active()) return;
    if (safe()) check();
    else retry = setTimeout(retryWhenSafe, 1000);
  };
  const check = async () => {
    if (checking || !active()) return;
    clearTimeout(retry);
    checking = true;
    const target = window.location.href;
    try {
      await refreshIfNewer(target, replace, () => {
        if (!active()) return false;
        if (safe() && window.location.href === target) return true;
        retry = setTimeout(retryWhenSafe, 1000);
        return false;
      });
    } finally {
      checking = false;
    }
  };
  const pageShow = event => { if (event.persisted) check(); };
  document.addEventListener('input', edited, true);
  document.addEventListener('change', edited, true);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', pageShow);
  window.addEventListener('online', check);
  if (!restored) check();
  return () => {
    stopped = true;
    clearTimeout(retry);
    client?.interceptors.request.eject(interceptor);
    window.removeEventListener('online', check);
    document.removeEventListener('input', edited, true);
    document.removeEventListener('change', edited, true);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('pageshow', pageShow);
  };
}
