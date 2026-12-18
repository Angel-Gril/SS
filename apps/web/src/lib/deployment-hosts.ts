const INTERNATIONAL_DEFAULTS = {
  userHostname: 'ss-erp.com',
  adminHostname: 'admin.ss-erp.com',
  marketingHostname: 'ss-erp.com',
} as const;

function normalizeHostname(value: string | undefined): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    return new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function deriveLegacyAppHostname(userHostname: string): string {
  if (!userHostname || userHostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(userHostname)) {
    return '';
  }
  if (userHostname.startsWith('app.') || userHostname.startsWith('admin.') || userHostname.startsWith('www.')) {
    return '';
  }
  return `app.${userHostname}`;
}

const configuredUserHostname = normalizeHostname(process.env.NEXT_PUBLIC_USER_HOSTNAME);
const resolvedUserHostname = configuredUserHostname || INTERNATIONAL_DEFAULTS.userHostname;
const resolvedAdminHostname = normalizeHostname(process.env.NEXT_PUBLIC_ADMIN_HOSTNAME) || INTERNATIONAL_DEFAULTS.adminHostname;
const resolvedMarketingHostname = normalizeHostname(process.env.NEXT_PUBLIC_MARKETING_HOSTNAME) || INTERNATIONAL_DEFAULTS.marketingHostname;
const resolvedLegacyAppHostname = deriveLegacyAppHostname(resolvedUserHostname);

export const deploymentHosts = Object.freeze({
  userHostname: resolvedUserHostname,
  adminHostname: resolvedAdminHostname,
  marketingHostname: resolvedMarketingHostname,
  legacyAppHostname: resolvedLegacyAppHostname,
});

export const deploymentHostMode = Object.freeze({
  splitAdmin: deploymentHosts.adminHostname !== deploymentHosts.userHostname,
  splitMarketing: deploymentHosts.marketingHostname !== deploymentHosts.userHostname
    && deploymentHosts.marketingHostname !== deploymentHosts.adminHostname,
  legacyAppRedirect: Boolean(
    deploymentHosts.legacyAppHostname
    && deploymentHosts.legacyAppHostname !== deploymentHosts.userHostname,
  ),
});

export function resolvePublicAppHostname(runtimeMode: string | undefined): string {
  return (configuredUserHostname || runtimeMode === 'cloud') ? deploymentHosts.userHostname : '';
}

export function resolveCrossDeploymentHref(
  currentHostname: string,
  sourceHostname: string,
  targetHostname: string,
  pathname: string,
): string {
  const current = normalizeHostname(currentHostname);
  if (!current || current !== sourceHostname || sourceHostname === targetHostname) return pathname;
  return `https://${targetHostname}${pathname}`;
}

export function deploymentOrigin(hostname: string): string {
  return hostname ? `https://${hostname}` : '';
}

/**
 * The extension artifacts are served by the first-party API origin, which may
 * be different from the public app origin in a split deployment.
 */
export function resolvePublicApiOrigin(): string {
  const configured = String(process.env.NEXT_PUBLIC_API_BASE_URL || '').trim();
  if (!configured) return '';
  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return '';
    }
    return url.origin;
  } catch {
    return '';
  }
}
