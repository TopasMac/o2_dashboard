import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import MobileV2Shell from './MobileV2Shell';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn(), NavLink: 'a' }), { virtual: true });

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
