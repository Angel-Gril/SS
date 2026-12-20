// M33 RED -> GREEN 测试：
//   1. Ozon 列表/商品页顶栏即时筛选引擎（价格/评分/评论/月销/跟卖/含词/排词/仅规则命中/隐藏已采 + 兼容原规则筛选弹窗）
//   2. 多维度排序（价格升/降、月销降、评论降、评分降、GMV 降、跟卖少优先）且空值沉底
//   3. 整店/列表结果导出 UTF-8 BOM Excel CSV（防公式注入 + RFC-4180 转义 + 店铺 slug 识别）
//   4. Ozon 店铺分页全量采集（extractShopTilesFromWidgetStates + crawlOzonShopCatalog：分页去重、上限保护、遇风控/429 立即停下保留部分结果）
//   5. 扩展接线契约（manifest.json、runtime-message-policy.js、service-worker.js、ozon-list-overlay.js）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

test('M33-1: quick filter supports price, rating, reviews, sales, sellers, include/exclude keywords, rule mode, and hideCollected', () => {
  const mod = require('../extensions/ss-erp/shared/ozon/list-filter-and-export.js');
  const items = [
    mod.normalizeListItem('1001', { title: 'Термос спортивный 500 мл', price: 890, rating: 4.8, reviews: 120, url: 'https://www.ozon.ru/product/1001/' }, { soldCount: 340, soldSum: 302600, sellerCount: 2, brand: 'HydroPro' }, { matchedRuleIds: ['r1'], matchedRuleTags: ['爆款'], inPool: false, collected: false }),
    mod.normalizeListItem('1002', { title: 'Кружка керамическая белая', price: 320, rating: 4.2, reviews: 18, url: 'https://www.ozon.ru/product/1002/' }, { soldCount: 45, soldSum: 14400, sellerCount: 9, brand: 'HomeCup' }, { matchedRuleIds: [], matchedRuleTags: [], inPool: false, collected: false }),
    mod.normalizeListItem('1003', { title: 'Термос детский с трубочкой', price: 1250, rating: 4.9, reviews: 260, url: 'https://www.ozon.ru/product/1003/' }, { soldCount: 510, soldSum: 637500, sellerCount: 1, brand: 'KidsTherm' }, { matchedRuleIds: ['r2'], matchedRuleTags: ['蓝海'], inPool: true, collected: true }),
  ];

  // 价格 + 评分 + 评论 + 月销 + 跟卖上限 + 包含词 + 排除词
  const f1 = Object.assign(mod.createDefaultFilterState(), {
    minPriceRub: 500,
    maxPriceRub: 1500,
    minRating: 4.5,
    minReviews: 50,
    minSoldCount: 100,
    maxSellerCount: 3,
    includeKeyword: 'термос',
    excludeKeyword: 'детский',
  });
  const matched1 = items.filter((it) => mod.matchesQuickFilter(it, f1));
  assert.deepEqual(matched1.map((x) => x.sku), ['1001']);

  // 隐藏已采/已入池
  const f2 = Object.assign(mod.createDefaultFilterState(), { onlyMatchedRules: true, hideCollected: true });
  assert.deepEqual(items.filter((it) => mod.matchesQuickFilter(it, f2)).map((x) => x.sku), ['1001']);

  // 兼容原「规则筛选」弹窗模式（rules / unmatched）
  const f3 = Object.assign(mod.createDefaultFilterState(), { ruleMode: 'rules', ruleIds: new Set(['r2']) });
  assert.deepEqual(items.filter((it) => mod.matchesQuickFilter(it, f3)).map((x) => x.sku), ['1003']);
  const f4 = Object.assign(mod.createDefaultFilterState(), { ruleMode: 'unmatched' });
  assert.deepEqual(items.filter((it) => mod.matchesQuickFilter(it, f4)).map((x) => x.sku), ['1002']);
});

test('M33-2: sortListItems sorts accurately across dimensions and keeps missing values at the bottom', () => {
  const mod = require('../extensions/ss-erp/shared/ozon/list-filter-and-export.js');
  const items = [
    { sku: 'A', priceRub: 1200, soldCount: null, reviews: 30, rating: 4.6, soldSum: 10000, sellerCount: 5 },
    { sku: 'B', priceRub: 450, soldCount: 280, reviews: 150, rating: 4.9, soldSum: 126000, sellerCount: 1 },
    { sku: 'C', priceRub: 800, soldCount: 90, reviews: null, rating: 4.3, soldSum: 72000, sellerCount: 3 },
  ];

  assert.deepEqual(mod.sortListItems(items, 'price_asc').map((x) => x.sku), ['B', 'C', 'A']);
  assert.deepEqual(mod.sortListItems(items, 'price_desc').map((x) => x.sku), ['A', 'C', 'B']);
  assert.deepEqual(mod.sortListItems(items, 'sold_desc').map((x) => x.sku), ['B', 'C', 'A'], '缺销量应沉底');
  assert.deepEqual(mod.sortListItems(items, 'reviews_desc').map((x) => x.sku), ['B', 'A', 'C'], '缺评论应沉底');
  assert.deepEqual(mod.sortListItems(items, 'seller_asc').map((x) => x.sku), ['B', 'C', 'A'], '蓝海跟卖最少排最前');
});

test('M33-3: buildOzonListCsv outputs UTF-8 BOM CSV with formula injection guard and detects Ozon shop URLs', () => {
  const mod = require('../extensions/ss-erp/shared/ozon/list-filter-and-export.js');
  assert.equal(mod.isOzonSellerShopUrl('https://www.ozon.ru/seller/bini-store-4494016/products/'), true);
  assert.equal(mod.isOzonSellerShopUrl('https://www.ozon.ru/search/?text=termos'), false);
  assert.equal(mod.extractShopSlug('https://www.ozon.ru/seller/bini-store-4494016/products/'), 'bini-store-4494016');

  const csv = mod.buildOzonListCsv([
    {
      sku: '1888001',
      title: '=HYPERLINK("http://evil.com","点我"), "爆款"',
      priceRub: 990,
      oldPriceRub: 1490,
      discountPct: 34,
      rating: 4.8,
      reviews: 66,
      soldCount: 210,
      soldSum: 207900,
      sellerCount: 2,
      minFollowPriceRub: 950,
      brand: '+BadBrand',
      category: 'Термосы',
      salesSchema: 'rFBS',
      weightGrams: 320,
      matchedRuleTags: ['高毛利', '低竞争'],
      inPool: true,
      url: 'https://www.ozon.ru/product/1888001/',
      image: 'https://cdn1.ozone.ru/s3/test.jpg',
    },
  ], { sourcePage: 'https://www.ozon.ru/seller/bini-store-4494016/' });

  assert.equal(csv.charCodeAt(0), 0xFEFF, '必须包含 UTF-8 BOM 方便 Windows Excel 直开');
  assert.ok(csv.includes('SKU,俄文标题,当前价(RUB)'), '必须含标准中文表头');
  assert.ok(csv.includes('"\'=HYPERLINK(""http://evil.com"",""点我""), ""爆款"""'), '公式前缀与双引号必须安全转义');
  assert.ok(csv.includes("'+BadBrand"), '+ 开头字段必须防公式注入');
  assert.ok(csv.includes('高毛利 / 低竞争'), '命中规则标签应完整导出');
});

test('M33-4: extractShopTilesFromWidgetStates and crawlOzonShopCatalog paginate, dedupe, and stop safely on risk control', async () => {
  const mod = require('../extensions/ss-erp/shared/ozon/list-filter-and-export.js');
  const patrol = require('../extensions/ss-erp/shared/ozon/patrol-and-competitor.js');

  const page1Ws = {
    'searchResultsV2-1': JSON.stringify({
      items: [
        {
          action: { link: '/product/termos-500ml-111111111/?asb=1' },
          tileImage: { items: [{ image: { link: 'https://cdn1.ozone.ru/1.jpg' } }] },
          mainState: [
            { atom: { type: 'priceV2', priceV2: { price: [{ text: '1 290 ₽' }, { text: '1 890 ₽' }] } } },
            { atom: { type: 'textAtom', textAtom: { text: 'Термос вакуумный 500 мл' } } },
            { atom: { type: 'labelList', labelList: { items: [{ title: '4.9' }, { title: '128 отзывов' }] } } },
          ],
        },
      ],
    }),
    'megaPaginator-1': JSON.stringify({ nextPage: '/seller/demo-123/products/?page=2', totalFound: 3 }),
  };

  const parsed1 = mod.extractShopTilesFromWidgetStates(page1Ws);
  assert.equal(parsed1.items.length, 1);
  assert.equal(parsed1.items[0].sku, '111111111');
  assert.equal(parsed1.items[0].priceRub, 1290);
  assert.equal(parsed1.items[0].oldPriceRub, 1890);
  assert.equal(parsed1.items[0].rating, 4.9);
  assert.equal(parsed1.items[0].reviews, 128);
  assert.equal(parsed1.nextPage, '/seller/demo-123/products/?page=2');
  assert.equal(parsed1.totalFound, 3);

  // 分页采集 + 去重 + 第 3 页遇 429 立即停下并返回前 2 页已采结果
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes('page%3D2')) {
      return {
        ok: true,
        status: 200,
        json: {
          widgetStates: {
            'searchResultsV2-2': JSON.stringify({
              items: [
                { action: { link: '/product/termos-500ml-111111111/' }, mainState: [{ atom: { type: 'textAtom', textAtom: '重复项' } }] },
                { action: { link: '/product/bottle-222222222/' }, mainState: [{ atom: { type: 'priceV2', priceV2: { price: [{ text: '790 ₽' }] } } }, { atom: { type: 'textAtom', textAtom: 'Бутылка 700 мл' } }] },
              ],
            }),
            'megaPaginator-2': JSON.stringify({ nextPage: '/seller/demo-123/products/?page=3' }),
          },
        },
      };
    }
    if (url.includes('page%3D3')) {
      return { ok: false, status: 429, error: 'HTTP 429 rate limited' };
    }
    return { ok: true, status: 200, json: { widgetStates: page1Ws } };
  };

  const crawled = await patrol.crawlOzonShopCatalog('https://www.ozon.ru/seller/demo-123/products/', {
    maxPages: 5,
    maxItems: 100,
    fetcher: fakeFetch,
  });
  assert.equal(crawled.ok, true);
  assert.equal(crawled.partial, true, '第 3 页遇 429 应标记 partial 并保留已抓商品');
  assert.equal(crawled.stoppedReason, 'HTTP 429 rate limited');
  assert.deepEqual(crawled.items.map((x) => x.sku), ['111111111', '222222222'], '跨页重复 SKU 应去重');
  assert.equal(crawled.pagesCrawled, 2);
  assert.equal(calls.length, 3);
});

test('M33-5: extension manifest, message policy, service worker, and ozon-list-overlay wire M33 cleanly without retired tokens', () => {
  const manifest = fs.readFileSync('extensions/ss-erp/manifest.json', 'utf8');
  const policy = fs.readFileSync('extensions/ss-erp/shared/message-security/runtime-message-policy.js', 'utf8');
  const sw = fs.readFileSync('extensions/ss-erp/background/service-worker.js', 'utf8');
  const overlay = fs.readFileSync('extensions/ss-erp/content/ozon-list-overlay.js', 'utf8');

  assert.ok(manifest.includes('shared/ozon/list-filter-and-export.js'), 'manifest 应在 ozon-list-overlay 前注入 list-filter-and-export.js');
  assert.ok(policy.includes('ss-erp:crawl-ozon-shop-catalog'), '消息白名单应放行 ss-erp:crawl-ozon-shop-catalog');
  assert.ok(sw.includes('ss-erp:crawl-ozon-shop-catalog'), 'service-worker 应处理 ss-erp:crawl-ozon-shop-catalog');
  assert.ok(overlay.includes('ss-erp-ozon-list-toolbar'), '列表页应注入顶栏即时筛选与批量工具条');
  assert.ok(overlay.includes('card-select-checkbox'), '卡片应支持批量勾选');
  assert.ok(overlay.includes('batch-collect-erp'), '工具条应支持批量采入 ERP（待上架）');
  assert.ok(overlay.includes('export-list-excel'), '工具条应支持一键导出 Excel');
  assert.ok(overlay.includes('crawl-shop-catalog'), '店铺页应支持整店全量采集');

  for (const retired of [
    'openListSkuWorkbench', 'publishListWorkbenchSelectedRows', 'showOzonSkuWorkbench',
    'quick-open-workbench', 'quick-open-erp', 'fetch-ozon-workbench-rows',
    'publish-ozon-workbench-rows', '采集此商品', '一键上架选中商品',
  ]) {
    assert.equal(overlay.includes(retired), false, `ozon-list-overlay 不得重新引入已退役标记 ${retired}`);
  }
});
