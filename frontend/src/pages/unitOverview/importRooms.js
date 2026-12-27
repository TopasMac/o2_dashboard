const normalized = name => (name || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

// Keep numbering and area types significant. Never infer Bedroom 1 from Bedroom.
export function matchRoom(name, rooms) {
  const key = normalized(name);
  if (!key) return null;
  const matches = rooms.filter(room => normalized(room.name) === key);
  return matches.length === 1 ? matches[0].id : null;
}

export function matchDescription(name, rooms, drafts) {
  const key = normalized(name);
  if (drafts.filter(area => normalized(area.name) === key).length !== 1) return '';
  return matchRoom(name, rooms) ?? '';
}
