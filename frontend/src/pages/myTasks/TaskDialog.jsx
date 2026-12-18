import { dashboardFormSx, DashboardFormActions } from '../../components/layout/DashboardForm';
import React, { useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, MenuItem, Stack, TextField,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import dayjs from 'dayjs';
import { associationOption, optionProps, priorities, statuses } from './taskFields';

export default function TaskDialog({ dashboard = false, task, options, unitError, saving, onSave, onClose }) {
  const dashboardFormId = React.useId();
  const [fields, setFields] = useState({
    title: task.title ?? '', description: task.description ?? '', notes: task.notes ?? '',
    priority: task.priority ?? 'normal', status: task.status ?? 'pending',
  });
  const [association, setAssociation] = useState(() => associationOption(task));
  const [date, setDate] = useState(() => task.due_date ? dayjs(task.due_date) : null);
  const [dateError, setDateError] = useState(null);
  const [error, setError] = useState('');
  const existing = associationOption(task);
  const choices = existing && !options.some(option => option.key === existing.key)
    ? [...options, existing] : options;
  const field = key => ({
    value: fields[key],
    onChange: event => setFields({ ...fields, [key]: event.target.value }),
  });

  async function submit(event) {
    event.preventDefault();
    if (saving || !fields.title.trim() || dateError || (date && !date.isValid())) return;
    const values = {
      title: fields.title.trim(), description: fields.description || null,
      notes: fields.notes || null, priority: fields.priority, due_date: date?.format('YYYY-MM-DD') ?? null,
    };
    if (task.id) {
      values.status = fields.status;
      // Avoid overwriting unrelated fields that changed while the editor was open.
      for (const key of Object.keys(values)) {
        if (values[key] === task[key]) delete values[key];
      }
    }
    if (association?.key !== existing?.key) values.association = association?.link ?? null;
    if (!Object.keys(values).length) return onClose();
    setError('');
    try {
      await onSave(values);
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save the task. Please try again.');
    }
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={saving ? undefined : onClose}
      aria-labelledby="task-dialog-title" sx={dashboard ? dashboardFormSx : theme => ({
        '& .MuiDialog-paper': { borderRadius: '10px', maxWidth: 568 },
        '& .MuiDialogTitle-root': { fontSize: 21, fontWeight: 600 },
        '& .MuiInputLabel-root.Mui-focused': { color: theme.hausin.colors.primaryTeal },
        '& .MuiOutlinedInput-root.Mui-focused fieldset, & .MuiPickersOutlinedInput-root.Mui-focused fieldset': {
          borderColor: theme.hausin.colors.primaryTeal,
        },
        '& .MuiButton-contained': { bgcolor: theme.hausin.colors.primaryTeal },
        '& .MuiButton-text': { color: theme.hausin.colors.primaryTeal },
      })}>
      <>
        <DialogTitle id="task-dialog-title" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {task.id ? 'Edit Task · ' + task.code : 'New Task'}
          {!dashboard && <IconButton aria-label="Close" onClick={onClose} disabled={saving}><CloseIcon /></IconButton>}
        </DialogTitle>
        <DialogContent><form id={dashboardFormId} onSubmit={submit}>
          <Stack spacing={2.25} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {unitError && <Alert severity="warning">{unitError}</Alert>}
            <TextField label="Title" required autoFocus {...field('title')} slotProps={{ htmlInput: { maxLength: 255 } }} />
            <TextField label="Description" {...field('description')} slotProps={{ htmlInput: { maxLength: 500 } }} />
            <Autocomplete {...optionProps} options={choices} value={association}
              onChange={(_, value) => setAssociation(value)}
              renderInput={params => <TextField {...params} label="Unit / Company" />} />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <DatePicker label="Due date" format="DD-MM-YYYY" value={date} onChange={setDate} onError={setDateError}
                slotProps={{ field: { clearable: true }, textField: { helperText: dateError ? 'Use DD-MM-YYYY' : '' } }} />
              <TextField select label="Priority" {...field('priority')}>
                {Object.entries(priorities).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
              </TextField>
            </Box>
            {task.id && (
              <TextField select label="Status" {...field('status')}>
                {Object.entries(statuses).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
              </TextField>
            )}
            <TextField multiline minRows={3} label="Notes" {...field('notes')} />
          </Stack>
        </form></DialogContent>
        {dashboard ? <DashboardFormActions formId={dashboardFormId} saving={saving} onCancel={onClose} disabled={!fields.title.trim() || Boolean(dateError)} /> : <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button disabled={saving} onClick={onClose}>Cancel</Button>
          <Button variant="contained" type="submit" form={dashboardFormId} disabled={saving || !fields.title.trim() || Boolean(dateError)}>
            {task.id ? 'Save Changes' : 'Create Task'}
          </Button>
        </DialogActions>}
      </>
    </Dialog>
  );
}
