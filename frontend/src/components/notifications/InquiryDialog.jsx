import React, { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import { ArchiveBoxIcon, ClipboardDocumentIcon, EnvelopeIcon, PhoneIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api from '../../api';
import { notificationPresentation } from './notificationPresentation';

const label = {
  other: 'Other', both: 'Both cities', studio: 'Studio', operational: 'Operational',
  pending: 'To be delivered', partnership: 'Collaboration', terms: 'Referral terms',
};
const timestamp = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Cancun', hour: 'numeric', minute: '2-digit',
});

function Details({ data }) {
  const [copyStatus, setCopyStatus] = useState('');
  const phone = data.phone && '+' + data.phone;
  const copyPhone = async () => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Could not copy. Select the number to copy it manually.');
    }
  };
  const broker = data.kind === 'broker';
  const fields = broker
    ? [['Agency', data.agency], ['Location', label[data.location] || data.location], ['Interest', label[data.interest]]]
    : [['Location', label[data.location] || data.location], ['Building', data.building],
      ['Bedrooms', label[data.bedrooms] || data.bedrooms], ['Status', label[data.status]]];
  const heading = { fontSize: 16, fontWeight: 700, mb: 1 };
  const line = { display: 'flex', alignItems: 'center', gap: 1, fontSize: 14 };
  const colors = useTheme().hausin.colors;
  return <>
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Typography component="h3" sx={heading}>Contact</Typography>
      <Typography sx={{ fontSize: 13, color: colors.textSecondary }}>
        Language · {data.language === 'es' ? 'Spanish (ES)' : 'English (EN)'}
      </Typography>
    </Box>
    <Typography sx={{ fontWeight: 600 }}>{data.name}</Typography>
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, mt: 0.75 }}>
      <Box sx={{ ...line, minWidth: 0 }}>
        <EnvelopeIcon width={18} color={colors.primaryTeal} style={{ flexShrink: 0 }} />
        <span>{data.email}</span>
      </Box>
      {phone && <Box sx={{ ...line, whiteSpace: 'nowrap', flexShrink: 0 }}>
        <PhoneIcon width={18} color={colors.primaryTeal} />
        <span>{phone}</span>
        <IconButton size="small" aria-label="Copy phone number" title="Copy phone number"
          onClick={copyPhone} sx={{ color: colors.primaryTeal }}>
          <ClipboardDocumentIcon width={17} />
        </IconButton>
      </Box>}
    </Box>
    {copyStatus && <Typography role="status" sx={{ fontSize: 12, color: colors.textSecondary }}>{copyStatus}</Typography>}
    {data.kind !== 'message' && <>
      <Divider sx={{ my: 2 }} />
      <Typography component="h3" sx={heading}>{broker ? 'Broker details' : 'Property'}</Typography>
      <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 1.5, m: 0 }}>
        {fields.filter(([, value]) => value).map(([key, value]) => <Box key={key}>
          <Box component="dt" sx={{ fontSize: 13, color: colors.textSecondary }}>{key}</Box>
          <Box component="dd" sx={{ fontSize: 15, fontWeight: 500, m: 0 }}>{value}</Box>
        </Box>)}
      </Box>
    </>}
    {data.comments && <>
      <Divider sx={{ my: 2 }} />
      <Typography component="h3" sx={heading}>Message</Typography>
      <Typography sx={{ fontSize: 15, whiteSpace: 'pre-wrap' }}>{data.comments}</Typography>
    </>}
  </>;
}

export default function InquiryDialog({ item, onClose, onArchive, busy }) {
  const { Icon } = notificationPresentation(item);
  const colors = useTheme().hausin.colors;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    api.get('/api/notifications/' + item.id + '/inquiry', { signal: abort.signal })
      .then(response => { if (!abort.signal.aborted) setData(response.data); })
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [item.id, attempt]);

  const date = new Date(item.received_at);
  const email = data?.email && 'mailto:' + encodeURIComponent(data.email).replace('%40', '@');
  const whatsapp = /^[0-9]{7,15}$/.test(data?.phone) && 'https://wa.me/' + data.phone;
  return <Dialog open fullWidth maxWidth="sm" onClose={onClose} aria-labelledby="inquiry-title"
    slotProps={{ paper: { sx: { borderRadius: '12px', color: colors.textPrimary } } }}>
    <DialogTitle id="inquiry-header" component="div" sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', p: 2.5 }}>
      <Icon width={26} color={colors.primaryTeal} style={{ flexShrink: 0 }} />
      <Box sx={{ flex: 1 }}>
        <Typography id="inquiry-title" component="h2" sx={{ fontSize: 19, fontWeight: 700 }}>{item.title}</Typography>
        <Typography sx={{ color: colors.textSecondary, fontSize: 13 }}>
          {date.toLocaleDateString('en-GB', { timeZone: 'America/Cancun', day: 'numeric', month: 'short', year: 'numeric' })} · {timestamp.format(date)}
        </Typography>
      </Box>
      <IconButton aria-label="Close inquiry" onClick={onClose} size="small"><XMarkIcon width={21} /></IconButton>
    </DialogTitle>
    <DialogContent dividers sx={{ overflowWrap: 'anywhere', py: 2.5 }}>
      {failed ? <Box role="alert">Could not load inquiry. <Button onClick={() => {
        setFailed(false); setAttempt(value => value + 1);
      }}>Retry</Button></Box> : data ? <Details data={data} /> : <CircularProgress size={22} aria-label="Loading inquiry" />}
    </DialogContent>
    <DialogActions sx={{ px: 2, py: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
      <Button disabled={busy} onClick={onArchive} startIcon={<ArchiveBoxIcon width={18} />}
        sx={{ mr: 'auto', color: colors.textSecondary }}>Archive</Button>
      {email && <Button href={email} variant="outlined" startIcon={<EnvelopeIcon width={18} />}
        sx={{ borderColor: colors.primaryTeal, color: colors.primaryTeal }}>Email</Button>}
      {whatsapp && <Button href={whatsapp} target="_blank" rel="noopener noreferrer" variant="contained"
        disableElevation startIcon={<WhatsAppIcon />} sx={{ bgcolor: colors.primaryTeal }}>WhatsApp</Button>}
    </DialogActions>
  </Dialog>;
}
