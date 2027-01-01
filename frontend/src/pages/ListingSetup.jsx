import { listingUrl, canOpenListing, shortcutUrl, saveShortcutUrl, validListingShortcut } from './ListingLinks';
import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, TextField, Typography } from '@mui/material';
import { Check, Close, EditOutlined, OpenInNew } from '@mui/icons-material';
import api from '../api';
import { calendarUrl } from '../calendarUrl';
import { fieldValue } from './unitOverview/completion';
import CopyValue from './unitOverview/CopyValue';

export default function ListingSetup({ unitId, unit, onSync, editManagement, children }) {
  const path = '/api/unit-details/' + unitId + '/cards/setup';
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    api.get(path).then(({ data }) => {
      if (!live) return;
      setSaved(data);
      onSync?.({ listing: listingUrl(data), enabled: data.private_ical_enabled, configured: Boolean(data.airbnb_ical?.trim()), last_success: data.last_success });
    })
      .catch(() => { if (live) setError('Could not load Airbnb settings.'); });
    return () => { live = false; };
  }, [path, revision, onSync]);

  const enabled = Boolean(saved?.private_ical_enabled);
  const feed = saved?.airbnb_ical;
  const ended = saved?.status === 'Inactive' || Boolean(saved?.date_ended);
  const listingId = saved?.airbnb_id;
  const link = listingUrl(saved);
  const canOpen = canOpenListing(link);
  const editor = React.useRef(null);
  const dirty = draft && draft.value !== draft.initial;
  useEffect(() => {
    if (!draft) return undefined;
    function leave(event) {
      if (editor.current?.contains(event.target)) return;
      if (busy || (dirty && !window.confirm('Discard unsaved changes?'))) {
        event.preventDefault();
        event.stopPropagation();
        editor.current?.querySelector('input')?.focus();
        return;
      }
      setDraft(null);
      setError('');
    }
    document.addEventListener('click', leave, true);
    return () => document.removeEventListener('click', leave, true);
  }, [draft, dirty, busy]);

  function urlField(key, label, initial, display) {
    if (draft?.key !== key) return <Box component="button" type="button" disabled={busy}
      aria-label={'Edit ' + label} onClick={() => {
        setError('');
        setNotice('');
        setDraft({ key, value: initial, initial });
      }}
      sx={{ flex: 1, width: '100%', minWidth: 0, textAlign: 'left', font: 'inherit', color: 'inherit',
        border: 0, bgcolor: 'transparent', cursor: 'text', p: 0, minHeight: 26,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        '&:hover': { bgcolor: 'action.hover' } }}>{display || '—'}</Box>;

    return <Stack component="form" ref={editor} direction="row" alignItems="center" flex={1} minWidth={0}
      onSubmit={event => { event.preventDefault(); if (dirty) save({ [key]: draft.value }); }}
      onKeyDown={event => { if (event.key === 'Escape') close(); }}>
      <TextField autoFocus fullWidth size="small" type="url" autoComplete="off" disabled={busy}
        inputProps={{ 'aria-label': label, spellCheck: false }} value={draft.value}
        onChange={event => setDraft({ ...draft, value: event.target.value.trim() })} />
      <IconButton size="small" type="submit" aria-label={'Save ' + label}
        disabled={!dirty || busy} sx={{ color: 'var(--teal, #1c7069)' }}><Check fontSize="small" /></IconButton>
      <IconButton size="small" color="error" aria-label={'Cancel ' + label}
        disabled={!dirty || busy} onClick={close}><Close fontSize="small" /></IconButton>
    </Stack>;
  }

  async function save(update) {
    if (busy || !Object.keys(update).length) return;
    setBusy(true);
    setError('');
    try {
      setNotice('');
      const key = Object.keys(update)[0];
      if (key === 'pricing' || key === 'hausin') {
        if (update[key] && !validListingShortcut(update[key])) {
          setError('Enter an HTTPS ' + (key === 'pricing' ? 'pricing' : 'HausIn') + ' URL without login credentials.');
          return;
        }
        await saveShortcutUrl(unitId, key, update[key]);
        setDraft(null);
        return;
      }
      await api.patch(path, update);
      setDraft(null);
      setSaved(null);
      refresh(n => n + 1);
    } catch (e) {
      setError(e.response?.data?.error || 'Unable to save Airbnb settings.');
    } finally { setBusy(false); }
  }
  async function copyCalendar() {
    try {
      const { data } = await api.get('/api/admin/units/' + unitId + '/calendar-link');
      await navigator.clipboard.writeText(calendarUrl(data.path));
      setNotice('HausIn iCal URL copied.');
    } catch { setNotice('Unable to copy the calendar URL. Check the saved settings.'); }
  }
  const close = () => { if (!busy) { setDraft(null); setError(''); } };
  return <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 2, alignItems: 'start' }}>
    <Stack spacing={2} minWidth={0}>
      <Stack className="uo-card" spacing={1.5}>
        <Typography fontWeight={600}>Airbnb connection</Typography>
        {error && <Alert severity="error" action={!saved && <Button onClick={() => refresh(n => n + 1)}>Retry</Button>}>{error}</Alert>}
        {saved && <>
          <dl>
            <div><dt>Listing ID</dt><dd>{listingId ? <CopyValue label="Listing ID" value={listingId} /> : '—'}</dd></div>
            <div><dt>Listing URL</dt><dd style={{ minWidth: 0 }}><div className="uo-secret">
              {urlField('airbnb_link', 'Listing URL', link, link)}
              {canOpen && <IconButton component="a" href={link} target="_blank" rel="noopener noreferrer"
                size="small" aria-label="Open Airbnb listing in a new tab" title="Open Airbnb listing in a new tab">
                <OpenInNew />
              </IconButton>}
            </div></dd></div>
            {['hausin', 'pricing'].map(key => {
              const url = shortcutUrl(unitId, key);
              const label = key === 'hausin' ? 'HausIn URL' : 'Dynamic Pricing URL';
              const title = key === 'hausin' ? 'Open HausIn listing in a new tab' : 'Open dynamic pricing in a new tab';
              return <div key={key}><dt>{label}</dt><dd style={{ minWidth: 0 }}><div className="uo-secret">
                {urlField(key, label, url, url)}
                {url && <IconButton component="a" href={url} target="_blank" rel="noopener noreferrer"
                  size="small" aria-label={title} title={title}><OpenInNew /></IconButton>}
              </div></dd></div>;
            })}
            <div style={{ gridTemplateColumns: 'minmax(100px, 2fr) minmax(min(352px, calc(100% - 106px)), 3fr)' }}><dt>Calendar sync</dt><dd>
              <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" py={0.5}>
                <Button role="switch" aria-label="Airbnb calendar sync" aria-checked={enabled}
                  disabled={busy || Boolean(draft) || (ended && !enabled)}
                  title="Controls both Airbnb calendar import and HausIn calendar export"
                  onClick={() => save({ private_ical_enabled: !enabled })}
                  sx={{ minWidth: 158, height: 32, px: 1.25, borderRadius: '16px', border: '1px solid var(--line)',
                    justifyContent: 'space-between', textTransform: 'none', fontWeight: 700,
                    color: enabled ? '#065f46' : '#991b1b', bgcolor: enabled ? '#d1fae5' : '#fee2e2',
                    '&:hover': { bgcolor: enabled ? '#a7f3d0' : '#fecaca' } }}>
                  {enabled ? 'Sync on' : 'Sync off'}
                  <Box component="span" sx={{ width: 36, height: 18, borderRadius: 9, p: '2px',
                    bgcolor: enabled ? '#10b981' : '#ef4444', display: 'flex', justifyContent: enabled ? 'flex-end' : 'flex-start' }}>
                    <Box component="span" sx={{ width: 14, height: 14, bgcolor: 'white', borderRadius: '50%' }} />
                  </Box>
                </Button>
                <Button variant="outlined" size="small" disabled={busy || !enabled || !saved.export_ready || ended}
                  onClick={copyCalendar}>Copy HausIn iCal URL</Button>
              </Stack>
            </dd></div>
            <div><dt>Airbnb iCal</dt><dd style={{ minWidth: 0 }}>
              {urlField('airbnb_ical', 'Airbnb iCal URL', feed || '', feed ? 'Configured' : 'Missing')}
            </dd></div>
            <div><dt>Last successful import</dt><dd>{saved.last_success
              ? new Date(saved.last_success).toLocaleString('en-GB', { timeZone: 'America/Cancun' }) + ' (Cancún)' : 'No recorded sync'}</dd></div>
          </dl>
          {notice && <Typography role="status" variant="caption">{notice}</Typography>}
          <Typography variant="caption">Local calendar links are for testing only. Use the live dashboard link in Airbnb.</Typography>
        </>}
      </Stack>
      <Box component="section" aria-label="Management & Financial" className="uo-card">
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography fontWeight={600}>Management &amp; Financial</Typography>
          {editManagement && <Button size="small" startIcon={<EditOutlined />} onClick={editManagement}>Edit</Button>}
        </Stack>
        <dl>{[['Host type','host_type'],['Payment type','payment_type'],['Payment route','airbnb_pay_route']].map(([label,key]) =>
          <div key={key}><dt>{label}</dt><dd>{fieldValue(unit?.[key])}</dd></div>)}</dl>
      </Box>
    </Stack>
    {children(saved)}
  </Box>;
}
