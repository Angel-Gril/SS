import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';
import { NoonClient } from '../services/noon-client.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = {
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  key_id: 'key-fixture',
  project_code: 'PRJ-FIXTURE',
};
const root = 'https://noon-api-gateway.noon.partners';
const sandbox = 'https://noon-sandbox-api-gateway.noon.partners';
const login = () => Response.json({}, { headers: [
  ['Set-Cookie', 'sid=example; HttpOnly; Secure; Path=/'],
  ['Set-Cookie', 'project=demo; Secure; SameSite=Strict'],
] });

function fixture(...responses: Response[]) {
  const send = vi.fn<typeof fetch>(async () => {
    const response = responses.shift();
    if (!response) throw new Error('unexpected call');
    return response;
  });
  return { send, client: new NoonClient(credentials, 'sandbox', send) };
}

describe('Noon service account', () => {
  it('signs a fresh JWT, logs in on the identity gateway and scopes sandbox Whoami without exposing identity', async () => {
    const identity = () => Response.json({ user_code: 'private', username: 'sensitive' });
    const { client, send } = fixture(login(), identity(), login(), identity());
    await expect(client.checkConnection()).resolves.toEqual({ connected: true });
    await client.checkConnection();
    expect(send.mock.calls.map(([url]) => String(url))).toEqual([
      root + '/identity/public/v1/api/login', sandbox + '/identity/v1/whoami',
      root + '/identity/public/v1/api/login', sandbox + '/identity/v1/whoami',
    ]);
    const ids = [0, 2].map(i => {
      const request = send.mock.calls[i]![1]!;
      expect(request.method).toBe('POST');
      expect(new Headers(request.headers).has('Cookie')).toBe(false);
      const body = JSON.parse(String(request.body));
      expect(body.default_project_code).toBe('PRJ-FIXTURE');
      expect(body).not.toHaveProperty('private_key');
      const claims = jwt.verify(body.token, publicKey, { algorithms: ['RS256'] }) as jwt.JwtPayload;
      expect(claims.sub).toBe('key-fixture');
      expect(Math.abs(claims.iat! - Math.floor(Date.now() / 1000))).toBeLessThan(5);
      expect(claims.jti).toMatch(/^[a-f0-9-]{36}$/);
      return claims.jti;
    });
    expect(ids[0]).not.toBe(ids[1]);
    for (const [, init] of send.mock.calls) {
      expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(new Headers(init?.headers).get('User-Agent')).toMatch(/SS-ERP/);
    }
    const read = send.mock.calls[1]![1]!;
    expect(read.method).toBe('GET');
    expect(new Headers(read.headers).get('cookie')).toBe('sid=example; project=demo');
    expect(new Headers(read.headers).get('X-Project')).toBe('PRJ-FIXTURE');
  });
});

describe('Noon read-only request boundary', () => {
  it.each([
    [401, 502], [403, 502], [404, 404], [429, 429], [503, 502], [307, 502],
  ])('maps upstream HTTP %i to safe ERP error %i', async (status, expected) => {
    const { client } = fixture(login(), Response.json({ username: 'secret-should-not-leak', user_code: 'id' }, { status }));
    await expect(client.checkConnection()).rejects.toMatchObject({ status: expected, message: expect.not.stringContaining('secret-should-not-leak') });
  });
  it('rejects a failed login even if the gateway set a cookie and does not forward the cookie', async () => {
    const failed = Response.json({ status_id: 16, status_code: 'UNAUTHENTICATED' }, { headers: { 'set-cookie': 'foo=bar' } });
    const { client, send } = fixture(failed);
    await expect(client.checkConnection()).rejects.toMatchObject({ status: 502 });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each([Response.json({}), Response.json({}, { headers: { 'set-cookie': 'invalid' } })])('requires valid session cookies', async response => {
    const { client, send } = fixture(response);
    await expect(client.checkConnection()).rejects.toMatchObject({ status: 502 });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('bounds both streamed bytes and declared length, even for a valid JSON document', async () => {
    for (const huge of [
      new Response(JSON.stringify({ user_code: 'u', username: 'n', pad: 'x'.repeat(2_100_000) })),
      Response.json({ user_code: 'u', username: 'n' }, { headers: { 'content-length': '98000000' } }),
    ]) {
      await expect(fixture(login(), huge).client.checkConnection()).rejects.toMatchObject({ status: 502 });
    }
  });
  it('returns sanitized errors for malformed responses, timeouts and transport failures', async () => {
    for (const failure of [new Response('secret'), Response.json({}), Response.json({ status_id: 13, user_code: 'u', username: 'n' })]) {
      await expect(fixture(login(), failure).client.checkConnection()).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining('secret') });
    }
    const { client, send } = fixture();
    send.mockRejectedValueOnce(new Error('contains sensitive context')).mockRejectedValueOnce(new DOMException('secret', 'TimeoutError'));
    await expect(client.checkConnection()).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining('sensitive') });
    await expect(client.checkConnection()).rejects.toMatchObject({ status: 504, message: expect.not.stringContaining('secret') });
  });
});

const offer = {
  partner_sku: 'SS #12', sku: 'Z9', title: 'Desk lamp', brand: 'Lumina',
  offers: [
    { offer_code: 'UAE', country_code: 'ae', business_model: 'noon', price: { amount: 25, currency: 'AED' },
      is_active: true, active_net_stock: 7, live_status: true, offer_issues: [] },
    { offer_code: 'KSA', country_code: 'sa', business_model: 'noon', price: null,
      is_active: true, active_net_stock: 0, live_status: false,
      offer_issues: [{ reason: 'Price missing', subreason: 'No price', description: 'No active price' }] },
  ],
};

describe('Noon marketplace offer lookup', () => {
  it('reads the exact partner SKU without replacing missing country prices or conflating active with live', async () => {
    const { client, send } = fixture(login(), Response.json({ ...offer, private_detail: 'ignore me' }));
    await expect(client.getOffer('SS #12')).resolves.toEqual(offer);
    expect(String(send.mock.calls[1]![0])).toBe(sandbox + '/offer/v1/product/SS%20%2312');
    expect(send.mock.calls[1]![1]?.method).toBe('GET');
  });
  it('rejects a mismatched SKU and path segments before use', async () => {
    const { client, send } = fixture(login(), Response.json(offer));
    for (const invalid of ['..', '.', 'a/b', 'a\\b', '../stock', 'x\u0000', '']) {
      await expect(client.getOffer(invalid)).rejects.toMatchObject({ status: 400 });
    }
    expect(send).not.toHaveBeenCalled();
    await expect(client.getOffer('SS-99')).rejects.toMatchObject({ status: 502 });
  });
  it('routes only explicit live-readonly mode to the official production host', async () => {
    const { send } = fixture(login(), Response.json(offer));
    await new NoonClient(credentials, 'live-readonly', send).getOffer('SS #12');
    expect(String(send.mock.calls[1]![0])).toBe(root + '/offer/v1/product/SS%20%2312');
  });
});

describe('Noon content and category diagnostics', () => {
  it('reads catalog codes, lists mandatory attributes, and leaves Arabic QC separate from English QC', async () => {
    const en = { language: 'LANGUAGE_EN', content: { completeness: '100%', missing_attributes: [], invalid_attributes: [] },
      qc: { status: 'QC_STATUS_APPROVED', rejection_reasons: [] }, overall_status: 'OVERALL_STATUS_ACTIVE', errors: [] };
    const ar = { ...en, language: 'LANGUAGE_AR', content: { completeness: '86%', missing_attributes: ['product_title'], invalid_attributes: [] },
      qc: { status: 'QC_STATUS_NOT_ELIGIBLE', rejection_reasons: [] }, overall_status: 'OVERALL_STATUS_INACTIVE' };
    const attribute = { attribute_code: 'product_title', attribute_type: 'ATTRIBUTE_TYPE_TEXT', is_mandatory: true,
      is_localizable: true, is_multivalued: false, min_characters: 10, max_characters: 200, attribute_options: [], attribute_metric_units: [] };
    const category = 'home-lighting-lamps';
    const { client, send } = fixture(login(), Response.json({ categories: [category] }),
      login(), Response.json({ attributes: [attribute, { ...attribute, attribute_code: 'note', is_mandatory: false }] }),
      login(), Response.json({ sku_parent: 'PARENT', attributes: { sensitive: 'private' }, statuses: [en, ar],
        images: [{ url: 'private', sort: 1, visibility: 'VISIBILITY_STATUS_VISIBLE', review_status: 'REVIEW_STATUS_PENDING', issues: [] }] }));
    expect(await client.listCategories()).toEqual({ categories: [category] });
    expect(await client.categoryRequirements(category)).toEqual({ required: [attribute], total: 2 });
    expect(await client.contentStatus('PARENT')).toEqual({
      sku_parent: 'PARENT', statuses: [en, ar],
      images: [{ sort: 1, visibility: 'VISIBILITY_STATUS_VISIBLE', review_status: 'REVIEW_STATUS_PENDING', issues: [] }],
    });
    expect(send.mock.calls.filter((_, i) => i % 2).map(([url, init]) => [String(url), init?.method, JSON.parse(String(init?.body))])).toEqual([
      [sandbox + '/content/v1/categories/list', 'POST', {}],
      [sandbox + '/content/v1/categories/attributes/list', 'POST', { category_code: category }],
      [sandbox + '/content/v1/product/content/get', 'POST', { sku_parent: 'PARENT' }],
    ]);
  });
  it('projects optional and required official attribute fields without exposing executable patterns to the browser', async () => {
    const category = 'home-lighting-lamps';
    const shared = { attribute_type: 'ATTRIBUTE_TYPE_SELECT', is_mandatory: false, is_localizable: false,
      is_multivalued: false, attribute_options: ['Warm', 'Cold'], attribute_metric_units: [] };
    const { client, send } = fixture(login(), Response.json({ attributes: [
      { ...shared, attribute_code: 'colour_temperature', additional_validation_regex: '^(Warm|Cold)$', internal_notes: 'private' },
      { ...shared, attribute_code: 'bulb_type', is_mandatory: true },
    ] }));
    const result = await client.categorySchema(category);
    expect(result.category).toBe(category);
    expect(result.attributes).toMatchObject([
      { attribute_code: 'colour_temperature', is_mandatory: false, hasAdditionalFormat: true, attribute_options: ['Warm', 'Cold'] },
      { attribute_code: 'bulb_type', is_mandatory: true, hasAdditionalFormat: false },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/internal_notes|additional_validation_regex|\^\(Warm/);
    expect(send.mock.calls[1]?.[0]).toBe(sandbox + '/content/v1/categories/attributes/list');
    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({ category_code: category });
  });

  it('rejects unrelated parent IDs and duplicate category codes', async () => {
    const { client } = fixture(login(), Response.json({ sku_parent: 'OTHER', statuses: [], images: [] }),
      login(), Response.json({ categories: ['cat', 'cat'] }));
    await expect(client.contentStatus('PARENT')).rejects.toMatchObject({ status: 502 });
    await expect(client.listCategories()).rejects.toMatchObject({ status: 502 });
  });
});

describe('Noon fulfilment reads', () => {
  const warehouse = { warehouse_code: 'WH-01', display_name: 'Dubai', fulfillment_system_code: 'FBPI', is_active: true };
  const item = { partner_sku: 'LAMP', warehouse_code: 'WH-01', qty: 0, status: { status_code: 'OK', status_id: 0 } };
  const order = { fbpi_order_nr: 'FO-1', mp_order_nr: 'NO-1', mp_code: 'noon', mp_country_code: 'ae',
    warehouse_code: 'WH-01', order_created_at: '2026-12-30T12:45:00Z', items: [
      { partner_sku: 'LAMP', mp_status: 'MP_ITEM_STATUS_CONFIRMED', integration_status: 'INTEGRATION_ITEM_STATUS_ACKNOWLEDGED',
        delivery_status: 'DELIVERY_STATUS_UNSPECIFIED' },
    ] };
  it('keeps warehouse pagination in the body and FBPI pagination in the query, excluding personal data', async () => {
    const { client, send } = fixture(login(), Response.json({ warehouses: [warehouse], next_token: '' }),
      login(), Response.json({ orders: [{ ...order, customer: 'private' }], next_token: 'cursor-2' }));
    expect(await client.listWarehouses('cursor')).toEqual({ warehouses: [warehouse], next_token: '' });
    expect(await client.listOrders('WH-01', 'cursor=+')).toEqual({ orders: [order], next_token: 'cursor-2' });
    expect(send.mock.calls.filter((_, i) => i % 2).map(([url, init]) => [String(url), JSON.parse(String(init?.body))])).toEqual([
      [sandbox + '/warehouse-platform/v1/warehouses/list', { next_token: 'cursor' }],
      [sandbox + '/fbpi/v1/fbpi-orders/list?next_token=cursor%3D%2B', { warehouse_code: 'WH-01' }],
    ]);
  });
  it('rejects a mixed order warehouse, unrelated stock rows or repeated cursors', async () => {
    const { client } = fixture(login(), Response.json({ orders: [order], next_token: '' }),
      login(), Response.json({ items: [item] }), login(), Response.json({ warehouses: [], next_token: 'same' }));
    await expect(client.listOrders('WH-02')).rejects.toMatchObject({ status: 502 });
    await expect(client.getStock('WH-01', 'OTHER')).rejects.toMatchObject({ status: 502 });
    await expect(client.listWarehouses('same')).rejects.toMatchObject({ status: 502 });
  });
  it('distinguishes confirmed zero from an HTTP 200 stock item failure', async () => {
    const { client, send } = fixture(login(), Response.json({ items: [item] }),
      login(), Response.json({ items: [{ ...item, status: { status_id: 5, status_code: 'NOT_FOUND' } }] }));
    expect(await client.getStock('WH-01', 'LAMP')).toEqual({ warehouse_code: 'WH-01', partner_sku: 'LAMP', qty: 0 });
    expect(String(send.mock.calls[1]![0])).toBe(sandbox + '/stock/v1/stock-list');
    expect(JSON.parse(String(send.mock.calls[1]![1]?.body))).toEqual({ items: [{ warehouse_code: 'WH-01', partner_sku: 'LAMP' }] });
    await expect(client.getStock('WH-01', 'LAMP')).rejects.toMatchObject({ status: 502 });
  });
});

describe('Noon error isolation and environment selection', () => {
  it('never returns the project login cookie echoed in a projected field', async () => {
    const { client } = fixture(login(), Response.json({ ...offer, title: 'unexpected session: sid=example' }));
    await expect(client.getOffer(offer.partner_sku)).rejects.toMatchObject({ status: 502 });
  });
  it('does not route a misspelled mode to production', async () => {
    const { send } = fixture(login(), Response.json(offer));
    await expect(new NoonClient(credentials, 'unknown' as never, send).getOffer(offer.partner_sku)).rejects.toMatchObject({ status: 400 });
    expect(send).not.toHaveBeenCalled();
  });
  it('does not treat an explicit item failure as a confirmed zero', async () => {
    const { client } = fixture(login(), Response.json({ items: [{ warehouse_code: 'WH', partner_sku: 'Lamp', qty: 0,
      status: { code: 5, status_id: 0, status_code: 'OK' } }] }));
    await expect(client.getStock('WH', 'Lamp')).rejects.toMatchObject({ status: 502 });
  });
});

describe('Noon Global transfer pricing', () => {
  const price = { partner_sku: 'SS-01', transfer_price_usd: 12.35, msrp_usd: null, is_active: false };
  const ok = { status_id: 0, status_code: 'OK' };
  it('uses the Global transfer-price endpoint and preserves USD and nullable fields separately from retail offers', async () => {
    const { client, send } = fixture(login(), Response.json({ items: [{ ...price, status: ok, internal_field: 'hidden' }] }));
    await expect(client.getTransferPrice('SS-01')).resolves.toEqual(price);
    const [url, req] = send.mock.calls[1]!;
    expect(String(url)).toBe(sandbox + '/xborder-pricing/v1/transfer-price/get');
    expect(req?.method).toBe('POST');
    expect(JSON.parse(String(req?.body))).toEqual({ items: [{ partner_sku: 'SS-01' }] });
  });
  it('will not silently report a price for failed, missing, extra or mismatched items', async () => {
    for (const items of [
      [{ ...price, status: { status_code: 'NOT_FOUND' } }], [{ ...price, status: {} }],
      [{ ...price, status: ok, partner_sku: 'OTHER' }], [{ ...price, status: ok }, { ...price, status: ok }], [],
    ]) {
      const { client } = fixture(login(), Response.json({ items }));
      await expect(client.getTransferPrice('SS-01')).rejects.toMatchObject({ status: 502 });
    }
  });
});
