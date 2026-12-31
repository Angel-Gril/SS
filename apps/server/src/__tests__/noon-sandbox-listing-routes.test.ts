import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { authenticate } from '../lib/auth.js';
import { noonSandboxListingRoutes } from '../routes/noon-sandbox-listing.js';

const prefix = '/api/noon/listings';
const target = prefix + '/draft1/sandbox';
const account = {
  userId: 'owner1', effectiveUserId: 'owner1', actorUserId: 'owner1',
  role: 'USER', tokenUse: 'account_session', isSubAccount: false,
};
type Options = {
  user?: Record<string, unknown> | null;
  token?: string;
};
async function open({ user = account, token = 'fixture-account-session' }: Options = {}) {
  const app = Fastify();
  const service = {
    prepare: vi.fn(async () => ({ state: 'disabled' as const, revision: 4 })),
    submit: vi.fn(async () => ({ state: 'unknown' as const, revision: 4, requestedAt: 1000 })),
    result: vi.fn(async () => ({ state: 'not_run' as const, revision: 4 })),
  };
  const authenticateRequest: typeof authenticate = async (request, reply) => {
    if (!user) { await reply.code(401).send({ code: 0 }); return; }
    Object.assign(request, { user, cookies: { sserp_token: token } });
  };
  await app.register(noonSandboxListingRoutes, { prefix, service, authenticateRequest });
  return { app, service };
}
const confirmation = '96a1a457-df53-4d8b-9f28-7a24dd8a0919';
const body = { revision: 4, confirmation, approved: true };

describe('Noon draft sandbox routes', () => {
  it('rejects no session, subaccount, workers and extension tokens before any orchestration', async () => {
    for (const user of [null, { ...account, role: 'STAFF' }, { ...account, tokenUse: 'legacy_extension' }, { ...account, isSubAccount: true, actorUserId: 'other' }]) {
      const { app, service } = await open({ user });
      try {
        const response = await app.inject({ method: 'POST', url: target + '/preview', payload: { revision: 4 } });
        expect(response.statusCode).toBe(user ? 403 : 401);
        expect(response.headers['cache-control']).toContain('no-store');
        expect(service.prepare).not.toHaveBeenCalled();
      } finally { await app.close(); }
    }
  });

  it('rejects client-defined host, payload, credential, extra method and missing approval', async () => {
    const { app, service } = await open();
    try {
      for (const payload of [{ ...body, host: 'https://not-noon.example' }, { ...body, body: { price: 100 } },
        { ...body, projectCode: 'foreign' }, { ...body, approved: false }, { revision: 4 }]) {
        expect((await app.inject({ method: 'POST', url: target + '/confirm', payload })).statusCode).toBe(400);
      }
      expect((await app.inject({ method: 'POST', url: target + '/confirm?mode=live', payload: body })).statusCode).toBe(400);
      expect((await app.inject({ method: 'PUT', url: target + '/confirm', payload: body })).statusCode).toBe(404);
      expect(service.submit).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it('passes only owner, opaque session fingerprint and digest-bound server confirmation', async () => {
    const { app, service } = await open();
    try {
      const response = await app.inject({ method: 'POST', url: target + '/confirm', payload: body });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ code: 1, data: { state: 'unknown', revision: 4, requestedAt: 1000 } });
      expect(service.submit).toHaveBeenCalledWith({ ownerId: 'owner1', sessionHash: expect.stringMatching(/^[a-f0-9]{64}$/u) }, 'draft1', body);
      expect(JSON.stringify(service.submit.mock.calls)).not.toContain('fixture-account-session');
      expect(service.prepare).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });
});
