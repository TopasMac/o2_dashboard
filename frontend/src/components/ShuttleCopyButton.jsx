import React, { useState } from 'react';
import { IconButton, Snackbar, Tooltip } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { shuttleMessage } from '../utils/shuttleMessage';

export default function ShuttleCopyButton({ job }) {
  const [copyNotice, setCopyNotice] = useState('');
  async function copyShuttle(event) {
    event.stopPropagation();
    const message = shuttleMessage(job);
    if (!message) {
      setCopyNotice('Check the pickup location and unit city.');
      return;
    }
    try {
      await navigator.clipboard.writeText(message);
      setCopyNotice(job.unit.googleMaps ? 'WhatsApp message copied.' : 'Copied without a map link. Check the condo details.');
    } catch {
      setCopyNotice('Could not copy. Check browser clipboard permissions.');
    }
  }

  return (
    <>
      <Tooltip title="Copy WhatsApp message">
        <IconButton size="small" aria-label="Copy WhatsApp message" onClick={copyShuttle}
          sx={{ color: theme => theme.hausin.colors.primaryTeal }}>
          <ContentCopyIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Snackbar open={Boolean(copyNotice)} message={copyNotice} autoHideDuration={4500} onClose={() => setCopyNotice('')} />
    </>
  );
}
