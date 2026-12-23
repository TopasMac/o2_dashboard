import fs from 'fs';
import path from 'path';
import { mobilePath, mobilePage } from './mobileRoutes';
import { resolveLoginTarget } from '../utils/loginRedirect';

const mobile = 'app.myhausin.com';

test.each(['/', '/calendar', '/cleanings', '/units', '/payments', '/notifications', '/tasks', '/login'])(
  'generates host-specific links for %s', page => {
    expect(mobilePath(page, mobile)).toBe(page);
    for (const desktop of ['dashboard.myhausin.com', 'dashboard.owners2.com']) {
      const expected = page === '/login' ? '/m/login' : '/m/v2' + (page === '/' ? '' : page);
      expect(mobilePath(page, desktop)).toBe(expected);
    }
  }
);

test.each(['calendar', 'cleanings', 'units', 'payments', 'notifications', 'tasks'])('restores the full %s bookmark', page => {
  const suffix = '?name=A%26B#details';
  const from = '/m/v2/' + page + suffix;
  expect(mobilePage(from)).toEqual({ path: '/' + page, suffix });
  expect(resolveLoginTarget({ hostname: mobile, from, roles: ['ROLE_ADMIN'] })).toBe('/' + page + suffix);
});

test('restores an allowed Cleaner deep link on each host', () => {
  const cleaner = { roles: ['ROLE_EMPLOYEE'], employeeArea: 'Cleaner' };
  expect(resolveLoginTarget({ ...cleaner, hostname: mobile, from: '/units?q=1#row' })).toBe('/units?q=1#row');
  expect(resolveLoginTarget({ ...cleaner, hostname: 'dashboard.myhausin.com', from: '/m/v2/units' })).toBe('/m/v2/units');
});

test.each(['//outside.test', '/\\outside.test', '/dashboard', '/login', '/m/v2evil', '/cleanings-extra'])(
  'rejects unrecognized mobile login return %s', from => {
    expect(resolveLoginTarget({ hostname: mobile, from, roles: ['ROLE_ADMIN'] })).toBe('/');
  }
);

test('the linked manifest retains its identity and scope and launches at home', () => {
  const publicDir = path.resolve(__dirname, '../../public');
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  expect(html).toContain('rel="manifest" href="%PUBLIC_URL%/manifest-hausin.json"');
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'manifest-hausin.json'), 'utf8'));
  expect(manifest).toMatchObject({ id: '/m/v2', start_url: '/', scope: '/' });
});

test('the iPhone proxy stays in Mobile V2 on launch, login and saved bookmarks', () => {
  const hostname = 'Topass-iMac.local';
  const admin = { hostname, roles: ['ROLE_ADMIN'] };
  expect(mobilePath('/', hostname)).toBe('/');
  expect(mobilePath('/payments', hostname)).toBe('/payments');
  for (const from of [null, '/', '/m/v2', '/dashboard']) {
    expect(resolveLoginTarget({ ...admin, from })).toBe('/');
  }
  expect(resolveLoginTarget({ ...admin, from: '/m/v2/payments' })).toBe('/payments');
  expect(resolveLoginTarget({ ...admin, hostname: 'localhost' })).toBe('/dashboard');
  expect(mobilePath('/', 'localhost')).toBe('/m/v2');
});
