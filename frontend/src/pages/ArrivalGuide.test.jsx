import React from 'react';
import { render, screen } from '@testing-library/react';
import api from '../api';
import ArrivalGuide, { instructions } from './ArrivalGuide';

jest.mock('../api', () => ({ get: jest.fn() }));

test('smart lock preserves codes, omits missing building instructions and avoids incomplete copy', () => {
  const access = { access_type: 'Smart Lock', access_code: '001#' };
  expect(instructions('B', 2, access)).toBe('Your apartment is located on floor 2, unit B.\n\nYour apartment is equipped with a smart lock. Enter code 001# on the keypad to unlock the door.');
  expect(instructions('B', null, access)).toBe('');
  expect(instructions('B', 2, { ...access, access_code: '' })).toBe('');
});

test('uses linked condo directions even when access is unavailable', async () => {
  const link = 'https://maps.app.goo.gl/example';
  api.get.mockImplementation(url => url.endsWith('/access') ? Promise.reject(new Error()) :
    Promise.resolve({ data: { condo: { id: 3, googleMaps: link } } }));
  render(<ArrivalGuide unitId={1} condoId={3} pin={{ latitude: 20, longitude: -87 }} />);
  expect(await screen.findByText(link)).toBeVisible();
  expect(screen.getByLabelText('Copy Directions')).toBeEnabled();
  expect(screen.getByText('Unable to load access details.')).toBeVisible();
});

test.each(['Smart Lock', 'Lockbox'])('%s renders optional codes independently', access_type => {
  for (const door_code of ['', '001#']) for (const common_area_code of [' ', 'B-56']) {
    const text = instructions('08', '0', { access_type, access_code: '009', door_code, common_area_code });
    expect(text).toContain('on the ground floor, unit 08.');
    expect(text.includes('building, use code 001#')).toBe(!!door_code);
    expect(text.includes('shared amenities, use code B-56')).toBe(!!common_area_code.trim());
    expect(text.includes('scramble')).toBe(access_type === 'Lockbox');
    expect(text).not.toMatch(/Welcome|[{}]|\n{3}/);
  }
});
