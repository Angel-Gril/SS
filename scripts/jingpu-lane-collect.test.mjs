// 精铺上架第 1、2 阶段：采集（content/donor/adapter-1688.js 收到 page-bridge 数据时的行为）和确认 SKU
// （lanes/jingpu/collect.js、sku.js），对应 dev-docs/jingpu-lane.md 的「采集和确认 SKU」一节。
// 夹具是 scripts/fixtures/jingpu/1688-real-cases.json：真实上架过的两个商品，按模板拼出 page-bridge 的回复。
// adapter 在 vm 里跑，页面是替身；存储和互斥是内存假实现；不联网，不发消息。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { checkCapture } from '../extensions/ss-erp/lanes/jingpu/collect.js';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { acceptSkuDrafts, prepareSkuDrafts } from '../extensions/ss-erp/lanes/jingpu/sku.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { fakeTreeBackend } from './jingpu-lane-ozon-fixtures.mjs';

const ADAPTER = fs.readFileSync('extensions/ss-erp/content/donor/adapter-1688.js', 'utf8');
const FIXTURE = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/1688-real-cases.json', 'utf8'));
const { skirt: SKIRT, socks: SOCKS } = FIXTURE.cases;
const FOREIGN = FIXTURE.foreignOffer;
const offerUrl = (offerId) => `https://detail.1688.com/offer/${offerId}.html`;
const plain = (value) => JSON.parse(JSON.stringify(value));

/** 夹具 → SKU 行 [{ colour, size, priceCny, skuId? }] */
function skirtRows() {
  return SKIRT.colours.flatMap((colour) => SKIRT.sizes.map((size) => ({ colour, size, priceCny: SKIRT.priceCny })));
}
function sockRows() {
  const prices = SOCKS.priceGroups.flatMap(({ priceCny, count }) => Array(count).fill(priceCny));
  return prices.map((priceCny, index) => {
    const n = String(index + 1).padStart(2, '0');
    return { colour: SOCKS.styleName.replace('{n}', n), size: SOCKS.size, priceCny, skuId: `${SOCKS.offerId}-${n}` };
  });
}

/** SKU 行 → 1688 页面里的 skuModel（规格值之间用 &gt; 连接，和真实页面一样） */
function skuModel(rows) {
  const values = (pick) => [...new Set(rows.map(pick))].map((name) => ({ name }));
  const skuInfoMap = {};
  for (const row of rows) {
    const specAttrs = `${row.colour}&gt;${row.size}`;
    skuInfoMap[specAttrs] = { specAttrs, price: row.priceCny, canBookCount: row.stock ?? 100, ...(row.skuId ? { skuId: row.skuId } : {}) };
  }
  return { skuProps: [{ prop: '颜色', value: values((row) => row.colour) }, { prop: '尺码', value: values((row) => row.size) }], skuInfoMap };
}

/** page-bridge 的 GET_PAGE_STATE 回复：绑定当前商品的内联脚本证据 + 已按 offerId 裁过的全局变量 */
function pageState(offerId, { model, categoryId, categoryPath, videoUrls, knownGlobals = {} } = {}) {
  const evidence = {
    ...(model ? { skuModel: model } : {}), ...(categoryPath ? { categoryPath } : {}),
    ...(categoryId ? { categoryId } : {}), ...(videoUrls ? { videoUrls } : {}),
  };
  return {
    location: { href: offerUrl(offerId), host: 'detail.1688.com' },
    knownGlobals,
    targetedInlineEvidenceSources: Object.keys(evidence).length
      ? [{ sourceType: 'script', sourcePath: '/document/inlineScripts/0', offerId, ...evidence }] : [],
    aliExpressData: null,
    contextPathProduct: null,
    truncations: [],
  };
}

// 推荐位里另一个商品的数据：旧流程扫全部内联脚本时会被它带偏
const foreignScript = `window.__RECOMMEND__=${JSON.stringify({
  offerId: FOREIGN.offerId, categoryId: Number(FOREIGN.categoryId), categoryPath: FOREIGN.categoryPath, video: FOREIGN.videoUrl,
  skuModel: skuModel([{ colour: FOREIGN.colour, size: FOREIGN.size, priceCny: FOREIGN.priceCny }]),
})};`;

function element({ text = '', attrs = {}, children = {} } = {}) {
  return {
    textContent: text, innerText: text, style: {}, src: attrs.src || '',
    getAttribute: (name) => (Object.hasOwn(attrs, name) ? String(attrs[name]) : null),
    setAttribute: () => {},
    querySelectorAll: (selector) => children[selector] || [],
    querySelector: (selector) => (children[selector] || [])[0] || null,
  };
}

/**
 * 1688 商品页的替身，载入 adapter。queries 按选择器给出元素；scripts 是页面里的内联脚本文本。
 * waits 记下 adapter 设的计时器时长，postMessage 记下发给页面桥接的消息；计时器立刻到期，旧流程不会真等 8 秒。
 */
function loadAdapter({ offerId, title = '', queries = {}, scripts = [] }) {
  const inline = scripts.map((text) => element({ text }));
  const all = { '.title-text': [element({ text: title })], ...queries, 'script:not([src])': inline, script: inline };
  const document = {
    title, body: element(), documentElement: element(),
    querySelectorAll: (selector) => all[selector] || [],
    querySelector: (selector) => (all[selector] || [])[0] || null,
    createTreeWalker: () => ({ nextNode: () => false }),
  };
  const waits = [];
  const posted = [];
  const context = {
    URL, document, NodeFilter: { SHOW_ELEMENT: 1 }, location: new URL(offerUrl(offerId)),
    setTimeout: (callback, ms) => { waits.push(ms); queueMicrotask(callback); return 0; },
    clearTimeout: () => {},
    postMessage: (message) => { posted.push(message); },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  context.window = context;
  vm.runInNewContext(ADAPTER, context);
  const scrape = (options) => context.SS_ERP_DONOR_STRATEGIES.adapter1688.scrape(options).then(plain);
  return { scrape, waits, posted };
}

const skuLabels = (product) => product.sku_matrix.map((row) => `${row.specs.color_name_cn}/${row.specs.size_name_cn}`);

test('with page-bridge data the SKUs come from the current offer only, not from another offer on the page', async () => {
  const { scrape } = loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title, scripts: [foreignScript] });
  const product = await scrape({ pageState: pageState(SKIRT.offerId, { model: skuModel(skirtRows()) }) });
  assert.deepEqual(skuLabels(product), skirtRows().map((row) => `${row.colour}/${row.size}`));
  assert.ok(product.sku_matrix.every((row) => row.price.amount === SKIRT.priceCny));
  assert.equal(product.meta_info.sku_source_type, 'script');
});

test('with page-bridge data but no SKU model, another offer\'s SKUs on the page are still not used', async () => {
  const { scrape } = loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title, scripts: [foreignScript] });
  const product = await scrape({ pageState: pageState(SKIRT.offerId) });
  assert.deepEqual(skuLabels(product), ['默认/']);
  // 不带 page-bridge 数据时（旧流程）照旧扫全部内联脚本，这条只说明夹具确实会带偏
  const legacy = await loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title, scripts: [foreignScript] }).scrape();
  assert.deepEqual(skuLabels(legacy), [`${FOREIGN.colour}/${FOREIGN.size}`]);
});

test('with page-bridge data the category and videos also come from the offer-bound sources', async () => {
  const { scrape } = loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title, scripts: [foreignScript] });
  const ownVideo = 'https://cloud.video.taobao.com/play/u/984846846501.mp4';
  const product = await scrape({
    pageState: pageState(SKIRT.offerId, { categoryId: '1037002', categoryPath: '女装 > 半身裙', videoUrls: [ownVideo] }),
  });
  assert.equal(product.meta_info.source_category_id, 1037002);
  assert.equal(product.meta_info.source_category_path, '女装 > 半身裙');
  assert.deepEqual(product.global_data.media_gallery.video_urls, [ownVideo]);
});

test('with page-bridge data the adapter neither asks the page bridge again nor waits for it', async () => {
  const lane = loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title });
  await lane.scrape({ pageState: pageState(SKIRT.offerId, { model: skuModel(skirtRows()) }) });
  assert.deepEqual(lane.waits, []);
  assert.deepEqual(lane.posted, []);
});

test('a SKU whose price cannot be read has no price instead of 0', async () => {
  // 页面上找不到任何价格：只剩默认行
  const bare = await loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title }).scrape({ pageState: pageState(SKIRT.offerId) });
  assert.equal(bare.sku_matrix[0].price.amount, null);
  // .pc-sku-wrapper 版式：尺码行里没有价格
  const sizeRow = (name) => element({ children: { '.sku-item-name': [element({ text: name })] } });
  const colour = element({ children: { '.prop-name': [element({ text: '黑色', attrs: { title: '黑色' } })] } });
  const wrapper = element({ children: {
    '.sku-prop-module .prop-item-inner-wrapper': [colour], '.sku-item-wrapper': [sizeRow('S'), sizeRow('M')],
  } });
  const pc = await loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title, queries: { '.pc-sku-wrapper': [wrapper] } })
    .scrape({ pageState: pageState(SKIRT.offerId) });
  assert.deepEqual(skuLabels(pc), ['黑色/S', '黑色/M']);
  assert.deepEqual(pc.sku_matrix.map((row) => row.price.amount), [null, null]);
});

test('offer-level uniform pricing (rangePrice / skuTradeSupported:false) fills missing per-SKU prices, while per-SKU pricing keeps null', async () => {
  const offerId = '830772411954';
  const modelNoSkuPrice = skuModel([{ colour: '杏色连衣裙', size: '均码', priceCny: null, stock: 1199, skuId: '5737671478629' }]);
  delete modelNoSkuPrice.skuInfoMap['杏色连衣裙&gt;均码'].price;
  modelNoSkuPrice.skuPriceScale = '25.00-25.50';

  // 真实 1688 统一阶梯价：skuTradeSupported: false + orderParamModel.skuParam.skuPriceType === 'rangePrice'
  const uniformContext = {
    result: {
      data: {
        Root: {
          fields: {
            dataJson: {
              skuModel: modelNoSkuPrice,
              orderParamModel: {
                orderParam: {
                  skuParam: {
                    skuPriceType: 'rangePrice',
                    skuRangePrices: [
                      { price: '25.50', beginAmount: '2' },
                      { price: '25.30', beginAmount: '100' },
                      { price: '25.00', beginAmount: '1000' },
                    ],
                  },
                },
              },
            },
          },
        },
      },
      global: {
        globalData: {
          model: {
            tradeModel: {
              offerId: Number(offerId),
              skuTradeSupported: false,
              minPrice: '25.50',
              maxPrice: '25.50',
              priceDisplay: '25.50',
              offerPriceModel: { currentPrices: [{ beginAmount: 2, price: '25.50' }] },
            },
          },
        },
      },
    },
  };
  const uniform = await loadAdapter({ offerId, title: '杏色连衣裙' })
    .scrape({ pageState: pageState(offerId, { knownGlobals: { context: uniformContext } }) });
  assert.equal(uniform.sku_matrix.length, 1);
  assert.equal(uniform.sku_matrix[0].price.amount, '25.50');

  // 非统一价（按 SKU 定价但该 SKU 缺价）：不能拿区间价乱兜底，仍必须给 null
  const perSkuContext = {
    result: {
      data: {
        Root: {
          fields: {
            dataJson: {
              skuModel: modelNoSkuPrice,
              orderParamModel: { orderParam: { skuParam: { skuPriceType: 'skuPrice' } } },
            },
          },
        },
      },
      global: {
        globalData: {
          model: {
            tradeModel: {
              offerId: Number(offerId),
              skuTradeSupported: true,
              minPrice: '25.00',
              maxPrice: '39.00',
              priceDisplay: '25.00-39.00',
            },
          },
        },
      },
    },
  };
  const perSku = await loadAdapter({ offerId, title: '杏色连衣裙' })
    .scrape({ pageState: pageState(offerId, { knownGlobals: { context: perSkuContext } }) });
  assert.equal(perSku.sku_matrix[0].price.amount, null);
});

test('SKU IDs stay the same on repeated collection: native IDs are kept, derived ones do not use the clock', async () => {
  const socks = loadAdapter({ offerId: SOCKS.offerId, title: SOCKS.title });
  const sockProduct = await socks.scrape({ pageState: pageState(SOCKS.offerId, { model: skuModel(sockRows()) }) });
  assert.deepEqual(sockProduct.sku_matrix.map((row) => row.sku_unique_id), sockRows().map((row) => row.skuId));
  const skirt = loadAdapter({ offerId: SKIRT.offerId, title: SKIRT.title });
  const state = pageState(SKIRT.offerId, { model: skuModel(skirtRows()) });
  const first = await skirt.scrape({ pageState: state });
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  const second = await skirt.scrape({ pageState: state });
  const ids = first.sku_matrix.map((row) => row.sku_unique_id);
  assert.deepEqual(second.sku_matrix.map((row) => row.sku_unique_id), ids);
  assert.equal(new Set(ids).size, 16);
  assert.ok(ids.every((id) => !/\d{13}/u.test(id)), '派生 ID 里不带时间戳');
});

// ---- lanes/jingpu：第 1 阶段核对采集结果，第 2 阶段确认 SKU ----

/** 用夹具在 adapter 里采一次，得到入口回给通道页面的采集结果 */
async function captureOf(offerId, rows, { title = '' } = {}) {
  const { scrape } = loadAdapter({ offerId, title, scripts: [foreignScript] });
  const state = pageState(offerId, { model: skuModel(rows) });
  return { pageUrl: offerUrl(offerId), bridgeUrl: state.location.href, product: await scrape({ pageState: state }) };
}
const draftsOf = async (offerId, rows) => prepareSkuDrafts(checkCapture(await captureOf(offerId, rows), offerId));
const submit = (drafts, change = () => ({})) => ({
  drafts: drafts.map((draft) => ({ key: draft.key, uploadEnabled: draft.uploadEnabled, priceCny: null, ...change(draft) })),
});

test('the collect stage keeps a capture only when the page, the page data and the adapter all point at this product', async () => {
  const capture = await captureOf(SOCKS.offerId, sockRows(), { title: SOCKS.title });
  const collected = checkCapture(capture, SOCKS.offerId);
  assert.equal(collected.offerId, SOCKS.offerId);
  assert.equal(collected.sourceUrl, offerUrl(SOCKS.offerId));
  assert.equal(collected.product.sku_matrix.length, 55);
  const other = offerUrl(SKIRT.offerId);
  assert.throws(() => checkCapture({ ...capture, pageUrl: other }, SOCKS.offerId), /商品页已经不是这个商品（现在是 984846846501）/);
  assert.throws(() => checkCapture({ ...capture, pageUrl: 'https://detail.1688.com/' }, SOCKS.offerId), /别的页面/);
  assert.throws(() => checkCapture({ ...capture, bridgeUrl: other }, SOCKS.offerId), /页面数据不是这个商品的/);
  const foreignProduct = { ...capture.product, meta_info: { ...capture.product.meta_info, source_url: other } };
  assert.throws(() => checkCapture({ ...capture, product: foreignProduct }, SOCKS.offerId), /采集结果不是这个商品的/);
  assert.throws(() => checkCapture({ ...capture, product: { ...capture.product, sku_matrix: [] } }, SOCKS.offerId), /没有读到 SKU/);
  assert.throws(() => checkCapture(null, SOCKS.offerId), /没有回采集结果/);
});

test('the 55 sock styles become 55 SKU choices with their recorded costs, all selected by default', async () => {
  const { drafts } = await draftsOf(SOCKS.offerId, sockRows());
  assert.equal(drafts.length, 55);
  const counts = {};
  for (const draft of drafts) counts[draft.priceCny] = (counts[draft.priceCny] || 0) + 1;
  assert.deepEqual(counts, { 19: 33, 20: 7, 18: 14, 23: 1 });
  assert.ok(drafts.every((draft) => draft.uploadEnabled && draft.size === SOCKS.size && draft.stock === 100));
  const { skus } = acceptSkuDrafts(submit(drafts), { drafts });
  assert.equal(skus.length, 55);
  assert.deepEqual(skus[0], { key: `${SOCKS.offerId}-01`, colour: '款式01', size: '均码', priceCny: 19, priceSource: 'source', stock: 100, image: null });
});

test('a selected SKU without a readable cost must get one from the person before it can be confirmed', async () => {
  const rows = skirtRows().map((row, index) => (index < 2 ? { ...row, priceCny: null } : row));
  const { drafts } = await draftsOf(SKIRT.offerId, rows);
  assert.deepEqual(drafts.slice(0, 3).map((draft) => draft.sourcePriceCny), [null, null, 32]);
  const prepared = { drafts };
  assert.throws(() => acceptSkuDrafts(submit(drafts), prepared), /没有读到进价，请填上大于 0 的进价：米色 \/ S、米色 \/ M$/u);
  assert.throws(() => acceptSkuDrafts(submit(drafts, () => ({ priceCny: '0' })), prepared), /米色 \/ S、米色 \/ M$/u);
  const { skus } = acceptSkuDrafts(submit(drafts, () => ({ priceCny: '31.5' })), prepared);
  assert.deepEqual(skus.slice(0, 3).map((sku) => [sku.priceCny, sku.priceSource]), [[31.5, 'manual'], [31.5, 'manual'], [32, 'source']]);
  // 有进价的 SKU 用页面上的进价，提交的数不改它；不勾的 SKU 不用填
  const unselected = submit(drafts, (draft) => ({ uploadEnabled: draft.sourcePriceCny !== null, priceCny: '99' }));
  assert.equal(acceptSkuDrafts(unselected, prepared).skus.length, 14);
  assert.ok(acceptSkuDrafts(unselected, prepared).skus.every((sku) => sku.priceCny === 32));
});

test('sold-out SKUs start unselected; an empty selection or a key that is unknown or repeated is refused', async () => {
  const rows = skirtRows().map((row, index) => (index === 0 ? { ...row, stock: 0 } : row));
  const { drafts } = await draftsOf(SKIRT.offerId, rows);
  assert.deepEqual(drafts.slice(0, 2).map((draft) => [draft.stock, draft.uploadEnabled]), [[0, false], [100, true]]);
  const prepared = { drafts };
  assert.equal(acceptSkuDrafts(submit(drafts), prepared).skus.length, 15);
  assert.throws(() => acceptSkuDrafts(submit(drafts, () => ({ uploadEnabled: false })), prepared), /至少选一个 SKU/);
  assert.throws(() => acceptSkuDrafts({ drafts: [] }, prepared), /至少选一个 SKU/);
  assert.throws(() => acceptSkuDrafts({ drafts: [{ key: 'sku-from-elsewhere', uploadEnabled: true }] }, prepared), /对不上采集结果/);
  const repeated = submit(drafts);
  repeated.drafts.push(repeated.drafts[1]);
  assert.throws(() => acceptSkuDrafts(repeated, prepared), /对不上采集结果/);
  assert.throws(() => acceptSkuDrafts(['米色'], prepared), /格式不对/);
  assert.throws(() => acceptSkuDrafts(submit(drafts), null), /请先采集/);
});

test('two SKUs with the same identity are refused instead of merged', () => {
  const row = { sku_unique_id: 'sku_1688_x', specs: { color_name_cn: '黑色', size_name_cn: 'S' }, price: { amount: '32' } };
  assert.throws(() => prepareSkuDrafts({ product: { sku_matrix: [row, { ...row }] } }), /两个 SKU 的标识相同/);
  assert.throws(() => prepareSkuDrafts({ product: { sku_matrix: [{ ...row, sku_unique_id: '' }] } }), /第 1 个 SKU 没有标识/);
  assert.throws(() => prepareSkuDrafts({ product: { sku_matrix: [] } }), /没有 SKU/);
});

test('with the page handlers a run collects, waits for the SKU confirmation, then stops at the category stage', async () => {
  const capture = await captureOf(SKIRT.offerId, skirtRows(), { title: SKIRT.title });
  const requests = [];
  const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
  const handlers = createHandlers({
    requestCapture: async () => { requests.push('capture'); return capture; }, send: fakeTreeBackend().send, storage: memoryStorage(),
  });
  const workflow = createWorkflow({ store, handlers });
  const product = { platform: '1688', productId: SKIRT.offerId };
  assert.equal((await workflow.start(product)).stageId, 'sku');
  const waiting = await store.read('1688', SKIRT.offerId);
  assert.equal(waiting.stages.collect.output.product.sku_matrix.length, 16);
  const { drafts } = waiting.stages.sku.prepared;
  assert.equal(drafts.length, 16);
  const picked = submit(drafts, (draft) => ({ uploadEnabled: draft.colour === '黑色' }));
  const result = await workflow.start({ ...product, confirm: { stageId: 'sku', value: picked } });
  assert.equal(result.state, 'waiting');
  assert.equal(result.stageId, 'category');
  assert.equal(result.error, undefined);
  const record = await store.read('1688', SKIRT.offerId);
  // 夹具里裙子的标题没有完整的中文类型名，旧面板的规则认不出、没有候选；P2c 起推荐改用同义词打分，按「裙」给出 3 个裙类，
  // 提交记录里的短裙 93283 在其中（见 jingpu-lane-category.test.mjs）
  const { candidates } = record.stages.category.prepared;
  assert.equal(candidates.length, 3);
  assert.ok(candidates.some((one) => one.typeId === 93283));
  assert.deepEqual(record.stages.sku.output.skus.map((sku) => sku.size), SKIRT.sizes);
  assert.equal(record.lock, null);
  assert.deepEqual(requests, ['capture'], '确认 SKU 不会重新采集');
  // 采集到的不是这个商品时整个流程停在第 1 阶段
  const elsewhere = createWorkflow({
    store, handlers: createHandlers({ requestCapture: async () => capture, send: fakeTreeBackend().send, storage: memoryStorage() }),
  });
  assert.equal((await elsewhere.start({ platform: '1688', productId: SOCKS.offerId })).state, 'failed');
});
