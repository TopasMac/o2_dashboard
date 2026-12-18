import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import PublishedReviewDetails, { reviewDateLabel, reviewStayLabel } from './PublishedReviewDetails';

export const publishedReview = (rating = 4) => ({ id: 71, notification_type: 'review_published', title: 'New Airbnb Review', priority: 'normal',
  message: `Synthetic Review Guest left a ${rating}-star review.`, action_label: 'View review',
  action_url: 'https://www.airbnb.com/progress/reviews/details/9900000000000000701',
  received_at: '2026-12-04T00:00:00Z', read_at: null,
  payload: { rating, unit_id: 999999, unit_name: 'Synthetic_Review_Unit', guest_name: 'Synthetic Review Guest', review_date: '2026-11-29', check_in: '2026-11-11', check_out: '2026-11-15' } });

test.each([1, 2, 3, 4, 5])('published review displays %s stars, unit, guest and stay dates', (rating) => {
  render(<ThemeProvider theme={theme}><PublishedReviewDetails item={publishedReview(rating)} /></ThemeProvider>);
  expect(screen.getByRole('img', { name: `${rating} out of 5 stars` })).toBeInTheDocument();
  expect(screen.getByText('Synthetic_Review_Unit')).toBeInTheDocument();
  expect(screen.getByText(`Synthetic Review Guest left a ${rating}-star review.`)).toBeInTheDocument();
  expect(screen.getByText('Stay: 11–15 Nov 2026')).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
});

test('date-only metadata stays on its original calendar day across month/year boundaries', () => {
  expect(reviewDateLabel('2026-11-29')).toBe('29 Nov 2026');
  expect(reviewStayLabel('2026-11-29', '2026-12-03')).toBe('29 Nov–3 Dec 2026');
  expect(reviewStayLabel('2026-12-30', '2027-01-03')).toBe('30 Dec 2026–3 Jan 2027');
  expect(reviewDateLabel('2026-02-30')).toBe('');
});


test.each([[null, null], ['2026-11-11', null], [null, '2026-11-15']])('omits incomplete stay details while retaining review content (%s, %s)', (checkIn, checkOut) => {
  const item = publishedReview(); item.payload.check_in = checkIn; item.payload.check_out = checkOut; item.payload.unit_id = null;
  render(<ThemeProvider theme={theme}><PublishedReviewDetails item={item} /></ThemeProvider>);
  expect(screen.queryByText(/^Stay:/)).not.toBeInTheDocument();
  expect(screen.getByText('Synthetic_Review_Unit')).toBeInTheDocument();
  expect(screen.getByText('Synthetic Review Guest left a 4-star review.')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '4 out of 5 stars' })).toBeInTheDocument();
  expect(reviewStayLabel(checkIn, checkOut)).toBe('');
});

test('a published rating without a guest name still shows its score, unit and stay', () => {
  const item = publishedReview(2);
  item.payload.guest_name = null;
  item.message = '';
  render(<ThemeProvider theme={theme}><PublishedReviewDetails item={item} /></ThemeProvider>);
  expect(screen.getByText('A guest left a 2-star review.')).toBeInTheDocument();
  expect(screen.getByText('Synthetic_Review_Unit')).toBeInTheDocument();
  expect(screen.getByText('Stay: 11–15 Nov 2026')).toBeInTheDocument();
});
