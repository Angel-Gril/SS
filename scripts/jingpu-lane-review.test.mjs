// 精铺上架第 7 阶段「审核」（lanes/jingpu/review.js、review-view.js 里不碰页面的部分、ledger.js）。
// 夹具见 scripts/jingpu-lane-publish-fixtures.mjs；生图服务、ERP 图床和 Ozon 是假实现。
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLedger, ledgerKey, legacyConflict } from '../extensions/ss-erp/lanes/jingpu/ledger.js';
import { acceptReview, allowedImagesOf, prepareReview } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { REVIEW_FIELDS, applyChange, confirmationOf, draftsOf, templateMetaOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, fakeOzon, reviewed } from './jingpu-lane-publish-fixtures.mjs';

const allItems = (prepared) => prepared.cards.flatMap((card) => card.items);
const confirmed = (prepared, patch = (drafts) => drafts, stock = { stock: 10, warehouseId: WAREHOUSE_ID }) => confirmationOf(patch(draftsOf(prepared)), stock);

test('the skirt draft: 16 offers on one card, priced at cost x 3, each colour led by its own generated cover', async () => {
  const { prepared, outputs } = await reviewed('skirt');
  assert.equal(prepared.cards.length, 1);
  const items = allItems(prepared);
  assert.equal(items.length, 16);
  assert.deepEqual([...new Set(items.map((item) => [item.price, item.oldPrice].join('/')))], ['96.00/144.00'], '32 元进价 → 96.00（提交记录里的真实售价）');
  assert.deepEqual(items.slice(0, 4).map((item) => item.offerId), ['984846846501-S', '984846846501-M', '984846846501-L', '984846846501-XL']);
  assert.equal(items[4].offerId, '984846846501-S-2', '撞号时加 -2');
  assert.equal(new Set(items.map((item) => item.offerId)).size, 16);
  const heroes = Object.fromEntries(outputs.images.groups.map((group) => [group.key, outputs.images.slots.find((slot) => slot.id === group.key).url]));
  for (const item of items) {
    assert.equal(item.images[0], heroes[`colour:${item.colour}`], `${item.offerId} 的首图是自己颜色的封面`);
    assert.equal(item.images.length, 6, '封面 + 主图 + 默认 4 张详情图');
    assert.ok(item.images.every((url) => url.startsWith('https://erp.example.test/hosted/')), '只有转存到 ERP 图床的生成图');
  }
  assert.deepEqual([items[0].weight, items[0].width, items[0].height, items[0].depth], [250, 200, 40, 300]);
  assert.deepEqual(items.map((item) => [item.state, item.upload]), Array(16).fill(['new', true]));
  assert.deepEqual([prepared.warehouseId, prepared.warehouses.map((one) => one.id)], [WAREHOUSE_ID, [WAREHOUSE_ID]], '退货仓不列出来');
  assert.equal(prepared.conflict, '');
});

test('the split socks draft: one offer per card, the card number is the offer id, own cover first and two shared images', async () => {
  const { offerId, prepared } = await reviewed('socks');
  assert.deepEqual(prepared.cards.map((card) => [card.cardBase, card.items.map((item) => item.offerId)]),
    [1, 2, 3].map((n) => [`${offerId}${n}`, [`${offerId}${n}`]]));
  assert.deepEqual(allItems(prepared).map((item) => [item.price, item.images.length]), Array(3).fill(['57.00', 3]), '19 元进价 → 57.00');
  assert.equal(new Set(allItems(prepared).map((item) => item.images[0])).size, 3, '三张卡的首图各不相同');
  // 字典里对不上的行（款式名里的 01 被当成尺码）不发，只提示
  assert.ok(allItems(prepared).every((item) => item.attributes.find((one) => one.id === 4295).values.length === 1));
  assert.match(prepared.notes.join('\n'), /属性「俄罗斯尺码」字典里对不上，没有发/);
  // 标题和描述用的是 AI 还是规则（第 5 阶段的 textNotes）排在最前面；夹具里没填阿里云 Key
  assert.equal(prepared.notes[0], '没填阿里云 Key：标题和描述用规则生成');
});

test('offers already on Ozon or in the ledger are not uploaded by default and cannot be ticked', async () => {
  const storage = memoryStorage();
  await createLedger({ storage }).record('1688', '984846846501', [{ offerId: '984846846501-M', cardBase: '984846846501', productId: 7 }]);
  const ozon = fakeOzon({ products: (payload) => ({ ready: ['984846846501-S'], pending: payload.offers.slice(1), rows: [] }) });
  const { prepared, outputs } = await reviewed('skirt', { ozon, storage });
  assert.deepEqual(allItems(prepared).slice(0, 3).map((item) => [item.state, item.upload]), [['exists', false], ['done', false], ['new', true]]);
  const value = confirmed(prepared);
  assert.deepEqual(value.items.slice(0, 3).map((item) => item.upload), [false, false, true]);
  assert.equal(acceptReview(value, prepared, allowedImagesOf(outputs)).cards[0].items.length, 14);
  value.items[0].upload = true;
  assert.throws(() => acceptReview(value, prepared, allowedImagesOf(outputs)), /984846846501-S：已经在 Ozon 上，通道不更新已有商品/);
});

test('the old panel ledger blocks a different prefix for the same source', async () => {
  const storage = memoryStorage();
  await storage.set('ss-erp:published-sources:v1', { 984846846501: { offerBase: '984846846501B1', at: '2026-11-17T10:00:00Z', offers: ['984846846501B1-S'] } });
  const { prepared, outputs } = await reviewed('skirt', { storage });
  assert.match(prepared.conflict, /已经由旧面板用前缀 984846846501B1 上架过（2026-11-17）/);
  assert.throws(() => acceptReview(confirmed(prepared), prepared, allowedImagesOf(outputs)), /换前缀重发会被 Ozon 判「类似商品重复」/);
  assert.equal(legacyConflict({ legacy: { splitBases: ['A', 'B'] }, offerBase: 'B', split: true }), '');
  assert.equal(legacyConflict({ legacy: null, offerBase: 'B', split: false }), '');
});

test('accepting turns the edited rows into Ozon import items; prices are set per offer', async () => {
  const { prepared, outputs } = await reviewed('skirt');
  const value = confirmed(prepared, (drafts) => {
    applyChange(drafts, { scope: 'sku', rowIndex: 1, fieldKey: REVIEW_FIELDS.price, value: '99.9' });
    applyChange(drafts, { scope: 'sku', rowIndex: 2, fieldKey: REVIEW_FIELDS.name, value: 'Юбка женская мини' });
    applyChange(drafts, { scope: 'skuUpload', rowIndex: 16, value: false });
    return drafts;
  });
  const output = acceptReview(value, prepared, allowedImagesOf(outputs));
  assert.deepEqual(output.stock, { count: 10, warehouseId: WAREHOUSE_ID });
  const items = output.cards[0].items;
  assert.equal(items.length, 15);
  assert.deepEqual(Object.keys(items[0]), ['offerId', 'name', 'description', 'categoryId', 'typeId', 'price', 'oldPrice',
    'currency', 'vat', 'weight', 'dimensions', 'images', 'attributes']);
  assert.deepEqual([items[0].price, items[1].price, items[1].name], ['99.90', '96.00', 'Юбка женская мини']);
  assert.deepEqual([items[0].categoryId, items[0].typeId, items[0].currency, items[0].dimensions], [200000933, 93283, 'CNY', { height: 40, depth: 300, width: 200 }]);
});

test('the hard checks: generated or translated images only, one first image per colour, prices and sizes filled', async () => {
  const { prepared, outputs } = await reviewed('skirt');
  const allowed = allowedImagesOf(outputs);
  const tampered = structuredClone(prepared);
  allItems(tampered)[0].images[1] = 'https://cbu01.alicdn.com/fixture/984846846501/main-1.jpg';
  for (const item of allItems(tampered)) item.images[0] = allItems(tampered)[0].images[0];
  assert.throws(() => acceptReview(confirmed(tampered), tampered, allowed),
    /984846846501-S：有 1 张不是生成图或翻译图.*变体图没有按颜色区分：4 个颜色只有 1 张不同的首图/);
  const bad = confirmed(prepared, (drafts) => {
    applyChange(drafts, { scope: 'sku', rowIndex: 1, fieldKey: REVIEW_FIELDS.price, value: '0' });
    applyChange(drafts, { scope: 'sku', rowIndex: 2, fieldKey: REVIEW_FIELDS.weight, value: '' });
    applyChange(drafts, { scope: 'sku', rowIndex: 3, fieldKey: REVIEW_FIELDS.oldPrice, value: '50' });
    return drafts;
  });
  assert.throws(() => acceptReview(bad, prepared, allowed), /984846846501-S：售价要大于 0；984846846501-M：毛重要大于 0；984846846501-L：折扣前价格不能低于售价/);
  assert.throws(() => acceptReview(confirmed(prepared, (d) => d, { stock: 5, warehouseId: 1 }), prepared, allowed), /要设库存就得选一个仓库/);
  assert.equal(acceptReview(confirmed(prepared, (d) => d, { stock: 0, warehouseId: null }), prepared, allowed).stock.warehouseId, null);
  const none = confirmed(prepared, (drafts) => { applyChange(drafts, { scope: 'allSkuUpload', value: false }); return drafts; });
  assert.throws(() => acceptReview(none, prepared, allowed), /至少选一个要上传的货号/);
  const missing = structuredClone(prepared);
  allItems(missing)[0].missingRequired = [{ id: 4295, name: '俄罗斯尺码' }];
  assert.throws(() => acceptReview(confirmed(missing), missing, allowed), /缺必填属性 俄罗斯尺码/);
});

test('translated detail images follow the shared generated images on every offer, pass the hard check and are explained in the notes', async () => {
  const translatedUrl = (n) => `https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/translated-${n}.jpg?Expires=1`;
  const detail = (n) => `https://cbu01.alicdn.com/fixture/984846846501/detail-${n}.jpg`;
  const urls = [1, 2, 3, 4, 5, 6].map(translatedUrl);
  const translate = {
    model: 'qwen-mt-image',
    images: [
      ...urls.map((url, index) => ({ source: detail(index + 1), url, taskId: `task-${index + 1}` })),
      // 第 6b 阶段不会给出不是 https 的地址；给了也不用，上传硬校验也不认
      { source: detail(7), url: 'http://img.example.test/translated-7.jpg', taskId: 'task-7' },
    ],
    failed: [],
    notes: ['翻译图 6 张（qwen-mt-image），排在生成图后面：请核对俄文有没有错字、有没有被截断'],
  };
  const { prepared, outputs } = await reviewed('skirt', { translate });
  for (const item of allItems(prepared)) {
    assert.equal(item.images.length, 12, `${item.offerId}：封面 + 主图 + 默认 4 张详情图 + 6 张翻译图，共 12 张`);
    assert.deepEqual(item.images.slice(6), urls, `${item.offerId}：翻译图排在生成图后面`);
  }
  const textNotes = outputs.copy.textNotes;
  assert.deepEqual(prepared.notes.slice(0, textNotes.length + 1), [...textNotes, translate.notes[0]], '图片翻译的说明接在文案说明后面');
  const allowed = allowedImagesOf(outputs);
  assert.deepEqual([urls.every((url) => allowed.has(url)), allowed.has('http://img.example.test/translated-7.jpg')], [true, false]);
  assert.deepEqual(acceptReview(confirmed(prepared), prepared, allowed).cards[0].items[0].images.slice(6), urls, '上传硬校验认翻译图');
  // 拆卡的袜子：每张卡都带翻译图，排在自己的封面和两张共用的生成图后面
  const socks = await reviewed('socks', { translate: { ...translate, images: translate.images.slice(0, 1) } });
  assert.deepEqual(allItems(socks.prepared).map((item) => [item.images.length, item.images.at(-1)]), Array(3).fill([4, urls[0]]));
});

test('the editor table shows price, packaging and title as editable columns and the attributes read-only', async () => {
  const { prepared } = await reviewed('skirt');
  const meta = templateMetaOf(prepared);
  assert.deepEqual(meta.editorOrder.slice(0, 7), Object.values(REVIEW_FIELDS));
  assert.deepEqual(meta.fieldMeta['attr-10096'], { attributeId: 10096, editorLabel: '商品颜色', required: true, valueKind: 'text', editable: false, displayReadOnly: true });
  const drafts = draftsOf(prepared);
  assert.equal(drafts[0].fields['attr-10096'], 'бежевый');
  assert.equal(drafts[0].media.mainImage, allItems(prepared)[0].images[0]);
  // 属性列和货号前缀改不了；复制 SKU 不做
  assert.deepEqual(applyChange(drafts, { scope: 'sku', rowIndex: 1, fieldKey: 'attr-10096', value: 'x' }), { rerender: false, message: '' });
  assert.equal(drafts[0].fields['attr-10096'], 'бежевый');
  assert.match(applyChange(drafts, { scope: 'skuPrefix', rowIndex: 1, value: 'B' }).message, /货号由通道按货源商品号定/);
  assert.match(applyChange(drafts, { scope: 'duplicateSku', rowIndex: 1 }).message, /通道里不复制 SKU/);
});

test('the ledger keeps one entry per offer and refuses a damaged record', async () => {
  const storage = memoryStorage();
  const ledger = createLedger({ storage, now: () => '2026-12-02T00:00:00.000Z' });
  await ledger.record('1688', '1', [{ offerId: 'A1', cardBase: 'A1', productId: 5 }]);
  await ledger.record('1688', '1', [{ offerId: 'A2', cardBase: 'A2', productId: 6 }]);
  assert.deepEqual((await ledger.read('1688', '1')).offers, {
    A1: { cardBase: 'A1', productId: 5, at: '2026-12-02T00:00:00.000Z' }, A2: { cardBase: 'A2', productId: 6, at: '2026-12-02T00:00:00.000Z' },
  });
  assert.equal(ledgerKey('1688', '1'), 'ss-erp:jingpu:ledger:v1:1688:1');
  await storage.set(ledgerKey('1688', '2'), ['broken']);
  await assert.rejects(ledger.record('1688', '2', [{ offerId: 'x' }]), /上架台账已损坏，没有改动它/);
  assert.deepEqual(await storage.get(ledgerKey('1688', '2')), ['broken']);
});

test('the review stage needs generated images first', () => {
  assert.throws(() => prepareReview({ outputs: { copy: { skuKeys: ['a'] }, images: null }, offerBase: '1' }), /还没有生成图/);
});
