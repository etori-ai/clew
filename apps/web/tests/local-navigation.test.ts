import { expect, test } from 'bun:test';
import { localNavigationRedirect } from '../vite.config';

const origin = 'http://localhost:3020';
const request = {
  method: 'GET',
  url: '/tools/clew.requests?from=%2Ftools',
  headers: { host: '127.0.0.1:3020', accept: 'text/html' },
};

test('a local sign-in and deep links stay on the configured host, including paths beginning with two slashes', () => {
  const target = localNavigationRedirect(origin)!;
  expect(target(request)).toBe(origin + request.url);
  expect(target({ ...request, url: '/api/auth/dev/login?as=hillevi' })).toBe(origin + '/api/auth/dev/login?as=hillevi');
  expect(target({ ...request, url: '//example.org' })).toBe(origin + '//example.org');
  expect(
    localNavigationRedirect('http://127.0.0.1:3020')!({
      ...request,
      headers: { ...request.headers, host: 'localhost:3020' },
    }),
  ).toBe('http://127.0.0.1:3020' + request.url);
});

test('API reads, submitted actions, other ports and explicitly allowed front ends keep their addresses', () => {
  const target = localNavigationRedirect(origin)!;
  expect(target({ ...request, method: 'POST' })).toBeNull();
  expect(target({ ...request, headers: { ...request.headers, accept: 'application/json' } })).toBeNull();
  for (const host of ['localhost:3020', '127.0.0.1:3050', 'example.org:3020'])
    expect(target({ ...request, headers: { ...request.headers, host } })).toBeNull();
  expect(localNavigationRedirect(origin, 'http://localhost:4000, http://127.0.0.1:3020')).toBeNull();
  expect(localNavigationRedirect('https://clew.example.org')).toBeNull();
  expect(localNavigationRedirect(undefined)).toBeNull();
});
