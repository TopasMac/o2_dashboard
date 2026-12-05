import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import NotificationList from './NotificationList';

const items = [1, 2, 3].map((id) => ({
  id, title: `Notification ${id}`, received_at: '2026-12-05T10:00:00Z',
  read_at: id === 3 ? '2026-12-05T11:00:00Z' : null,
}));

test('card reads on selection, retains the selected row in Unread and advances with arrows', () => {
  const markRead = jest.fn();
  const controller = { items, total: 3, busy: [], markRead };
  const card = (data) => <ThemeProvider theme={theme}><NotificationList controller={data} inline unreadOnly /></ThemeProvider>;
  const { rerender } = render(card(controller));
  expect(markRead).not.toHaveBeenCalled();
  expect(screen.queryByRole('article', { name: 'Notification 3' })).not.toBeInTheDocument();
  const first = screen.getByRole('article', { name: 'Notification 1' });
  fireEvent.click(first);
  expect(markRead).toHaveBeenLastCalledWith([1]);
  rerender(card({ ...controller, items: [{ ...items[0], read_at: '2026-12-05T11:00:00Z' }, ...items.slice(1)] }));
  expect(within(first).queryByLabelText('Unread')).not.toBeInTheDocument();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(markRead).toHaveBeenLastCalledWith([2]);
  expect(screen.getByRole('article', { name: 'Notification 2' })).toHaveFocus();
  expect(first).not.toBeInTheDocument();
});
