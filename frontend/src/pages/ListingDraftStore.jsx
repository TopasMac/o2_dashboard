import React, { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogContent, DialogActions, DialogTitle } from '@mui/material';
import api from '../api';

export const remote = process.env.NODE_ENV === 'production';
const prefix = 'hausin:listing:v1:';
let current;

// Only draft-dependent controls wait for the snapshot. Keep the property
// workspace mounted during both initial loading and retries.
const Ready = React.createContext(!remote);
export function WithListingDrafts({ children }) {
  return React.useContext(Ready) ? children : null;
}

function snapshot(data) {
  // Compatibility with older servers that serialized an empty map as [].
  if (Array.isArray(data) && data.length === 0) return {};
  const map = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!map(data) || Object.values(data).some(row => !map(row) || !map(row.value) ||
      !Number.isSafeInteger(row.revision) || row.revision < 1)) {
    throw new Error('Invalid listing content. Retry loading the listing.');
  }
  return data;
}

function session() {
  if (!current) throw new Error('Listing content is unavailable. Retry loading it first.');
  return current;
}

// Serialize saves, including the listing and overlay writes from one ZIP.
// A stale revision blocks further writes until the admin reloads.
export function draftSession(url, rows, notify) {
  const queue = [];
  let running = false;
  let failure = '';
  const imports = new Set();
  async function flush() {
    if (running || failure === 'conflict') return;
    failure = '';
    running = true;
    notify('saving');
    try {
      while (queue.length) {
        const { scope, value, confirm } = queue[0];
        const revision = rows[scope].revision;
        const { data } = await api.patch(url, { scope, value, revision });
        if (data?.revision !== revision + 1) throw new Error('Missing save confirmation');
        rows[scope].revision = data.revision;
        queue.shift();
        confirm(true);
      }
      notify('');
    } catch (error) {
      failure = error.response?.status === 409 ? 'conflict' : 'failed';
      notify(failure);
    } finally { running = false; }
  }
  return {
    read: scope => rows[scope]?.value,
    write(scope, value) {
      rows[scope] = { revision: rows[scope]?.revision || 0, value };
      // Keep the same acknowledgement across retries. Never replay confirmed writes.
      const acknowledged = new Promise(confirm => queue.push({ scope, value, confirm }));
      if (!failure) flush();
      return acknowledged;
    },
    pending: () => imports.size > 0 || queue.length > 0, flush,
    photosCommitted: () => Array.from(imports).some(batch => batch.committed),
    recovery: () => Object.fromEntries(queue.map(({ scope, value }) => [scope, value])),
    holdImport() {
      const batch = { committed: false };
      imports.add(batch);
      return {
        markPhotosCommitted: () => { batch.committed = true; },
        release: () => imports.delete(batch),
      };
    },
  };
}

export function requireSavedDrafts() {
  if (remote && session().pending()) throw new Error('Wait for listing changes to finish saving before exporting.');
}

// A guide launched from Condo Overview needs the linked unit's copy and branding.
// Read a single snapshot without replacing the currently open editor.
export async function guideDrafts(unitId) {
  if (!remote) return undefined;
  requireSavedDrafts();
  const { data } = await api.get('/api/admin/property-photos/unit/' + unitId + '/listing-drafts');
  return snapshot(data);
}

export function readDraft(key) {
  const scope = key.slice(prefix.length);
  if (!remote || scope.startsWith('guide-progress:')) return localStorage.getItem(key);
  return JSON.stringify(session().read(scope) ?? {});
}

export function writeDraft(key, json) {
  if (!remote) return localStorage.setItem(key, json);
  return session().write(key.slice(prefix.length), JSON.parse(json));
}

export function holdImport() {
  return remote ? session().holdImport() : { release() {}, markPhotosCommitted() {} };
}

function NavigationGuard({ useRouteGuard }) {
  const blocker = useRouteGuard(() => Boolean(current?.pending()));
  useEffect(() => {
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker]);
  return null;
}

export function ListingDraftStore({ type, id, children, useRouteGuard }) {
  const [state, setState] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const url = '/api/admin/property-photos/' + type + '/' + id + '/listing-drafts';
  useEffect(() => {
    if (!remote) return;
    let live = true;
    const warn = e => { if (current?.pending()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    api.get(url).then(({ data }) => {
      if (!live) return;
      current = draftSession(url, snapshot(data), status => { if (live) setState(status); });
      setState('');
    }).catch(() => { if (live) setState('unavailable'); });
    return () => { live = false; current = undefined; window.removeEventListener('beforeunload', warn); };
  }, [url, attempt]);
  if (!remote) return children;
  const ready = state !== 'loading' && state !== 'unavailable';
  return <>
    <NavigationGuard useRouteGuard={useRouteGuard} />
    {state === 'loading' && <div role="status">Loading listing content…</div>}
    {state === 'unavailable' && <Alert severity="error" action={
      <Button onClick={() => { setState('loading'); setAttempt(n => n + 1); }}>Retry</Button>
    }>Could not load listing content. Listing tools are unavailable until it loads.</Alert>}
    {state === 'saving' && <div role="status">Saving listing changes… Please wait before leaving.</div>}
    <Ready.Provider value={ready}>{children}</Ready.Provider>
    {(state === 'failed' || state === 'conflict') && <Dialog open aria-labelledby="save-failure">
      <DialogTitle id="save-failure">Unsaved listing changes</DialogTitle>
      <DialogContent>
        {current.photosCommitted() && <p>Photos imported. Listing content or cover changes are still unsaved. Do not import the ZIP again.</p>}
        {state === 'conflict'
          ? <Alert severity="warning">Another admin changed this content. Copy your edits below before reloading. The server version was preserved.</Alert>
          : <Alert severity="error">Could not confirm the save. Your edits are still here. Retry before leaving.</Alert>}
        <textarea aria-label="Unsaved edits" readOnly rows={6} style={{ width: '100%' }}
          value={JSON.stringify(current.recovery(), null, 2)} onFocus={e => e.target.select()} />
      </DialogContent>
      {state === 'failed' && <DialogActions><Button onClick={current.flush}>Retry</Button></DialogActions>}
    </Dialog>}
  </>;
}
