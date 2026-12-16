import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import MobileV2Shell from './MobileV2Shell';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  NavLink: ({ to, style, ...props }) => <a href={to} style={style({ isActive: false })} {...props} />,
}), { virtual: true });

test('tracks both the height and offset of the keyboard viewport before the first keystroke', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  try {
    render(<MobileV2Shell access={{ permissions: [] }}><div className="unit-selector"><input aria-label="Unidad" /></div></MobileV2Shell>);
    const shell = screen.getByRole('main').parentElement;
    screen.getByLabelText('Unidad').focus();
    viewport.height = 410;
    fireEvent(viewport, new Event('resize'));
    viewport.offsetTop = 168;
    fireEvent(viewport, new Event('scroll'));
    expect(shell.style.getPropertyValue('--mobile-v2-viewport-height')).toBe('410px');
    expect(shell.style.getPropertyValue('--mobile-v2-viewport-top')).toBe('168px');
    viewport.offsetTop = 0;
    viewport.height = 800;
    fireEvent(viewport, new Event('resize'));
    expect(shell.style.getPropertyValue('--mobile-v2-viewport-top')).toBe('0px');
  } finally {
    if (original) Object.defineProperty(window, 'visualViewport', original);
    else delete window.visualViewport;
  }
});

test('local reload requests a full browser reload of the current history entry', () => {
  render(<MobileV2Shell access={{ permissions: [] }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Recargar aplicación' }));
  expect(mockNavigate).toHaveBeenCalledWith(0);
});

test.each([
  ['/', true, true], ['/cleanings', false, true], ['/m/v2/cleanings', false, true],
  ['/cleanings', true, false], ['/calendar', true, false],
])('running version on %s with admin=%s', (path, admin, visible) => {
  window.history.replaceState(null, '', path);
  const originalEnv = process.env;
  process.env = { ...originalEnv, NODE_ENV: 'production' };
  process.env.REACT_APP_BUILD_VERSION = '2026.001';
  process.env.REACT_APP_BUILD_COMMIT = 'abc1234';
  try {
    render(<ThemeProvider theme={theme}><MobileV2Shell access={{ isAdmin: admin, isCleaner: !admin, permissions: ['mobile.cleanings.view'] }} /></ThemeProvider>);
    const label = screen.queryByText('v2026.001');
    if (!visible) expect(label).toBeNull();
    else {
      expect(label).toHaveAttribute('data-commit', 'abc1234');
      expect(label.closest('button, a, [tabindex]')).toBeNull();
      expect(label.closest('footer')).toBeInTheDocument();
      expect(label.previousElementSibling).toHaveTextContent('HausIn');
      expect(screen.getByRole('main')).not.toHaveTextContent('v2026.001');
    }
  } finally {
    process.env = originalEnv;
    window.history.replaceState(null, '', '/');
  }
});
