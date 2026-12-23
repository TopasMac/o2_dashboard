import React, { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, ListItemText, Typography } from '@mui/material';
import api from '../api';
import { clearLogin } from '../deviceSession';

export default function DeviceManagement() {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = localStorage.getItem('deviceSession');

  async function load() {
    setOpen(true);
    setBusy(true);
    setError('');
    try {
      setDevices((await api.get('/api/admin/devices')).data);
    } catch {
      setError('Could not load devices.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(device) {
    if (!window.confirm('Sign out ' + device.email + ' on ' + device.device + '?')) return;
    setBusy(true);
    setError('');
    try {
      await api.delete('/api/admin/devices/' + device.id);
      if (device.id === current) {
        clearLogin();
        window.location.replace('/login');
      }
      setDevices(rows => rows.filter(row => row.id !== device.id));
    } catch {
      setError('Could not confirm logout. Refresh the list and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Button variant="outlined" onClick={load}>User Management</Button>
    <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle>Signed-in devices</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2">Trusted desktop browsers and app sessions only. Signing out a trusted browser requires a new enrollment code to restore trust.</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {!busy && !error && !devices.length && <Typography sx={{ mt: 2 }}>No persistent sessions.</Typography>}
        {busy && <Typography role="status">Updating…</Typography>}
        <List>
          {devices.map(row => <ListItem key={row.id} divider disableGutters>
            <ListItemText sx={{ overflowWrap: 'anywhere' }} primary={row.email}
              secondary={row.device + ' · ' + row.kind + (row.id === current ? ' · This browser' : '') +
                ' · Last active ' + new Date(row.last_active * 1000).toLocaleString()} />
            <Button color="error" disabled={busy} onClick={() => revoke(row)}>Sign out</Button>
          </ListItem>)}
        </List>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={load}>Refresh</Button>
        <Button onClick={() => setOpen(false)}>Close</Button>
      </DialogActions>
    </Dialog>
  </>;
}
