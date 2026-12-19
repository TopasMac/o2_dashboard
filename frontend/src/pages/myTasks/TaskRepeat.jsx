import React from 'react';
import { Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import dayjs from 'dayjs';

const rules = { never: 'Never', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
const units = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

export default function TaskRepeat({ task, rule, setRule, date, cancelling, cancelChoice, setCancelChoice }) {
  if (cancelling) {
    return <TextField size="small" select required label="Recurring task" value={cancelChoice}
      onChange={event => setCancelChoice(event.target.value)}>
      <MenuItem value="skip">Skip this occurrence and create the next one</MenuItem>
      <MenuItem value="stop">Cancel this task and stop repeating</MenuItem>
    </TextField>;
  }
  const existing = rule === task.repeat_rule;
  const anchor = existing ? dayjs(task.repeat_anchor) : date;
  const next = existing ? dayjs(task.next_date) : date?.add(1, units[rule]);
  const description = rule === 'monthly' ? 'Monthly on day ' + anchor?.date()
    : rule === 'weekly' ? 'Every ' + anchor?.format('dddd')
    : rule === 'yearly' ? 'Yearly on ' + anchor?.format('D MMM') : 'Daily';
  return <>
    <TextField size="small" select fullWidth label="Repeat" value={rule}
      onChange={event => setRule(event.target.value)}>
      {Object.entries(rules).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
    </TextField>
    {rule !== 'never' && <Box sx={{ gridColumn: '1 / -1', mt: -1, display: 'flex', flexWrap: 'wrap',
      alignItems: 'center', justifyContent: 'space-between', columnGap: 1 }}>
      <Typography variant="caption" color="text.secondary">
        {date?.isValid() ? description + ' · Next occurrence ' + next.format('DD-MM-YYYY') :
          'Choose an action date to repeat this task.'}
      </Typography>
      {task.repeat_rule && <Button type="button" size="small" onClick={() => setRule('never')}>Stop repeating</Button>}
    </Box>}
    {task.repeat_rule && rule === 'never' && <Typography variant="caption" sx={{ gridColumn: '1 / -1', mt: -1 }}>
      Saving will stop future occurrences and keep this task.
    </Typography>}
  </>;
}
