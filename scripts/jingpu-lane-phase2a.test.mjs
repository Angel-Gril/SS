// Phase 2A 测试（RED → GREEN）：
//   1. 店铺类型（cross-border / local）+ 品牌 3 选 1 策略（none / own / source）持久化与 attribute-plan 生效；
//   2. 四平台直连精铺（1688 + 淘宝 + 天猫 + 拼多多）：parseSourcePage / isAllowedSourceOrigin / checkCapture /
//      normalizeMarketplaceCapture 与 manifest.json / extension-release-contract 边界一致。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { planAttributes } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { checkCapture, isAllowedSourceOrigin, parseSourcePage } from '../extensions/ss-erp/lanes/jingpu/collect.js';
import { normalizeMarketplaceCapture } from '../extensions/ss-erp/shared/ozon/source-adapters.js';
import {
  BRAND_POLICIES, STORE_TYPES, normalizeStoreState, prepareStoreEntry, resolveStoreBrandPolicy, upsertStore,
} from '../extensions/ss-erp/lanes/jingpu/stores.js';

test('2A-1: stores.js persists storeType and 3-way brandPolicy (none / own / source) with validation', () => {
  assert.deepEqual(STORE_TYPES, { CROSS_BORDER: 'cross-border', LOCAL: 'local' });
  assert.deepEqual(BRAND_POLICIES, { NONE: 'none', OWN: 'own', SOURCE: 'source' });

  // 默认跨境白牌店 → brandPolicy = 'none'
  const { state: s1, entry: e1 } = upsertStore(null, {
    clientId: '4494016',
    apiKey: 'test-ozon-api-key-0123456789abcdef',
    label: 'BINI 跨境店',
  });
  assert.equal(e1.storeType, 'cross-border');
  assert.equal(e1.brandPolicy, 'none');
  assert.equal(e1.ownBrand, '');
  assert.deepEqual(resolveStoreBrandPolicy(e1), { mode: 'none', brand: '' });

  // 本土店 / 自有品牌店 → brandPolicy = 'own' 必须带 ownBrand
  assert.throws(
    () => prepareStoreEntry({
      clientId: '4494017',
      apiKey: 'test-ozon-api-key-0123456789abcdef',
      storeType: 'local',
      brandPolicy: 'own',
      ownBrand: '',
    }),
    /自有品牌名/,
  );

  const { state: s2, entry: e2 } = upsertStore(s1, {
    clientId: '4494017',
    apiKey: 'test-ozon-api-key-0123456789abcdef',
    label: '莫斯科本土品牌店',
    storeType: 'local',
    brandPolicy: 'own',
    ownBrand: 'SquirrelHome',
  });
  assert.equal(e2.storeType, 'local');
  assert.equal(e2.brandPolicy, 'own');
  assert.equal(e2.ownBrand, 'SquirrelHome');
  assert.deepEqual(resolveStoreBrandPolicy(e2), { mode: 'own', brand: 'SquirrelHome' });

  const normalized = normalizeStoreState(s2);
  assert.equal(normalized.stores.find((x) => x.clientId === '4494017')?.ownBrand, 'SquirrelHome');
});

test('2A-2: attribute-plan applies store ownBrand policy to Ozon brand attribute (31/85) with clean fallback', async () => {
  const fields = [
    { attributeId: 8229, name: '类型', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 10 },
    { attributeId: 31, name: '品牌', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 20 },
  ];
  const dicts = {
    8229: [{ id: 93244, value: 'Футболка' }],
    31: [
      { id: 126745801, value: 'Нет бренда' },
      { id: 888999, value: 'SquirrelHome' },
    ],
  };
  const skus = [{ key: 's1', colour: '黑色', size: 'M', priceCny: 20 }];

  const ownPlanned = await planAttributes({
    fields,
    skus,
    sourceTitle: '男士短袖T恤',
    offerId: '10001',
    category: { categoryId: 200000933, typeId: 93244, zhName: 'T恤', ruName: 'Футболка' },
    dictionary: async (id) => dicts[id] || [],
    brandPolicy: { mode: 'own', brand: 'SquirrelHome' },
  });
  const ownBrandRow = ownPlanned.rows.find((r) => r.attributeId === 31);
  assert.equal(ownBrandRow?.value, 'SquirrelHome');
  assert.deepEqual(ownBrandRow?.dictionaryValueIds, [888999]);

  // 字典里没有该自有品牌时，优雅回退到 Нет бренда
  const fallbackPlanned = await planAttributes({
    fields,
    skus,
    sourceTitle: '男士短袖T恤',
    offerId: '10002',
    category: { categoryId: 200000933, typeId: 93244, zhName: 'T恤', ruName: 'Футболка' },
    dictionary: async (id) => dicts[id] || [],
    brandPolicy: { mode: 'own', brand: 'NotInOzonDictBrand' },
  });
  const fallbackRow = fallbackPlanned.rows.find((r) => r.attributeId === 31);
  assert.equal(fallbackRow?.value, 'Нет бренда');
  assert.deepEqual(fallbackRow?.dictionaryValueIds, [126745801]);
});

test('2A-3: parseSourcePage, isAllowedSourceOrigin, checkCapture, and normalizeMarketplaceCapture support 1688, Taobao, Tmall, and Pinduoduo', () => {
  assert.deepEqual(parseSourcePage('https://detail.1688.com/offer/1054095623161.html?spm=1'), {
    platform: '1688', productId: '1054095623161', origin: 'https://detail.1688.com', label: '1688',
  });
  assert.deepEqual(parseSourcePage('https://item.taobao.com/item.htm?id=778899001122&ns=1'), {
    platform: 'taobao', productId: '778899001122', origin: 'https://item.taobao.com', label: '淘宝',
  });
  assert.deepEqual(parseSourcePage('https://detail.tmall.com/item.htm?spm=a1&id=889900112233'), {
    platform: 'tmall', productId: '889900112233', origin: 'https://detail.tmall.com', label: '天猫',
  });
  assert.deepEqual(parseSourcePage('https://mobile.yangkeduo.com/goods2.html?goods_id=667788990011'), {
    platform: 'pinduoduo', productId: '667788990011', origin: 'https://mobile.yangkeduo.com', label: '拼多多',
  });
  assert.deepEqual(parseSourcePage('https://pifa.pinduoduo.com/goods/556677889900'), {
    platform: 'pinduoduo', productId: '556677889900', origin: 'https://pifa.pinduoduo.com', label: '拼多多',
  });
  assert.equal(parseSourcePage('https://s.1688.com/selloffer/offer_search.htm'), null);
  assert.equal(parseSourcePage('https://evil.example.com/offer/123456789012.html'), null);

  assert.equal(isAllowedSourceOrigin('https://detail.1688.com'), true);
  assert.equal(isAllowedSourceOrigin('https://item.taobao.com'), true);
  assert.equal(isAllowedSourceOrigin('https://detail.tmall.com'), true);
  assert.equal(isAllowedSourceOrigin('https://mobile.yangkeduo.com'), true);
  assert.equal(isAllowedSourceOrigin('https://pifa.pinduoduo.com'), true);
  assert.equal(isAllowedSourceOrigin('https://evil.example.com'), false);

  // 淘宝/拼多多原始采集数据 → 标准精铺 product 形状
  const tbProduct = normalizeMarketplaceCapture({
    title: '纯棉短袖T恤男夏季宽松',
    images: ['https://img.alicdn.com/imgextra/1.jpg', 'https://img.alicdn.com/imgextra/2.jpg'],
    purchasePrice: 29.9,
    weightG: 280,
    lengthMm: 260,
    widthMm: 200,
    heightMm: 35,
    variants: [
      { skuId: 'tb-1', name: '黑色 / L', attrs: { 颜色分类: '黑色', 尺码: 'L' }, price: 29.9, stock: 88, imageUrl: 'https://img.alicdn.com/imgextra/black.jpg' },
      { skuId: 'tb-2', name: '白色 / XL', attrs: { 颜色分类: '白色', 尺码: 'XL' }, price: 31.9, stock: 66, imageUrl: 'https://img.alicdn.com/imgextra/white.jpg' },
    ],
  }, { platform: 'taobao', productId: '778899001122', pageUrl: 'https://item.taobao.com/item.htm?id=778899001122' });

  assert.equal(tbProduct.meta_info.source_url, 'https://item.taobao.com/item.htm?id=778899001122');
  assert.equal(tbProduct.global_data.product_name, '纯棉短袖T恤男夏季宽松');
  assert.equal(tbProduct.global_data.packaging.dimensions.weight_g, 280);
  assert.equal(tbProduct.sku_matrix.length, 2);
  assert.deepEqual(tbProduct.sku_matrix[0].specs, { color_name_cn: '黑色', size_name_cn: 'L' });

  const checked = checkCapture({
    pageUrl: 'https://item.taobao.com/item.htm?id=778899001122',
    bridgeUrl: 'https://item.taobao.com/item.htm?id=778899001122',
    product: tbProduct,
  }, '778899001122', 'taobao');
  assert.equal(checked.offerId, '778899001122');

  // 单 SKU 拼多多商品（无 variants）自动生成默认单 SKU
  const pddProduct = normalizeMarketplaceCapture({
    title: '家用不锈钢保温杯便携水杯',
    images: ['https://img.pddpic.com/cup.jpg'],
    purchasePrice: 18.5,
  }, { platform: 'pinduoduo', productId: '667788990011', pageUrl: 'https://mobile.yangkeduo.com/goods2.html?goods_id=667788990011' });
  assert.equal(pddProduct.sku_matrix.length, 1);
  assert.equal(pddProduct.sku_matrix[0].price.amount, 18.5);
});

test('2A-4: manifest.json exposes jingpu lane entry and workbench.html to all 4 source platforms', () => {
  const manifest = JSON.parse(fs.readFileSync('extensions/ss-erp/manifest.json', 'utf8'));
  const entryGroup = manifest.content_scripts.find((c) => Array.isArray(c.js) && c.js.includes('lanes/jingpu/entry.js'));
  assert.ok(entryGroup);
  for (const m of ['https://detail.1688.com/*', 'https://item.taobao.com/*', 'https://detail.tmall.com/*', 'https://*.pinduoduo.com/*', 'https://*.yangkeduo.com/*']) {
    assert.ok(entryGroup.matches.includes(m), `entry.js matches missing ${m}`);
  }
  const warGroup = manifest.web_accessible_resources.find((w) => Array.isArray(w.resources) && w.resources.includes('lanes/jingpu/workbench.html'));
  assert.ok(warGroup);
  for (const m of ['https://detail.1688.com/*', 'https://item.taobao.com/*', 'https://detail.tmall.com/*', 'https://*.pinduoduo.com/*', 'https://*.yangkeduo.com/*']) {
    assert.ok(warGroup.matches.includes(m), `workbench.html web_accessible_resources missing ${m}`);
  }
});
