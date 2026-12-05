import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import NotificationBanner from './NotificationBanner';

const item = { notification_type: 'review_received', payload: { guest_name: 'Jasmin', unit_name: 'Xifra_4C', booking_dates: '15–27 Nov' } };
const show = (dismiss = jest.fn()) => {
  render(<ThemeProvider theme={theme}><NotificationBanner item={item} onDismiss={dismiss} /></ThemeProvider>);
  return dismiss;
};
beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test('shows the agreed text, expires after exactly three seconds and has no read/archive controls', () => {
  const dismiss = show();
  expect(screen.getByText('Guest wrote a review')).toBeInTheDocument();
  expect(screen.getByText('Jasmin · Xifra_4C · 15–27 Nov')).toBeInTheDocument();
  expect(screen.queryByText('wrote a review')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  act(() => jest.advanceTimersByTime(2999)); expect(dismiss).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1)); expect(dismiss).toHaveBeenCalledTimes(1);
});

test('hover pauses the countdown and leaving resumes only the remaining time', () => {
  const dismiss = show(); const banner = screen.getByRole('status');
  act(() => jest.advanceTimersByTime(900)); fireEvent.mouseEnter(banner);
  act(() => jest.advanceTimersByTime(5000)); expect(dismiss).not.toHaveBeenCalled();
  fireEvent.mouseLeave(banner);
  act(() => jest.advanceTimersByTime(2099)); expect(dismiss).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1)); expect(dismiss).toHaveBeenCalledTimes(1);
});

test('dismiss button closes immediately; keyboard focus also pauses the timer', () => {
  const dismiss = show(); const close = screen.getByRole('button', { name: 'Dismiss notification banner' });
  fireEvent.focus(close); act(() => jest.advanceTimersByTime(5000));
  expect(dismiss).not.toHaveBeenCalled();
  fireEvent.click(close); expect(dismiss).toHaveBeenCalledTimes(1);
});

test('inactive windows pause the timer instead of losing notifications in the background', () => {
  const dismiss = show();
  act(() => jest.advanceTimersByTime(1000)); fireEvent(window, new Event('blur'));
  act(() => jest.advanceTimersByTime(10000)); expect(dismiss).not.toHaveBeenCalled();
  fireEvent(window, new Event('focus'));
  act(() => jest.advanceTimersByTime(2000)); expect(dismiss).toHaveBeenCalledTimes(1);
});

test('published review banner shows the rating and view-only informational message', () => {
  const item = { id: 71, notification_type: 'review_published', message: 'Synthetic Review Guest left a 1-star review.',
    payload: { rating: 1, unit_name: 'Synthetic_Review_Unit', guest_name: 'Synthetic Review Guest' } };
  render(<ThemeProvider theme={theme}><NotificationBanner item={item} onDismiss={jest.fn()} /></ThemeProvider>);
  expect(screen.getByText('New Review')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '1 out of 5 stars' })).toBeInTheDocument();
  expect(screen.getByText('Synthetic Review Guest · Synthetic_Review_Unit')).toBeInTheDocument();
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

test('unknown types use the same two-line layout and retain full text in a tooltip', () => {
  const message = 'A long synthetic event message that remains accessible when the detail row is truncated';
  render(<ThemeProvider theme={theme}><NotificationBanner item={{ notification_type: 'future_type', title: 'Future event', message }} onDismiss={jest.fn()} /></ThemeProvider>);
  expect(screen.getByText('Future event')).toHaveAttribute('title', 'Future event');
  expect(screen.getByText(message)).toHaveAttribute('title', message);
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

test('open-panel suspension hides the banner and preserves its remaining countdown', () => {
  const dismiss = jest.fn();
  const banner = (suspended) => <ThemeProvider theme={theme}><NotificationBanner item={item} onDismiss={dismiss} suspended={suspended} /></ThemeProvider>;
  const { rerender } = render(banner(false));
  act(() => jest.advanceTimersByTime(1000));
  fireEvent.mouseEnter(screen.getByRole('status'));
  rerender(banner(true));
  expect(screen.getByRole('status', { hidden: true })).not.toBeVisible();
  act(() => jest.advanceTimersByTime(10000));
  expect(dismiss).not.toHaveBeenCalled();
  rerender(banner(false));
  expect(screen.getByRole('status')).toBeVisible();
  act(() => jest.advanceTimersByTime(1999));
  expect(dismiss).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(dismiss).toHaveBeenCalledTimes(1);
});

test.each(['9–15 Feb 2027', null])('money sent banner includes MXN and optional stay: %s', (stay) => {
  render(<ThemeProvider theme={theme}><NotificationBanner item={{ notification_type: 'money_sent',
    payload: { guest_name: 'Synthetic Guest', unit_name: 'Synthetic_Unit', amount: 4815.5, booking_dates: stay } }} onDismiss={jest.fn()} /></ThemeProvider>);
  expect(screen.getByText('Airbnb — Money Sent')).toBeInTheDocument();
  const summary = `Synthetic_Unit · Synthetic Guest · 4.815,50 MXN${stay ? ` · ${stay}` : ''}`;
  expect(screen.getByText(summary)).toHaveAttribute('title', summary);
  expect(screen.getAllByRole('button')).toHaveLength(1);
});
