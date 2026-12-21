import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import theme from '../../theme';
import { Chart, Donut } from './Charts';

test('shows monthly values without hovering, including zero and negative earnings', () => {
  const monthly = [
    { id: 1, month: 'Jan', occupancy: 81.2, owner: 24100, after: 22100 },
    { id: 2, month: 'Feb', occupancy: null, owner: 0, after: -400 },
  ];
  render(
    <ThemeProvider theme={theme}>
      <Chart monthly={monthly} series={{ occupancy: 'Occupancy' }} />
      <Chart monthly={monthly} bars series={{ owner: 'Before Utilities', after: 'After Utilities' }} />
    </ThemeProvider>,
  );
  for (const value of ['81.2%', '$24,100', '$22,100', '$0', '-$400'])
    expect(screen.getAllByText(value)[0]).toBeVisible();
  expect(screen.queryByText('—')).toBeNull();
});

test('reservation mix colors follow the channel even when Private is first', () => {
  render(
    <ThemeProvider theme={theme}>
      <Donut channels={[{ channel: 'Private', mix: 25 }, { channel: 'Airbnb', mix: 75 }]} />
    </ThemeProvider>,
  );
  expect(screen.getByLabelText('Private')).toHaveAttribute('stroke', theme.hausin.colors.primaryTeal);
  expect(screen.getByLabelText('Airbnb')).toHaveAttribute('stroke', '#FF385C');
});
