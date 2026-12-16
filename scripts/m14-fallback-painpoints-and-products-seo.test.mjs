import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M14-1: seller-tab-publish-fallback detects API auth errors only, builds /api/v1/item/create payload, and upload.js wires fallback', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/seller-tab-publish-fallback.js');
  assert.equal(fs.existsSync(modPath), true, 'shared/ozon/seller-tab-publish-fallback.js must exist');
  const mod = await import('file://' + modPath.replace(/\\/g, '/'));

  assert.equal(mod.isSellerApiFallbackEligibleError('Ozon 返回 401：Invalid Api-Key'), true);
  assert.equal(mod.isSellerApiFallbackEligibleError('Ozon 返回 403：Permission denied'), true);
  assert.equal(mod.isSellerApiFallbackEligibleError('未配置 Ozon 店铺凭据'), true);
  assert.equal(mod.isSellerApiFallbackEligibleError('Ozon 返回 429：Too many requests'), false);
  assert.equal(mod.isSellerApiFallbackEligibleError('Ozon 返回 400：missing_attribute'), false);

  const payload = mod.buildSellerTabItemCreatePayload({
    offerId: 'SKU-FALLBACK-1',
    name: 'Бюстгальтер женский бесшовный',
    description: 'Комфортный бесшовный бюстгальтер',
    categoryId: 200001517,
    typeId: 93065,
    price: '78.00',
    oldPrice: '118.00',
    currency: 'CNY',
    weight: 180,
    dimensions: { width: 180, height: 40, depth: 220 },
    images: ['https://app.ss-erp.com/api/cdn/1.jpg'],
    attributes: [{ id: 85, values: [{ dictionary_value_id: 126745801, value: 'Нет бренда' }] }],
  }, '4494016');
  assert.equal(payload.company_id, '4494016');
  assert.equal(payload.offer_id, 'SKU-FALLBACK-1');
  assert.equal(payload.description_category_id, 200001517);
  assert.equal(payload.type_id, 93065);
  assert.equal(payload.images.length, 1);

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:direct-publish-seller-tab-fallback/u);
  assert.match(sw, /\/api\/v1\/item\/create/u);

  const uploadSrc = read('extensions/ss-erp/lanes/jingpu/upload.js');
  assert.match(uploadSrc, /trySellerTabFallbackImport/u);
  assert.match(uploadSrc, /isSellerApiFallbackEligibleError/u);
});

test('M14-2: runtime-message-policy authorizes seller-tab fallback & pain-points strictly for workbench.html and blocks content scripts', () => {
  const ctx = vm.createContext({ URL, Set, Map });
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-policy.js'), ctx);
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-authorization.js'), ctx);
  const policy = ctx.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const runtimeId = 'lcfdojipalddoddjbmhimhojkamdagag';
  const origin = `chrome-extension://${runtimeId}`;

  for (const msgType of ['ss-erp:direct-publish-seller-tab-fallback', 'ss-erp:direct-competitor-pain-points']) {
    assert.equal(
      policy.isAllowedRuntimeMessageSender(msgType, {
        id: runtimeId, url: `${origin}/lanes/jingpu/workbench.html`, origin, frameId: 5, documentId: 'd1',
        tab: { id: 7, url: 'https://detail.1688.com/offer/123.html' },
      }, runtimeId),
      true,
      `workbench must be allowed for ${msgType}`,
    );
    assert.equal(
      policy.isAllowedRuntimeMessageSender(msgType, {
        id: runtimeId, url: 'https://detail.1688.com/offer/123.html', origin: 'https://detail.1688.com', frameId: 0, documentId: 'd2',
        tab: { id: 7, url: 'https://detail.1688.com/offer/123.html' },
      }, runtimeId),
      false,
      `content script must be denied ${msgType}`,
    );
  }
});

test('M14-3: review pain points are wired end-to-end (radar -> storage -> copy-ai -> generateDescriptionWithAi) and /products exposes one-click SEO optimize', () => {
  const copyAi = read('extensions/ss-erp/lanes/jingpu/copy-ai.js');
  assert.match(copyAi, /ss-erp:direct-competitor-pain-points/u);
  assert.match(copyAi, /painPoints/u);
  assert.match(copyAi, /竞品中差评痛点/u);

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:direct-competitor-pain-points/u);
  assert.match(sw, /painPoints/u);

  const panel = read('extensions/ss-erp/content/source-costing-panel.js');
  assert.match(panel, /painPoints|差评痛点/u);

  const productsPage = read('apps/web/src/app/(dashboard)/products/page.tsx');
  assert.match(productsPage, /SeoOptimizeDialog/u);
  const productRow = read('apps/web/src/components/products/product-row.tsx');
  assert.match(productRow, /onSeoOptimize/u);
});
