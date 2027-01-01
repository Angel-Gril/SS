// M65 阶段 A（本地多平台批量补查）契约测试：
//   1. 扩展 shared/source-search/multi-platform-image-search.js 的多平台候选解析、Ozon 主图解析与风控停止判定；
//   2. Web 侧本地批量补查调度纯函数（串行、带间隔、遇未登录/滑块/429/502 立即停、可续跑、多平台合并）；
//   3. ERP 页面可请求新消息 ss-erp:ozon-product-main-image，其它站点不行；
//   4. 扩展后台接线：淘宝/拼多多本地图搜与按 SKU 取主图消息已注册。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ext = require('../extensions/ss-erp/shared/source-search/multi-platform-image-search.js');

test('M65-A1: Taobao image-search cards normalize into platform offers with prices, sales and links', () => {
  const offers = ext.normalizeTaobaoCards([
    {
      id: '1004571665798',
      href: '//detail.tmall.com/item.htm?id=1004571665798&ns=1',
      title: '正品3M电工胶布',
      price: '3.84',
      sales: '20万+人付款',
      shop: '圳牌办公用品专营店',
      img: '//g-search3.alicdn.com/img/bao/uploaded/i4/a.jpg',
    },
    { id: '1004571665798', href: '//detail.tmall.com/item.htm?id=1004571665798', title: '重复项', price: '3.84' },
    { id: '', href: 'https://s.taobao.com/search?q=x', title: '非商品卡片', price: '1' },
    { id: '2002', href: '//item.taobao.com/item.htm?id=2002&skuId=99&spm=x', title: '保温杯 500ml', price: '¥19.90-25.00', sales: '100+人付款', shop: '杯业店', img: 'http://img.alicdn.com/b.jpg' },
  ]);
  assert.equal(offers.length, 2);
  assert.deepEqual(offers[0], {
    platform: 'taobao',
    offerId: '1004571665798',
    title: '正品3M电工胶布',
    priceCny: 3.84,
    minOrderQty: null,
    shopName: '圳牌办公用品专营店',
    salesText: '20万+人付款',
    imageUrl: 'https://g-search3.alicdn.com/img/bao/uploaded/i4/a.jpg',
    detailUrl: 'https://detail.tmall.com/item.htm?id=1004571665798',
  });
  assert.equal(offers[1].priceCny, 19.9);
  assert.equal(offers[1].imageUrl, 'https://img.alicdn.com/b.jpg');
  assert.equal(offers[1].detailUrl, 'https://item.taobao.com/item.htm?id=2002&skuId=99');
});

test('M65-A2: Pinduoduo wholesale image-search goods normalize with fen-to-yuan price and reject non-success payloads', () => {
  const offers = ext.normalizePddGoods({
    errorCode: 1000000,
    result: {
      goodsList: [
        {
          goodsId: '5566778899',
          goodsName: '加厚厨房抹布 5条装',
          goodsWholeSalePrice: 450,
          goodsImgUrl: '//img.pddpic.com/a.jpg',
          mallName: '义乌日用百货',
          salesTipAmount: '已售100+件',
        },
        { goodsId: '', goodsName: '无效条目', goodsWholeSalePrice: 100 },
      ],
    },
  });
  assert.equal(offers.length, 1);
  assert.equal(offers[0].platform, 'pdd');
  assert.equal(offers[0].offerId, '5566778899');
  assert.equal(offers[0].priceCny, 4.5);
  assert.equal(offers[0].detailUrl, 'https://pifa.pinduoduo.com/goods/detail/?gid=5566778899');
  assert.equal(offers[0].imageUrl, 'https://img.pddpic.com/a.jpg');
  assert.equal(offers[0].shopName, '义乌日用百货');
  assert.equal(offers[0].salesText, '已售100+件');

  assert.deepEqual(ext.normalizePddGoods({ errorCode: 40001, result: null }), []);
  assert.deepEqual(ext.normalizePddGoods(null), []);
});

test('M65-A3: Ozon product result yields the first gallery image, or empty string', () => {
  assert.equal(
    ext.extractOzonMainImage({ ok: true, data: { images: [{ src: 'https://ir-20.ozonstatic.cn/s3/a.jpg' }] } }),
    'https://ir-20.ozonstatic.cn/s3/a.jpg',
  );
  assert.equal(ext.extractOzonMainImage({ ok: true, data: { images: ['https://cdn1.ozone.ru/b.jpg'] } }), 'https://cdn1.ozone.ru/b.jpg');
  assert.equal(ext.extractOzonMainImage({ ok: false, error: 'title not found' }), '');
  assert.equal(ext.extractOzonMainImage(null), '');
});

test('M65-A4: login, captcha, 429 and 502 responses stop the local batch; plain no-result does not', () => {
  assert.deepEqual(
    ext.classifyLocalSearchResult({ ok: false, loginRequired: true, error: '未登录' }),
    { stop: true, reason: 'login_required', message: '未登录' },
  );
  assert.equal(ext.classifyLocalSearchResult({ ok: false, captchaRequired: true, error: '滑块' }).reason, 'captcha_required');
  assert.equal(ext.classifyLocalSearchResult({ ok: false, error: '1688 同款查询受限（HTTP 429）' }).reason, 'rate_limited');
  assert.equal(ext.classifyLocalSearchResult({ ok: false, error: '上游图搜接口 HTTP 502' }).reason, 'rate_limited');
  assert.equal(ext.classifyLocalSearchResult({ ok: false, error: '未匹配到 1688 同款商品，可点击链接在 1688 页面微调选区' }).stop, false);
  assert.equal(ext.classifyLocalSearchResult({ ok: true, items: [{ offerId: '1' }] }).stop, false);
  assert.equal(ext.classifyLocalSearchResult({ ok: false, error: '淘宝页面结构变化' }).stop, true);
});

test('M65-A5: local research scheduler is serial, waits between calls, stops immediately on login/captcha/429 and resumes', async () => {
  const { runLocalResearchBatch, isLocalResearchEligible } = await import('../apps/web/src/lib/costing-local-research.ts');
  assert.equal(isLocalResearchEligible({ id: 'a', stage: 'SEARCHED', reviewStatus: 'UNREVIEWED', selectedPurchaseCostCny: null, quoteSource: 'none' }), true);
  assert.equal(isLocalResearchEligible({ id: 'b', stage: 'PRUNED', reviewStatus: 'UNREVIEWED', selectedPurchaseCostCny: null, quoteSource: 'none' }), false);
  assert.equal(isLocalResearchEligible({ id: 'c', stage: 'SEARCHED', reviewStatus: 'APPROVED', selectedPurchaseCostCny: 12, quoteSource: 'manual' }), false);
  assert.equal(isLocalResearchEligible({ id: 'd', stage: 'SEARCHED', reviewStatus: 'UNREVIEWED', selectedPurchaseCostCny: 9, quoteSource: 'l3_local' }), false);

  const items = [
    { id: 'i1', ozonSku: '100', ozonImage: 'https://ir-20.ozonstatic.cn/s3/1.jpg', stage: 'SEARCHED', reviewStatus: 'UNREVIEWED', selectedPurchaseCostCny: null, quoteSource: 'none' },
    { id: 'i2', ozonSku: '200', ozonImage: '', stage: 'SEARCHED', reviewStatus: 'UNREVIEWED', selectedPurchaseCostCny: null, quoteSource: 'none' },
    { id: 'i3', ozonSku: '300', ozonImage: 'https://ir-20.ozonstatic.cn/s3/3.jpg', stage: 'SEARCHED', reviewStatus: 'UNREVIEWED', selectedPurchaseCostCny: null, quoteSource: 'none' },
  ];
  let clock = 0;
  const sleeps = [];
  const calls = [];
  const applied = [];
  const saved = [];
  const result = await runLocalResearchBatch({
    items,
    platforms: ['1688', 'taobao'],
    intervalMs: 1500,
    now: () => clock,
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    fetchMainImage: async (item) => {
      calls.push(`image:${item.id}`);
      clock += 100;
      return { ok: true, imageUrl: 'https://ir-20.ozonstatic.cn/s3/200.jpg' };
    },
    saveMainImage: async (item, imageUrl) => { saved.push([item.id, imageUrl]); },
    searchPlatform: async (platform, item) => {
      calls.push(`${platform}:${item.id}`);
      clock += 200;
      return { ok: true, items: [{ platform, offerId: `${platform}-${item.id}`, title: '同款', priceCny: 10, detailUrl: 'https://detail.1688.com/offer/1.html' }] };
    },
    applyCandidates: async (item, candidates) => { applied.push([item.id, candidates.map((c) => `${c.platform}:${c.offerId}`)]); },
  });
  assert.equal(result.stopped, 'completed');
  assert.deepEqual(calls, ['1688:i1', 'taobao:i1', 'image:i2', '1688:i2', 'taobao:i2', '1688:i3', 'taobao:i3']);
  assert.deepEqual(saved, [['i2', 'https://ir-20.ozonstatic.cn/s3/200.jpg']]);
  assert.deepEqual(applied[1], ['i2', ['1688:1688-i2', 'taobao:taobao-i2']]);
  // 每次上游调用前都按「距上次调用满 intervalMs」等待剩余时间（动态等待，不是固定盲等）
  assert.deepEqual(sleeps, [1500, 1400, 1500, 1500, 1500]);

  // 第 2 条在淘宝遇到未登录：立即停止，后续条目不调用、不写入
  const calls2 = [];
  const applied2 = [];
  const stopped = await runLocalResearchBatch({
    items,
    platforms: ['1688', 'taobao'],
    intervalMs: 0,
    now: () => 0,
    sleep: async () => {},
    fetchMainImage: async () => ({ ok: true, imageUrl: 'https://ir-20.ozonstatic.cn/s3/200.jpg' }),
    saveMainImage: async () => {},
    searchPlatform: async (platform, item) => {
      calls2.push(`${platform}:${item.id}`);
      if (platform === 'taobao' && item.id === 'i2') return { ok: false, loginRequired: true, error: '淘宝未登录', items: [] };
      return { ok: true, items: [{ offerId: 'x', title: '同款', priceCny: 10 }] };
    },
    applyCandidates: async (item, candidates) => { applied2.push(item.id); },
  });
  assert.equal(stopped.stopped, 'login_required');
  assert.equal(stopped.platform, 'taobao');
  assert.deepEqual(calls2, ['1688:i1', 'taobao:i1', '1688:i2', 'taobao:i2']);
  // i2 在淘宝停住前已经从 1688 拿到的结果照常落库；i3 不再调用
  assert.deepEqual(applied2, ['i1', 'i2']);
  assert.equal(stopped.hits, 2);
  assert.equal(stopped.searched, 4);

  // 续跑：已处理（有报价）的条目不重复补查
  const calls3 = [];
  const resumed = await runLocalResearchBatch({
    items: [
      { ...items[0], selectedPurchaseCostCny: 9.5, quoteSource: 'l3_local' },
      items[1],
    ],
    platforms: ['1688'],
    intervalMs: 0,
    now: () => 0,
    sleep: async () => {},
    fetchMainImage: async () => ({ ok: false, error: 'Ozon 不可达' }),
    saveMainImage: async () => {},
    searchPlatform: async (platform, item) => { calls3.push(`${platform}:${item.id}`); return { ok: false, error: '未匹配到同款' }; },
    applyCandidates: async () => {},
  });
  assert.deepEqual(calls3, []);
  assert.equal(resumed.skippedMainImage, 1);
});

test('M65-A6: ERP costing pages may request the Ozon main image by SKU, unrelated sites may not', () => {
  const source = readFileSync(
    new URL('../extensions/ss-erp/shared/message-security/runtime-message-policy.js', import.meta.url),
    'utf8',
  );
  const context = vm.createContext({ URL });
  vm.runInContext(source, context);
  const policy = context.SS_ERP_LEGACY_MESSAGE_POLICY;
  const id = 'lcfdojipalddoddjbmhimhojkamdagag';
  const allowed = (url) => policy.isAllowedRuntimeMessageSender('ss-erp:ozon-product-main-image', {
    id, frameId: 0, url, origin: new URL(url).origin, tab: { id: 1, url },
  }, id);
  assert.equal(allowed('https://ss-erp.com/collect/costing'), true);
  assert.equal(allowed('https://ss-erp.cn/collect/costing'), true);
  assert.equal(allowed('https://example.com/collect/costing'), false);
});

test('M65-A7: extension background wires Taobao/Pinduoduo local image search and Ozon main-image lookup', () => {
  const bg = readFileSync(new URL('../extensions/ss-erp/background/collect-background.js', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../extensions/ss-erp/background/service-worker.js', import.meta.url), 'utf8');
  assert.match(bg, /importScripts\('\.\.\/shared\/source-search\/multi-platform-image-search\.js'\)/);
  assert.match(bg, /async function searchTaobaoByImageLocal/);
  assert.match(bg, /async function searchPddByImageLocal/);
  assert.match(sw, /message\.type === 'ss-erp:ozon-product-main-image'/);
  assert.match(sw, /searchTaobaoByImageLocal/);
  assert.match(sw, /searchPddByImageLocal/);
});
