import { buildInitialValues } from './bookingEdit';

test('keeps the original calendar dates for a conflict, including ambiguous day/month pairs', () => {
  const row = { checkIn: '2026-04-05', checkOut: '2026-04-18', proposedCheckIn: '2026-04-06' };
  expect(buildInitialValues({ row })).toMatchObject({ checkIn: '2026-04-05', checkOut: '2026-04-18' });
  const init = { check_in: '2026-05-04T23:00:00-05:00', check_out: '2026-05-19 00:00:00' };
  expect(buildInitialValues({ row, init })).toMatchObject({ checkIn: '2026-05-04', checkOut: '2026-05-19' });
});
