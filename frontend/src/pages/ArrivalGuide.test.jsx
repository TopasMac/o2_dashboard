import React from 'react';
import { render, screen } from '@testing-library/react';
import api from '../api';
import ArrivalGuide, { instructions } from './ArrivalGuide';

jest.mock('../api', () => ({ get: jest.fn() }));

test('smart lock preserves codes, omits missing building instructions and avoids incomplete copy', () => {
  const access = { access_type: 'Smart Lock', access_code: '001#' };
  expect(instructions('B', 2, access)).toBe('Your apartment is on floor 2, unit B.\nEnter 001# on the smart lock to open the apartment door.');
  expect(instructions('B', null, access)).toBe('');
  expect(instructions('B', 2, { ...access, access_code: '' })).toBe('');
});

test('uses linked condo directions even when access is unavailable', async () => {
  const link = 'https://maps.app.goo.gl/example';
  api.get.mockImplementation(url => url.endsWith('/access') ? Promise.reject(new Error()) :
    Promise.resolve({ data: { condo: { id: 3, googleMaps: link } } }));
  render(<ArrivalGuide unitId={1} condoId={3} pin={{ latitude: 20, longitude: -87 }} />);
  expect(await screen.findByText(link)).toHaveAttribute('href', link);
  expect(screen.getByText('Unable to load access details.')).toBeVisible();
});
