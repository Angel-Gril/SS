import { afterEach, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  httpIntegration: vi.fn(),
  nativeNodeFetchIntegration: vi.fn(),
}));
vi.mock('@sentry/node', () => sdk);

afterEach(() => { vi.unstubAllEnvs(); });

it('excludes noon preview payloads and provider URLs from automatic tracing', async () => {
  vi.stubEnv('SENTRY_DSN', 'local-fixture');
  const { initSentry } = await import('../lib/sentry.js');
  initSentry();
  expect(sdk.init).toHaveBeenCalledOnce();
  const incoming = sdk.httpIntegration.mock.calls[0]?.[0]?.ignoreIncomingRequestBody;
  const outgoing = sdk.nativeNodeFetchIntegration.mock.calls[0]?.[0]?.ignoreOutgoingRequests;
  expect(incoming).toBeTypeOf('function');
  expect(incoming('/api/noon/preview')).toBe(true);
  expect(incoming('https://erp.example/api/noon/preview?view=offers')).toBe(true);
  expect(incoming('/api/dashboard')).toBe(false);
  for (const host of ["noon-api-gateway.noon.partners","noon-sandbox-api-gateway.noon.partners"]) {
    expect(outgoing('https://' + host + '/example?cursor=sample')).toBe(true);
    expect(outgoing('https://' + host + '.example.org/')).toBe(false);
  }
  expect(outgoing('https://api-seller.ozon.ru/v3/product/list')).toBe(false);
});
