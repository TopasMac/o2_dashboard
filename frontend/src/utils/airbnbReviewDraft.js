export function formatGuestName(name) {
  if (!name) return '';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return parts.join(' ');
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

export function buildReviewText(guestName) {
  const formatted = formatGuestName(guestName || '');
  const parts = formatted.split(' ').filter(Boolean);
  const firstName = parts.length ? parts[0] : 'the guest';

  return `It was a pleasure to welcome ${firstName}. Communication was always easy, and the apartment was left in great condition. We would happily host again!`;
}
