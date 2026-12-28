// Only private display variants. Never put images or credentials in browser storage.
const maxBytes = 32 * 1024 * 1024;
const maxEntries = 100;
const lifetime = 180000;
const images = new Map();
const pending = new Map();
let bytes = 0;
let session;

function evict(key) {
  const entry = images.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  bytes -= entry.blob.size;
  images.delete(key);
}

export function clearPhotoCache() {
  for (const key of images.keys()) evict(key);
  for (const task of pending.values()) task.controller.abort();
  pending.clear();
  session = undefined;
}

function resetSession() {
  clearPhotoCache();
  window.dispatchEvent(new Event('hausin:hide-photos'));
}
window.addEventListener('hausin:logout', resetSession);
window.addEventListener('storage', event => {
  if (event.key === null || event.key === 'deviceSession' || (event.key === 'token' && !event.newValue)) resetSession();
  else if (event.key === 'token') clearPhotoCache();
});

function remaining(token) {
  if (!token) return 0;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return Math.min(lifetime, JSON.parse(atob(part)).exp * 1000 - Date.now());
  } catch { return 0; }
}

export function acquirePhoto(path, load) {
  const token = localStorage.getItem('token');
  if (token !== session) {
    clearPhotoCache();
    session = token;
  }
  const hit = images.get(path);
  if (hit) {
    if (hit.expires > Date.now()) {
      images.delete(path);
      images.set(path, hit);
      return { result: Promise.resolve(hit.blob), release() {} };
    }
    evict(path);
  }

  let task = pending.get(path);
  if (!task) {
    const controller = new AbortController();
    task = { controller, users: 0 };
    pending.set(path, task);
    task.result = load(controller.signal).then(blob => {
      if (controller.signal.aborted || token !== localStorage.getItem('token')) throw new Error('Photo request cancelled');
      const ttl = remaining(token);
      if (ttl > 0 && blob.size > 0 && blob.size <= maxBytes) {
        while (images.size >= maxEntries || bytes + blob.size > maxBytes) evict(images.keys().next().value);
        bytes += blob.size;
        images.set(path, { blob, expires: Date.now() + ttl, timer: setTimeout(() => evict(path), ttl) });
      }
      return blob;
    }).finally(() => {
      if (pending.get(path) === task) pending.delete(path);
    });
  }
  task.users++;
  return {
    result: task.result,
    release() {
      if (--task.users === 0 && pending.get(path) === task) {
        pending.delete(path);
        task.controller.abort();
      }
    },
  };
}
