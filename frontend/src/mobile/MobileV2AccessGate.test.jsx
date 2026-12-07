import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import MobileV2AccessGate from './MobileV2AccessGate';
import { MOBILE_FEATURES } from './mobileFeatures';
import useCurrentUserAccess from '../hooks/useCurrentUserAccess';

jest.mock('react-router-dom', () => {
  Object.assign(globalThis, { TextEncoder: require('util').TextEncoder });
  return jest.requireActual('../../node_modules/react-router');
}, { virtual: true });
jest.mock('../hooks/useCurrentUserAccess', () => jest.fn());
jest.mock('./mobileRoutes', () => {
  const routes = jest.requireActual('./mobileRoutes');
  return { ...routes, mobilePath: path => routes.mobilePath(path, 'app.myhausin.com') };
});

function CurrentPath() {
  return <output>{useLocation().pathname}</output>;
}

function enterHome(access) {
  useCurrentUserAccess.mockReturnValue(access);
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={
          <MobileV2AccessGate feature={MOBILE_FEATURES.dashboard} redirectToEntry>
            <span>Admin home</span>
          </MobileV2AccessGate>
        } />
        <Route path="*" element={<CurrentPath />} />
      </Routes>
    </MemoryRouter>
  );
}

test('Admin stays on the canonical home', () => {
  enterHome({ isAdmin: true });
  expect(screen.getByText('Admin home')).toBeInTheDocument();
});

test.each([
  [['mobile.cleanings.view', 'mobile.units.view'], '/cleanings'],
  [['mobile.cleanings.view'], '/cleanings'],
])('Cleaner home uses the first permitted page for %j', (permissions, expected) => {
  enterHome({ isCleaner: true, permissions });
  expect(screen.getByText(expected)).toBeInTheDocument();
});

test.each([[[]], [['mobile.units.view']]])('a Cleaner without agenda permission sees the existing denial (%j)', permissions => {
  enterHome({ isCleaner: true, permissions });
  expect(screen.getByRole('alert')).toHaveTextContent('no tiene acceso');
});
