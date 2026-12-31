import { generateKeyPairSync } from 'node:crypto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultNoonDraft, type NoonListingRecord } from 'shared/noon-listing';
import { NoonClient } from '../services/noon-client.js';
import {
  buildNoonSandboxContent, createNoonSandboxListingService, isNoonSandboxListingMode,
  type NoonSandboxListingAccount, type NoonSandboxStore,
} from '../services/noon-sandbox-listing.js';
import { CatalogError } from '../services/catalog-workspace.js';

const sessionHash = 'a'.repeat(64);
const sessionOther = 'b'.repeat(64);
const draftId = 'draft1';
const owner = 'owner1';
const revision = 4;
const now = Date.parse('2027-01-01T08:00:00Z');
const config = { mode: 'sandbox' as const, binding: 'account-bound-server-only' };
const goodInput = {
  ...defaultNoonDraft('sa'),
  brand: 'Sample brand',
  category: 'apparel-shoes-sneakers',
  variants: [{ partnerSku: 'SANDBOX-DEMO-42', size: '42' }, { partnerSku: 'SANDBOX-DEMO-43', size: '43' }],
  images: ['https://assets.ss-erp.com/fixture.webp'],
  mediaReviewed: true,
  content: {
    en: { title: 'Sample tennis shoes', description: 'Gray tennis shoes for everyday use.', keywords: ['Noon test term'] },
    ar: { title: 'حذاء رياضي', description: 'حذاء رمادي للاستخدام اليومي', keywords: ['حذاء'] },
  },
  attributes: [{ code: 'material', values: [{ value: 'rubber' }] }],
  pricing: [{ partnerSku: 'SANDBOX-DEMO-42', amount: '33.00', msrp: '40.00' }],
  stock: [{ partnerSku: 'SANDBOX-DEMO-42', warehouseCode: 'test-warehouse', quantity: 4 }],
};

function harness() {
  const draft: NoonListingRecord = {
    id: draftId, catalogProductId: 'catalog1', productTitle: 'Internal name', sourceRevision: 2,
    sourceChanged: false, revision, input: structuredClone(goodInput), updatedAt: '2027-01-01T07:59:00Z',
  };
  let time = now;
  let enabled = true;
  let loadAccount: NoonSandboxListingAccount;
  let failReceipt = false;
  let failReserve = false;
  const tickets = new Map();
  const receipts = new Map();
  const counts = new Set();
  const receive = vi.fn<NoonSandboxListingAccount['submit']>(async () => ({ state: 'accepted', variantCount: 0 }));
  loadAccount = { ...config, submit: receive };
  const store: NoonSandboxStore = {
    async writeTicket({ key, ticket }) { tickets.set(key, ticket); },
    async readTicket(key) { return tickets.get(key) ?? null; },
    async readReceipt(key) { return receipts.get(key) ?? null; },
    async reserve({ keys, expectedTicket, pending }) {
      if (failReserve) throw new Error('redis private transport detail');
      if (receipts.has(keys.receipt)) return 'existing';
      if (tickets.get(keys.ticket) !== expectedTicket) return 'mismatch';
      if (counts.has(keys.scope)) return 'limited';
      counts.add(keys.scope);
      tickets.delete(keys.ticket);
      receipts.set(keys.receipt, pending);
      return 'reserved';
    },
    async complete({ key, pending, result }) {
      if (failReceipt) throw new Error('redis private result detail');
      if (receipts.get(key) !== pending) return false;
      receipts.set(key, result);
      return true;
    },
  };
  const read = vi.fn(async (ownerUserId: string, listingId: string) => {
    if (ownerUserId !== owner || listingId !== draft.id) throw new CatalogError(404, '刊登草稿不存在');
    return structuredClone(draft);
  });
  const account = vi.fn(async () => loadAccount);
  const service = createNoonSandboxListingService({ readDraft: read, account, store, enabled: () => enabled, now: () => time });
  const access = { ownerId: owner, sessionHash };
  const preview = () => service.prepare(access, draft.id, revision);
  const send = (confirmation: string, context = access) => service.submit(context, draft.id, { revision, confirmation, approved: true });
  return { receive, service, preview, send, draft, account, access, tickets, receipts, counts, store,
    time(value: number) { time = value; },
    enable(value: boolean) { enabled = value; },
    bind(value: string) { loadAccount = { ...loadAccount, binding: value }; },
    rejectReservation() { failReserve = true; },
    rejectCompletion() { failReceipt = true; },
  };
}

describe('Noon sandbox draft service', () => {
  it('only accepts the explicit local sandbox configuration and real Redis', () => {
    const env = {
      RUNTIME_MODE: 'local', NOON_API_MODE: 'sandbox',
      NOON_SANDBOX_LISTING_ENABLED: '1', NOON_OWNER_USER_ID: owner,
    };
    expect(isNoonSandboxListingMode(owner, 'sandbox', false, env)).toBe(true);
    for (const change of [{ RUNTIME_MODE: 'cloud' }, { NOON_API_MODE: 'live-readonly' },
      { NOON_SANDBOX_LISTING_ENABLED: '0' }, { NOON_OWNER_USER_ID: 'foreign' }, { REDIS_DISABLED: 'true' }]) {
      expect(isNoonSandboxListingMode(owner, 'sandbox', false, { ...env, ...change })).toBe(false);
    }
    expect(isNoonSandboxListingMode(owner, 'off', false, env)).toBe(false);
    expect(isNoonSandboxListingMode(owner, 'sandbox', true, env)).toBe(false);
  });

  it('compiles only the documented minimal content payload', () => {
    const result = buildNoonSandboxContent(goodInput);
    expect(result).toMatchObject({ issues: [], payload: {
      brand: 'Sample brand', category: 'apparel-shoes-sneakers',
      skus: [{ partner_sku: 'SANDBOX-DEMO-42', size: '42' }, { partner_sku: 'SANDBOX-DEMO-43', size: '43' }],
      images: [{ url: 'https://assets.ss-erp.com/fixture.webp', sort: 1 }],
      attributes: {
        product_title: { values: [{ value: 'Sample tennis shoes', language: 'LANGUAGE_EN' }, { value: 'حذاء رياضي', language: 'LANGUAGE_AR' }] },
        long_description: { values: [{ value: 'Gray tennis shoes for everyday use.', language: 'LANGUAGE_EN' }, { value: 'حذاء رمادي للاستخدام اليومي', language: 'LANGUAGE_AR' }] },
      },
    } });
    expect(JSON.stringify(result.payload)).not.toMatch(/price|quantity|test-warehouse|Noon test term|rubber|pricing|stock/u);
  });

  it('keeps incomplete or suspect drafts off the gateway', async () => {
    const h = harness();
    h.draft.input.images = ['https://assets.ss-erp.com/fixture.webp?signature=private'];
    h.draft.input.content.en.description = 'My e-mail is private@example.com';
    h.draft.input.variants[1]!.partnerSku = h.draft.input.variants[0]!.partnerSku;
    const result = await h.preview();
    expect(result.state).toBe('incomplete');
    expect(JSON.stringify(result)).not.toMatch(/signature|example\.com/u);
    expect(h.account).not.toHaveBeenCalled();
    expect(h.receive).not.toHaveBeenCalled();
  });

  it('validates owner and draft version and keeps disabled UI read-only', async () => {
    const h = harness();
    h.enable(false);
    expect(await h.preview()).toEqual({ state: 'disabled', revision });
    expect(h.account).not.toHaveBeenCalled();
    expect(h.receive).not.toHaveBeenCalled();
    await expect(h.service.prepare({ ownerId: 'foreign', sessionHash }, draftId, revision)).rejects.toMatchObject({ status: 404 });
    await expect(h.service.prepare(h.access, draftId, revision - 1)).rejects.toMatchObject({ status: 409 });
  });

  it('shows exact payload without granting a second session or account', async () => {
    const h = harness();
    const pre = await h.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    const confirmation = pre.confirmation;
    expect(JSON.stringify(pre)).not.toMatch(/account-bound-server-only|a{64}/u);
    expect(h.receive).not.toHaveBeenCalled();
    await expect(h.send(confirmation, { ...h.access, sessionHash: sessionOther })).rejects.toMatchObject({ status: 409 });
    h.bind('updated-account');
    await expect(h.send(confirmation)).rejects.toMatchObject({ status: 409 });
    h.bind('account-bound-server-only');
    h.draft.input.brand = 'Concurrent edit';
    await expect(h.send(confirmation)).rejects.toMatchObject({ status: 409 });
    expect(h.receive).not.toHaveBeenCalled();
  });

  it('rejects a stale ticket and consumes no quota before confirmation', async () => {
    const h = harness();
    const pre = await h.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    h.time(pre.expiresAt + 1);
    await expect(h.send(pre.confirmation)).rejects.toMatchObject({ status: 409 });
    expect(h.receive).not.toHaveBeenCalled();
    expect(h.counts.size).toBe(0);
  });

  it('atomically handles duplicate confirmations and returns terminal receipts without a second send', async () => {
    const h = harness();
    const pre = await h.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    const results = await Promise.all([h.send(pre.confirmation), h.send(pre.confirmation)]);
    expect(h.receive).toHaveBeenCalledTimes(1);
    expect(h.receive).toHaveBeenCalledWith(pre.payload);
    expect(results.map(value => value.state)).toContain('accepted');
    expect(await h.service.result(h.access, draftId, revision)).toMatchObject({ state: 'accepted', variantCount: 0, revision });
    expect(await h.send(pre.confirmation)).toMatchObject({ state: 'accepted' });
    expect(h.receive).toHaveBeenCalledTimes(1);
    expect(await h.preview()).toMatchObject({ state: 'existing', receipt: { state: 'accepted' } });
  });

  it('blocks outbound calls when the local quota or Redis is unavailable', async () => {
    const a = harness();
    const pre = await a.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    a.rejectReservation();
    await expect(a.send(pre.confirmation)).rejects.toMatchObject({ status: 503, message: expect.not.stringContaining('private') });
    expect(a.receive).not.toHaveBeenCalled();

    const b = harness();
    const second = await b.preview();
    if (second.state !== 'ready') throw new Error('expected confirmation');
    vi.spyOn(b.store, 'reserve').mockResolvedValueOnce('limited');
    await expect(b.send(second.confirmation)).rejects.toMatchObject({ status: 429 });
    expect(b.receive).not.toHaveBeenCalled();
  });

  it('does not dispatch credentials that rotated between reservation and actual send', async () => {
    const h = harness();
    const pre = await h.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    const reserve = h.store.reserve;
    vi.spyOn(h.store, 'reserve').mockImplementationOnce(async input => {
      const accepted = await reserve(input);
      h.bind('rotated-before-send');
      return accepted;
    });
    expect(await h.send(pre.confirmation)).toMatchObject({ state: 'not_sent', reason: 'unavailable' });
    expect(h.receive).not.toHaveBeenCalled();
  });

  it('retains unknown after a transport failure and does not send again', async () => {
    const h = harness();
    h.receive.mockRejectedValueOnce(new Error('private platform network fault'));
    const pre = await h.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    expect(await h.send(pre.confirmation)).toMatchObject({ state: 'unknown' });
    expect(await h.send(pre.confirmation)).toMatchObject({ state: 'unknown' });
    expect(h.receive).toHaveBeenCalledOnce();
  });

  it('shows pending with uncertain local receipt writes and ages into unknown without repeat', async () => {
    const h = harness();
    h.rejectCompletion();
    const pre = await h.preview();
    if (pre.state !== 'ready') throw new Error('expected confirmation');
    expect(await h.send(pre.confirmation)).toMatchObject({ state: 'unknown' });
    expect(await h.service.result(h.access, draftId, revision)).toMatchObject({ state: 'pending' });
    h.time(now + 60 * 1000);
    expect(await h.service.result(h.access, draftId, revision)).toMatchObject({ state: 'unknown' });
    expect(await h.send(pre.confirmation)).toMatchObject({ state: 'unknown' });
    expect(h.receive).toHaveBeenCalledOnce();
  });
});

const staticRoot = 'https://noon-sandbox-api-gateway.noon.partners';
const officialIdentity = 'https://noon-api-gateway.noon.partners/identity/public/v1/api/login';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = {
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  key_id: 'fixture-kid', project_code: 'fixture-project',
};
const login = () => Response.json({}, { headers: { 'Set-Cookie': 'sid=demo-only-cookie; Secure; Path=/' } });
const accepted = () => Response.json({ sku_parent: 'SKU_PARENT', variants: [], status: { code: 0, message: 'OK' } });

function makeClient(values: Array<Response | Error>, mode: 'sandbox' | 'live-readonly' = 'sandbox') {
  const send = vi.fn<typeof fetch>(async () => {
    const value = values.shift();
    if (!value || value instanceof Error) throw value ?? new Error('unexpected request');
    return value;
  });
  return { send, client: new NoonClient(credentials, mode, send) };
}

describe('Noon static sandbox client', () => {
  beforeEach(() => {
    vi.stubEnv('RUNTIME_MODE', 'local');
    vi.stubEnv('REDIS_DISABLED', '0');
    vi.stubEnv('NOON_API_MODE', 'sandbox');
    vi.stubEnv('NOON_SANDBOX_LISTING_ENABLED', '1');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('sends only fixed sandbox content with identity on the official identity origin', async () => {
    const { client, send } = makeClient([login(), accepted()]);
    const preview = buildNoonSandboxContent(goodInput).payload!;
    const binding = client.sandboxListingBinding();
    expect(binding).toMatch(/^[0-9a-f]{64}$/u);
    expect(await client.checkSandboxListingContent(preview, binding)).toEqual({ state: 'accepted', variantCount: 0 });
    expect(send.mock.calls.map(call => call[0])).toEqual([officialIdentity, staticRoot + '/content/v1/product/upsert']);
    const init = send.mock.calls[1]![1]!;
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
    expect(new Headers(init.headers).get('Cookie')).toBe('sid=demo-only-cookie');
    expect(new Headers(init.headers).get('X-Project')).toBe(credentials.project_code);
    expect(JSON.parse(String(init.body))).toEqual(preview);
  });

  it('rejects direct live, wrong binding, mode changes and extra fields before login', async () => {
    const live = makeClient([], 'live-readonly');
    const sandbox = makeClient([]);
    const payload = buildNoonSandboxContent(goodInput).payload!;
    await expect(live.client.checkSandboxListingContent(payload, live.client.sandboxListingBinding())).rejects.toMatchObject({ status: 403 });
    await expect(sandbox.client.checkSandboxListingContent(payload, 'another-account')).rejects.toMatchObject({ status: 403 });
    const invalidPayload = { ...payload, stock: 3 };
    await expect(sandbox.client.checkSandboxListingContent(invalidPayload, sandbox.client.sandboxListingBinding())).rejects.toMatchObject({ status: 400 });
    vi.stubEnv('NOON_API_MODE', 'live-readonly');
    await expect(sandbox.client.checkSandboxListingContent(payload, sandbox.client.sandboxListingBinding())).rejects.toMatchObject({ status: 403 });
    expect(live.send).not.toHaveBeenCalled();
    expect(sandbox.send).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'schema'], [401, 'auth'], [403, 'auth'], [429, 'limit'],
  ] as const)('maps official sandbox status %i without leaking payload or retrying', async (status, reason) => {
    const { client, send } = makeClient([login(), Response.json({ message: 'private noisy detail' }, { status })]);
    expect(await client.checkSandboxListingContent(buildNoonSandboxContent(goodInput).payload!, client.sandboxListingBinding())).toEqual({ state: 'rejected', reason });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not call sandbox after auth failure and never interprets non-zero status or malformed 200 as accepted', async () => {
    const a = makeClient([Response.json({ message: 'login is private' }, { status: 401 })]);
    const payload = buildNoonSandboxContent(goodInput).payload!;
    expect(await a.client.checkSandboxListingContent(payload, a.client.sandboxListingBinding())).toEqual({ state: 'not_sent', reason: 'auth' });
    expect(a.send).toHaveBeenCalledTimes(1);
    for (const response of [
      Response.json({ sku_parent: 'SKU_PARENT', variants: [], status: {} }),
      Response.json({ sku_parent: 'SKU_PARENT', variants: [], status: { code: 3, message: 'private detail' } }),
      Response.json({ seo_claim: 'module' }),
      new Error('transport private credentials'),
    ]) {
      const x = makeClient([login(), response]);
      const outcome = await x.client.checkSandboxListingContent(payload, x.client.sandboxListingBinding());
      expect(outcome.state).not.toBe('accepted');
      expect(JSON.stringify(outcome)).not.toContain('private');
      expect(x.send).toHaveBeenCalledTimes(2);
    }
  });
});
