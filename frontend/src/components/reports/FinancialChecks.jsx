import React, { useState } from 'react';
import { Alert, Box, Button, Drawer, IconButton, Paper, Typography } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import BuildOutlined from '@mui/icons-material/BuildOutlined';
import CleaningServicesOutlined from '@mui/icons-material/CleaningServicesOutlined';
import ComputerOutlined from '@mui/icons-material/ComputerOutlined';
import EventBusyOutlined from '@mui/icons-material/EventBusyOutlined';
import Close from '@mui/icons-material/Close';
import { BookingReviewRows, useBookingReviews } from './CancelledBookingWarning';
import ArrowForward from '@mui/icons-material/ArrowForward';
import { formatDateDMY } from '../../utils/formatters';
import WarningReview, { OperationalPill, assignee, teal } from './WarningReview';

export function FinancialChecks({ company, month, jobs = [], cleanings = [], software, cancelled = [], canReviewBookings = false, onSaved }) {
  const [expanded, setExpanded] = useState({});
  const [review, setReview] = useState(null);
  const bookingReviews = useBookingReviews(cancelled, onSaved);
  const softwareRows = [
    ...(software?.missing || []).map(name => ({ name, issue: 'Missing expense' })),
    ...(software?.duplicates || []).map(({ name, count }) => ({ name, issue: `${count} expenses recorded` })),
  ];
  const groups = [
    { key: 'software', label: 'Software expenses', rows: softwareRows, Icon: ComputerOutlined,
      summary: `${software?.missing.length || 0} missing · ${software?.duplicates.length || 0} duplicated` },
    { key: 'bookings', label: 'Cancelled reservations with amounts', rows: cancelled, Icon: EventBusyOutlined,
      summary: `${bookingReviews.checkedIds.size} checked · ${cancelled.length - bookingReviews.checkedIds.size} unchecked` },
    { key: 'cleanings', label: 'Cleanings', unresolved: 'not reported', rows: cleanings },
    { key: 'services', label: 'Service Jobs', unresolved: 'not allocated', rows: jobs },
  ];
  const active = groups.filter(g => g.rows.length);
  return <>
    {active.length > 0 && <Box>
      <Alert severity="warning" sx={{ borderRadius: 2, '& .MuiAlert-message': { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2 } }}>
        <strong>Financial checks</strong>
        {active.map(g => {
          const pending = g.rows.filter(r => r.status === 'pending').length;
          return <Button key={g.key} aria-expanded={!!expanded[g.key]} endIcon={<ExpandMore />}
            onClick={() => setExpanded(previous => ({ ...previous, [g.key]: !previous[g.key] }))}
            sx={{ color: 'inherit', textTransform: 'none', textAlign: 'left', borderLeft: 1, borderColor: 'divider', pl: 2 }}>
            <Box><strong>{g.label} ({g.rows.length})</strong><Typography variant="body2">{g.summary ?? `${pending} pending · ${g.rows.length - pending} ${g.unresolved}`}</Typography></Box>
          </Button>;
        })}
      </Alert>
      {active.filter(g => expanded[g.key]).map(g => {
        const pending = g.rows.filter(row => row.status === 'pending').length;
        const Icon = g.Icon || (g.key === 'services' ? BuildOutlined : CleaningServicesOutlined);
        return <Paper key={g.key} variant="outlined" sx={{ width: { xs: '100%', lg: 'max(64%, 660px)' }, maxWidth: '100%',
          boxSizing: 'border-box', px: 1.75, mt: 1, borderRadius: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1 }}>
            <Icon sx={{ color: teal }} /><Typography variant="h5">{g.label} ({g.rows.length})</Typography>
            {g.key !== 'software' && <Button size="small" endIcon={<ArrowForward />} onClick={() => setReview(g.key)} sx={{ ml: 'auto', color: teal }}>
              Review all ({g.rows.length})</Button>}
          </Box>
          {g.key === 'software' ? g.rows.map(row => <Box key={row.name} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2" fontWeight={600}>{row.name}</Typography><Typography variant="body2" color="text.secondary">{row.issue}</Typography>
          </Box>) : g.key === 'bookings' ? g.rows.map(row => <Box key={row.id} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, py: 1, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2" fontWeight={600} sx={{ color: teal }}>{row.unit_name || 'Unit'}</Typography>
            <Typography variant="body2">{row.guest_name || 'Guest'}</Typography>
            <Typography variant="body2" color="text.secondary">{formatDateDMY(row.check_in) || '—'} → {formatDateDMY(row.check_out) || '—'}</Typography>
            <Typography variant="caption" sx={{ ml: 'auto' }}>{bookingReviews.checkedIds.has(row.id) ? 'Checked' : 'Unchecked'}</Typography>
          </Box>) : g.rows.map(row => <Box key={row.id} sx={{ display: 'grid', alignItems: 'center', columnGap: 1,
            gridTemplateColumns: '6rem 4.5rem minmax(6rem, 1fr) auto minmax(8rem, 2fr)', py: 0.875, borderTop: 1, borderColor: 'divider' }}>
            <Typography component="time" variant="body2" color="text.secondary">{formatDateDMY(row.date)}</Typography>
            <OperationalPill status={row.status} /><Typography variant="body2" fontWeight={600} sx={{ color: teal, overflowWrap: 'anywhere' }}>{row.unit_name || 'Unassigned unit'}</Typography>
            <Box aria-hidden="true" sx={{ color: 'text.disabled' }}>·</Box>
            <Box sx={{ minWidth: 0 }}><Typography variant="body2" noWrap title={row.description}>{row.description}</Typography>
              <Typography variant="caption" color="text.secondary">{assignee(row)}</Typography></Box>
          </Box>)}
          <Typography variant="body2" color="text.secondary" sx={{ py: 1, borderTop: 1, borderColor: 'divider' }}>
            {g.summary ?? `${pending} pending · ${g.rows.length - pending} completed but ${g.unresolved}`}
          </Typography>
        </Paper>;
      })}
    </Box>}
    {review === 'bookings' ? <Drawer open anchor="right" onClose={() => setReview(null)} slotProps={{ paper: { role: 'dialog', 'aria-label': 'Review cancelled reservations', sx: { width: 540, maxWidth: '100vw' } } }}>
      <Box sx={{ position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1, borderBottom: 1, borderColor: 'divider', p: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h4">Review cancelled reservations ({cancelled.length})</Typography>
          <IconButton aria-label="Close review" onClick={() => setReview(null)}><Close /></IconButton>
        </Box>
        <Typography color="text.secondary">{new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01T00:00:00Z'))} · {company}</Typography>
      </Box>
      <Box sx={{ p: 2 }}>{cancelled.length ? <BookingReviewRows canReview={canReviewBookings} rows={cancelled} {...bookingReviews} onSaved={onSaved} /> : 'No cancelled reservations with amounts.'}</Box>
    </Drawer> : review && <WarningReview group={groups.find(g => g.key === review)} company={company} month={month}
      onClose={() => setReview(null)} onSaved={onSaved} />}
  </>;
}
