
import Fastify, { type FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { noonListingCopyRoutes } from '../routes/noon-listing-copy.js';
import type { AuthContext } from '../lib/auth.js';

const owner: AuthContext & { tokenUse: string } = { userId: 'owner', actorUserId: 'owner', effectiveUserId: 'owner', role: 'USER',
  parentId: null, accountCode: 'tenant', isSuperAdmin: false, isSubAccount: false, tokenUse: 'account_session' };

async function setup(actor: typeof owner = owner) {
  const service = { preview: vi.fn(), generate: vi.fn(), result: vi.fn() };
  const app = Fastify();
  await app.register(noonListingCopyRoutes, { prefix: '/api/noon/listings', service,
    authenticateRequest: async (request: FastifyRequest) => { Object.assign(request, { user: actor }); } });
  return { app, service };
}

describe('Noon copy routes', () => {
  const url = '/api/noon/listings/draft/copy';

  it('returns a private non-cacheable preview and passes only authenticated identity', async () => {
    const { app, service } = await setup();
    service.preview.mockResolvedValue({ available: false });
    const response = await app.inject({ method: 'POST', url: url + '/preview', payload: { revision: 2, language: 'ar' } });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toContain('no-store');
    expect(service.preview).toHaveBeenCalledWith('owner', 'draft', { revision: 2, language: 'ar' });
    await app.close();
  });

  it('rejects subaccounts, browser extension tokens and untrusted payload before dispatch', async () => {
    for (const partial of [{ isSubAccount: true, actorUserId: 'sub' }, { tokenUse: 'legacy_extension' }, { role: 'STAFF' }]) {
      const { app, service } = await setup({ ...owner, ...partial });
      expect((await app.inject({ method: 'POST', url: url + '/preview', payload: { revision: 2, language: 'ar' } })).statusCode).toBe(403);
      expect(service.preview).not.toHaveBeenCalled();
      await app.close();
    }
    const { app, service } = await setup();
    const valid = { revision: 2, language: 'ar', digest: 'a'.repeat(64), providerDigest: 'b'.repeat(64) };
    for (const payload of [{ ...valid }, { ...valid, approved: false }, { ...valid, approved: true, ownerId: 'other' }]) {
      expect((await app.inject({ method: 'POST', url: url + '/generate', payload })).statusCode).toBe(400);
    }
    expect(service.generate).not.toHaveBeenCalled();
    await app.close();
  });

  it('never echoes an unexpected service error', async () => {
    const { app, service } = await setup();
    service.generate.mockRejectedValue(new Error('private request data'));
    const response = await app.inject({ method: 'POST', url: url + '/generate',
      payload: { revision: 2, language: 'en', digest: 'a'.repeat(64), providerDigest: 'b'.repeat(64), approved: true } });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('private request data');
    await app.close();
  });
});
