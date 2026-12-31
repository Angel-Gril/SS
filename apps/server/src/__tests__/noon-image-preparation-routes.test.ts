
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { noonImagePreparationRoutes } from '../routes/noon-image-preparation.js';

const route = '/api/noon/images/prepare';
const auth = {
  userId: 'local-fixture-owner', effectiveUserId: 'local-fixture-owner', actorUserId: 'local-fixture-owner',
  role: 'USER', isSubAccount: false, tokenUse: 'account_session',
};
const app = Fastify();
let runtime = 'local';
let session = auth;
await app.register(noonImagePreparationRoutes, {
  prefix: '/api/noon/images',
  runtimeMode: () => runtime,
  authenticateRequest: async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.authorization !== 'Bearer synthetic-session') {
      await reply.code(401).send({ code: 0, msg: '未登录' });
      return;
    }
    Object.assign(request, { user: session });
  },
});
afterAll(() => app.close());

afterEach(() => {
  runtime = 'local';
  session = auth;
});

const image = (await sharp({ create: { width: 72, height: 36, channels: 3, background: 'yellow' } }).png().toBuffer()).toString('base64');
const valid = { mime: 'image/png', data: image, shape: 'square', fit: 'crop' };
function inject(overrides: { url?: string; payload?: object; headers?: Record<string, string | undefined>; remoteAddress?: string } = {}) {
  return app.inject({
    method: 'POST', url: overrides.url || route, payload: overrides.payload || valid,
    remoteAddress: overrides.remoteAddress ?? '127.0.0.1',
    headers: { host: '127.0.0.1:3630', authorization: 'Bearer synthetic-session', ...overrides.headers },
  });
}

describe('Noon 图片预处理接口', () => {
  it('authenticates a loopback owner and returns the actual image with private no-store', async () => {
    const response = await inject({ headers: { origin: 'http://localhost:3631' } });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const { data } = response.json();
    expect((await sharp(Buffer.from(data.data, 'base64')).metadata()).format).toBe('jpeg');
    expect(data).toMatchObject({ width: 1200, height: 1200, sourceWidth: 72, sourceHeight: 36 });
  });

  it('accepts IPv6 loopback without relying on forwarded settings', async () => {
    const response = await inject({
      remoteAddress: '::1',
      headers: { host: '[::1]:3630', origin: 'http://[::1]:3631' },
    });
    expect(response.statusCode).toBe(200);
  });

  it.each([
    { remoteAddress: '192.0.2.2', headers: { 'x-forwarded-for': '127.0.0.1' } },
    { headers: { 'x-forwarded-for': '192.0.2.3' } },
    { headers: { 'x-forwarded-host': 'erp.example' } },
    { headers: { forwarded: 'for=192.0.2.2;host=erp.example' } },
    { headers: { 'x-real-ip': '192.0.2.2' } },
    { headers: { host: 'noon.sseller.example' } },
    { headers: { host: '127.0.0.1.example' } },
    { headers: { host: 'localhost@noon.sseller.example' } },
    { headers: { origin: 'https://evil.example' } },
    { headers: { origin: 'null' } },
    { headers: { origin: 'http://localhost/ignored' } },
    { headers: { origin: 'http://localhoST:3631/' } },
    { headers: { origin: 'https://localhost.example:3631', 'x-forwarded-host': 'localhost' } },
  ])('rejects untrusted origin, host or socket', async scenario => {
    const response = await inject(scenario);
    expect(response.statusCode).toBe(403);
  });

  it('blocks server deployments and unauthenticated, delegated and extension accounts', async () => {
    runtime = 'cloud';
    expect((await inject()).statusCode).toBe(403);
    runtime = 'local';
    expect((await inject({ headers: { authorization: 'invalid' } })).statusCode).toBe(401);
    for (const override of [
      { role: 'STAFF' }, { isSubAccount: true }, { effectiveUserId: 'different-tenant' }, { tokenUse: 'extension_device' },
    ]) {
      session = { ...auth, ...override };
      const response = await inject();
      expect(response.statusCode).toBe(403);
    }
  });

  it.each([
    { url: route + '?source=https://images.example/image.png' },
    { payload: { ...valid, sourceUrl: 'https://images.example/private.png' } },
    { payload: { ...valid, mime: 'image/svg+xml' } },
    { payload: { ...valid, shape: '100000x100000' } },
    { payload: { ...valid, fit: 'arbitrary' } },
    { payload: { ...valid, files: [image, image] } },
  ])('rejects URL, malformed fields and input batches before processing', async scenario => {
    expect((await inject(scenario)).statusCode).toBe(400);
  });

  it('does not echo input or internals in corrupt-image and over-limit responses', async () => {
    const corrupt = await inject({ payload: { ...valid, data: Buffer.from('private-content').toString('base64') } });
    expect(corrupt.statusCode).toBe(422);
    expect(corrupt.body).not.toContain('private-content');
    expect(corrupt.body).not.toContain('sharp');
    const huge = await inject({ payload: { ...valid, data: 'A'.repeat(8 * 1024 * 1024) } });
    expect(huge.statusCode).toBe(413);
    expect(huge.headers['cache-control']).toBe('private, no-store');
  });
});
