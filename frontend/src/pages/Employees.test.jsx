import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Employees from './Employees';
import api from '../api';

let mockSearch = '?focusId=8';
const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/employees', search: mockSearch }),
  useNavigate: () => mockNavigate,
}), { virtual: true });
jest.mock('../api', () => ({ get: jest.fn() }));
jest.mock('../components/layout/PageScaffold', () => ({ children, stickyHeader }) => <div>{stickyHeader}{children}</div>);
jest.mock('../components/common/AppDrawer', () => () => null);
jest.mock('../components/forms/HRNewFormRHF', () => () => null);
jest.mock('../components/forms/HREditFormRHF', () => () => null);
jest.mock('../components/layout/TableLite', () => ({ rows, error }) => (
  <div>{error || rows.map((row) => <span key={row.id}>{row.name}</span>)}</div>
));

beforeEach(() => {
  jest.clearAllMocks();
  mockSearch = '?focusId=8';
});

test('loads the exact linked employee and highlights their row', async () => {
  api.get.mockResolvedValue({ data: { id: 8, name: 'Synthetic employee' } });
  const highlight = jest.fn();
  window.addEventListener('datatable:highlight', highlight);
  try {
    render(<Employees />);
    expect(await screen.findByText('Synthetic employee')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/employees/8');
    await waitFor(() => expect(highlight).toHaveBeenCalled());
    expect(highlight.mock.calls[0][0].detail).toEqual({ id: '8' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/employees', search: '' }, { replace: true });
  } finally {
    window.removeEventListener('datatable:highlight', highlight);
  }
});

test.each(['', '?focusId=invalid'])('keeps normal employee list loading for %s', async (search) => {
  mockSearch = search;
  api.get.mockResolvedValue({ data: { member: [{ id: 4, name: 'Normal employee' }], total: 1 } });
  render(<Employees />);
  expect(await screen.findByText('Normal employee')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/api/employees', { params: { page: 1, pageSize: 25 } });
});

test('shows the existing error treatment when the linked employee no longer exists', async () => {
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockRejectedValue({ response: { data: { message: 'Employee not found' } } });
  try {
    render(<Employees />);
    expect(await screen.findByText('Employee not found')).toBeInTheDocument();
  } finally {
    errorLog.mockRestore();
  }
});
