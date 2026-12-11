import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import FinancialResultsHeader from './FinancialResultsHeader';

function Header() {
  const [ym, setYm] = useState('2026-12');
  const [tab, setTab] = useState(2);
  return <ThemeProvider theme={theme}><FinancialResultsHeader ym={ym} setYm={setYm} tab={tab} setTab={setTab}
    monthOptions={[{ value: '2026-11' }, { value: '2026-12' }]} /></ThemeProvider>;
}

test('selects a reporting month and retains it across company tabs', async () => {
  render(<Header />);
  const month = screen.getByRole('textbox', { name: 'Reporting month' });
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(month).toHaveValue('January 2027');
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  expect(month).toHaveValue('December 2026');
  fireEvent.click(month);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'November 2026' }));
  for (const company of ['HausIn', 'Housekeepers', 'Consolidated']) {
    fireEvent.click(screen.getByRole('tab', { name: company }));
    expect(month).toHaveValue('November 2026');
  }
  expect(screen.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
});
