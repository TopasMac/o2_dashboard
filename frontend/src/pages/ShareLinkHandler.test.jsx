import { render, screen, waitFor } from '@testing-library/react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api';
import { isMobileHost } from '../mobile/mobileRoutes';
import ShareLinkHandler from './ShareLinkHandler';

jest.mock('react-router-dom', () => ({ useNavigate: jest.fn(), useParams: jest.fn() }), { virtual: true });
jest.mock('../api', () => ({ defaults: { headers: { common: {} } } }));
jest.mock('../mobile/mobileRoutes', () => ({ ...jest.requireActual('../mobile/mobileRoutes'), isMobileHost: jest.fn() }));

const navigate = jest.fn();
const originalFetch = global.fetch;

beforeEach(() => {
  useParams.mockReturnValue({ token: 'fixture' });
  useNavigate.mockReturnValue(navigate);
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ ok: true, jwt: 'temporary', claims: { share: { resourceType: 'client_draft', resourceId: 'a/b' } } }),
  });
});

afterEach(() => {
  global.fetch = originalFetch;
  sessionStorage.clear();
  delete api.defaults.headers.common.Authorization;
  jest.clearAllMocks();
});

test('mobile client drafts stop on a desktop-only notice without installing the share credentials', async () => {
  isMobileHost.mockReturnValue(true);
  render(<ShareLinkHandler />);
  expect(await screen.findByText('Client management is available on the desktop dashboard')).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['/api/public/share/exchange']);
  expect(sessionStorage.getItem('o2_share_jwt')).toBeNull();
  expect(api.defaults.headers.common.Authorization).toBeUndefined();
});

test('desktop client drafts retain the temporary credentials and encoded form destination', async () => {
  isMobileHost.mockReturnValue(false);
  render(<ShareLinkHandler />);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/clients/new?share=1&draftId=a%2Fb', { replace: true }));
  expect(sessionStorage.getItem('o2_share_jwt')).toBe('temporary');
  expect(api.defaults.headers.common.Authorization).toBe('Bearer temporary');
});
