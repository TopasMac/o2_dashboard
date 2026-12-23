import { dashboardFormSx, DashboardFormActions } from '../../components/layout/DashboardForm';
import React, { useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, MenuItem, Stack, TextField, Divider, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import TaskRepeat from './TaskRepeat';
import TaskActivity from './TaskActivity';
import dayjs from 'dayjs';
import { associationOption, optionProps, priorities, statuses } from './taskFields';

export default function TaskDialog({ dashboard = false, mobileEdit = false, task, options, unitError, saving, onSave, onNoteChanged, onClose }) {
  const [rule, setRule] = useState(task.repeat_rule || 'never');
  const [cancelChoice, setCancelChoice] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  const dashboardFormId = React.useId();
  const [fields, setFields] = useState({
    title: task.title ?? '', description: task.description ?? '', notes: '',
    priority: task.priority ?? 'normal', status: task.initialStatus ?? task.status ?? 'pending',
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

  const closed = ['completed', 'cancelled'].includes(fields.status);
  const wasClosed = ['completed', 'cancelled'].includes(task.status);
  const cancelling = Boolean(task.repeat_rule && !wasClosed && fields.status === 'cancelled');
  const ruleChanged = rule !== (task.repeat_rule || 'never');
  const saveScheduleFirst = ruleChanged && rule !== 'never' && closed && !cancelling;
  const invalid = saveScheduleFirst || !fields.title.trim() || (cancelling && !cancelChoice)
    || (!closed && rule !== 'never' && !date) || (!closed && Boolean(dateError || (date && !date.isValid())));
  const pair = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: 2 };
  const rightColumn = 'minmax(130px, 24%)';
  const scheduleColumns = !task.id ? 'minmax(210px, 1.5fr) repeat(2, minmax(0, 1fr))'
    : closed ? '1fr'
    : wasClosed ? '1fr minmax(216px, 1.4fr)'
    : `minmax(150px, 1.2fr) minmax(216px, 1.6fr) ${rightColumn}`;
  const priorityField = (
    <TextField size="small" select label="Priority" {...field('priority')}>
      {Object.entries(priorities).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
    </TextField>
  );
  const titleField = (
    <TextField size="small" label="Title" required autoFocus {...field('title')} slotProps={{ htmlInput: { maxLength: 255 } }} />
  );
  const associationField = (
    <Autocomplete size="small" {...optionProps} options={choices} value={association}
      onChange={(_, value) => setAssociation(value)}
      renderInput={params => <TextField {...params} label="Allocation" />} />
  );
  const dateField = !closed && (
    <DatePicker label={fields.status === 'waiting' ? 'Follow-up date' : 'Action date'}
      format="DD-MM-YYYY" value={date} onChange={setDate} onError={setDateError}
      slotProps={{ field: { clearable: true }, textField: { size: 'small', helperText: dateError ? 'Use DD-MM-YYYY' : '' } }} />
  );

  function buildChanges() {
    const values = { priority: fields.priority };
    if (!mobileEdit) {
      values.title = fields.title.trim();
      values.description = fields.description || null;
      if (association?.key !== existing?.key) values.association = association?.link ?? null;
    }
    if (!closed) values.due_date = date?.format('YYYY-MM-DD') ?? null;
    if (task.id) {
      values.status = fields.status;
      // Avoid overwriting unrelated fields that changed while the editor was open.
      for (const key of Object.keys(values)) {
        if (values[key] === task[key]) delete values[key];
      }
    }
    if (cancelling) values.cancel_repeat = cancelChoice;
    else if (!wasClosed && ruleChanged) values.repeat_rule = rule;
    // A repeated note is a new entry. A blank draft must never clear an existing note.
    if (!task.id || fields.notes.trim()) values.notes = fields.notes.trim() || null;
    return values;
  }

  const values = buildChanges();
  const unchanged = !Object.keys(values).length;
  const saveDisabled = editingNote || saving || invalid || (mobileEdit && unchanged);
  async function submit(event) {
    event.preventDefault();
    if (saveDisabled) return;
    if (unchanged) return onClose();
    setError('');
    try {
      await onSave(values);
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save the task. Please try again.');
    }
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={editingNote || saving ? undefined : onClose}
      aria-labelledby="task-dialog-title" sx={[dashboard ? dashboardFormSx : theme => ({
        '& .MuiDialog-paper': { borderRadius: '10px', maxWidth: 568 },
        '& .MuiDialogTitle-root': { fontSize: 21, fontWeight: 600 },
        '& .MuiInputLabel-root.Mui-focused': { color: theme.hausin.colors.primaryTeal },
        '& .MuiOutlinedInput-root.Mui-focused fieldset, & .MuiPickersOutlinedInput-root.Mui-focused fieldset': {
          borderColor: theme.hausin.colors.primaryTeal,
        },
        [mobileEdit ? '& .MuiButton-contained:not(.Mui-disabled)' : '& .MuiButton-contained']: { bgcolor: theme.hausin.colors.primaryTeal },
        '& .MuiButton-text': { color: theme.hausin.colors.primaryTeal },
      }), Boolean(task.id) && { '& .MuiDialog-paper': { maxWidth: 736 } }]}>
      <>
        <DialogTitle id="task-dialog-title" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {task.id ? 'Edit Task' : 'New Task'}
          {!dashboard && <IconButton aria-label="Close" onClick={onClose} disabled={editingNote || saving}><CloseIcon /></IconButton>}
        </DialogTitle>
        <DialogContent><form id={dashboardFormId} onSubmit={submit}>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {unitError && <Alert severity="warning">{unitError}</Alert>}
            {mobileEdit ? (
              <Box sx={{ overflowWrap: 'anywhere' }}>
                <Typography sx={{ fontWeight: 600, lineHeight: 1.3 }}>{task.title}</Typography>
                {existing?.label && <Typography variant="body2" sx={{ color: theme => theme.hausin.colors.primaryTeal, mt: 0.25 }}>
                  {existing.label}
                </Typography>}
                {task.description && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>
                  {task.description}
                </Typography>}
              </Box>
            ) : <Box sx={pair}>{titleField}{associationField}</Box>}
            {mobileEdit ? priorityField : (
              <Box sx={{ ...pair, gridTemplateColumns: { xs: '1fr', sm: task.id ? `minmax(0, 1fr) ${rightColumn}` : '1fr' } }}>
                <TextField size="small" label="Description" {...field('description')} slotProps={{ htmlInput: { maxLength: 500 } }} />
                {task.id && priorityField}
              </Box>
            )}
            <Box sx={{ ...pair, alignItems: 'start',
              gridTemplateColumns: { xs: '1fr', sm: task.id ? 'repeat(2, minmax(0, 1fr))' : scheduleColumns },
              '@media (min-width: 800px)': { gridTemplateColumns: scheduleColumns } }}>
              {task.id && <TextField size="small" select label="Status" {...field('status')}>
                {Object.entries(statuses).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
              </TextField>}
              {dateField}
              {!task.id && priorityField}
              {!closed && !wasClosed && <TaskRepeat task={task} rule={rule} setRule={setRule} date={date} />}
            </Box>
            {cancelling && <TaskRepeat cancelling cancelChoice={cancelChoice} setCancelChoice={setCancelChoice} />}
            {saveScheduleFirst && <Alert severity="info">Return to an open status and save the new schedule before closing this task.</Alert>}
            {closed && !wasClosed && !cancelling && rule === 'never' && task.repeat_rule && <Typography variant="body2">
              Completing this task will also stop repeating.
            </Typography>}
            {closed && !wasClosed && !cancelling && !ruleChanged && task.repeat_rule && <Typography variant="body2">
              Completing this task will create the next occurrence for {dayjs(task.next_date).format('DD-MM-YYYY')}.
            </Typography>}
            <TextField size="small" multiline minRows={2} label={task.id ? 'Add note' : 'Initial note'} {...field('notes')} />
            {task.id && <Divider />}
            {task.id && <TaskActivity key={task.id} id={task.id} saving={saving}
              onEditing={setEditingNote} onChanged={onNoteChanged} />}
          </Stack>
        </form></DialogContent>
        {dashboard ? <DashboardFormActions formId={dashboardFormId} saving={editingNote || saving} onCancel={onClose} disabled={invalid} /> : <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button disabled={editingNote || saving} onClick={onClose}>Cancel</Button>
          <Button variant="contained" type="submit" form={dashboardFormId} disabled={saveDisabled}>
            {task.id ? 'Save Changes' : 'Create Task'}
          </Button>
        </DialogActions>}
      </>
    </Dialog>
  );
}
