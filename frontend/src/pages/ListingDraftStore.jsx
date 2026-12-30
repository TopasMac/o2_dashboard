import React, { useEffect, useState } from 'react';
import { Alert, Button } from '@mui/material';
import api from '../api';

export const remote = process.env.NODE_ENV === 'production';
const prefix = 'hausin:listing:v1:';
let current;

// Serialize saves, including the listing and overlay writes from one ZIP.
// A stale revision blocks further writes until the admin reloads.
export function draftSession(url, rows, notify) {
  const queue = [];
  let running = false;
  async function flush() {
    if (running) return;
    running = true;
    notify('saving');
    try {
      while (queue.length) {
        const { scope, value } = queue[0];
        const revision = rows[scope].revision;
        const { data } = await api.patch(url, { scope, value, revision });
        rows[scope].revision = data.revision;
        queue.shift();
      }
      notify('');
    } catch (error) {
      notify(error.response?.status === 409 ? 'conflict' : 'failed');
    } finally { running = false; }
  }
  return {
    read: scope => rows[scope]?.value,
    write(scope, value) {
      rows[scope] = { revision: rows[scope]?.revision || 0, value };
      queue.push({ scope, value });
      flush();
    },
    pending: () => queue.length > 0, flush,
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
  current.write(key.slice(prefix.length), JSON.parse(json));
}

export function ListingDraftStore({ type, id, children }) {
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
    {state === 'saving' && <div role="status">Saving listing changes…</div>}
    {state === 'failed' && <Alert severity="error" action={<Button onClick={current.flush}>Retry</Button>}>Listing changes are unsaved. Keep this page open.</Alert>}
    {state === 'conflict' && <Alert severity="error">Another admin changed this content. Copy your unsaved edits before reloading.</Alert>}
    {children}
  </>;
}
