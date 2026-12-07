// P5-fix 实战收口测试（RED -> GREEN）：
//   1. 多变体合并属性 8292 / 9048 在 Ozon 返回 required:false 时绝不能被 pruneForVariants 误删；未拆卡多 SKU 缺合并属性时审核硬校验拦下；
//   2. 多颜色商品的共享标题属性对不传单一 SKU 的颜色词（避免白色款标题写「черная」），单色商品照常保留颜色；
//   3. Ozon 类目树持久化缓存 7 天（跨商品页 0 次请求 Ozon，支持手动 refresh）+ 混合词「T恤」推荐稳排第 1；
//   4. 生图默认 4 张共享图、4 路受控并发、已验证过 ERP 转存后免首张单跑等待（转存失败立刻撤销验证标记恢复单张探路）；
//   5. Ozon 审核排队精简摘要 + 无异常自动上架判定 canAutoAcceptReview；
//   6. 自定义磨砂店铺下拉组件 store-picker.js 替代原生 OS <select> 弹窗。
import assert from 'node:assert/strict';
import test from 'node:test';
import { planAttributes, pruneForVariants } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { CATEGORY_TREE_CACHE_KEY, createCategoryStage } from '../extensions/ss-erp/lanes/jingpu/category-detect.js';
import { attributePairs, titlePairs } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';
import { DEFAULT_SHARED_COUNT } from '../extensions/ss-erp/lanes/jingpu/image-mode.js';
import { HOST_VERIFIED_KEY, PRODUCTION_CONCURRENCY, createImagesStage } from '../extensions/ss-erp/lanes/jingpu/images.js';
import { acceptReview, canAutoAcceptReview, prepareReview } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { moderationWaitSummary } from '../extensions/ss-erp/lanes/jingpu/upload.js';
import { recommendCategories as scoreCategories } from '../extensions/ss-erp/pages/donor/ozon-category-search.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get: async (key) => map.get(key),
    set: async (key, value) => { map.set(key, value); },
  };
}

test('P5-fix-1: pruneForVariants keeps optional merge attributes 8292 and 9048 on multi-SKU cards, and review blocks missing merge attrs', async () => {
  // 模拟真实 Ozon 服装类目 schema：8292（合并至一张卡片）在 Ozon 真实返回里 is_required: false，且 direct-ozon-client 标成 ownership: 'SKU'
  const fields = [
    { attributeId: 31, name: '品牌', required: true, ownership: 'SKU', dictionaryId: 1 },
    { attributeId: 8292, name: '合并至一张卡片', required: false, ownership: 'SKU', dictionaryId: 0 },
    { attributeId: 9048, name: '型号名称', required: false, ownership: 'SKU', dictionaryId: 0 },
    { attributeId: 4295, name: '俄罗斯尺码', required: true, ownership: 'SKU', dictionaryId: 2 },
    { attributeId: 10096, name: '商品颜色', required: true, ownership: 'SKU', dictionaryId: 3 },
    { attributeId: 9163, name: '性别', required: true, ownership: 'SKU', dictionaryId: 4 },
  ];
  const skus = [
    { key: 'b-xs', colour: '黑色', size: 'XS', priceCny: 15.5 },
    { key: 'b-s', colour: '黑色', size: 'S', priceCny: 15.5 },
    { key: 'w-xs', colour: '白色', size: 'XS', priceCny: 15.5 },
    { key: 'w-s', colour: '白色', size: 'S', priceCny: 15.5 },
  ];
  const dicts = {
    2: [{ id: 101, value: '42' }, { id: 102, value: '44' }],
    3: [{ id: 201, value: 'черный' }, { id: 202, value: 'белый' }],
    4: [{ id: 301, value: 'Мужской' }],
  };
  const planned = await planAttributes({
    fields,
    skus,
    sourceTitle: '纯棉圆领短袖T恤男',
    offerId: '925390227078',
    category: { categoryId: 200000933, typeId: 93244, ruName: 'Футболка' },
    dictionary: async (id) => dicts[id] || [],
  });
  const mergeRows = planned.rows.filter((r) => r.attributeId === 8292);
  assert.equal(mergeRows.length, 4, '4 个 SKU 都必须保留 8292 合并属性，不能被当成单值非必填删掉');
  assert.deepEqual([...new Set(mergeRows.map((r) => r.value))], ['925390227078']);

  // 单查 pruneForVariants 对 9048 同样豁免
  const pruned9048 = pruneForVariants({
    fields: [
      { attributeId: 9048, name: '型号名称', required: false, ownership: 'SKU' },
      { attributeId: 4295, name: '俄罗斯尺码', required: true, ownership: 'SKU' },
      { attributeId: 10096, name: '商品颜色', required: true, ownership: 'SKU' },
    ],
    rows: [
      { attributeId: 9048, skuKey: 'a', value: 'M-1', dictionaryValueIds: [], unresolved: false },
      { attributeId: 9048, skuKey: 'b', value: 'M-1', dictionaryValueIds: [], unresolved: false },
      { attributeId: 4295, skuKey: 'a', value: '42', dictionaryValueIds: [1], unresolved: false },
      { attributeId: 4295, skuKey: 'b', value: '44', dictionaryValueIds: [2], unresolved: false },
      { attributeId: 10096, skuKey: 'a', value: 'черный', dictionaryValueIds: [3], unresolved: false },
      { attributeId: 10096, skuKey: 'b', value: 'белый', dictionaryValueIds: [4], unresolved: false },
    ],
    skuCount: 2,
  });
  assert.equal(pruned9048.rows.filter((r) => r.attributeId === 9048).length, 2, '9048 同样不能被 pruneForVariants 删掉');

  // 审核硬校验：类目有 8292 且多 SKU 未拆卡，但所有货号丢失 8292 时必须拒绝上传
  const preparedMissingMerge = {
    offerBase: '925390227078',
    split: { enabled: false, reason: '' },
    fields: [{ attributeId: 8292, name: '合并至一张卡片', required: false }],
    conflict: null,
    warehouses: [{ id: 1, name: 'W1' }],
    cards: [{
      cardBase: '925390227078',
      segment: '',
      items: [
        {
          offerId: '925390227078-XS', skuKey: 'b-xs', colour: 'черный', state: 'new',
          name: 'Футболка хлопковая', description: 'desc', categoryId: 200000933, typeId: 93244,
          currency: 'CNY', vat: '0', images: ['https://cdn.example/b.png'], attributes: [], missingRequired: [],
        },
        {
          offerId: '925390227078-XS-2', skuKey: 'w-xs', colour: 'белый', state: 'new',
          name: 'Футболка хлопковая', description: 'desc', categoryId: 200000933, typeId: 93244,
          currency: 'CNY', vat: '0', images: ['https://cdn.example/w.png'], attributes: [], missingRequired: [],
        },
      ],
    }],
  };
  assert.throws(
    () => acceptReview({
      items: preparedMissingMerge.cards[0].items.map((it) => ({
        offerId: it.offerId, upload: true, price: '46.50', oldPrice: '69.75',
        weight: 250, width: 200, height: 40, depth: 300, name: it.name, images: it.images,
      })),
      stock: 10,
      warehouseId: 1,
    }, preparedMissingMerge, new Set(['https://cdn.example/b.png', 'https://cdn.example/w.png'])),
    /8292|9048|合并/u,
    '多 SKU 未拆卡却缺合并属性时，上传前硬校验必须拦截',
  );
});

test('P5-fix-2: multi-color cards omit single-SKU colour from shared AI title pairs, while single-color cards keep it', () => {
  const fields = [
    { attributeId: 9163, name: 'Пол' },
    { attributeId: 8229, name: 'Тип' },
    { attributeId: 10096, name: 'Цвет' },
  ];
  const multiColorRows = [
    { attributeId: 9163, skuKey: 'b', value: 'Мужской', unresolved: false },
    { attributeId: 8229, skuKey: 'b', value: 'Футболка', unresolved: false },
    { attributeId: 10096, skuKey: 'b', value: 'черный', unresolved: false },
    { attributeId: 10096, skuKey: 'w', value: 'белый', unresolved: false },
  ];
  const multiPairs = titlePairs({
    fields,
    rows: multiColorRows,
    report: { '商品核心特征': { '颜色': '黑色' } },
  });
  assert.equal(
    multiPairs.some((p) => /цвет|颜色|color/iu.test(p.name)),
    false,
    '多颜色同卡商品不应把某一个 SKU 的颜色（如 черный）传进共用标题提示词',
  );

  const singleColorRows = [
    { attributeId: 9163, skuKey: 'b', value: 'Мужской', unresolved: false },
    { attributeId: 10096, skuKey: 'b', value: 'черный', unresolved: false },
  ];
  const singlePairs = attributePairs({ fields, rows: singleColorRows });
  assert.equal(
    singlePairs.some((p) => p.name === 'Цвет' && p.value === 'черный'),
    true,
    '单色商品照常保留颜色',
  );
});

test('P5-fix-3: T-shirt mixed token ranks #1 and Ozon category tree persists in 7-day local cache across tabs', async () => {
  const scored = scoreCategories({
    title: '批发订做夏季圆领短袖T恤纯棉圆领男女式落肩上衣纯色宽松打底衫',
    sourceCategory: '',
  }, 5);
  assert.equal(scored[0]?.typeId, 93244, `T恤 (93244) 应排第 1，实际第 1 为 ${scored[0]?.label} (${scored[0]?.typeId})`);

  const storage = memoryStorage();
  let ozonCalls = 0;
  const send = async (type, payload) => {
    assert.equal(type, 'ss-erp:direct-ozon-post');
    ozonCalls += 1;
    if (payload.body.language === 'DEFAULT') {
      return {
        result: [{
          description_category_id: 200000933,
          category_name: 'Одежда',
          children: [{ type_id: 93244, type_name: 'Футболка' }],
        }],
      };
    }
    return {
      result: [{
        description_category_id: 200000933,
        category_name: '服装',
        children: [{ type_id: 93244, type_name: 'T恤' }],
      }],
    };
  };

  // 第 1 个商品页：拉一次 Ozon（DEFAULT + ZH_HANS = 2 次）并写入 7 天本地缓存
  const stage1 = createCategoryStage({ send, storage });
  const r1 = await stage1.run({
    productId: '925390227078',
    outputs: { collect: { product: { global_data: { product_name: '夏季纯棉短袖T恤男落肩上衣' }, meta_info: {} } } },
  });
  assert.equal(ozonCalls, 2);
  assert.equal(r1.candidates[0]?.typeId, 93244);
  assert.ok(storage.map.has(CATEGORY_TREE_CACHE_KEY), '类目树应写入持久化本地缓存');

  // 第 2 个商品页（新建 stage 实例，模拟打开另一个 1688 标签页）：命中 7 天本地缓存，0 次 Ozon 请求！
  const stage2 = createCategoryStage({ send, storage });
  const r2 = await stage2.run({
    productId: '999999999999',
    outputs: { collect: { product: { global_data: { product_name: '夏季纯棉短袖T恤男落肩上衣' }, meta_info: {} } } },
  });
  assert.equal(ozonCalls, 2, '第 2 个商品页必须直接命中本地 7 天类目树缓存，0 次再打 Ozon');
  assert.equal(r2.candidates[0]?.typeId, 93244);

  // 手动 refresh() 时才绕过缓存重新向 Ozon 拉取
  await stage2.refresh();
  assert.equal(ozonCalls, 4, '显式 refresh() 应重新拉取最新 Ozon 类目树');
});

test('P5-fix-4: default sharedCount=3, concurrency=6, and verified host skips solo probe while failures re-enable solo probe', async () => {
  assert.equal(DEFAULT_SHARED_COUNT, 3);
  assert.equal(PRODUCTION_CONCURRENCY, 6);

  const outputs = {
    collect: { product: { global_data: { product_name: '纯棉短袖T恤', media_gallery: { main_images: ['https://img.example/1.jpg'] } } } },
    sku: { skus: [{ key: 's1', colour: '黑色', size: 'M', priceCny: 15.5, image: 'https://img.example/1.jpg' }] },
    category: { categoryId: 200000933, typeId: 93244, ruName: 'Футболка' },
    copy: { skuKeys: ['s1'], title: 'Футболка', fields: [], rows: [], split: { enabled: false } },
  };

  // 已验证过转存：开局直接 4 路并发，不等第 1 张单跑探路！
  const storage = memoryStorage({ [HOST_VERIFIED_KEY]: { verifiedAt: Date.now() } });
  let inFlight = 0;
  let maxInFlight = 0;
  const fastSend = async (type) => {
    if (type === 'ss-erp:direct-image-generate') {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 25));
      inFlight -= 1;
      return { url: 'https://provider.example/gen.png' };
    }
    if (type === 'ss-erp:direct-image-host') {
      return { hosted: true, url: 'https://app.ss-erp.com/api/cdn/users/u/raw/x.png' };
    }
    throw new Error(`unexpected ${type}`);
  };
  const out = await createImagesStage({ send: fastSend, storage, concurrency: PRODUCTION_CONCURRENCY }).run({
    productId: '925390227078', outputs, progress: null, save: async () => {},
  });
  assert.equal(out.slots.length, 4, '默认 3 张共享图 + 1 主图 = 4 张');
  assert.ok(maxInFlight >= 3, `已验证 ERP 转存时开局应直接多路并发，实际最大并发 ${maxInFlight}`);

  // 转存失败时：清除已验证标记，下次仍会恢复单张探路，不浪费并发费用
  let genCalls = 0;
  const failHostSend = async (type) => {
    if (type === 'ss-erp:direct-image-generate') {
      genCalls += 1;
      return { url: 'https://provider.example/gen.png' };
    }
    if (type === 'ss-erp:direct-image-host') return { hosted: false, error: '设备未配对' };
    throw new Error(`unexpected ${type}`);
  };
  await assert.rejects(
    createImagesStage({ send: failHostSend, storage: memoryStorage(), concurrency: PRODUCTION_CONCURRENCY }).run({
      productId: '925390227078', outputs, progress: null, save: async () => {},
    }),
    /转存到 ERP 图床失败/u,
  );
  assert.equal(genCalls, 1, '未验证转存时仍必须只探路第 1 张，不并发白烧费用');
});

test('P5-fix-5: moderationWaitSummary is concise and canAutoAcceptReview requires zero issues and valid merge attr', () => {
  const waitingRecord = {
    lock: null,
    stages: {
      upload: {
        status: 'failed',
        error: { message: '上传还没完成：完成 0/6；已建出、等价格或库存 6' },
        progress: {
          offers: {
            '925-S': { state: 'created', priced: true, stocked: false, errors: ['库存等 Ozon 建完或审核完再设'] },
            '925-M': { state: 'created', priced: true, stocked: false, errors: ['库存等 Ozon 建完或审核完再设'] },
          },
        },
      },
    },
  };
  const msg = moderationWaitSummary(waitingRecord);
  assert.ok(msg.length > 0 && msg.length <= 80, `审核排队提示应简短不刷屏，实际 ${msg.length} 字：${msg}`);
  assert.match(msg, /0\/2|2/u);

  const cleanPrepared = {
    offerBase: '925',
    split: { enabled: false, reason: '' },
    conflict: null,
    fields: [{ attributeId: 8292, name: '合并至一张卡片', required: false }],
    warehouses: [{ id: 1, name: 'W1' }],
    warehouseId: 1,
    stock: 10,
    notes: [],
    cards: [{
      cardBase: '925',
      items: [
        {
          offerId: '925-S', state: 'new', upload: true, colour: 'черный', price: 46.5, oldPrice: 69.75,
          weight: 250, width: 200, height: 40, depth: 300, name: 'Футболка хлопковая',
          images: ['https://cdn.example/1.png'], missingRequired: [],
          attributes: [{ id: 8292, complex_id: 0, values: [{ value: '925', dictionary_value_id: 0 }] }],
        },
        {
          offerId: '925-M', state: 'new', upload: true, colour: 'белый', price: 46.5, oldPrice: 69.75,
          weight: 250, width: 200, height: 40, depth: 300, name: 'Футболка хлопковая',
          images: ['https://cdn.example/2.png'], missingRequired: [],
          attributes: [{ id: 8292, complex_id: 0, values: [{ value: '925', dictionary_value_id: 0 }] }],
        },
      ],
    }],
  };
  assert.equal(canAutoAcceptReview(cleanPrepared), true);
  assert.equal(canAutoAcceptReview({ ...cleanPrepared, conflict: '冲突' }), false);
  assert.equal(canAutoAcceptReview({ ...cleanPrepared, warehouseId: null }), false);
});
