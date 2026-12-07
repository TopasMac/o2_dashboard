import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { BoltIcon, WrenchIcon, WalletIcon, CalendarDaysIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import AddToCalendar from '@mui/icons-material/CalendarTodayOutlined';
import ServiceJobs from '../../pages/ServiceJobs';
import NewO2TransactionForm from '../forms/NewO2TransactionForm';
import UnitTransactionNewFormRHF from '../forms/UnitTransactionNewFormRHF';
import HKTransactionNewFormRHF from '../forms/HKTransactionNewFormRHF';
import BookingNewFormRHF from '../forms/BookingNewFormRHF';
import BlockCalFormRHF from '../forms/BlockCalFormRHF';
import api from '../../api';
const titles = {
  o2: 'New O2 Transaction',
  unit: 'New Unit Transaction',
  hk: 'New Housekeepers Transaction',
  booking: 'New Reservation',
  block: 'New Block / Hold'
};
export default function DashboardQuickActions({
  isAdmin,
  compact = false,
  mobile = false,
  onSaved
}) {
  const {
    hausin: {
      colors
    }
  } = useTheme();
  const [selection, setSelection] = useState(null);
  const [action, setAction] = useState(null);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (action !== 'hk') return undefined;
    let active = true;
    setOptions(null);
    setError('');
    api.get('/api/hk-transactions/form-options').then(({
      data
    }) => {
      if (active) setOptions(data);
    }).catch(() => {
      if (active) setError('Could not load form options.');
    });
    return () => {
      active = false;
    };
  }, [action, retry]);
  const close = () => {
    if (!saving) {
      setAction(null);
      setError('');
    }
  };
  const saved = () => {
    setAction(null);
    setError('');
    onSaved?.();
  };
  const choose = value => {
    setSelection(null);
    setError('');
    setAction(value);
  };
  async function saveHK(payload) {
    return (await api.post('/api/hk-transactions', payload)).data;
  }
  function hkSubmissionError(failure, context) {
    if (context?.phase === 'attachments') {
      setError(context.transactionId
        ? `Transaction #${context.transactionId} was created, but an attachment upload failed. Retry attachments to finish; successful uploads are kept.`
        : 'Transaction was created, but its ID was not returned. Close this dialog and verify it in HK Transactions before adding attachments. Do not create it again.');
    } else {
      setError('Transaction creation failed or could not be confirmed. No attachments were uploaded. Check HK Transactions before retrying after a connection error.');
    }
  }
  return <Box component="section" aria-label="Quick Actions" sx={mobile ? {} : {
    bgcolor: 'white',
    border: `1px solid ${colors.border}`,
    borderRadius: '16px',
    p: compact ? 1.5 : 2
  }}>
      {mobile ? <div className="agenda-actions">
        <button disabled={!isAdmin} onClick={() => choose('service')}><WrenchIcon />Nuevo Servicio</button>
        <button onClick={() => setSelection('reservation')}><span className="agenda-calendar-add"><AddToCalendar /></span>Nueva Reserva</button>
      </div> : <><Stack direction="row" alignItems="center" gap={1} sx={{
      mb: 1.25
    }}><BoltIcon width={23} color={colors.primaryTeal} /><Typography component="h2" sx={{
        fontSize: compact ? 16 : 20,
        fontWeight: 700
      }}>Quick Actions</Typography></Stack>
      <Box sx={{
      display: 'grid',
      gridTemplateColumns: {
        xs: '1fr',
        md: 'repeat(3, minmax(0, 1fr))',
        lg: compact ? '1fr' : 'repeat(3, minmax(0, 1fr))'
      },
      gap: compact ? 1 : 1.5
    }}>
        {[{
        title: 'New Service Job',
        subtitle: 'Maintenance & services',
        icon: WrenchIcon,
        run: () => choose('service'),
        disabled: !isAdmin
      }, {
        title: 'New Transaction',
        subtitle: 'O2 · Unit · Housekeepers',
        icon: WalletIcon,
        run: () => setSelection('transaction')
      }, {
        title: 'New Reservation',
        subtitle: 'Reservation · Block / Hold',
        icon: CalendarDaysIcon,
        run: () => setSelection('reservation')
      }].map(({
        title,
        subtitle,
        icon: Icon,
        run,
        disabled
      }) => <ButtonBase key={title} disabled={disabled} onClick={run} sx={{
        p: compact ? 1 : 2,
        borderRadius: '12px',
        border: `1px solid ${alpha(colors.primaryTeal, 0.12)}`,
        bgcolor: alpha(colors.primaryTeal, 0.045),
        display: 'flex',
        gap: compact ? 1 : 2,
        textAlign: 'left',
        justifyContent: 'flex-start',
        '&:hover': {
          bgcolor: alpha(colors.primaryTeal, 0.09)
        },
        '&.Mui-focusVisible': {
          outline: `2px solid ${colors.primaryTeal}`
        },
        '&.Mui-disabled': {
          opacity: 0.5
        }
      }}>
          <Icon width={compact ? 22 : 32} height={compact ? 22 : 32} color={colors.primaryTeal} style={{
          flexShrink: 0
        }} /><Box sx={{
          flex: 1
        }}><Typography fontWeight={700} sx={{ fontSize: compact ? 13 : 14 }}>{title}</Typography><Typography sx={{
            fontSize: compact ? 11 : 12,
            color: colors.textSecondary
          }}>{disabled ? 'Admin access required' : subtitle}</Typography></Box><ChevronRightIcon width={18} />
        </ButtonBase>)}
      </Box></>}
      <Dialog open={Boolean(selection)} onClose={() => setSelection(null)} fullWidth maxWidth="xs" sx={{
      '& .MuiButton-outlined': {
        color: colors.primaryTeal,
        borderColor: colors.primaryTeal
      }
    }} aria-labelledby="quick-action-select-title" disableAutoFocus={false} disableEnforceFocus={false} disableRestoreFocus={false}>
        <DialogTitle id="quick-action-select-title">{selection === 'transaction' ? 'New Transaction' : 'New Reservation'}</DialogTitle>
        <DialogContent><Stack gap={1}>{(selection === 'transaction' ? [['o2', 'O2 Transaction'], ['unit', 'Unit Transaction'], ['hk', 'Housekeepers Transaction']] : [['booking', 'New Reservation'], ['block', 'New Block / Hold']]).map(([value, label]) => <Button key={value} variant="outlined" onClick={() => choose(value)} sx={{
            justifyContent: 'space-between',
            py: 1.5
          }}>{label}<ChevronRightIcon width={18} /></Button>)}</Stack></DialogContent>
        <DialogActions><Button onClick={() => setSelection(null)}>Cancel</Button></DialogActions>
      </Dialog>
      {action === 'service' && isAdmin && <ServiceJobs createOnly onClose={close} onSaved={saved} />}
      <Dialog fullScreen={mobile} open={Boolean(titles[action])} onClose={close} fullWidth maxWidth="md" sx={{
      '& .MuiButton-contained': {
        bgcolor: colors.primaryTeal
      },
      '& .MuiButton-text, & .MuiButton-outlined': {
        color: colors.primaryTeal
      }
    }} aria-labelledby="quick-action-form-title" disableAutoFocus={false} disableEnforceFocus={false} disableRestoreFocus={false}>
        <DialogTitle id="quick-action-form-title">{titles[action]}</DialogTitle>
        <DialogContent sx={{
        pt: '12px !important',
        overflowX: 'hidden',
        ...(mobile && action === 'block' ? { '& form div': { maxWidth: '100%', minWidth: 0 } } : {})
      }}>
          {error && <Alert severity="error" sx={{
          mb: 2
        }}>{error}{action === 'hk' && !options && <Button onClick={() => setRetry(n => n + 1)}>Retry</Button>}</Alert>}
          {action === 'o2' && <NewO2TransactionForm onSaved={saved} onCancel={close} />}
          {action === 'unit' && <UnitTransactionNewFormRHF formId="homepage-unit-form" onSave={saved} onClose={close} showInlineActions />}
          {action === 'hk' && (options ? <HKTransactionNewFormRHF formId="homepage-hk-form" unitOptions={options.units} categoryOptions={options.categories} onSubmit={saveHK} resumeAttachmentRetries onSubmittingChange={(busy) => { setSaving(busy); if (busy) setError(''); }} onSubmitError={hkSubmissionError} onSubmitComplete={saved} onClose={close} showInlineActions /> : !error && <Typography role="status">Loading form options…</Typography>)}
          {action === 'booking' && <BookingNewFormRHF layout={mobile ? 'mobile' : 'desktop'} formId="homepage-booking-form" onSaved={saved} onCancel={close} hideActions={false} />}
          {action === 'block' && <BlockCalFormRHF formId="homepage-block-form" onSuccess={saved} />}
        </DialogContent>
        <DialogActions><Button disabled={saving} onClick={close}>Close</Button>{action === 'block' && <Button variant="contained" type="submit" form="homepage-block-form">Save</Button>}</DialogActions>
      </Dialog>
    </Box>;
}
