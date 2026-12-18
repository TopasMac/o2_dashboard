import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, ListSubheader, Menu, MenuItem, Stack, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { BoltIcon, LockClosedIcon, ArrowUpRightIcon, BuildingOfficeIcon, HomeModernIcon, PlusIcon, WrenchIcon, WalletIcon, CalendarDaysIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Link } from 'react-router-dom';
import CleaningServicesOutlined from '@mui/icons-material/CleaningServicesOutlined';
import AddToCalendar from '@mui/icons-material/CalendarTodayOutlined';
import ServiceJobs from '../../pages/ServiceJobs';
import NewO2TransactionForm from '../forms/NewO2TransactionForm';
import UnitTransactionNewFormRHF from '../forms/UnitTransactionNewFormRHF';
import HKTransactionNewFormRHF from '../forms/HKTransactionNewFormRHF';
import BookingNewFormRHF from '../forms/BookingNewFormRHF';
import BlockCalFormRHF from '../forms/BlockCalFormRHF';
import api from '../../api';
import { dashboardFormSx, DashboardFormActions } from '../layout/DashboardForm';
const titles = {
  o2: 'New HausIn Transaction',
  unit: 'New Unit Transaction',
  hk: 'New Housekeepers Transaction',
  booking: 'New Reservation',
  block: 'New Block / Hold'
};
const transactions = [
  { key: 'o2', name: 'HausIn', icon: BuildingOfficeIcon, to: '/o2-transactions' },
  { key: 'unit', name: 'Unit', icon: HomeModernIcon, to: '/unit-transactions' },
  { key: 'hk', name: 'Housekeepers', icon: CleaningServicesOutlined, to: '/hk-transactions' },
];

const reservationChoices = [
  { key: 'booking', name: 'New Reservation', icon: CalendarDaysIcon },
  { key: 'block', name: 'New Block / Hold', icon: LockClosedIcon },
];

function TaskListIcon({ width, height }) {
  return (
    <svg width={width} height={height} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7l2 2 4-5M13 7h8M13 17h8" />
      <circle cx="6" cy="17" r="2.25" />
    </svg>
  );
}

function QuickActionMenu({ menu, onClose, onCreate }) {
  const { colors } = useTheme().hausin;
  const navigating = menu.mode === 'open';
  const reservation = menu.mode === 'reservation';
  const heading = reservation ? 'New reservation' : navigating ? 'Open transactions' : 'New transaction';
  const choices = reservation ? reservationChoices : transactions;
  const HeadingIcon = navigating ? WalletIcon : PlusIcon;
  const EndIcon = navigating ? ArrowUpRightIcon : PlusIcon;
  return (
    <Menu open anchorEl={menu.anchor} onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: { sx: { mt: 0.5, width: 302, borderRadius: '12px', border: '1px solid ' + colors.border, boxShadow: 3 } },
        list: { 'aria-label': heading, sx: { p: 1 } },
      }}>
      <ListSubheader disableSticky sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25,
        bgcolor: alpha(colors.primaryTeal, 0.09), color: colors.textPrimary, fontWeight: 600,
        fontSize: 14, lineHeight: '38px', borderRadius: '8px' }}>
        <HeadingIcon width={19} color={colors.primaryTeal} />{heading}
      </ListSubheader>
      {choices.map(({ key, name, icon: Icon, to }) => (
        <MenuItem key={key} {...(navigating ? { component: Link, to } : {})}
          onClick={() => { onClose(); if (!navigating) onCreate(key); }}
          sx={{ gap: 1, px: 1.25, minHeight: 44, fontSize: 14,
            '&:not(:last-child)': { borderBottom: '1px solid ' + colors.border } }}>
          <Icon style={{ width: 19, height: 19, color: colors.primaryTeal }} />
          <Box component="span" sx={{ flex: 1 }}>{name}{reservation ? '' : navigating ? ' Transactions' : ' Transaction'}</Box>
          <EndIcon width={15} color={colors.primaryTeal} />
        </MenuItem>
      ))}
    </Menu>
  );
}

export default function DashboardQuickActions({
  isAdmin,
  compact = false,
  mobile = false,
  onNewTask,
  onSaved
}) {
  const {
    hausin: {
      colors
    }
  } = useTheme();
  const showTask = isAdmin && !mobile && Boolean(onNewTask);
  const [menu, setMenu] = useState(null);
  const [selection, setSelection] = useState(null);
  const [action, setAction] = useState(null);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [createdHK, setCreatedHK] = useState(null);
  const formId = 'homepage-' + action + '-form';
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
    setSaving(false);
    setAction(null);
    setError('');
    onSaved?.();
  };
  const choose = value => {
    setCreatedHK(null);
    setSelection(null);
    setError('');
    setAction(value);
  };
  async function saveHK(payload) {
    const { data } = await api.post('/api/hk-transactions', payload);
    setCreatedHK(data || {});
    return data;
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
    ...(compact && { display: 'flex', flexDirection: 'column' }),
    px: compact ? 1 : 2,
    py: compact ? 1.75 : 2
  }}>
      {mobile ? <div className="agenda-actions">
        <button disabled={!isAdmin} onClick={() => choose('service')}><WrenchIcon />Nuevo Servicio</button>
        <button onClick={() => setSelection('reservation')}><span className="agenda-calendar-add"><AddToCalendar /></span>Nueva Reserva</button>
      </div> : <><Stack direction="row" alignItems="center" gap={1} sx={{
      mb: compact ? 1.5 : 1.25
    }}><BoltIcon width={23} color={colors.primaryTeal} /><Typography component="h2" sx={{
        fontSize: compact ? 16 : 20,
        fontWeight: 700
      }}>Quick Actions</Typography></Stack>
      <Box sx={{
      display: 'grid',
      flex: compact ? 1 : undefined,
      gridTemplateColumns: {
        xs: '1fr',
        sm: compact && showTask ? 'repeat(2, minmax(0, 1fr))' : '1fr',
        md: showTask ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))',
        lg: compact ? (showTask ? 'repeat(2, minmax(0, 1fr))' : '1fr') : showTask ? 'repeat(4, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))'
      },
      gap: compact ? 0.875 : 1.5
    }}>
        {[{
          title: 'New Reservation', icon: CalendarDaysIcon, linkLabel: 'Open Calendar', to: '/bookings-timeline',
          menuMode: 'reservation'
        }, {
          title: 'New Transaction', icon: WalletIcon, linkLabel: 'Open transactions',
          menuMode: 'create'
        }, ...(showTask ? [{
          title: 'New Task', icon: TaskListIcon, linkLabel: 'Open My Tasks', to: '/my-tasks',
          run: () => onNewTask()
        }] : []), {
          title: 'New Service Job', icon: WrenchIcon, linkLabel: 'Open Service Jobs', to: '/service-jobs',
          run: () => choose('service'), disabled: !isAdmin
        }].map(({ title, icon: Icon, linkLabel, to, run, menuMode, disabled }) => (
          <Box key={title} sx={{
            display: 'flex', minHeight: compact ? (showTask ? 38 : 29) : 52, borderRadius: '10px', overflow: 'hidden',
            border: '1px solid ' + alpha(colors.primaryTeal, 0.13), bgcolor: alpha(colors.primaryTeal, 0.045),
            opacity: disabled ? 0.5 : 1,
            '& .MuiButtonBase-root:hover': { bgcolor: alpha(colors.primaryTeal, 0.13) },
            '& .Mui-focusVisible': { outline: '2px solid ' + colors.primaryTeal, outlineOffset: -2 },
          }}>
            <ButtonBase aria-label={linkLabel} title={linkLabel} disabled={disabled}
              {...(to ? (disabled ? {} : { component: Link, to }) : {
                'aria-haspopup': 'menu', 'aria-expanded': menu?.mode === 'open',
                onClick: event => setMenu({ mode: 'open', anchor: event.currentTarget }),
              })}
              sx={{ width: compact ? 35 : 52, flexShrink: 0, color: colors.primaryTeal,
                bgcolor: alpha(colors.primaryTeal, 0.07), borderRadius: '8px' }}>
              <Icon width={22} height={22} />
            </ButtonBase>
            <ButtonBase disabled={disabled} onClick={menuMode ? event => setMenu({ mode: menuMode, anchor: event.currentTarget }) : run}
              {...(menuMode && { 'aria-haspopup': 'menu', 'aria-expanded': menu?.mode === menuMode })}
              sx={{ flex: 1, gap: 0.5, justifyContent: 'space-between', px: compact ? 0.75 : 1.25, textAlign: 'left',
                color: colors.textPrimary, fontSize: compact ? { xs: 12, xl: 13 } : 14, fontWeight: 600 }}>
              {title}<ChevronRightIcon width={17} color={colors.primaryTeal} style={{ flexShrink: 0 }} />
            </ButtonBase>
          </Box>
        ))}
      </Box></>}
      {menu && <QuickActionMenu menu={menu} onClose={() => setMenu(null)} onCreate={choose} />}
      <Dialog open={Boolean(selection)} onClose={() => setSelection(null)} fullWidth maxWidth="xs" sx={{
      '& .MuiButton-outlined': {
        color: colors.primaryTeal,
        borderColor: colors.primaryTeal
      }
    }} aria-labelledby="quick-action-select-title" disableAutoFocus={false} disableEnforceFocus={false} disableRestoreFocus={false}>
        <DialogTitle id="quick-action-select-title">New Reservation</DialogTitle>
        <DialogContent><Stack gap={1}>{reservationChoices.map(({ key: value, name: label }) => <Button key={value} variant="outlined" onClick={() => choose(value)} sx={{
            justifyContent: 'space-between',
            py: 1.5
          }}>{label}<ChevronRightIcon width={18} /></Button>)}</Stack></DialogContent>
        <DialogActions><Button onClick={() => setSelection(null)}>Cancel</Button></DialogActions>
      </Dialog>
      {action === 'service' && isAdmin && <ServiceJobs createOnly dashboard={!mobile} onClose={close} onSaved={saved} />}
      <Dialog fullScreen={mobile} open={Boolean(titles[action])} onClose={close} fullWidth maxWidth="md" sx={mobile ? {
      '& .MuiButton-contained': {
        bgcolor: colors.primaryTeal
      },
      '& .MuiButton-text, & .MuiButton-outlined': {
        color: colors.primaryTeal
      }
    } : dashboardFormSx} aria-labelledby="quick-action-form-title" disableAutoFocus={false} disableEnforceFocus={false} disableRestoreFocus={false}>
        <DialogTitle id="quick-action-form-title">{titles[action]}</DialogTitle>
        <DialogContent sx={{
        ...(mobile && { pt: '12px !important' }),
        overflowX: 'hidden',
        ...(mobile && action === 'block' ? { '& form div': { maxWidth: '100%', minWidth: 0 } } : {})
      }}>
          {error && <Alert severity="error" sx={{
          mb: 2
        }}>{error}{action === 'hk' && !options && <Button onClick={() => setRetry(n => n + 1)}>Retry</Button>}</Alert>}
          {action === 'o2' && <NewO2TransactionForm formId={formId} onSubmittingChange={setSaving} onSaved={saved} onCancel={close} />}
          {action === 'unit' && <UnitTransactionNewFormRHF dashboard formId={formId} onSubmittingChange={setSaving} onSave={saved} onClose={close} />}
          {action === 'hk' && (options ? <HKTransactionNewFormRHF dashboard formId={formId} unitOptions={options.units} categoryOptions={options.categories} onSubmit={saveHK} resumeAttachmentRetries onSubmittingChange={(busy) => { setSaving(busy); if (busy) setError(''); }} onSubmitError={hkSubmissionError} onSubmitComplete={saved} onClose={close} /> : !error && <Typography role="status">Loading form options…</Typography>)}
          {action === 'booking' && <BookingNewFormRHF layout={mobile ? 'mobile' : 'dashboard'} formId={formId} onSaved={saved} onCancel={close} hideActions={!mobile} hideTitle={!mobile} onSubmittingChange={mobile ? undefined : setSaving} />}
          {action === 'block' && <BlockCalFormRHF dashboard={!mobile} formId={formId} onSubmittingChange={mobile ? undefined : setSaving} onSuccess={saved} />}
        </DialogContent>
        {mobile ? <DialogActions><Button disabled={saving} onClick={close}>Close</Button>{action === 'block' && <Button variant="contained" type="submit" form={formId}>Save</Button>}</DialogActions> : (
          <DashboardFormActions formId={formId} onCancel={close} saving={saving}
            disabled={action === 'hk' && (!options || (Boolean(createdHK) && !createdHK.id))}
            saveLabel={action === 'hk' && createdHK ? 'Retry attachments' : 'Save'} />
        )}
      </Dialog>
    </Box>;
}
