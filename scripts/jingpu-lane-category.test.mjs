// 精铺上架第 3 阶段「类目」（extensions/ss-erp/lanes/jingpu/category-detect.js）。
// 类目树来自仓库里的 Ozon 官方快照；推荐用旧工作台的同义词打分（pages/donor/ozon-category-search.js），
// 排第一的候选和冻结的旧面板 resolveCategoryFromText 比对，不一致的几段单独写明新预期和原因。后台是假实现。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {
  LEGACY_CATEGORY_KEY_PREFIX, createCategoryStage, rankCategories, recommendCategories, searchCategories, typesFromTrees,
} from '../extensions/ss-erp/lanes/jingpu/category-detect.js';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import {
  RECORDED, fakeTreeBackend, legacyResolveCategory, legacySecondTypeLoadHasNoChineseTree, ruTree, zhTree,
} from './jingpu-lane-ozon-fixtures.mjs';

const types = typesFromTrees(ruTree(), zhTree());
const { skirt: SKIRT, socks: SOCKS } = RECORDED.categories;
// 第 1 阶段产出里第 3 阶段用到的两处：商品标题、1688 类目的最后一级
const collected = (title, sourceCategory = '') => ({
  product: { global_data: { product_name: title }, meta_info: { source_category: sourceCategory } },
});
const ids = (list) => list.map(({ categoryId, typeId }) => `${categoryId}/${typeId}`);

// 夹具里两个真实商品的标题（按提交记录里的俄文标题回写）、提交记录里的另外几个商品，以及俄文类型名和修饰词的情况
const TEXTS = [
  '半身裙女短款A字裙', '袜子女中筒棉袜', '羊毛A字短裙女', '儿童睡衣120cm', '女士睡衣套装', '连衣裙女夏', '女款冬季长袖T恤',
  '蝴蝶结蕾丝连衣裙', 'Юбка', 'юбка женская короткая', 'Платье летнее', '收纳盒', '', '   ',
];

// 旧面板和通道排第一的不一样的几段，以及原因
const DIFFERENT = new Map([
  // 旧面板要标题里有完整的中文类型名，「半身裙」不是类型名，认不出来；同义词打分按「裙」后缀给几个裙类同分（10 分），
  // 提交记录里的短裙 93283 排进前三（第一是同分里名字一样长、快照里排在前面的衬裙），由人选
  ['半身裙女短款A字裙', { top: '200000933/971107305', within: `${SKIRT.categoryId}/${SKIRT.typeId}` }],
  // 同义词打分只认中文和英文词，不认俄文；1688 的标题是中文，旧面板认俄文是为了视觉报告里的俄文类型，通道里视觉在类目之后。
  // 俄文名可以在搜索框里搜
  ['Юбка', null], ['юбка женская короткая', null], ['Платье летнее', null],
]);

test('the first candidate is what the old panel picks, except where the synonym scoring is known to differ', async () => {
  const legacy = legacyResolveCategory();
  for (const value of TEXTS) {
    const old = await legacy(value);
    const { candidates } = await recommendCategories({ collected: collected(value), types, storage: memoryStorage(), productId: '1' });
    const lane = ids(candidates);
    if (!DIFFERENT.has(value)) {
      assert.deepEqual(lane[0] ?? null, old && `${old.categoryId}/${old.typeId}`, value);
      continue;
    }
    const expected = DIFFERENT.get(value);
    assert.notDeepEqual(lane[0] ?? null, old && `${old.categoryId}/${old.typeId}`, `${value} 和旧面板应当不同`);
    if (!expected) assert.deepEqual(lane, [], value);
    else {
      assert.equal(lane[0], expected.top, value);
      assert.ok(lane.includes(expected.within), `${value} 的前三里应有 ${expected.within}`);
    }
  }
});

test('the recorded skirt category comes first when the title names a short skirt, and the socks title finds socks', () => {
  assert.deepEqual(ids(rankCategories({ title: '羊毛A字短裙女' }, types)).slice(0, 1), [`${SKIRT.categoryId}/${SKIRT.typeId}`]);
  assert.deepEqual(ids(rankCategories({ title: '袜子女中筒棉袜' }, types)).slice(0, 1), [`${SOCKS.categoryId}/${SOCKS.typeId}`]);
  // 夹具里裙子的标题加上 1688 类目「短裙」，短裙排第一
  assert.deepEqual(ids(rankCategories({ title: '半身裙女短款A字裙', sourceCategory: '短裙' }, types)).slice(0, 1), [`${SKIRT.categoryId}/${SKIRT.typeId}`]);
});

test('modifier words rank last, and a scored category missing from the live tree is not offered', () => {
  // 同义词打分给「蝴蝶」60 分（标题里的两字词和类型名全等），比连衣裙高；旧面板的规则把「蝴蝶 / 蕾丝 / 花边 / 绣花」垫底，这里照旧
  const ranked = rankCategories({ title: '蝴蝶结蕾丝连衣裙' }, types);
  assert.deepEqual(ids(ranked).slice(0, 1), ['200000933/93182']);
  const names = ranked.map((one) => one.zhName);
  const firstModifier = names.findIndex((name) => /蝴蝶|蕾丝|花边|绣花/u.test(name));
  assert.ok(names.includes('蝴蝶') && firstModifier > 0);
  assert.ok(names.slice(firstModifier).every((name) => /蝴蝶|蕾丝|花边|绣花/u.test(name)), names.join(','));
  // 快照里有、读回的类目树里没有的不推荐（俄文树只有提交记录里的几个类型）：完整的树上排第二的「羊毛」96604 不在俄文树里
  assert.deepEqual(ids(rankCategories({ title: '羊毛A字短裙女' }, types)).slice(0, 2), [`${SKIRT.categoryId}/${SKIRT.typeId}`, '17028965/96604']);
  const ruOnly = ids(rankCategories({ title: '羊毛A字短裙女' }, typesFromTrees(ruTree(), null)));
  assert.equal(ruOnly[0], `${SKIRT.categoryId}/${SKIRT.typeId}`);
  assert.ok(!ruOnly.includes('17028965/96604'));
});

test('candidates: what the old workbench confirmed, then the scoring of title and 1688 category together, at most three', async () => {
  const storage = memoryStorage();
  await storage.set(LEGACY_CATEGORY_KEY_PREFIX + SKIRT.offerId, { categoryId: 200000933, typeId: 93182, typeName: '连衣裙', at: 1 });
  const { candidates, title, sourceCategory } = await recommendCategories({
    collected: collected('羊毛A字短裙女', '短裙'), types, storage, productId: SKIRT.offerId,
  });
  assert.equal(title, '羊毛A字短裙女');
  assert.equal(sourceCategory, '短裙');
  // 同义词打分把标题和 1688 类目一起算（1688 类目权重 0.45），不再分成「按标题」「按 1688 类目」两段，from 统一是 recommend
  assert.deepEqual(candidates.map((one) => [one.typeId, one.from]), [[93182, 'legacy'], [93283, 'recommend'], [96604, 'recommend']]);
  assert.deepEqual(candidates[1], {
    categoryId: SKIRT.categoryId, typeId: SKIRT.typeId, ruName: 'Юбка', zhName: '短裙', path: ['服装', '服装'], from: 'recommend',
  });
  // 旧工作台的类目不在类目树里就不推荐；1688 类目把短裙顶到第一
  await storage.set(LEGACY_CATEGORY_KEY_PREFIX + SKIRT.offerId, { categoryId: 1, typeId: 2 });
  const fallback = await recommendCategories({ collected: collected('半身裙女短款A字裙', '短裙'), types, storage, productId: SKIRT.offerId });
  assert.equal(fallback.candidates.length, 3);
  assert.deepEqual([fallback.candidates[0].typeId, fallback.candidates[0].from], [93283, 'recommend']);
  // 一个词都对不上时没有候选，由人搜索
  const none = await recommendCategories({ collected: collected('ABC-123'), types, storage: memoryStorage(), productId: SKIRT.offerId });
  assert.deepEqual(none.candidates, []);
});

test('searching by name finds Chinese or Russian type names, shortest first', () => {
  const found = searchCategories('裙', types, 3);
  assert.equal(found.length, 3);
  assert.ok(found.every((one) => one.zhName.includes('裙') && one.from === 'search'));
  assert.ok(found[0].zhName.length <= found[2].zhName.length);
  assert.deepEqual(ids(searchCategories('юбка', types)), [`${SKIRT.categoryId}/${SKIRT.typeId}`]);
  assert.deepEqual(searchCategories('  ', types), []);
});

test('the old panel loses the Chinese tree on its second load; the lane keeps both trees from one read', async () => {
  assert.equal(await legacySecondTypeLoadHasNoChineseTree(), true);
  const backend = fakeTreeBackend();
  const stage = createCategoryStage({ send: backend.send, storage: memoryStorage() });
  const ctx = { productId: SOCKS.offerId, outputs: { collect: collected('袜子女中筒棉袜') } };
  const first = await stage.run(ctx);
  const second = await stage.run(ctx);
  assert.deepEqual(second, first);
  assert.equal(first.candidates[0].typeId, SOCKS.typeId);
  assert.deepEqual(backend.calls, ['DEFAULT', 'ZH_HANS']);
});

test('the Russian tree is required, the Chinese tree is optional, and a failed read is tried again', async () => {
  const noZh = fakeTreeBackend({ fail: { ZH_HANS: 'rate limited' } });
  const ruOnly = await createCategoryStage({ send: noZh.send, storage: memoryStorage() })
    .run({ productId: '1', outputs: { collect: collected('羊毛A字短裙女') } });
  // 没有中文树时中文名和路径取自快照（同义词打分用的那份）；只推荐俄文树里有的
  assert.deepEqual(ruOnly.candidates[0], {
    categoryId: SKIRT.categoryId, typeId: SKIRT.typeId, ruName: 'Юбка', zhName: '短裙', path: ['服装', '服装'], from: 'recommend',
  });
  assert.ok(ruOnly.candidates.every((one) => one.ruName));

  const backend = fakeTreeBackend({ fail: { DEFAULT: '429 Too Many Requests' } });
  const stage = createCategoryStage({ send: backend.send, storage: memoryStorage() });
  const ctx = { productId: '1', outputs: { collect: collected('袜子') } };
  await assert.rejects(stage.run(ctx), /429/);
  await assert.rejects(stage.search('袜'), /429/);
  assert.deepEqual(backend.calls, ['DEFAULT', 'DEFAULT'], '失败的读取不留在内存里');
  const empty = fakeTreeBackend({ ru: { result: [] } });
  await assert.rejects(createCategoryStage({ send: empty.send, storage: memoryStorage() }).run(ctx), /类目树是空的/);
});

test('the person confirms a recommended candidate or any category found in the tree', async () => {
  const stage = createCategoryStage({ send: fakeTreeBackend().send, storage: memoryStorage() });
  const ctx = { productId: SKIRT.offerId, outputs: { collect: collected('羊毛A字短裙女') } };
  const prepared = await stage.run(ctx);
  const confirmed = await stage.accept({ categoryId: SKIRT.categoryId, typeId: SKIRT.typeId }, { ...ctx, prepared });
  assert.deepEqual(confirmed, prepared.candidates[0]);
  const searched = await stage.accept({ categoryId: '200001517', typeId: '93157' }, { ...ctx, prepared });
  assert.deepEqual([searched.typeId, searched.zhName, searched.from], [93157, '袜子', 'search']);
  // 推荐失败（prepared 为空）时照样能确认搜到的类目
  assert.equal((await stage.accept({ categoryId: 200001517, typeId: 93157 }, { ...ctx, prepared: null })).typeId, 93157);
  await assert.rejects(stage.accept({ categoryId: 200001517, typeId: 93283 }, { ...ctx, prepared }), /不在 Ozon 类目树里/);
  await assert.rejects(stage.accept({ categoryId: 0, typeId: 93283 }, { ...ctx, prepared }), /请选一个类目/);
  await assert.rejects(stage.accept(null, { ...ctx, prepared }), /请选一个类目/);
});

test('with the page handlers a run stops at the category stage with candidates, and moves on once one is confirmed', async () => {
  const product = { platform: '1688', productId: SOCKS.offerId };
  const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
  const skus = { skus: [{ key: 'k', colour: '款式01', size: '均码', priceCny: 19, priceSource: 'source', stock: 100, image: null }] };
  const handlers = createHandlers({
    requestCapture: async () => { throw new Error('不应重新采集'); }, send: fakeTreeBackend().send, storage: memoryStorage(),
  });
  // 前两个阶段已完成，从类目开始
  await store.update(product.platform, product.productId, (record) => {
    Object.assign(record.stages.collect, { status: 'done', output: collected('袜子女中筒棉袜') });
    Object.assign(record.stages.sku, { status: 'done', output: skus });
  });
  const workflow = createWorkflow({ store, handlers });
  assert.deepEqual(await workflow.start(product).then(({ state, stageId }) => [state, stageId]), ['waiting', 'category']);
  const { prepared } = (await store.read(product.platform, product.productId)).stages.category;
  assert.equal(prepared.candidates[0].typeId, SOCKS.typeId);
  const value = { categoryId: SOCKS.categoryId, typeId: SOCKS.typeId };
  const result = await workflow.start({ ...product, confirm: { stageId: 'category', value } });
  // 视觉分析还没接上，失败时跳过；文案和属性要读类目属性，这里的假后台只认类目树，所以停在文案和属性
  // （接着往下走的情况见 jingpu-lane-copy.test.mjs）
  assert.deepEqual([result.state, result.stageId], ['failed', 'copy']);
  const record = await store.read(product.platform, product.productId);
  assert.equal(record.stages.vision.status, 'skipped');
  assert.equal(record.stages.category.status, 'done');
  assert.deepEqual(record.stages.category.output, prepared.candidates[0]);
});

test('direct-ozon-client formats AbortError as a readable timeout and grants >=60s for the large category tree', async () => {
  const timeouts = [];
  const context = vm.createContext({
    AbortController,
    DOMException,
    URL,
    chrome: {
      storage: {
        local: {
          async get() { return { 'ss-erp:ozon:direct-credentials:v1': { clientId: '4494016', apiKey: 'a'.repeat(32) } }; },
          async set() {},
        },
      },
    },
    setTimeout: (fn, ms) => {
      timeouts.push(ms);
      return setTimeout(fn, 0);
    },
    clearTimeout,
    fetch: (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        reject(new DOMException('signal is aborted without reason', 'AbortError'));
      });
    }),
  });
  vm.runInContext(fs.readFileSync('extensions/ss-erp/shared/ozon/direct-ozon-client.js', 'utf8'), context);
  await assert.rejects(
    context.SSERP_DIRECT_OZON.ozonPost('/v1/description-category/tree', { language: 'DEFAULT' }),
    /Ozon 请求超时（\/v1\/description-category\/tree）/u,
  );
  assert.ok(timeouts[0] >= 60000, `类目树超时应不少于 60000ms，实际 ${timeouts[0]}`);
});
