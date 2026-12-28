import React, { useState } from 'react';
import { IconButton, Snackbar } from '@mui/material';
import { ContentCopy } from '@mui/icons-material';

export default function CopyValue({ value, label, truncate, children, iconOnly, disabled = false }) {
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
    {!iconOnly && <span className={truncate ? 'uo-truncate' : undefined}>{children ?? value}</span>}
    <IconButton disabled={disabled} size="small" aria-label={'Copy ' + label} onClick={copy}><ContentCopy /></IconButton>
    <Snackbar open={!!notice} message={notice} autoHideDuration={2200} onClose={() => setNotice('')} />
  </div>;
}
