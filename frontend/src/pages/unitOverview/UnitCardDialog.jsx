import React, { useEffect, useState } from 'react';
import {
  Alert, Autocomplete, Checkbox, CircularProgress, Dialog, DialogContent,
  DialogTitle, ButtonBase, MenuItem, Stack, TextField,
} from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { dashboardFormSx, DashboardFormActions } from '../../components/layout/DashboardForm';
import dayjs from 'dayjs';
import { DatePicker, LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import api from '../../api';

const dateFormat = 'DD-MM-YYYY';
export const managementDate = value => value ? dayjs(value).format(dateFormat) : '';

export const cardTitles = {
  identity: 'Unit Information', management: 'Management & Financial',
  access: 'Access & Connectivity', services: 'Services',
};
export const serviceLabels = { cfe: 'CFE', hoa: 'HOA', internet: 'Internet', water: 'Water (Aguakan)' };
const grid = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2,minmax(0,1fr))' }, gap: 2 };
const wide = { gridColumn: '1 / -1' };
const threeColumns = { ...grid, ...wide, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' } };
const money = { type: 'number', inputProps: { min: 0, step: '0.01' } };
const day = { type: 'number', inputProps: { min: 1, max: 31 } };
const readonly = { InputProps: { readOnly: true } };

function Relation({ kind, label, original, change, children }) {
  const condo = kind === 'condo';
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(() => original[kind + '_id']
    ? { id: original[kind + '_id'], name: original[kind + '_name'], city: original.city } : null);
  const [options, setOptions] = useState([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    setOptions([]);
    setError(false);
    setLoading(Boolean(query));
    if (!query) return;
    let active = true;
    const timer = setTimeout(() => {
      api.get('/api/' + kind + 's', { params: { [condo ? 'condoName' : 'name']: query } }).then(({ data }) => {
        if (!active) return;
        const rows = Array.isArray(data) ? data : data['hydra:member'] || data.member || data.items || data.rows || [];
        setOptions(rows.map(r => ({ id: Number(r.id), city: r.city, name: r.condoName || r.name || r[kind + '_name'] })));
        setError(false);
      }).catch(() => { if (active) setError(true); })
        .finally(() => { if (active) setLoading(false); });
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [condo, kind, query]);
  return <>
    <Autocomplete sx={kind === 'client' ? wide : undefined} options={options} value={selected}
    forcePopupIcon={false}
    open={Boolean(query)}
    onClose={() => setQuery('')}
    loading={loading}
    isOptionEqualToValue={(option, value) => option.id === value.id}
    getOptionLabel={option => option.name || ''}
    onInputChange={(_, text, reason) => setQuery(reason === 'input' ? text.trim() : '')}
    onChange={(_, option) => {
      setSelected(option);
      change(kind + '_id', option?.id ?? null);
      if (condo) change('city', original.city);
    }}
    renderInput={params => <TextField {...params} placeholder="Type to search" label={label} error={error} helperText={error ? 'Could not load choices.' : null} />} />
    {condo && (selected ? <TextField label="City" value={selected.city ?? ''} {...readonly} /> : children)}
  </>;
}

export default function UnitCardDialog({ unit, card, close, saved, listingOnly = false }) {
  const path = '/api/unit-details/' + unit.id + '/cards/' + card;
  const [original, setOriginal] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [changes, setChanges] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api.get(path).then(({ data }) => { if (live) setOriginal(data); })
      .catch(() => { if (live) setError('Could not load this section. Close and try again.'); });
    return () => { live = false; };
  }, [path]);
  const values = { ...original, ...changes };
  const [invalidDate, setInvalidDate] = useState(false);
  const dirty = invalidDate || Object.keys(changes).length > 0;
  function change(key, value) {
    setChanges(previous => {
      const next = { ...previous };
      if (key === 'payment_type' && value === 'CLIENT') delete next.airbnb_pay_route;
      if (String(original[key] ?? '') === String(value ?? '')) delete next[key];
      else next[key] = value;
      return next;
    });
  }
  function cancel() {
    if (!busy && (!dirty || window.confirm('Discard unsaved changes?'))) close();
  }
  async function submit(event) {
    event.preventDefault();
    if (!dirty || invalidDate || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.patch(path, changes);
      saved();
    } catch (e) {
      setError(e.response?.data?.error || 'Unable to save changes. Please try again.');
      setBusy(false);
    }
  }
  function field(key, label, props = {}) {
    return <TextField label={label} value={values[key] ?? ''} {...props}
      onChange={e => {
        const v = e.target.value;
        change(key, props.type === 'number' ? (v === '' ? null : Number(v)) : v);
      }} />;
  }
  function select(key, label, choices) {
    const options = [...new Set([...choices, original[key]].filter(Boolean))];
    return field(key, label, { select: true, children: options.map(v => <MenuItem key={v} value={v}>{v}</MenuItem>) });
  }
  function serviceFields(key) {
    switch (key) {
      case 'cfe': return <>
        {field('cfe_name','Account holder')}
        {field('cfe_reference','CFE reference')}
        <Stack sx={threeColumns}>
          {select('cfe_period','Billing period',['Monthly','BiMonthly'])}
          {field('cfe_payment_day','Payment day',day)}
          {field('cfe_starting_month','Starting month',{ type: 'number', inputProps: { min: 1, max: 12 } })}
        </Stack>
      </>;
      case 'hoa': return field('hoa_amount','Monthly amount',money);
      case 'internet': return <>
        <Stack sx={threeColumns}>
          {select('internet_isp','Provider',['Telmex','Totalplay'])}
          {field('internet_reference','Reference')}
          {field('internet_cost','Monthly cost',money)}
        </Stack>
        {field('internet_deadline','Payment day',day)}
        {field('internet_pago','Payment reference',{ inputProps: { inputMode: 'numeric', pattern: '[0-9]*', maxLength: 64 } })}
      </>;
      case 'water': return <>
        {field('water_reference','Water reference')}
        {field('water_deadline','Payment day',day)}
      </>;
      default: return null;
    }
  }
  return <Dialog open sx={dashboardFormSx} fullWidth maxWidth="sm" onClose={cancel} aria-labelledby="card-title">
    <DialogTitle id="card-title">{cardTitles[card]} · {unit.unit_name}</DialogTitle>
    <DialogContent>
      {!original && !error && <CircularProgress aria-label="Loading section" />}
      {original && <form id="unit-card-form" onSubmit={submit} autoComplete="off">
        <fieldset disabled={busy} style={{ margin: 0, border: 0, padding: '8px 0 0', minWidth: 0 }}>
          {card === 'identity' && <Stack sx={grid}>
            {field('unit_name','Unit name',{ required: true, inputProps: { pattern: '.*\\S.*' } })}
            {select('status','Status',['Active','Onboarding','Alor','Inactive'])}
            <Relation kind="condo" label="Condominium" original={original} change={change}>
              {select('city', 'City', ['Playa del Carmen', 'Tulum'])}
            </Relation>
            {field('unit_number','Unit number')}
            {field('unit_floor','Floor')}
            {changes.status === 'Inactive' && <Alert severity="info" sx={wide}>Making this unit inactive sets its end date if missing and disables private iCal.</Alert>}
            {changes.status === 'Active' && <Alert severity="info" sx={wide}>Activation keeps the current private iCal setting. Units with a management end date require review first.</Alert>}
          </Stack>}
          {card === 'management' && <Stack sx={grid}>
            {!listingOnly && <>
              <Relation kind="client" label="Client" original={original} change={change} />
              <LocalizationProvider dateAdapter={AdapterDayjs}>
                <DatePicker label="Management start" format={dateFormat}
                  defaultValue={original.date_started ? dayjs(original.date_started) : null}
                  onError={reason => setInvalidDate(Boolean(reason))}
                  onChange={(date, context) => {
                    if (!context.validationError) change('date_started', date?.format('YYYY-MM-DD') ?? null);
                  }} />
              </LocalizationProvider>
              {original.date_ended && <TextField label="Management end" value={managementDate(original.date_ended)} {...readonly}
                helperText="Set when the unit becomes inactive." />}
              {field('cc_email','CC email',{ type: 'email', inputProps: { multiple: true } })}
              {field('cleaning_fee','Cleaning fee',money)}
              {field('linens_fee','Linens fee',money)}
            </>}
            {listingOnly && <>
              {select('host_type','Host type',['Host','Co-Host'])}
              {select('payment_type','Payment type',['OWNERS2','CLIENT'])}
              {values.payment_type === 'CLIENT'
                ? <TextField label="Payment route" disabled value="Client" />
                : select('airbnb_pay_route','Payment route',['Espiral','Santander','Client'])}
              {changes.payment_type === 'CLIENT' && <Alert severity="info" sx={wide}>Airbnb payments will be routed to the client.</Alert>}
            </>}
          </Stack>}
          {card === 'access' && <Stack sx={grid}>
            {select('access_type','Access type',['Lockbox','Smart Lock'])}
            {field('access_code','Access code')}
            {field('backup_lockbox','Backup lockbox')}
            {field('door_code','Building code (condo)',readonly)}
            {field('common_area_code','Common area code',{ sx: wide, inputProps: { maxLength: 255 }, autoComplete: 'off' })}
            {field('wifi_name','Wi-Fi name')}
            {field('wifi_password','Wi-Fi password')}
            <small style={wide}>The building code is managed in Condominiums.</small>
          </Stack>}
          {card === 'services' && <Stack spacing={1}>
            <div>Check the services HausIn pays for. Expand any service to edit its details.</div>
            {Object.entries(serviceLabels).map(([key, label]) => {
              const checked = !!values[key];
              const open = expanded === key;
              return <Stack key={key} sx={{ borderBottom: 1, borderColor: 'divider' }}>
                <Stack direction="row" alignItems="center">
                  <Checkbox checked={checked} inputProps={{ 'aria-label': label }}
                    onChange={(_, next) => change(key, next)} />
                  <ButtonBase type="button" aria-expanded={open}
                    onClick={() => setExpanded(open ? null : key)}
                    sx={{ flex: 1, minHeight: 42, justifyContent: 'space-between', fontWeight: 500 }}>
                    {label}
                    <ChevronRight sx={{ color: theme => theme.hausin.colors.primaryTeal,
                      transform: open ? 'rotate(90deg)' : undefined }} />
                  </ButtonBase>
                </Stack>
                <div hidden={!open} role="group" aria-label={label}
                  onInvalid={() => setExpanded(key)}>
                  <Stack sx={{ ...grid, pt: 1, pb: 2 }}>{serviceFields(key)}</Stack>
                </div>
              </Stack>;
            })}
          </Stack>}
        </fieldset>
      </form>}
      {error && <Alert severity="error">{error}</Alert>}
    </DialogContent>
    <DashboardFormActions formId="unit-card-form" onCancel={cancel} saving={busy} disabled={!dirty || invalidDate} />
  </Dialog>;
}
