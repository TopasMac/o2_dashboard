import React, { useEffect, useState } from 'react';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import { Alert, Box, Button, IconButton, TextField, Typography } from '@mui/material';
import api from '../../api';
import { endpoint } from './taskApi';
import { statuses } from './taskFields';

const timestamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Cancun', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit',
});
function Entry({ entry, editor, begin, cancel, submit, disabled, busy, error }) {
  const { at, note, changes } = entry;
  const [draft, setDraft] = useState('');
  const active = editor?.entry === entry;
  const removing = active && editor.remove;
  const status = changes.status;
  return <Box component="li" sx={{ py: 1, borderTop: 1, borderColor: 'divider', overflowWrap: 'anywhere' }}>
    <Box sx={{ display: 'flex', alignItems: 'center' }}>
      <Typography component="div" variant="caption" color="text.secondary" sx={{ flex: 1 }}>
        {at ? timestamp.format(new Date(at)) : 'Existing note · Date unknown'}
        {note && entry.revision > 0 && ' · Edited'}
      </Typography>
      {note && !active && <>
        <IconButton type="button" size="small" aria-label="Edit note" disabled={disabled}
          onClick={() => { setDraft(note); begin(entry, false); }}>
          <EditOutlined fontSize="small" />
        </IconButton>
        <IconButton type="button" size="small" aria-label="Delete note" disabled={disabled}
          onClick={() => begin(entry, true)}>
          <DeleteOutline fontSize="small" />
        </IconButton>
      </>}
    </Box>
    {note && (!active || removing) && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{note}</Typography>}
    {active && <Box sx={{ my: 1 }}>
      {removing ? <Typography variant="body2">Delete this note? Automatic activity will stay in the timeline.</Typography> :
        <TextField autoFocus fullWidth multiline minRows={2} label="Edit note" value={draft}
          disabled={busy} onChange={event => setDraft(event.target.value)} />}
      {error && <Alert severity="error">{error}</Alert>}
      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', mt: 1 }}>
        <Button type="button" size="small" disabled={busy} onClick={cancel}>Cancel note</Button>
        <Button type="button" size="small" color={removing ? 'error' : 'primary'}
          disabled={busy || (!removing && (!draft.trim() || draft.trim() === note))}
          onClick={() => submit(removing ? null : draft.trim())}>
          {removing ? 'Confirm deletion' : 'Save note'}
        </Button>
      </Box>
    </Box>}
    {status && <Typography component="div" variant="caption" color="text.secondary">
      {statuses[status[0]]} → {statuses[status[1]]}
    </Typography>}
  </Box>;
}

export default function TaskActivity({ id, saving, onEditing, onChanged }) {
  const [entries, setEntries] = useState(null);
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    api.get(endpoint + '/' + id).then(({ data }) => {
      if (!Array.isArray(data.activity)) throw new Error('Missing task activity');
      if (active) setEntries(data.activity);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, attempt, setEntries]);

  function begin(entry, remove) {
    setError('');
    setEditor({ entry, remove });
    onEditing(true);
  }

  function cancel() {
    setEditor(null);
    onEditing(false);
  }

  async function submit(note) {
    const { entry } = editor;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.patch(endpoint + '/' + id + '/notes/' + entry.id,
        { note, revision: entry.revision });
      setEntries(data.activity);
      cancel();
      onChanged?.();
    } catch (e) {
      setError(e.response?.data?.error || 'Could not update the note. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <Alert severity="warning" action={
    <Button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</Button>
  }>Could not load activity.</Alert>;
  if (!entries) return <Typography variant="body2">Loading activity…</Typography>;
  const started = [...entries].reverse().find(entry => entry.changes.status?.[0] === 'pending');
  return <Box component="section" aria-label="Task activity">
    <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Activity ({entries.length})</Typography>
    {started?.at && <Typography variant="caption" color="text.secondary">
      Started {timestamp.format(new Date(started.at))}
    </Typography>}
    <Box component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {(expanded ? entries : entries.slice(0, 3)).map((entry, index) => <Entry key={entry.id ?? 'row-' + index} entry={entry}
        editor={editor} begin={begin} cancel={cancel} submit={submit} disabled={saving || Boolean(editor)}
        busy={busy} error={error} />)}
    </Box>
    {entries.length > 3 && <Button type="button" size="small" disabled={Boolean(editor)} aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Show less' : 'View all activity'}
    </Button>}
  </Box>;
}
