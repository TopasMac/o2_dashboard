import React, { useState } from 'react';
import { IconButton, Snackbar } from '@mui/material';
import { ContentCopy } from '@mui/icons-material';

export default function CopyValue({ value, label, truncate }) {
  const [notice, setNotice] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(String(value));
      setNotice(label + ' copied');
    } catch {
      setNotice('Unable to copy');
    }
  }
  return <div className="uo-secret">
    <span className={truncate ? 'uo-truncate' : undefined}>{value}</span>
    <IconButton size="small" aria-label={'Copy ' + label} onClick={copy}><ContentCopy /></IconButton>
    <Snackbar open={!!notice} message={notice} autoHideDuration={2200} onClose={() => setNotice('')} />
  </div>;
}
