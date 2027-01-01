import { serviceJobCostCentre, SHUTTLE_CATEGORY_ID } from '../../utils/serviceJobBilling';
import React from 'react';
import PropTypes from 'prop-types';
import { Controller, useForm } from 'react-hook-form';
import RHFForm, { RHFTextField, RHFSelect, RHFDatePicker, RHFFile, RHFCheckbox } from './rhf/RHFForm';
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material';
import api from '../../api';
import { widthMap } from './rhf/widthMap';

/**
 * HKTransactionNewFormRHF
 * -----------------------
 * Housekeeping Transaction form (RHF version) rendered inside AppDrawer.
 * - Uses RHFForm with a stable formId so AppDrawer footer buttons can submit.
 * - No inline Save/Cancel buttons — rely on AppDrawer footer (showActions, formId).
 * - Inputs sized with widthVariant to avoid horizontal scrolling.
 *
 * Props:
 *  - formId?: string (default: 'hk-tx-form')
 *  - initialValues?: object (defaultValues for RHF)
 *  - onSave?: function(values)
 *  - onClose?: function()
 *  - unitOptions?: array (for Unit select)
 *  - categoryOptions?: array (for Category select)
 *  - typeOptions?: array (for Type select; default ['Ingreso', 'Gasto'])
 */
export default function HKTransactionNewFormRHF({
  dashboard = false,
  lockHousekeepersTarget = false,
  formId = 'hk-tx-form',
  initialValues = {},
  defaultValues = undefined,
  onSave,
  onSubmit: onSubmitProp,
  onClose,
  unitOptions = null,
  categoryOptions = null,
  typeOptions = ['Ingreso', 'Gasto'],
  hideFileInputs = false,
  showInlineActions = false,
  onCancel,
  serviceJobAllocation = false,
  shuttleJobId = null,
  attachmentSlots = 2,
  onSubmitComplete,
  onSubmitError,
  resumeAttachmentRetries = false,
  onSubmittingChange,
  onUploadError,
  onAttachmentUploaded,
}) {
  // Opt-in recovery for homepage creation. Other consumers retain their lifecycle.
  const retainedCreation = React.useRef(null);
  const uploadedFiles = React.useRef(new Set());
  const submissionInFlight = React.useRef(false);
  const [createdTransaction, setCreatedTransaction] = React.useState(null);
  const [submissionPending, setSubmissionPending] = React.useState(false);
  const TransactionFields = resumeAttachmentRetries ? 'fieldset' : React.Fragment;

  // Prefer defaultValues when provided (e.g. from EmployeeCashAdmin allocation),
  // otherwise fall back to initialValues used in HKTransactions page.
  const effectiveInitial = defaultValues && Object.keys(defaultValues).length
    ? { ...initialValues, ...defaultValues }
    : initialValues;

  // Compute costCentre and allocationTarget default values according to new backend semantics
  const initCity = effectiveInitial.city || '';
  // Normalize incoming allocationTarget (backward compatible)
  let initAllocationTarget = effectiveInitial.allocationTarget || effectiveInitial.allocation_target || 'Client';
  if (initAllocationTarget === 'Unit') initAllocationTarget = 'Client';
  if (initAllocationTarget === 'Housekeepers_Both') initAllocationTarget = 'Housekeepers';
  if (['Housekeepers_Playa', 'Housekeepers_Tulum', 'Housekeepers_General'].includes(initAllocationTarget)) initAllocationTarget = 'Housekeepers';
  if (!['Client', 'Owners2', 'Guest', 'Housekeepers'].includes(initAllocationTarget)) initAllocationTarget = 'Client';

  // Historical Shuttle allocations in HK keep their original target-based centre rules.
  const legacyShuttle = serviceJobAllocation && !shuttleJobId && Number(effectiveInitial.jobCategoryId) === SHUTTLE_CATEGORY_ID;
  const initCostCentre = serviceJobCostCentre(initCity, shuttleJobId ? 'Owners2' : legacyShuttle ? initAllocationTarget : 'Housekeepers');

  const methods = useForm({
    defaultValues: {
      date: effectiveInitial.date || new Date().toISOString().slice(0,10),
      unitId: effectiveInitial.unitId || '',
      categoryId: effectiveInitial.categoryId || '',
      type: effectiveInitial.type || (typeOptions[1] || 'Gasto'),
      description: effectiveInitial.description || '',
      paid: effectiveInitial.paid ?? '',
      charged: effectiveInitial.charged ?? '',
      comments: effectiveInitial.comments || '',
      doc1: effectiveInitial.doc1 || null,
      doc2: effectiveInitial.doc2 || null,
      mirrorToO2: effectiveInitial.mirrorToO2 ?? false,
      city: effectiveInitial.city || '',
      costCentre: initCostCentre,
      allocationTarget: initAllocationTarget,
    },
    mode: 'onChange',
  });
  const { control, handleSubmit, setValue, watch } = methods;

  const [units, setUnits] = React.useState(unitOptions || []);
  const [categories, setCategories] = React.useState(categoryOptions || []);
  const [cityOptions, setCityOptions] = React.useState(['Playa del Carmen', 'Tulum', 'General']);
  const [costCentreOptions, setCostCentreOptions] = React.useState([initCostCentre]);
  const [allocationTargetOptions] = React.useState(['Client', 'Guest', 'Housekeepers', 'Owners2']);
  const [hkEmployeeOptions, setHkEmployeeOptions] = React.useState([]);
  const norm = (s) => (s ?? '').toString().trim().toLowerCase();

  const hkUnitId = React.useMemo(() => {
    const hk = units.find(u => norm(u.unitName) === 'housekeepers');
    return hk?.id ? String(hk.id) : '29';
  }, [units]);

  React.useEffect(() => {
    if (unitOptions && unitOptions.length) {
      const sorted = [...unitOptions].sort((a, b) => {
        const aName = a.unitName?.toLowerCase() || '';
        const bName = b.unitName?.toLowerCase() || '';
        if (aName === 'housekeepers') return -1;
        if (bName === 'housekeepers') return 1;
        return aName.localeCompare(bName);
      });
      setUnits(sorted);
    } else {
      setUnits([]);
    }
  }, [unitOptions]);
  React.useEffect(() => {
    setCategories(categoryOptions || []);
  }, [categoryOptions]);

  const selectedUnitId = watch('unitId');
  React.useEffect(() => {
    if (!selectedUnitId) {
      // No unit chosen yet — generic options
      setCityOptions(['Playa del Carmen', 'Tulum', 'General']);
      return;
    }
    const u = units.find(x => String(x.id) === String(selectedUnitId));
    if (!u) {
      setCityOptions(['Playa del Carmen', 'Tulum', 'General']);
      return;
    }
    if (norm(u.unitName) === 'housekeepers') {
      // Housekeepers: default General, options include General + cities
      setCityOptions(['General', 'Playa del Carmen', 'Tulum']);
      const current = watch('city');
      if (!current || !['General', 'Playa del Carmen', 'Tulum'].includes(current)) {
        setValue('city', 'General', { shouldDirty: true, shouldValidate: true });
      }
    } else {
      // Other units: lock to unit's own city
      const city = u.city || '';
      setCityOptions(city ? [city] : ['Playa del Carmen', 'Tulum', 'General']);
      if (city) {
        setValue('city', city, { shouldDirty: true, shouldValidate: true });
      }
    }
  }, [selectedUnitId, units, setValue, watch]);

  const cityVal = watch('city');
  const allocationTargetVal = watch('allocationTarget');
  const centreTarget = shuttleJobId ? 'Owners2' : legacyShuttle ? allocationTargetVal : 'Housekeepers';
  React.useEffect(() => {
    const current = watch('costCentre');
    const cc = serviceJobCostCentre(cityVal, centreTarget);

    setCostCentreOptions([cc]);
    if (current !== cc) {
      setValue('costCentre', cc, { shouldValidate: true, shouldDirty: true });
    }
  }, [cityVal, centreTarget, setValue, watch]);

  const [categoryType, setCategoryType] = React.useState(null); // 'Gasto' | 'Ingreso' | 'Both' | null

  // Only the HK Transactions create form discards client-generated amounts.
  const clientMarkupRef = React.useRef(null);
  const settingChargedRef = React.useRef(false);
  const userEditedChargedRef = React.useRef(false);

  const chargedVal = watch('charged');
  React.useEffect(() => {
    if (settingChargedRef.current) {
      // Reset the flag right after our programmatic set
      settingChargedRef.current = false;
      return;
    }
    if (chargedVal !== '' && chargedVal != null) {
      userEditedChargedRef.current = true;
    }
  }, [chargedVal]);

  const strip = (s) => (s ?? '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const inMarkupCategories = (name) => {
    const n = strip(name).trim().toLowerCase();
    return ['blancos','decoracion','equipamiento','mantenimiento','menage','otros'].includes(n);
  };

  const catId = watch('categoryId');
  const defaultsToHousekeepersCategory = ['11', '12', '16', '24'].includes(String(catId));
  const selectedUnit = React.useMemo(
    () => units.find((unit) => String(unit.id) === String(selectedUnitId)),
    [selectedUnitId, units]
  );
  const isHousekeepersUnit = (
    !serviceJobAllocation && norm(selectedUnit?.unitName ?? selectedUnit?.label) === 'housekeepers'
  );
  const targetLocked = lockHousekeepersTarget && isHousekeepersUnit;
  React.useEffect(() => {
    if (!targetLocked || clientMarkupRef.current === null) return;
    if (chargedVal === clientMarkupRef.current) {
      setValue('charged', '', { shouldValidate: true, shouldDirty: true });
    }
    clientMarkupRef.current = null;
  }, [targetLocked, chargedVal, setValue]);

  const shouldDefaultToHousekeepers = targetLocked || (isHousekeepersUnit && defaultsToHousekeepersCategory);
  const previouslyMatchedHousekeepersDefaultRef = React.useRef(false);

  React.useEffect(() => {
    // Other allocation flows retain their editable category defaults.
    if (shouldDefaultToHousekeepers && !previouslyMatchedHousekeepersDefaultRef.current) {
      setValue('allocationTarget', 'Housekeepers', { shouldValidate: true, shouldDirty: true });
    }
    previouslyMatchedHousekeepersDefaultRef.current = shouldDefaultToHousekeepers;
  }, [shouldDefaultToHousekeepers, setValue]);

  const isNomina = React.useMemo(() => {
    const found = categories.find(c => String(c.id) === String(catId));
    return !serviceJobAllocation && norm(found?.name) === 'nomina';
  }, [catId, categories, serviceJobAllocation]);

  const isPersonalExterno = React.useMemo(() => {
    const found = categories.find(c => String(c.id) === String(catId));
    return !serviceJobAllocation && norm(found?.name).replace(/_/g, ' ') === 'personal externo';
  }, [catId, categories, serviceJobAllocation]);

  React.useEffect(() => {
    if (!isPersonalExterno) return;
    setValue('allocationTarget', 'Housekeepers', { shouldValidate: true, shouldDirty: true });
    setValue('charged', 0, { shouldValidate: true, shouldDirty: true });
  }, [isPersonalExterno, setValue]);

  const descVal = watch('description');
  React.useEffect(() => {
    if (!isNomina) return;
    if (!descVal) return;
    const opt = hkEmployeeOptions.find(o => o.value === descVal);
    if (!opt) return;
    // Force Unit = Housekeepers
    setValue('unitId', hkUnitId, { shouldValidate: true, shouldDirty: true });
    // If API provided a city, set it too
    if (opt.city) {
      setValue('city', opt.city, { shouldValidate: true, shouldDirty: true });
    }
  }, [isNomina, descVal, hkEmployeeOptions, hkUnitId, setValue]);

  React.useEffect(() => {
    const found = categories.find(c => String(c.id) === String(catId));
    const newType = found?.type || null;
    setCategoryType(newType);
    if (newType === 'Gasto' || newType === 'Ingreso') {
      setValue('type', newType, { shouldValidate: true, shouldDirty: true });
    } else if (newType === 'Both') {
      // default to Gasto if user hasn't chosen
      const current = watch('type');
      if (current !== 'Gasto' && current !== 'Ingreso') {
        setValue('type', 'Gasto', { shouldValidate: true, shouldDirty: true });
      }
    }
  }, [catId, categories, setValue]);
  React.useEffect(() => {
    let cancelled = false;
    async function loadHKEmployees() {
      try {
        if (!isNomina) { setHkEmployeeOptions([]); return; }
        const { data } = await api.get('/api/employees/options', { params: { division: 'Housekeepers', limit: 200 } });
        if (cancelled) return;
        const opts = Array.isArray(data) ? data.map((r) => ({
          label: r.label || r.code || String(r.value),
          value: String(r.value), // use employee id as value
          city: r.city || null,
        })) : [];
        setHkEmployeeOptions(opts);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('Failed to load HK employee options', e);
      }
    }
    loadHKEmployees();
    return () => { cancelled = true; };
  }, [isNomina]);

  const paidVal = watch('paid');

  // When this form is opened from EmployeeCash allocation (sourceType = 'employeeCash')
  // and we already have a Paid value but no Charged, call the markup API once to prefill Charged.
  React.useEffect(() => {
    if (!effectiveInitial || effectiveInitial.sourceType !== 'employeeCash') {
      return;
    }

    // Don't override if user has already edited Charged or it already has a value
    if (userEditedChargedRef.current) return;
    if (chargedVal !== '' && chargedVal != null) return;

    const amountNum = paidVal === '' || paidVal == null ? NaN : Number(paidVal);
    if (!Number.isFinite(amountNum) || amountNum <= 0) return;

    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/api/markup/calc', { params: { amount: amountNum } });
        if (cancelled || !data) return;
        settingChargedRef.current = true;
        const next = (typeof data.charged === 'number') ? data.charged.toFixed(2) : String(data.charged);
        setValue('charged', next, { shouldValidate: true, shouldDirty: true });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('Markup auto-calc for EmployeeCash allocation failed', e);
      }
    })();

    return () => { cancelled = true; };
  }, [effectiveInitial, paidVal, chargedVal, setValue]);
  React.useEffect(() => {
    // Guard conditions
    const cat = categories.find(c => String(c.id) === String(catId));
    const shouldCalc = !targetLocked && !serviceJobAllocation && cat && inMarkupCategories(cat.name) && allocationTargetVal === 'Client';
    const amountNum = paidVal === '' || paidVal == null ? NaN : Number(paidVal);
    if (!shouldCalc || !isFinite(amountNum) || amountNum <= 0) return;
    if (userEditedChargedRef.current) return; // user already typed charged, don't overwrite

    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/api/markup/calc', { params: { amount: amountNum } });
        if (cancelled || !data || (lockHousekeepersTarget && userEditedChargedRef.current)) return;
        settingChargedRef.current = true;
        const next = (typeof data.charged === 'number') ? data.charged.toFixed(2) : String(data.charged);
        if (lockHousekeepersTarget) clientMarkupRef.current = next;
        setValue('charged', next, { shouldValidate: true, shouldDirty: true });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('Markup calc failed', e);
      }
    })();

    return () => { cancelled = true; };
  }, [paidVal, allocationTargetVal, catId, categories, setValue, serviceJobAllocation, targetLocked, lockHousekeepersTarget]);

  const onSubmit = async (values) => {
    // Normalize allocationTarget to new model
    let allocationTarget = (targetLocked || isPersonalExterno) ? 'Housekeepers' : (values.allocationTarget || initAllocationTarget || 'Client');
    if (allocationTarget === 'Unit') allocationTarget = 'Client';
    if (allocationTarget === 'Housekeepers_Both') allocationTarget = 'Housekeepers';
    if (['Housekeepers_Playa', 'Housekeepers_Tulum', 'Housekeepers_General'].includes(allocationTarget)) {
      allocationTarget = 'Housekeepers';
    }
    if (!['Client', 'Owners2', 'Guest', 'Housekeepers'].includes(allocationTarget)) {
      allocationTarget = 'Client';
    }

    // The centre identifies the ledger and city. Charge to identifies the payer.
    const costCentreOut = serviceJobAllocation
      ? serviceJobCostCentre(values.city || effectiveInitial.city, centreTarget)
      : values.costCentre || initCostCentre || 'HK_General';

    const paid = values.paid === '' || values.paid == null ? null : Number(values.paid);
    const charged = values.charged === '' || values.charged == null ? null : Number(values.charged);
    const payload = {
      date: values.date,
      allocationTarget,
      unitId: values.unitId || effectiveInitial.unitId,
      city: values.city || effectiveInitial.city || undefined,
      categoryId: values.categoryId || effectiveInitial.categoryId,
      costCentre: costCentreOut,
      type: values.type,
      description: values.description,
      notes: values.comments || '', // API expects 'notes'
      paid,
      charged: isPersonalExterno ? 0 : (serviceJobAllocation && !shuttleJobId ? charged ?? paid : charged),
      mirrorToO2: !!values.mirrorToO2,
    };
    if (isNomina && values.description) {
      payload.employeeId = String(values.description);
    }

    // Prefer explicit onSubmit prop (used by allocation flows),
    // fall back to legacy onSave when present.
    let result = null;

    if (resumeAttachmentRetries && retainedCreation.current) {
      // Acknowledged creation must never be repeated after an upload failure.
      result = retainedCreation.current.result;
    } else if (typeof onSubmitProp === 'function') {
      result = await onSubmitProp(payload);
    } else if (typeof onSave === 'function') {
      result = await onSave(payload);
    }

    if (resumeAttachmentRetries && !retainedCreation.current) {
      retainedCreation.current = { result, values: { ...values }, completed: false };
      setCreatedTransaction(result || {});
    }
    const uploadValues = resumeAttachmentRetries ? retainedCreation.current.values : values;

    const resolveFile = (value) => {
      if (!value) return null;
      if (value instanceof File) return value;
      if (value instanceof FileList) return value.item(0);
      if (Array.isArray(value)) return value[0] || null;
      if (value?.file instanceof File) return value.file;
      return null;
    };

    const files = [
      ['doc1', resolveFile(values.doc1)],
      ['doc2', resolveFile(values.doc2)],
    ].filter(([, file]) => file);

    const transactionId = result?.id;

    if (serviceJobAllocation && !result) return;

    if ((files.length > 0 || resumeAttachmentRetries) && !transactionId) {
      throw new Error('HK transaction was created, but no transaction ID was returned.');
    }

    for (const [field, file] of files) {
      if (resumeAttachmentRetries && uploadedFiles.current.has(file)) continue;
      const formData = new FormData();
      formData.append('file', file, file.name);
      formData.append('category_id', String(uploadValues.categoryId || effectiveInitial.categoryId || ''));
      formData.append('description', uploadValues.description || '');
      formData.append('date', uploadValues.date || '');
      formData.append('tx_type', uploadValues.type || '');

      try {
        const endpoint = shuttleJobId
          ? `/api/service-jobs/${shuttleJobId}/allocations/${transactionId}/documents`
          : `/api/hk-transactions/${transactionId}/documents/upload`;
        const response = await api.post(endpoint, formData);
        if (resumeAttachmentRetries) uploadedFiles.current.add(file);
        if (serviceJobAllocation || resumeAttachmentRetries) methods.resetField(field);
        if (shuttleJobId) onAttachmentUploaded?.(transactionId, response.data.allocation);
        else onAttachmentUploaded?.(transactionId);
      } catch (error) {
        if (!onUploadError) throw error;
        onUploadError(error);
        return;
      }
    }

    if (resumeAttachmentRetries) retainedCreation.current.completed = true;
    onSubmitComplete?.();

    return result;
  };

  const unitField = (
    <Controller
      name="unitId"
      control={control}
      render={({ field, fieldState }) => {
        const selectedOption = units.find((u) => String(u.id) === String(field.value)) || null;
        return (
          <Autocomplete
            disabled={serviceJobAllocation}
            options={units}
            value={selectedOption}
            onChange={(_, option) => {
              field.onChange(option?.id ?? '');
              const housekeepers = norm(option?.unitName) === 'housekeepers';
              if (dashboard || lockHousekeepersTarget) {
                setValue('city', housekeepers ? 'General' : option?.city || '');
              }
              if (targetLocked && !housekeepers && !isPersonalExterno) {
                setValue('allocationTarget', initAllocationTarget);
              }
            }}
            onBlur={field.onBlur}
            getOptionLabel={(option) => option?.unitName ?? option?.label ?? ''}
            isOptionEqualToValue={(option, value) => String(option?.id) === String(value?.id)}
            autoHighlight
            renderInput={(params) => (
              <TextField
                {...params}
                label="Unit"
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
                fullWidth
              />
            )}
          />
        );
      }}
    />
  );
  const chargeToField = (
    <RHFSelect
      name="allocationTarget"
      label={serviceJobAllocation ? "Charge to" : "Allocation Target"}
      options={allocationTargetOptions}
      getOptionLabel={(o) => (typeof o === 'string' ? o : (o?.label ?? ''))}
      getOptionValue={(o) => (typeof o === 'string' ? o : (o?.value ?? o?.label ?? ''))}
      widthVariant="full"
      disabled={targetLocked || isPersonalExterno}
    />
  );
  const costCentreField = (
    <RHFSelect
      name="costCentre"
      label="Cost Centre"
      margin={serviceJobAllocation ? 'none' : 'dense'}
      options={costCentreOptions}
      getOptionLabel={(o) => (typeof o === 'string' ? o : (o?.label ?? ''))}
      getOptionValue={(o) => (typeof o === 'string' ? o : (o?.value ?? o?.label ?? ''))}
      widthVariant="full"
      disabled
    />
  );
  const categoryField = (
    <RHFSelect
      name="categoryId"
      label="Category"
      disabled={Boolean(shuttleJobId)}
      options={categories}
      getOptionLabel={(o) => o?.name ?? ''}
      getOptionValue={(o) => o?.id}
      widthVariant="full"
    />
  );
  const typeField = (
    <RHFSelect
      name="type"
      label="Type"
      options={categoryType === 'Both' ? ['Gasto', 'Ingreso'] : [watch('type') || 'Gasto']}
      widthVariant="full"
      SelectProps={{ native: false }}
      disabled={categoryType !== 'Both'}
    />
  );
  const allocationRow = {
    display: 'grid',
    gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
    gap: dashboard ? 2 : 1.5,
    alignItems: 'start',
    ...(dashboard && { '& .MuiFormControl-root': { my: 0 } }),
  };

  const submitWithRecovery = async (values) => {
    if (submissionInFlight.current || retainedCreation.current?.completed) return;
    submissionInFlight.current = true;
    setSubmissionPending(true);
    onSubmittingChange?.(true);
    try { return await onSubmit(values); }
    catch (error) {
      if (!onSubmitError) throw error;
      onSubmitError(error, {
        phase: retainedCreation.current ? 'attachments' : 'create',
        transactionId: retainedCreation.current?.result?.id,
      });
    } finally {
      submissionInFlight.current = false;
      setSubmissionPending(false);
      onSubmittingChange?.(false);
    }
  };

  return (
    <RHFForm formId={formId} methods={methods} onSubmit={resumeAttachmentRetries ? submitWithRecovery : onSubmitError ? async (values) => {
      try { return await onSubmit(values); }
      catch (error) { onSubmitError(error); }
    } : onSubmit} noValidate={!serviceJobAllocation} style={{ display: 'grid', gap: 12 }}>
      {resumeAttachmentRetries && createdTransaction && <Typography role="status" sx={{ fontSize: 13 }}>
        Transaction {createdTransaction.id ? `#${createdTransaction.id}` : ''} created. Only remaining attachments will be submitted. Transaction fields are locked.
      </Typography>}
      <TransactionFields {...(resumeAttachmentRetries ? {
        disabled: Boolean(createdTransaction) || submissionPending,
        inert: Boolean(createdTransaction) || submissionPending,
        style: { display: 'grid', gap: dashboard ? 16 : 12, border: 0, padding: 0, margin: 0, minWidth: 0 },
      } : {})}>
      <Box sx={dashboard ? allocationRow : { display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
        <RHFDatePicker name="date" label="Date" widthVariant="full" sx={dashboard || serviceJobAllocation ? { width: '100%' } : undefined} />
        {dashboard && unitField}
      </Box>
      {dashboard ? (
        <>
          <Box sx={allocationRow}>{categoryField}{costCentreField}</Box>
          <Box sx={allocationRow}>{chargeToField}{typeField}</Box>
        </>
      ) : serviceJobAllocation ? (
        <>
          <Box sx={allocationRow}>{unitField}{costCentreField}</Box>
          <Box sx={allocationRow}>{categoryField}{chargeToField}</Box>
        </>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div style={widthMap.twoThirds}>
              {unitField}
            </div>
            <div style={widthMap.oneThird}>
              <RHFSelect
                name="city"
                label="City"
                options={cityOptions}
                getOptionLabel={(city) => targetLocked && city === 'Playa del Carmen' ? 'Playa' : city}
                getOptionValue={(o) => (typeof o === 'string' ? o : (o?.value ?? o?.label ?? ''))}
                widthVariant="full"
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div style={widthMap.twoThirds}>
              {categoryField}
            </div>
            <div style={widthMap.oneThird}>
              {typeField}
            </div>
          </div>
          <div style={widthMap.full}>
            {chargeToField}
          </div>

          <div style={widthMap.full}>
            {costCentreField}
          </div>
        </>
      )}
      {isNomina ? (
        <RHFSelect
          name="description"
          label="Description"
          options={hkEmployeeOptions}
          sx={dashboard ? { my: 0 } : undefined}
          getOptionLabel={(o) => o?.label ?? ''}
          getOptionValue={(o) => o?.value ?? ''}
          widthVariant="full"
        />
      ) : (
        <RHFTextField name="description" label="Description" widthVariant="full" sx={dashboard ? { width: '100%', my: 0 } : serviceJobAllocation ? { width: '100%' } : undefined} />
      )}

      <Box sx={dashboard || serviceJobAllocation ? allocationRow : { display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        <div style={{ ...(dashboard || serviceJobAllocation ? {} : widthMap.half), minWidth: 0 }}>
          <RHFTextField
            name="paid"
            label="Paid"
            required={serviceJobAllocation}
            isMoney
            widthVariant="full"
            fullWidth
            sx={{ minWidth: 0, width: '100%' }}
            InputProps={{ sx: { width: '100%' } }}
          />
        </div>
        <div style={{ ...(dashboard || serviceJobAllocation ? {} : widthMap.half), minWidth: 0 }}>
          <RHFTextField
            name="charged"
            required={Boolean(shuttleJobId)}
            label="Charged"
            onChangeCapture={lockHousekeepersTarget ? () => {
              clientMarkupRef.current = null;
              userEditedChargedRef.current = true;
            } : undefined}
            isMoney
            widthVariant="full"
            fullWidth
            disabled={isPersonalExterno}
            sx={{ minWidth: 0, width: '100%' }}
            InputProps={{ sx: { width: '100%' } }}
          />
        </div>
      </Box>
      <RHFTextField name="comments" label={dashboard ? "Notes" : "Comments"} multiline rows={3} widthVariant="full" sx={dashboard ? { width: '100%', my: 0 } : serviceJobAllocation ? { width: '100%' } : undefined} />

      </TransactionFields>
      {!hideFileInputs && attachmentSlots > 0 && (
        <Box component={resumeAttachmentRetries ? 'fieldset' : 'div'}
          disabled={resumeAttachmentRetries ? submissionPending : undefined}
          inert={resumeAttachmentRetries ? submissionPending : undefined}
          sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, ...(resumeAttachmentRetries ? { border: 0, p: 0, m: 0, minWidth: 0 } : {}) }}>
          <RHFFile name="doc1" label="Document 1" accept=".pdf,.jpg,.jpeg,.png" fileActions={serviceJobAllocation} widthVariant={serviceJobAllocation ? 'auto' : 'half'} />
          {attachmentSlots > 1 && (
            <RHFFile name="doc2" label="Document 2" accept=".pdf,.jpg,.jpeg,.png" fileActions={serviceJobAllocation} widthVariant={serviceJobAllocation ? 'auto' : 'half'} />
          )}
        </Box>
      )}

      {showInlineActions && (
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            mt: 2,
            gap: 1,
          }}
        >
          <Button
            variant="text"
            onClick={(e) => {
              e.preventDefault();
              if (onCancel) {
                onCancel();
              } else if (onClose) {
                onClose();
              }
            }}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={((serviceJobAllocation && methods.formState.isSubmitting) || (resumeAttachmentRetries && submissionPending)) || (resumeAttachmentRetries && Boolean(createdTransaction) && !createdTransaction.id)}
            variant="contained"
          >
            {resumeAttachmentRetries && createdTransaction ? 'Retry attachments' : 'Save'}
          </Button>
        </Box>
      )}

    </RHFForm>
  );
}

HKTransactionNewFormRHF.propTypes = {
  resumeAttachmentRetries: PropTypes.bool,
  onSubmittingChange: PropTypes.func,
  dashboard: PropTypes.bool,
  lockHousekeepersTarget: PropTypes.bool,
  formId: PropTypes.string,
  initialValues: PropTypes.object,
  defaultValues: PropTypes.object,
  onSave: PropTypes.func,
  onSubmit: PropTypes.func,
  onClose: PropTypes.func,
  unitOptions: PropTypes.array,
  categoryOptions: PropTypes.array,
  typeOptions: PropTypes.array,
  hideFileInputs: PropTypes.bool,
  showInlineActions: PropTypes.bool,
  onCancel: PropTypes.func,
  serviceJobAllocation: PropTypes.bool,
  shuttleJobId: PropTypes.number,
  attachmentSlots: PropTypes.number,
  onSubmitComplete: PropTypes.func,
  onUploadError: PropTypes.func,
  onAttachmentUploaded: PropTypes.func,
};
