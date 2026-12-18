import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';

interface RouteResult {
  status: number;
  location: string | null;
  next: string | null;
  rewrite: string | null;
}

function route(hostname: string, pathname: string, cookie = ''): RouteResult {
  const headers = new Headers({
    host: hostname,
    'x-forwarded-host': hostname,
    'x-forwarded-proto': 'https',
  });
  if (cookie) headers.set('cookie', cookie);

  const response = middleware(new NextRequest(new URL(pathname, `https://${hostname}`), { headers }));
  return {
    status: response.status,
    location: response.headers.get('location'),
    next: response.headers.get('x-middleware-next'),
    rewrite: response.headers.get('x-middleware-rewrite'),
  };
}

function expectRedirect(
  hostname: string,
  pathname: string,
  location: string,
  status = 307,
  cookie = '',
) {
  const result = route(hostname, pathname, cookie);
  assert.equal(result.status, status, `${hostname}${pathname} status`);
  assert.equal(result.location, location, `${hostname}${pathname} location`);
}

function expectNext(hostname: string, pathname: string, cookie = '') {
  const result = route(hostname, pathname, cookie);
  assert.equal(result.status, 200, `${hostname}${pathname} status`);
  assert.equal(result.next, '1', `${hostname}${pathname} should continue`);
  assert.equal(result.location, null, `${hostname}${pathname} should not redirect`);
}

if (process.env.NEXT_PUBLIC_USER_HOSTNAME === process.env.NEXT_PUBLIC_MARKETING_HOSTNAME) {
  // Unified root domain mode: / always shows landing, /dashboard is the workspace,
  // legacy app.* and admin.* redirect cleanly to the unified root host.
  const rootHost = process.env.NEXT_PUBLIC_USER_HOSTNAME || 'ss-erp.cn';
  expectNext(rootHost, '/');
  expectNext(rootHost, '/login');
  expectNext(rootHost, '/register');
  expectNext(rootHost, '/dashboard', 'sserp_token=active-session');
  expectNext(rootHost, '/admin/login');
  expectRedirect(rootHost, '/landing', `https://${rootHost}/`, 301);
  expectRedirect(rootHost, '/?extensionAuth=connect', `https://${rootHost}/dashboard?extensionAuth=connect`, 307);
  expectRedirect(`www.${rootHost}`, '/', `https://${rootHost}/`, 301);

  expectRedirect(`app.${rootHost}`, '/', `https://${rootHost}/dashboard`, 307);
  expectRedirect(`app.${rootHost}`, '/?extensionAuth=connect', `https://${rootHost}/dashboard?extensionAuth=connect`, 307);
  expectRedirect(`app.${rootHost}`, '/login', `https://${rootHost}/login`, 307);
  expectRedirect(`app.${rootHost}`, '/orders?tab=pending', `https://${rootHost}/orders?tab=pending`, 307);

  expectRedirect(`admin.${rootHost}`, '/', `https://${rootHost}/admin/login`, 307);
  expectRedirect(`admin.${rootHost}`, '/admin/users?status=active', `https://${rootHost}/admin/users?status=active`, 307);

  expectNext('localhost', '/');
  expectRedirect('localhost', '/landing', 'https://localhost/', 301);
} else {
  assert.equal(process.env.NEXT_PUBLIC_USER_HOSTNAME, 'app.ss-erp.cn');
  assert.equal(process.env.NEXT_PUBLIC_ADMIN_HOSTNAME, 'admin.ss-erp.cn');
  assert.equal(process.env.NEXT_PUBLIC_MARKETING_HOSTNAME, 'ss-erp.cn');

  const marketingRoot = route('ss-erp.cn', '/');
  assert.equal(marketingRoot.status, 200);
  assert.equal(marketingRoot.rewrite, 'https://ss-erp.cn/landing');
  expectRedirect('www.ss-erp.cn', '/', 'https://ss-erp.cn/', 301);
  expectRedirect('ss-erp.cn', '/login', 'https://app.ss-erp.cn/login');
  expectRedirect('ss-erp.cn', '/admin/login', 'https://app.ss-erp.cn/admin/login');

  expectRedirect('app.ss-erp.cn', '/', 'https://app.ss-erp.cn/login');
  expectRedirect('app.ss-erp.cn', '/', 'https://app.ss-erp.cn/dashboard', 307, 'sserp_token=active-session');
  expectNext('app.ss-erp.cn', '/admin/login');
  expectNext('app.ss-erp.cn', '/admin/users?status=active', 'sserp_token=active-session');

  expectRedirect('admin.ss-erp.cn', '/', 'https://app.ss-erp.cn/admin/login');
  expectRedirect('admin.ss-erp.cn', '/login', 'https://app.ss-erp.cn/admin/login');
  expectRedirect('admin.ss-erp.cn', '/admin/login', 'https://app.ss-erp.cn/admin/login');
  expectRedirect(
    'admin.ss-erp.cn',
    '/admin/users?status=active',
    'https://app.ss-erp.cn/admin/users?status=active',
  );

  expectNext('localhost', '/');
  expectRedirect('localhost', '/landing', 'https://localhost/', 301);
}

console.log('PASS Web middleware routing contract');
