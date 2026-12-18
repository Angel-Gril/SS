import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { deploymentHostMode, deploymentHosts } from '@/lib/deployment-hosts';

const ADMIN_HOSTNAME = deploymentHosts.adminHostname;
const USER_HOSTNAME = deploymentHosts.userHostname;
const MARKETING_HOSTNAME = deploymentHosts.marketingHostname;
const LEGACY_APP_HOSTNAME = deploymentHosts.legacyAppHostname;
const WWW_MARKETING_HOSTNAME = MARKETING_HOSTNAME.startsWith('www.')
  ? MARKETING_HOSTNAME
  : `www.${MARKETING_HOSTNAME}`;
const MARKETING_HOSTNAMES = [MARKETING_HOSTNAME, WWW_MARKETING_HOSTNAME];

function hostMatches(host: string, configured: string): boolean {
  if (!configured) return false;
  const h = host.split(':')[0]?.toLowerCase() || '';
  return h === configured.toLowerCase();
}

function getRequestOrigin(request: NextRequest): string {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host || '';
  const proto = request.headers.get('x-forwarded-proto') || request.nextUrl.protocol.replace(':', '') || 'https';
  return `${proto}://${host}`;
}

function redirectTo(request: NextRequest, pathname: string, status = 307) {
  const target = new URL(pathname, getRequestOrigin(request));
  if (request.nextUrl.search && !target.search) {
    target.search = request.nextUrl.search;
  }
  return NextResponse.redirect(target, status);
}

function redirectToHost(request: NextRequest, hostname: string, pathname = request.nextUrl.pathname, status = 307) {
  const url = request.nextUrl.clone();
  url.protocol = `${request.headers.get('x-forwarded-proto') || request.nextUrl.protocol.replace(':', '') || 'https'}:`;
  url.hostname = hostname;
  url.port = '';
  url.pathname = pathname;
  return NextResponse.redirect(url, status);
}

function rewriteTo(request: NextRequest, pathname: string) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    url.protocol = 'http:';
  }
  return NextResponse.rewrite(url);
}

export function middleware(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const normalizedHost = host.split(':')[0]?.toLowerCase() || '';
  const pathname = request.nextUrl.pathname;

  if ((normalizedHost === 'localhost' || normalizedHost === '127.0.0.1') && pathname === '/landing') {
    return redirectTo(request, '/', 301);
  }

  // www 主域规范化到裸域。
  if (normalizedHost === WWW_MARKETING_HOSTNAME && MARKETING_HOSTNAME) {
    return redirectToHost(request, MARKETING_HOSTNAME, pathname === '/landing' ? '/' : pathname, 301);
  }

  // 旧独立管理员域名统一收口到主应用域名，消除跨子域 Cookie 隔离导致的反复跳登录。
  if (deploymentHostMode.splitAdmin && hostMatches(host, ADMIN_HOSTNAME)) {
    if (pathname.startsWith('/api')) {
      return NextResponse.next();
    }
    if (pathname.startsWith('/admin')) {
      return redirectToHost(request, USER_HOSTNAME, pathname);
    }
    return redirectToHost(request, USER_HOSTNAME, '/admin/login');
  }

  // 统一主域模式下，旧 app.* 子域书签无缝 307 收口到主域（根路径直达 /dashboard 工作台）。
  if (deploymentHostMode.legacyAppRedirect && hostMatches(host, LEGACY_APP_HOSTNAME)) {
    if (pathname.startsWith('/api')) {
      return NextResponse.next();
    }
    const targetPath = pathname === '/' ? '/dashboard' : pathname;
    return redirectToHost(request, USER_HOSTNAME, targetPath);
  }

  // 兼容旧版扩展或书签带 ?extensionAuth= 访问根路径，直接导向工作台触发配对弹窗。
  if (pathname === '/' && request.nextUrl.searchParams.has('extensionAuth')) {
    return redirectTo(request, '/dashboard');
  }

  // 统一主域模式：/ 永远渲染官网，工作台在 /dashboard，/landing 规范化回 /。
  if (!deploymentHostMode.splitMarketing) {
    if (pathname === '/landing') {
      return redirectTo(request, '/', 301);
    }
    return NextResponse.next();
  }

  // 拆分域名兼容模式：主应用域名根路径仍直达工作台或登录，官网域名根路径展示官网。
  if (hostMatches(host, USER_HOSTNAME)) {
    if (pathname === '/') {
      const hasAuthCookie = request.cookies.has('sserp_token');
      return redirectTo(request, hasAuthCookie ? '/dashboard' : '/login');
    }
  }

  if (MARKETING_HOSTNAMES.includes(normalizedHost)) {
    if (pathname.startsWith('/admin')) {
      return redirectToHost(request, USER_HOSTNAME, pathname);
    }
    if (pathname === '/') {
      return rewriteTo(request, '/landing');
    }
    if (pathname === '/landing') {
      return redirectTo(request, '/', 301);
    }
    if (pathname === '/login' || pathname === '/register' || pathname === '/dashboard') {
      return redirectToHost(request, USER_HOSTNAME, pathname);
    }
  } else if (pathname === '/landing') {
    return redirectTo(request, '/login');
  }

  return NextResponse.next();
}

export const config = {
  matcher: '/((?!_next/static|_next/image|favicon.ico|.*\\.).*)',
};
