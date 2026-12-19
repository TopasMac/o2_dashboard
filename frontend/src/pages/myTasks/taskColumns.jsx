import React from 'react';
import { Box, MenuItem, Select, Tooltip } from '@mui/material';
import RepeatIcon from '@mui/icons-material/Repeat';
import OutlinedFlagIcon from '@mui/icons-material/OutlinedFlag';
import TableLiteTwoLineCell from '../../components/layout/TableLiteTwoLineCell';
import { formatDateCancun } from '../../utils/dateTimeCancun';
import { associationOption, dueLabel, statuses } from './taskFields';

const displayDate = value => formatDateCancun(value).replaceAll('/', '-');

function Details({ main, sub, high, repeat }) {
  return (
    <Tooltip title={<>{main}{sub && <Box sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{sub}</Box>}</>}>
      <Box sx={{ '& .o2-cell-primary, & .o2-cell-meta': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }}>
        <TableLiteTwoLineCell className="o2-cell-two-line--hausin" main={<>
          {repeat && <RepeatIcon titleAccess={'Repeats ' + repeat} sx={{ mr: 0.5, fontSize: 16, verticalAlign: 'text-bottom' }} />}
          {high && <OutlinedFlagIcon titleAccess="High priority" sx={theme => ({
            mr: 0.5, fontSize: 16, verticalAlign: 'text-bottom', color: theme.hausin.colors.warningAccent,
          })} />}{main}
        </>} sub={sub || ''} />
      </Box>
    </Tooltip>
  );
}

export default function taskColumns({ today, busy, edit, changeStatus, colors }) {
  const statusColors = { pending: '#AC6800', waiting: '#69469B', in_progress: '#1565C0', completed: colors.primaryTeal, cancelled: '#C62828' };
  return [
    {
      accessor: 'created_at', header: 'Created', width: 125, cellStyle: { py: 1, px: 1.5 },
      render: (date, task) => <TableLiteTwoLineCell main={displayDate(date)} sub={task.code}
        subTitle="Edit task" onSubClick={busy ? undefined : () => edit(task)} />,
    },
    {
      accessor: 'status', header: 'Status', width: 150,
      render: (value, task) => (
        <Select variant="standard" disableUnderline fullWidth size="small" value={value} disabled={busy}
          inputProps={{ 'aria-label': 'Status for ' + task.code }} sx={{ color: statusColors[value] }}
          onChange={event => changeStatus(task, event.target.value)}>
          {Object.entries(statuses).map(([key, label]) => (
            <MenuItem key={key} value={key} sx={{ color: statusColors[key] }}>{label}</MenuItem>
          ))}
        </Select>
      ),
    },
    {
      accessor: 'title', header: 'Task', width: 270,
      render: (title, task) => <Details repeat={task.repeat_rule} main={title} sub={task.description} high={task.priority === 'high'} />,
    },
    {
      accessor: 'association', header: 'Unit / Company', width: 320,
      render: (_, task) => <Details main={associationOption(task)?.label || '—'} sub={task.notes} />,
    },
    {
      accessor: 'due_date', header: 'Action date', width: 160,
      render: (date, task) => <TableLiteTwoLineCell main={displayDate(date)} className="o2-cell-two-line--hausin"
        sub={<span style={{ color: task.overdue ? colors.danger : date === today ? colors.primaryTeal : undefined }}>
          {dueLabel(task, today)}
        </span>} />,
    },
  ];
}
