import { dashboardFormSx, DashboardFormActions } from '../layout/DashboardForm';
import React, { useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';
import api from '../../api';
import { CANCUN_TZ } from '../../utils/dateTimeCancun';

// Same category ID and descriptions used by service-payment reconciliation.
const CATEGORY_ID = 1;
const DESCRIPTIONS = { HOA: 'HOA', Internet: 'Internet', CFE: 'CFE', Water: 'Aguakan' };

export default function ServicePaymentDialog({ dashboard = false, alert, onClose, onSaved }) {
  const dashboardFormId = React.useId();
  const description = DESCRIPTIONS[alert.service];
  const serviceLabel = alert.service === 'Water' ? 'Agua' : alert.service;
  const [date, setDate] = useState(() => new Date().toLocaleString('sv-SE', { timeZone: CANCUN_TZ }).slice(0, 10));
  const [amount, setAmount] = useState(alert.amount == null ? '' : String(alert.amount));
  const [comments, setComments] = useState('');
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const inFlight = useRef(false);

  const close = () => {
    if (inFlight.current) return;
    // If only the attachment failed, the payment already exists: refresh on close too.
    if (created) onSaved();
    else onClose();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (inFlight.current) return;
    const amountText = String(amount).trim().replace(',', '.');
    const value = Number(amountText);
    if (!description || !Number.isInteger(Number(alert.unitId)) || Number(alert.unitId) <= 0
      || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
      || !/^\d+(?:\.\d{1,2})?$/.test(amountText) || !Number.isFinite(value) || value <= 0) {
      setError('Enter a valid date and an amount greater than zero, with up to two decimal places.');
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError('');
    let transaction = created;
    try {
      if (!transaction) {
        const { data } = await api.post('/api/unit_transactions', {
          date,
          unit: `/api/units/${Number(alert.unitId)}`,
          category: `/api/transaction_categories/${CATEGORY_ID}`,
          type: 'Gasto',
          description,
          amount: value.toFixed(2),
          comments,
          costCenter: 'Client',
        });
        transaction = data;
        setCreated(transaction);
      }
      if (file) {
        const body = new FormData();
        body.append('file', file, file.name);
        body.append('targetType', 'unit_transactions');
        body.append('targetId', String(transaction.id));
        body.append('categoryId', String(CATEGORY_ID));
        body.append('category', 'Pago de Servicios');
        body.append('categoryName', 'Pago de Servicios');
        body.append('unitId', String(alert.unitId));
        body.append('description', description);
        body.append('dateForName', date);
        body.append('mode', 'replace');
        body.append('scope', 'per-parent');
        await api.post('/api/documents', body);
      }
      onSaved();
    } catch {
      setError(transaction
        ? 'Payment saved, but the attachment failed. Retry upload or close; the payment will not be created again.'
        : 'Could not save the payment. Please try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="service-payment-title"
      sx={dashboard ? dashboardFormSx : { '& .MuiButton-root': { color: (theme) => theme.hausin?.colors?.primaryTeal || '#1E6F68' },
        '& .MuiButton-contained': {
          color: '#fff', backgroundColor: (theme) => theme.hausin?.colors?.primaryTeal || '#1E6F68',
          '&:hover': { backgroundColor: (theme) => theme.hausin?.colors?.primaryTeal || '#1E6F68' },
        } }}>
      <DialogTitle id="service-payment-title">Register {serviceLabel} Payment</DialogTitle>
      <DialogContent><Box component="form" id={dashboardFormId} aria-label="Register service payment" onSubmit={submit} sx={{ display: 'grid', gap: 2, pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField size="small" label="Unit" value={alert.unitName || `#${alert.unitId}`} disabled fullWidth />
          <TextField size="small" label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)}
            required disabled={saving || !!created} slotProps={{ inputLabel: { shrink: true } }}
            helperText={`Alert period: ${alert.yearMonth}. The payment is recorded for the selected date.`} />
          <TextField size="small" label="Category" value="Pago de Servicios" disabled />
          <TextField size="small" label="Description" value={description || ''} disabled />
          <TextField size="small" label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)}
            required disabled={saving || !!created} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
          <TextField size="small" label="Comments" value={comments} onChange={(e) => setComments(e.target.value)}
            multiline rows={3} disabled={saving || !!created} />
          <Box>
            <Button component="label" disabled={saving}>
              Attach file
              <input aria-label="Attachment" type="file" hidden accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </Button>
            {file && <Box component="span" sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>{file.name}</Box>}
          </Box>
        </Box></DialogContent>
        {dashboard ? <DashboardFormActions formId={dashboardFormId} saving={saving} onCancel={close} saveLabel={saving ? 'Saving…' : created ? 'Retry upload' : 'Save'} /> : <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={close} disabled={saving}>{created ? 'Close' : 'Cancel'}</Button>
          <Button type="submit" form={dashboardFormId} variant="contained" disabled={saving}>
            {saving ? 'Saving…' : created ? 'Retry upload' : 'Save'}
          </Button>
        </DialogActions>}
    </Dialog>
  );
}
