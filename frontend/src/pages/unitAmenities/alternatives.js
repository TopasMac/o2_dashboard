// Resolve memberships before applying filters. Searching for one alternative
// must still show the whole requirement and every eligible choice.
export function catalogRows(records, tab) {
  const items = records.filter(row => row.kind === 'item');
  const groups = records.filter(row => row.kind === 'group');
  const byId = new Map(groups.map(group => [group.id, group]));
  const members = new Map(groups.map(group => [group.id, []]));
  for (const item of items) {
    if (item.active && item.group_id != null) members.get(item.group_id)?.push(item);
  }
  if (tab === 'category') return records.filter(row => row.kind === 'category');
  if (tab === 'item') {
    return items.map(item => {
      const group = byId.get(item.group_id);
      return group ? { ...item, group, settings: group.settings } : item;
    });
  }
  const requirements = groups.map(group => ({ ...group, members: members.get(group.id) }));
  if (tab === 'group') return requirements;
  return [
    ...items.filter(item => item.group_id == null && item.active),
    ...requirements.filter(group => group.active && group.members.length),
  ].sort((a,b) => a.en.localeCompare(b.en));
}
