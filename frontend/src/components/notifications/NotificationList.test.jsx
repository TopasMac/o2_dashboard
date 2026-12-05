import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import NotificationList from './NotificationList';
const rect = (top, bottom) => ({ top, bottom, height: bottom - top, left: 0, right: 400, width: 400 });
const items = [1, 2].map((id) => ({ id, title: `Synthetic notification ${id}`, notification_type: 'general', message: 'Synthetic event', received_at: '2026-12-05T10:00:00Z', read_at: null }));
function controller() { return { items, total: 2, loading: false, busy: [], markRead: jest.fn(), refresh: jest.fn(), changeArchive: jest.fn(), loadMore: jest.fn() }; }
test('homepage reads only rows 80% visible within its scroll area and viewport', () => {
  let belowFold = true;
  const geometry = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    if (this.getAttribute('role') === 'region') return belowFold ? rect(1100, 1400) : rect(200, 500);
    if (this.dataset.notificationId === '1') return belowFold ? rect(1120, 1200) : rect(220, 300);
    if (this.dataset.notificationId === '2') return belowFold ? rect(1400, 1480) : rect(480, 560);
    return rect(0, 1500);
  });
  const state = controller();
  try {
    render(<ThemeProvider theme={theme}><NotificationList controller={state} inline /></ThemeProvider>);
    expect(state.markRead).toHaveBeenLastCalledWith([]);
    belowFold = false;
    fireEvent.scroll(screen.getByRole('region', { name: 'Active notifications' }));
    expect(state.markRead).toHaveBeenLastCalledWith([1]);
  } finally { geometry.mockRestore(); }
});
test('homepage feed does not read rows behind the open bell dialog', () => {
  const state = controller();
  render(<ThemeProvider theme={theme}><NotificationList controller={state} inline active={false} /></ThemeProvider>);
  fireEvent.scroll(screen.getByRole('region', { name: 'Active notifications' }));
  expect(state.markRead).not.toHaveBeenCalled();
});
