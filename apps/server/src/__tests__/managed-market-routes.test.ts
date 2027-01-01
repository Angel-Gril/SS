import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { managedMarketRoutes } from '../routes/managed-market.js';

const mocks = vi.hoisted(() => ({
  user: {} as Record<string, unknown>, list: vi.fn(), detail: vi.fn(), run: vi.fn(), settings: vi.fn(), receipt: vi.fn(),
}));
vi.mock('../lib/auth.js', () => ({ authenticate: async (req: { user: unknown }) => { req.user = mocks.user; } }));
vi.mock('../services/managed-market.js', async original => ({
  ...await original<typeof import('../services/managed-market.js')>(),
  listManagedConnections: mocks.list, readManagedDetail: mocks.detail, requestManagedRead: mocks.run, changeManagedSettings: mocks.settings, readManagedReceipt: mocks.receipt,
}));
let app: ReturnType<typeof Fastify>;
const prefix = '/api/managed-market';
const path = prefix + '/connections';
const id = randomUUID();
const headers = { 'x-catalog-owner-id': 'owner' };
const act = (operation: 'read' | 'settings', payload: object) =>
  app.inject({ method: 'POST', url: path + '/' + id + '/' + operation, payload, headers });
beforeEach(async () => {
  vi.resetAllMocks();
  mocks.user = { userId: 'owner', actorUserId: 'owner', effectiveUserId: 'owner', isSubAccount: false, tokenUse: 'account_session', role: 'USER' };
  app = Fastify();
  await app.register(managedMarketRoutes, { prefix });
});
afterEach(async () => { await app.close(); });

it('requires the active main account and its current owner intent, even for reads', async () => {
  expect((await app.inject(path)).statusCode).toBe(400);
  expect((await app.inject({ url: path, headers: { 'x-catalog-owner-id': 'other' } })).statusCode).toBe(409);
  expect((await app.inject({ url: path + '?platform=other', headers })).statusCode).toBe(400);
  const valid = mocks.user;
  for (const change of [{ role: 'STAFF' }, { isSubAccount: true }, { tokenUse: 'extension_device' }, { actorUserId: 'other' }]) {
    mocks.user = { ...valid, ...change };
    expect((await app.inject({ url: path, headers })).statusCode).toBe(403);
  }
  expect(mocks.list).not.toHaveBeenCalled();
});

it('lists only the current owner and never accepts credentials, alternate operations, sites or sellers from the browser', async () => {
  mocks.list.mockResolvedValue({ connections: [], enabled: false, automaticEnabled: false });
  const list = await app.inject({ url: path, headers });
  expect(list.statusCode).toBe(200);
  expect(list.headers['cache-control']).toContain('no-store');
  expect(mocks.list).toHaveBeenCalledExactlyOnceWith('owner');
  for (const patch of [{ ownerUserId: 'different' }, { source: {} }, { action: 'write' }, { revision: 0 },
    { requestId: 'non-uuid' }, { apiKey: 'private' }, { credentialRevision: 1 }]) {
    expect((await act('read', { requestId: randomUUID(), revision: 1, ...patch })).statusCode).toBe(400);
  }
  expect(mocks.run).not.toHaveBeenCalled();
  expect((await act('settings', { operation: 'schedule', automatic: true, intervalMinutes: 14, revision: 1 })).statusCode).toBe(400);
  expect((await act('settings', { operation: 'revoke', token: 'private', revision: 1 })).statusCode).toBe(400);
  expect(mocks.settings).not.toHaveBeenCalled();
});
it('passes only validated IDs and revisions to the service and never exposes a transport failure', async () => {
  const key = randomUUID();
  mocks.run.mockResolvedValue({ run: { id }, reused: false });
  expect((await act('read', { revision: 3, requestId: key })).json().data).toMatchObject({ run: { id }, reused: false });
  expect(mocks.run).toHaveBeenCalledExactlyOnceWith('owner', id, 3, key);
  mocks.settings.mockResolvedValue({ id, revision: 4 });
  const action = { revision: 3, operation: 'pause' };
  expect((await act('settings', action)).json().data.revision).toBe(4);
  expect(mocks.settings).toHaveBeenCalledExactlyOnceWith('owner', id, action);
  mocks.detail.mockRejectedValue(new Error('private data'));
  const detail = await app.inject({ url: path + '/' + id, headers });
  expect(detail.statusCode).toBe(503);
  expect(detail.body).not.toContain('private');
  expect(mocks.detail).toHaveBeenCalledExactlyOnceWith('owner', id);
});

it('checks an explicit original receipt with GET and cannot enqueue or switch tenant', async () => {
  const key = randomUUID();
  const url = path + '/' + id + '/receipts/' + key.toUpperCase();
  mocks.receipt.mockResolvedValue({ run: null });
  const response = await app.inject({ url, headers });
  expect(response.statusCode).toBe(200);
  expect(response.json().data).toEqual({ run: null });
  expect(response.headers['cache-control']).toContain('no-store');
  expect(mocks.receipt).toHaveBeenCalledExactlyOnceWith('owner', id, key);
  expect((await app.inject({ url: url + '?scope=other', headers })).statusCode).toBe(400);
  expect((await app.inject({ url: url.replace(key.toUpperCase(), 'invalid'), headers })).statusCode).toBe(400);
  expect((await app.inject({ url, headers: { 'x-catalog-owner-id': 'foreign' } })).statusCode).toBe(409);
  expect(mocks.run).not.toHaveBeenCalled();
  expect(mocks.settings).not.toHaveBeenCalled();
});
