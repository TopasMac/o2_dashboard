import { parseBookingDate, validateBookingDates } from './bookingDates';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import RHFTextField from './rhf/RHFTextField';
import RHFSelect from './rhf/RHFSelect';
import RHFDatePicker from './rhf/RHFDatePicker';
import api from '../../api';
import { CANCUN_TZ } from '../../utils/dateTimeCancun';
import useUnitCalendarAvailability from '../../hooks/useUnitCalendarAvailability';
import { toast } from 'react-toastify';

const STATUS_OPTIONS = [
  { value: 'Upcoming', label: 'Upcoming' },
  { value: 'Ongoing', label: 'Ongoing' },
  { value: 'Past', label: 'Past' },
  { value: 'Cancelled', label: 'Cancelled' },
];

const PAYMENT_METHODS = [
  { value: 'platform', label: 'Platform' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'no_pay', label: 'No Pay' },
];

const SOURCE_OPTIONS = [
  { value: 'Private', label: 'Private' },
  { value: 'Airbnb', label: 'Airbnb' },
];

const GUEST_TYPE_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'owner', label: 'Owner' },
  { value: 'previous', label: 'Previous' },
];

const SchemaCore = z.object({
  source: z.enum(['Private', 'Airbnb'], { required_error: 'Select a source' }),
  confirmationCode: z.string().trim().toUpperCase().optional(),
  unitId: z.coerce.number().int({ message: 'Select a unit' }).positive('Select a unit'),
  unitName: z.string().optional(),
  city: z.string().optional(),
  status: z.enum(['Upcoming', 'Ongoing', 'Past', 'Cancelled']).default('Upcoming'),
  guestType: z.enum(['new', 'owner', 'previous']).default('new'),
  guestName: z.string().min(1, 'Guest name is required'),
  guests: z.coerce.number().int().min(0, 'Guests must be ≥ 0').optional(),
  checkIn: z.string().min(1, 'Check-in is required'), // YYYY-MM-DD
  checkOut: z.string().min(1, 'Check-out is required'),
  payout: z.string().optional(), // normalized numeric string via RHFTextField
  paymentMethod: z.enum(['platform', 'cash', 'card', 'no_pay']).optional(),
  cleaningFee: z.string().optional(), // normalized numeric string
  commissionPercent: z.string().optional(), // normalized numeric string
  notes: z.string().optional(),
  checkInNotes: z.string().optional(),
  checkOutNotes: z.string().optional(),
  isPaid: z.coerce.boolean().optional(),
});

const Schema = SchemaCore.superRefine((data, ctx) => {
  validateBookingDates(data, ctx);
  if (data.source === 'Airbnb' && !data.confirmationCode) {
    ctx.addIssue({ code: 'custom', path: ['confirmationCode'], message: 'Confirmation code is required' });
  }
  const source = (data.source || '').toLowerCase();
  const paymentMethod = (data.paymentMethod || '').toLowerCase();
  const isPaid = !!data.isPaid;

  if (source === 'private' && paymentMethod === 'cash' && isPaid) {
    if (!data.notes || !data.notes.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Please add payment description',
      });
    }
  }
});

function normalizeNumberString(s) {
  if (s == null || s === '') return null;
  const n = Number(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function AirbnbCommission({ unitId, checkIn, label }) {
  const [rate, setRate] = useState(null);
  const [failed, setFailed] = useState(false);
  const ready = Boolean(unitId && parseBookingDate(checkIn));

  useEffect(() => {
    if (!ready) return undefined;
    let active = true;
    api.get('/api/bookings/manual-airbnb/commission', { params: { unitId, checkIn } })
      .then(({ data }) => {
        if (!active) return;
        if (Number.isFinite(data?.commissionPercent)) setRate(data.commissionPercent);
        else setFailed(true);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [unitId, checkIn, ready]);

  return (
    <TextField
      label={label} size="small" fullWidth margin="dense"
      value={rate === null ? '' : String(rate).replace('.', ',')}
      InputProps={{ readOnly: true, endAdornment: <InputAdornment position="end">%</InputAdornment> }}
      error={failed}
      helperText={failed ? 'Commission unavailable' : !ready ? 'Select unit and check-in' : rate === null ? 'Loading…' : ''}
    />
  );
}

export default function BookingNewFormRHF({
  layout = 'desktop', // 'desktop' | 'dashboard' | 'mobile'
  initialUnit = null, // { id, label, city, cleaningFee? }
  initialCheckIn = '',
  initialCheckOut = '',
  onSaved,
  onCancel,
  onSubmit: onSubmitProp, // optional external submit handler
  formId,
  hideTitle = false,
  onSubmittingChange,
  hideActions = true,    // hide internal Save/Cancel by default for AppDrawer usage
}) {
  const [unitOptions, setUnitOptions] = useState([]);
  const [loadingUnits, setLoadingUnits] = useState(false);
  // calendar availability is handled by useUnitCalendarAvailability

  // Load units (minimal fields)
  useEffect(() => {
    let alive = true;
    (async () => {
      setLoadingUnits(true);
      try {
        const res = await api.get('/api/unit-list/active');
        const items = Array.isArray(res.data) ? res.data : (res.data?.member || res.data?.['hydra:member'] || []);
        const mapped = items.map((u) => ({
          id: Number(u.id),
          label: u.unit_name || u.unitName,
          city: u.city || '',
          cleaningFee: u.cleaning_fee ?? u.cleaningFee ?? null,
          commissionPercent: u.commission_percent ?? u.commissionPercent ?? null,
        })).filter((u) => Number.isFinite(u.id) && u.label);
        if (alive) setUnitOptions(mapped);
      } catch (e) {
        console.error('load units failed', e);
        if (alive) setUnitOptions([]);
      } finally {
        if (alive) setLoadingUnits(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const defaultValues = useMemo(() => ({
    source: 'Private',
    confirmationCode: '',
    unitId: initialUnit?.id ?? undefined,
    unitName: initialUnit?.label ?? '',
    city: initialUnit?.city ?? '',
    status: 'Upcoming',
    guestType: 'new',
    guestName: '',
    guests: undefined,
    checkIn: initialCheckIn || '',
    checkOut: initialCheckOut || '',
    payout: '',
    paymentMethod: 'cash',
    cleaningFee: initialUnit?.cleaningFee != null ? String(initialUnit.cleaningFee) : '',
    commissionPercent: '20',
    notes: '',
    checkInNotes: '',
    checkOutNotes: '',
    isPaid: false,
  }), [initialUnit]);

  const emptyValues = useMemo(() => ({
    source: 'Private',
    confirmationCode: '',
    unitId: undefined,
    unitName: '',
    city: '',
    status: 'Upcoming',
    guestType: 'new',
    guestName: '',
    guests: undefined,
    checkIn: '',
    checkOut: '',
    payout: '',
    paymentMethod: 'cash',
    cleaningFee: '',
    commissionPercent: '',
    notes: '',
    checkInNotes: '',
    checkOutNotes: '',
    isPaid: false,
  }), []);

  const { control, handleSubmit, trigger, watch, setValue, getValues, reset, formState: { isSubmitting } } = useForm({
    resolver: zodResolver(Schema),
    defaultValues,
    mode: 'onBlur',
  });

  // Reset defaults when caller provides a new unit or initial dates (e.g., from timeline selection)
  useEffect(() => {
    reset({
      ...defaultValues,
      unitId: initialUnit?.id ?? undefined,
      unitName: initialUnit?.label ?? '',
      city: initialUnit?.city ?? '',
      checkIn: initialCheckIn || '',
      checkOut: initialCheckOut || '',
    });
  }, [initialUnit, initialCheckIn, initialCheckOut, reset, defaultValues]);

  const source = watch('source');
  const unitId = watch('unitId');
  const guestType = watch('guestType');

  // When unit changes, populate unitName, city, cleaningFee default and commissionPercent
  useEffect(() => {
    if (!unitId) return;
    const found = unitOptions.find((u) => Number(u.id) === Number(unitId));
    if (!found) return;
    setValue('unitName', found.label || '');
    setValue('city', found.city || '');
    if (found.cleaningFee != null && String(found.cleaningFee) !== '') {
      setValue('cleaningFee', String(found.cleaningFee));
    }
    if (found.commissionPercent != null && String(found.commissionPercent) !== '') {
      setValue('commissionPercent', String(found.commissionPercent));
    } else {
      // only set default 20 if empty (so we don’t clobber a user entry)
      const current = watch('commissionPercent');
      if (current == null || String(current) === '') {
        setValue('commissionPercent', '20');
      }
    }
  }, [unitId, unitOptions, setValue, watch]);

  // When source changes, set default payment method
  useEffect(() => {
    if (source === 'Airbnb') {
      setValue('paymentMethod', 'platform');
      if (getValues('guestType') === 'owner') {
        setValue('guestType', 'new');
        if (getValues('guestName') === 'Reserva Propietario') setValue('guestName', '');
        const unit = unitOptions.find(u => Number(u.id) === Number(getValues('unitId')));
        setValue('cleaningFee', String(unit?.cleaningFee ?? ''));
        if (getValues('notes') === 'Reserva propietario') setValue('notes', '');
      }
    }
  }, [source, setValue, getValues, unitOptions]);

  useEffect(() => {
    if (source === 'Private') setValue('paymentMethod', 'cash');
  }, [source, setValue]);

  // When guestType is 'owner', autofill fields per business rules
  useEffect(() => {
    if (guestType === 'owner') {
      setValue('guestName', 'Reserva Propietario', { shouldDirty: true });
      setValue('payout', '0', { shouldDirty: true });
      setValue('cleaningFee', '0', { shouldDirty: true });
      setValue('paymentMethod', 'no_pay', { shouldDirty: true });
      {
        const base = 'Reserva propietario';
        const prev = getValues('notes');
        const next = !prev ? base : (prev.includes(base) ? prev : `${base} — ${prev}`);
        setValue('notes', next, { shouldDirty: true });
      }
    }
  }, [guestType, setValue, getValues]);

  const getUnitLabel = (opt) => opt?.label || '';
  const selectableUnitOptions = useMemo(() => {
    if (!initialUnit?.id) return unitOptions;
    const alreadyLoaded = unitOptions.some((unit) => Number(unit.id) === Number(initialUnit.id));
    return alreadyLoaded ? unitOptions : [initialUnit, ...unitOptions];
  }, [initialUnit, unitOptions]);

  const formatYMD = (d) => {
    if (!(d instanceof Date)) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const computeStatus = (checkIn, checkOut) => {
    if (!checkIn || !checkOut) return 'Upcoming';

    const parts = new Intl.DateTimeFormat('en', {
      timeZone: CANCUN_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const { year, month, day, hour } = Object.fromEntries(
      parts.map(({ type, value }) => [type, value]),
    );
    const today = `${year}-${month}-${day}`;

    if (checkOut < today || (checkOut === today && Number(hour) >= 11)) return 'Past';
    if (checkIn > today || (checkIn === today && Number(hour) < 15)) return 'Upcoming';
    return 'Ongoing';
  };

  const checkInVal = watch('checkIn');
  const checkOutVal = watch('checkOut');
  useEffect(() => {
    if (checkInVal && checkOutVal) trigger(['checkIn', 'checkOut']);
  }, [checkInVal, checkOutVal, trigger]);
  useEffect(() => {
    const st = computeStatus(checkInVal, checkOutVal);
    setValue('status', st, { shouldDirty: true });
  }, [checkInVal, checkOutVal, setValue]);
  const checkInMonthRef = useMemo(
    () => (checkInVal ? dayjs(checkInVal) : null),
    [checkInVal],
  );



  // --- Calendar availability logic via useUnitCalendarAvailability ---
  const today = useMemo(() => new Date(), []);
  const fromWide = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() - 180);
    return formatYMD(d);
  }, [today]);
  const toWide = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 365);
    return formatYMD(d);
  }, [today]);

  const wide = useUnitCalendarAvailability({
    unitId,
    from: fromWide,
    to: toWide,
    merge: 1,
    enabled: !!unitId,
    debounceMs: 0,
  });

  const range = useUnitCalendarAvailability({
    unitId,
    from: checkInVal,
    to: checkOutVal,
    merge: 1,
    enabled: !!unitId && !!checkInVal && !!checkOutVal,
    debounceMs: 300,
  });

  const calendarLoading = range.calendarLoading;
  const calendarError = range.calendarError;
  const calendarConflicts = range.hardConflicts;
  const softWarnings = range.softWarnings;

  // Compute breakdown of warning types in softWarnings
  const warningBreakdown = useMemo(() => {
    const counts = { manual: 0, o2Block: 0, o2Hold: 0 };
    (softWarnings || []).forEach((ev) => {
      const s = String(ev?.summary || '').toLowerCase();
      if (!s) return;
      if (s.includes('not available') || s.includes('airbnb')) {
        counts.manual += 1;
      } else if (s.includes('o2 hold')) {
        counts.o2Hold += 1;
      } else if (s.includes('o2 block')) {
        counts.o2Block += 1;
      }
    });
    return counts;
  }, [softWarnings]);

  // Build warning lines for each warning type present
  const warningLines = useMemo(() => {
    const lines = [];
    if (warningBreakdown.manual > 0) {
      lines.push('Warning: manual block(s) in this date range');
    }
    if (warningBreakdown.o2Block > 0) {
      lines.push('Warning: O2 block(s) in this date range');
    }
    if (warningBreakdown.o2Hold > 0) {
      lines.push('Warning: O2 hold(s) in this date range');
    }
    return lines;
  }, [warningBreakdown]);

  const handleInternalSubmit = async (payload) => {
    try {
      if (calendarConflicts.length > 0) {
        toast.error('Cannot create booking: selected dates conflict with an existing reservation.');
        return;
      }

      const url = payload.source === 'Private'
        ? '/api/bookings/private-reservation'
        : '/api/bookings/manual-airbnb';

      const res = await api.post(url, payload, {
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      });

      reset(emptyValues);
      onSaved?.(res.data);
    } catch (e) {
      console.error('Create booking failed', e);
      const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Failed to create booking';
      toast.error(msg, { autoClose: 1000 });
    }
  };

  const onSubmit = async (values) => {
    // Build payload exactly as internal does to keep single source of truth
    const payload = {
      source: values.source,
      unitId: Number(values.unitId),
      unitName: values.unitName || null,
      city: values.city || null,
      status: values.status,
      guestType: values.source === 'Airbnb' ? 'Airbnb_guest' : values.guestType,
      guest_type: values.source === 'Airbnb' ? 'Airbnb_guest' : values.guestType,
      guestName: values.guestName,
      guests: values.guests != null ? Number(values.guests) : null,
      checkIn: values.checkIn,
      checkOut: values.checkOut,
      payout: normalizeNumberString(values.payout),
      paymentMethod: values.source === 'Airbnb' ? 'platform' : values.paymentMethod || null,
      ...(values.source === 'Airbnb' ? { confirmationCode: values.confirmationCode } : {}),
      cleaningFee: normalizeNumberString(values.cleaningFee),
      ...(values.source === 'Private' ? { commissionPercent: normalizeNumberString(values.commissionPercent) } : {}),
      notes: values.notes || '',
      checkInNotes: values.checkInNotes || '',
      checkOutNotes: values.checkOutNotes || '',
      isPaid: !!values.isPaid,
    };
    if (typeof onSubmitProp === 'function') {
      try {
        await onSubmitProp(payload);
        reset(emptyValues);
      } catch (e) {
        console.error('External submit failed', e);
        const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Failed to create booking';
        toast.error(msg, { autoClose: 1000 });
      }
      return;
    }
    // Fallback to internal submission
    await handleInternalSubmit(payload);
  };

  const shouldDisableStartDate = useCallback(
    (day) => (typeof wide.shouldDisableStartDate === 'function'
      ? wide.shouldDisableStartDate(day)
      : wide.shouldDisableCalendarDate(day)),
    [wide],
  );

  const shouldDisableEndDate = useCallback(
    (day) => (typeof wide.shouldDisableEndDate === 'function'
      ? wide.shouldDisableEndDate(day)
      : wide.shouldDisableCalendarDate(day)),
    [wide],
  );

  useEffect(() => { onSubmittingChange?.(isSubmitting); }, [isSubmitting, onSubmittingChange]);

  const isMobileLayout = layout === 'mobile';
  const isDashboard = layout === 'dashboard';
  const Details = isDashboard ? Box : React.Fragment;
  const detailsProps = isDashboard ? {
    sx: {
      display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2,
      '& .MuiFormControl-root': { my: 0 },
    },
  } : {};
  const isPrivateSource = String(source).toLowerCase() === 'private';

  return (
    <Box component="form" id={formId || 'booking-new-form'} onSubmit={handleSubmit(onSubmit)} noValidate>
      {!isMobileLayout && !hideTitle && (
        <Typography variant="subtitle1" sx={{ mb: 2, fontWeight: 600 }}>
          New Booking
        </Typography>
      )}

      <Stack spacing={2}>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' } }}>
          <RHFSelect name="source" control={control} label="Source" options={SOURCE_OPTIONS} size="small" />
          {!isPrivateSource && (
            <RHFTextField name="confirmationCode" control={control} label="Confirmation Code"
              required size="small" fullWidth inputProps={{ maxLength: 20 }} />
          )}
        </Box>
        <Details {...detailsProps}>
          {/* Unit */}
          <Controller
            name="unitId"
            control={control}
            render={({ field, fieldState }) => (
              <Autocomplete
                disablePortal
                loading={loadingUnits}
                options={selectableUnitOptions}
                getOptionLabel={(opt) => opt?.label || ''}
                isOptionEqualToValue={(a, b) => Number(a?.id) === Number(b?.id)}
                value={selectableUnitOptions.find((u) => Number(u.id) === Number(field.value)) || null}
                onChange={(e, val) => field.onChange(val ? Number(val.id) : undefined)}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Unit"
                    size="small"
                    error={!!fieldState.error}
                    helperText={fieldState.error?.message}
                    fullWidth={isMobileLayout || isDashboard}
                  />
                )}
                sx={isMobileLayout || isDashboard ? { width: '100%' } : { minWidth: 260, maxWidth: 420, flex: '0 0 auto' }}
              />
            )}
          />

          {/* City (auto after Unit, read-only) */}
          <RHFTextField
            name="city"
            control={control}
            label="City"
            size="small"
            InputProps={{ readOnly: true }}
            fullWidth={isMobileLayout || isDashboard}
            sx={isMobileLayout || isDashboard ? { width: '100%' } : { maxWidth: 280 }}
          />

          {isPrivateSource ? (
            <RHFSelect name="guestType" control={control} label="Guest Type" options={GUEST_TYPE_OPTIONS}
              size="small" fullWidth={isMobileLayout || isDashboard}
              sx={isMobileLayout || isDashboard ? { width: '100%' } : { maxWidth: 260 }} />
          ) : (
            <TextField label="Guest Type" value="Airbnb Guest" size="small" margin="dense" disabled />
          )}

          {/* Status (auto from dates, read-only) */}
          <RHFTextField
            name="status"
            control={control}
            label="Status"
            size="small"
            InputProps={{ readOnly: true }}
            fullWidth={isMobileLayout || isDashboard}
            sx={isMobileLayout || isDashboard ? { width: '100%' } : { maxWidth: 260 }}
          />
        </Details>

        {/* Guest Name / Guests */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: isMobileLayout
              ? 'minmax(0, 1fr) 84px'
              : { xs: '1fr', sm: 'minmax(0, 1fr) 140px' },
            gap: isMobileLayout ? 1.25 : 2,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <RHFTextField
              name="guestName"
              control={control}
              label="Guest Name"
              size="small"
              fullWidth
            />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <RHFTextField
              name="guests"
              control={control}
              label="Guests"
              size="small"
              type="number"
              inputProps={{ min: 0 }}
              InputProps={{ endAdornment: <InputAdornment position="end">#</InputAdornment> }}
              fullWidth
            />
          </Box>
        </Box>

        {/* Check In / Check Out */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: isMobileLayout
              ? 'repeat(2, minmax(0, 1fr))'
              : { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
            gap: isMobileLayout ? 1.25 : 2,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <RHFDatePicker
              name="checkIn"
              showValidation
              control={control}
              label="Check In"
              format="DD/MM/YYYY"
              fullWidth
              size={isMobileLayout ? 'small' : undefined}
              sx={isMobileLayout ? {
                '& .MuiInputBase-input': { px: 0.75, fontSize: 13.5 },
                '& .MuiInputAdornment-root': { ml: 0 },
              } : undefined}
              shouldDisableDate={shouldDisableStartDate}
            />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <RHFDatePicker
              name="checkOut"
              showValidation
              minDate={parseBookingDate(checkInVal)?.add(1, 'day') || undefined}
              control={control}
              label="Check Out"
              format="DD/MM/YYYY"
              fullWidth
              size={isMobileLayout ? 'small' : undefined}
              sx={isMobileLayout ? {
                '& .MuiInputBase-input': { px: 0.75, fontSize: 13.5 },
                '& .MuiInputAdornment-root': { ml: 0 },
              } : undefined}
              shouldDisableDate={shouldDisableEndDate}
            />
          </Box>
        </Box>
        {unitId && checkInVal && checkOutVal && (
          <Box sx={{ mt: 0.5 }}>
            {calendarLoading && (
              <Typography variant="caption" color="text.secondary">
                Checking availability for this date range...
              </Typography>
            )}
            {!calendarLoading && calendarError && (
              <Typography variant="caption" color="error">
                {calendarError}
              </Typography>
            )}
            {!calendarLoading && !calendarError && calendarConflicts.length > 0 && (
              <Typography variant="caption" color="error">
                Not available: {calendarConflicts.length} hard conflict(s) in this date range.
              </Typography>
            )}
            {!calendarLoading && !calendarError && calendarConflicts.length === 0 && softWarnings.length > 0 && (
              <Box>
                {(warningLines.length > 0 ? warningLines : ['Warning: block(s) in this date range (override allowed).']).map((line, idx) => (
                  <Typography key={idx} variant="caption" color="warning.main" display="block">
                    {line}
                  </Typography>
                ))}
              </Box>
            )}
            {!calendarLoading && !calendarError && calendarConflicts.length === 0 && softWarnings.length === 0 && (
              <Typography variant="caption" color="success.main">
                No existing events found in this date range on the merged calendar.
              </Typography>
            )}
          </Box>
        )}

        {/* Payout / Cleaning / Paid */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: isMobileLayout
              ? (isPrivateSource
                ? 'minmax(0, 1.05fr) minmax(0, .8fr) auto'
                : 'minmax(0, 1.05fr) minmax(0, .8fr)')
              : (isPrivateSource ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'),
            gap: isMobileLayout ? 1.25 : 2,
            alignItems: 'center',
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <RHFTextField
              name="payout"
              control={control}
              label="Payout"
              size="small"
              inputMode="decimal"
              fullWidth
            />
          </Box>
          <Box sx={{ minWidth: 0, order: 2 }}>
            <RHFTextField
              name="cleaningFee"
              control={control}
              label={isMobileLayout ? 'Cleaning' : 'Cleaning Fee'}
              size="small"
              inputMode="decimal"
              fullWidth
            />
          </Box>
          {isPrivateSource && (
            <Box sx={{ order: 3 }}>
              <Controller
                name="isPaid"
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Checkbox checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                    label="Paid"
                    sx={{ flex: '0 0 auto', mr: 0, whiteSpace: 'nowrap' }}
                  />
                )}
              />
            </Box>
          )}
        </Box>

        {/* Payment Method / Commission */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: isMobileLayout
              ? 'minmax(0, 1.45fr) minmax(96px, .75fr)'
              : { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
            gap: isMobileLayout ? 1.25 : 2,
            alignItems: 'start',
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <RHFSelect
              name="paymentMethod"
              control={control}
              label="Payment Method"
              options={PAYMENT_METHODS}
              disabled={!isPrivateSource}
              size="small"
              margin={isMobileLayout ? 'none' : 'dense'}
              fullWidth
            />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            {isPrivateSource ? (
              <RHFTextField
                name="commissionPercent"
                control={control}
                label={isMobileLayout ? 'Commission' : 'Commission %'}
                size="small"
                inputMode="decimal"
                InputProps={{ endAdornment: <InputAdornment position="end">%</InputAdornment> }}
                fullWidth
              />
            ) : (
              <AirbnbCommission key={`${unitId}-${checkInVal}`} unitId={unitId} checkIn={checkInVal}
                label={isMobileLayout ? 'Commission' : 'Commission %'} />
            )}
          </Box>
        </Box>

        {/* Notes */}
        <RHFTextField
          name="notes"
          control={control}
          label="Notes"
          size="small"
          fullWidth
          multiline
          minRows={2}
        />

        {/* Check-In Notes */}
        <RHFTextField
          name="checkInNotes"
          control={control}
          label="Check-In Notes"
          size="small"
          fullWidth
          multiline
          minRows={2}
        />

        {/* Check-Out Notes */}
        <RHFTextField
          name="checkOutNotes"
          control={control}
          label="Check-Out Notes"
          size="small"
          fullWidth
          multiline
          minRows={2}
        />

        {/* Actions (hidden when using AppDrawer) */}
        {!hideActions && (
          <Stack direction="row" spacing={1.5} justifyContent="flex-end" sx={{ mt: 1 }}>
            <Button
              variant="outlined"
              onClick={() => { reset(emptyValues); onCancel?.(); }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting}>Save</Button>
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
