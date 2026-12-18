import React from 'react';
import { DEADLINE_PILL_STYLES } from './serviceAlertStyles';

const dateFormat = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function deadlineLabel(date) {
  return dateFormat.format(date).replace('.', '').toLowerCase();
}

export default function DeadlinePill({ state, children }) {
  const style = DEADLINE_PILL_STYLES[state];
  return <span style={{
    color: style.color, background: style.background, border: `1px solid ${style.border}`,
    borderRadius: 999, padding: '2px 8px', fontSize: '0.75rem', fontWeight: 700,
    whiteSpace: 'nowrap', marginLeft: 'auto', flex: '0 0 auto',
  }}>{children}</span>;
}
