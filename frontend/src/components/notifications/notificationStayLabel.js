// Imported stays are display strings. Strip years after month names without parsing dates.
export function notificationStayLabel(value) {
  return value?.replace(/(\b[A-Za-z]{3,9})[ \t]+\d{4}\b/g, '$1') || '';
}
