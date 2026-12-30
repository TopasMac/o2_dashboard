import React, { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogContent, DialogActions, DialogTitle } from '@mui/material';
import api from '../api';

export const remote = process.env.NODE_ENV === 'production';
const prefix = 'hausin:listing:v1:';
let current;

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
  if (remote && current?.pending()) throw new Error('Wait for listing changes to finish saving before exporting.');
}

// A guide launched from Condo Overview needs the linked unit's copy and branding.
// Read a single snapshot without replacing the currently open editor.
export async function guideDrafts(unitId) {
  if (!remote) return undefined;
  requireSavedDrafts();
  const { data } = await api.get('/api/admin/property-photos/unit/' + unitId + '/listing-drafts');
  return data;
}

export function readDraft(key) {
  const scope = key.slice(prefix.length);
  if (!remote || scope.startsWith('guide-progress:')) return localStorage.getItem(key);
  return JSON.stringify(current?.read(scope) ?? {});
}

export function writeDraft(key, json) {
  if (!remote) return localStorage.setItem(key, json);
  return current.write(key.slice(prefix.length), JSON.parse(json));
}

export function holdImport() {
  return remote ? current.holdImport() : { release() {}, markPhotosCommitted() {} };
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
  const url = '/api/admin/property-photos/' + type + '/' + id + '/listing-drafts';
  useEffect(() => {
    if (!remote) return;
    let live = true;
    const warn = e => { if (current?.pending()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    api.get(url).then(({ data }) => {
      if (!live) return;
      if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('Invalid listing content');
      current = draftSession(url, data, status => { if (live) setState(status); });
      setState('');
    }).catch(() => { if (live) setState('unavailable'); });
    return () => { live = false; current = undefined; window.removeEventListener('beforeunload', warn); };
  }, [url]);
  if (!remote) return children;
  if (state === 'loading') return <p>Loading listing content…</p>;
  if (state === 'unavailable') return <Alert severity="error">Could not load listing content. Reload to retry.</Alert>;
  return <>
    <NavigationGuard useRouteGuard={useRouteGuard} />
    {state === 'saving' && <div role="status">Saving listing changes… Please wait before leaving.</div>}
    {children}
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
