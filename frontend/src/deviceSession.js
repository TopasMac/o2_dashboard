const key = 'deviceSession';
let pending;
let lastActivity = 0;

function request(action, id, active = false) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  return fetch('/api/device/' + action, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Device-Session': '1' },
    body: JSON.stringify({ id, active }),
    cache: 'no-store',
    keepalive: true,
    signal: controller.signal,
  }).finally(() => window.clearTimeout(timer));
}

export function clearLogin() {
  for (const item of [key, 'token', 'name', 'roles']) localStorage.removeItem(item);
  sessionStorage.removeItem('token');
  window.dispatchEvent(new Event('hausin:logout'));
}

export async function signOut() {
  const id = localStorage.getItem(key);
  clearLogin();
  if (!id) return;
  try {
    const response = await request('logout', id);
    if (!response.ok || (await response.json()).revoked !== true) throw new Error();
  } catch {
    window.alert('Signed out here. Server logout could not be confirmed. Ask an admin to revoke this device.');
  }
}

export function renew(active = false) {
  const id = localStorage.getItem(key);
  if (!id) return Promise.resolve(false);
  if (pending?.id === id) {
    if (active && !pending.active) return pending.result.then(ok => ok && renew(true));
    return pending.result;
  }
  const result = request('renew', id, active).then(async response => {
    if (response.status === 401) {
      if (localStorage.getItem(key) === id) {
        clearLogin();
        window.location.reload();
      }
      return false;
    }
    if (!response.ok) throw new Error('Session service unavailable');
    const { token } = await response.json();
    if (!token || localStorage.getItem(key) !== id) return false;
    localStorage.setItem('token', token);
    if (active) lastActivity = Date.now();
    return true;
  }).finally(() => {
    if (pending?.result === result) pending = null;
  });
  pending = { id, active, result };
  return result;
}

export function needsRenewal() {
  if (!localStorage.getItem(key)) return false;
  try {
    const part = localStorage.getItem('token').split('.')[1];
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 <= Date.now() + 60000;
  } catch {
    return true;
  }
}

export function watchDevice() {
  // Network failures leave the session intact for a retry when connectivity returns.
  const update = active => renew(active).catch(() => false);
  const foreground = () => {
    if (!document.hidden) update(true);
  };
  document.addEventListener('visibilitychange', foreground);
  window.addEventListener('pageshow', event => {
    if (event.persisted) foreground();
  });
  const interaction = event => {
    if (event.isTrusted && !document.hidden && Date.now() - lastActivity >= 30000) update(true);
  };
  for (const event of ['pointerdown', 'keydown', 'touchstart', 'wheel']) {
    window.addEventListener(event, interaction, { passive: true });
  }
  window.addEventListener('storage', event => {
    if (event.key === key && event.oldValue !== event.newValue) window.location.reload();
  });
  // Check for remote logout even on a screen with no API traffic.
  window.setInterval(() => {
    if (!document.hidden && localStorage.getItem(key)) update(false);
  }, 60000);
  return update(!document.hidden);
}
