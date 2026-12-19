export const statuses = {
  pending: 'Not started', in_progress: 'In progress', waiting: 'Waiting', completed: 'Completed', cancelled: 'Cancelled',
};
export const priorities = { normal: 'Normal', high: 'High' };
export const companies = { hausin: 'HausIn', housekeepers: 'Housekeepers' };

export function associationOption(task) {
  const link = task?.association;
  if (!link) return null;
  return link.type === 'unit'
    ? { key: 'unit:' + link.unit_id, label: task.unit_name, group: 'Units', link }
    : { key: link.type, label: companies[link.type], group: 'Companies', link };
}

export function associationOptions(units) {
  return [
    ...Object.keys(companies).map(type => associationOption({ association: { type } })),
    ...units.map(unit => associationOption({
      association: { type: 'unit', unit_id: Number(unit.id) }, unit_name: unit.unit_name,
    })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })),
  ];
}

export const optionProps = {
  groupBy: option => option.group,
  getOptionKey: option => option.key,
  isOptionEqualToValue: (a, b) => a.key === b.key,
};

export function dueLabel(task, today) {
  if (!task.due_date || ['completed', 'cancelled'].includes(task.status)) return '';
  // Date-only values use UTC arithmetic to avoid browser timezone shifts.
  const days = (Date.parse(today) - Date.parse(task.due_date)) / 86400000;
  if (days > 0) return 'Overdue by ' + days + (days === 1 ? ' day' : ' days');
  if (days === 0) return 'Today';
  return days === -1 ? 'Tomorrow' : '';
}
