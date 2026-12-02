// 精铺上架：按款式拆卡（lanes/jingpu/style-split.js）和第 6a 阶段 AI 套图（variant-images.js、images.js）。
// 夹具见 scripts/jingpu-lane-publish-fixtures.mjs；拆卡和冻结的旧面板 buildSplitPlans 逐张卡比对。生图服务和 ERP 图床是假实现。
// P4a：每张生成完马上转存到 ERP 图床（image-host.js），转存不成时停下，下次只补转存；产出里只有转存后的地址。
import assert from 'node:assert/strict';
import test from 'node:test';
import { skuLabelOf } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { createImagesStage, planImages } from '../extensions/ss-erp/lanes/jingpu/images.js';
import { UNKNOWN_OUTCOME } from '../extensions/ss-erp/lanes/jingpu/messages.js';
import { splitCards, splitDecision, styleSegments } from '../extensions/ss-erp/lanes/jingpu/style-split.js';
import { imageProblems } from '../extensions/ss-erp/lanes/jingpu/variant-images.js';
import { fakeImageService, hostedUrl, legacySplitPlans, outputsOf, skusOf } from './jingpu-lane-publish-fixtures.mjs';

const imagesCtx = (outputs, progress = null, saved = []) => ({
  outputs, progress, save: async (value) => { saved.push(structuredClone(value)); },
});

test('the skirt stays one card: its four colours tell the variants apart', async () => {
  const { outputs } = await outputsOf('skirt');
  assert.deepEqual(outputs.copy.split, { enabled: false, reason: '', cards: [] });
  assert.deepEqual(styleSegments(outputs.sku.skus), ['米色', '灰色', '黑色', '棕色']);
});

test('the socks split into one card per style because every style ends up with the same colour and size', async () => {
  const { offerId, outputs } = await outputsOf('socks');
  const { split } = outputs.copy;
  assert.equal(split.enabled, true);
  assert.match(split.reason, /款式「款式01」和「款式02」的颜色、尺码完全相同/);
  assert.deepEqual(split.cards.map((card) => [card.segment, card.cardBase, card.skuKeys]),
    [1, 2, 3].map((n) => [`款式0${n}`, `${offerId}${n}`, [`${offerId}-${n}`]]));
  // 每张卡各规划一遍：标题和尺码照旧，合并卡片的属性按卡号填在这一张卡上（袜子类目夹具没有 8292，就只看行属于哪个 SKU）
  for (const card of split.cards) {
    assert.equal(card.title, 'Носки женские хлопковые');
    assert.ok(card.rows.every((row) => row.skuKey === null || row.skuKey === card.skuKeys[0]));
    assert.ok(card.rows.some((row) => row.attributeId === 4295 && row.value === 'универсальный'));
  }
});

test('a category that cannot group SKUs splits by style; a single style never splits', async () => {
  const skus = skusOf('skirt');
  const blockers = [{ code: 'VARIANT_UNSUPPORTED' }];
  assert.equal(splitDecision({ skus, rows: [], blockers }).enabled, true);
  assert.equal(splitDecision({ skus: skus.filter((one) => one.colour === '黑色'), rows: [], blockers }).enabled, false);
});

test('cards, card numbers and single-offer cards are the same as the old panel buildSplitPlans', async () => {
  for (const [base, styles] of [['A', 55], ['1087518215857', 3]]) {
    const skus = skusOf('socks', { styles });
    const legacy = await legacySplitPlans({ base, sourceId: '1087518215857', skus: skus.map((one) => ({ key: one.key, label: skuLabelOf(one) })) });
    const lane = splitCards({ skus, offerBase: base });
    assert.deepEqual(lane.map(({ segment, cardBase, skuKeys }) => ({ segment, cardBase, skuKeys })),
      legacy.map(({ segment, cardBase, skuKeys }) => ({ segment, cardBase, skuKeys })));
    // 单货号的卡，货号就是卡号
    assert.ok(legacy.every((card) => card.offerIds.length === 1 && card.offerIds[0] === card.cardBase));
  }
  assert.equal((await legacySplitPlans({ base: 'A', sourceId: '1', skus: skusOf('socks', { styles: 55 }).map((one) => ({ key: one.key, label: skuLabelOf(one) })) })).at(-1).cardBase, 'A55');
});

test('the skirt gets one cover per colour from that colour\'s own photo, plus the main image and 7 shared images', async () => {
  const { outputs } = await outputsOf('skirt');
  const { groups, slots } = planImages(outputs);
  assert.deepEqual(groups.map((group) => [group.label, group.skuKeys.length]),
    [['бежевый', 4], ['темно-серый', 4], ['черный', 4], ['коричневый', 4]]);
  assert.deepEqual(slots.map((slot) => slot.kind), ['hero', 'hero', 'hero', 'hero', 'main', ...Array(7).fill('gallery')]);
  const heroes = slots.filter((slot) => slot.kind === 'hero');
  assert.deepEqual(heroes.map((slot) => slot.references), ['米色', '灰色', '黑色', '棕色']
    .map((colour) => [`https://cbu01.alicdn.com/fixture/984846846501/${encodeURIComponent(colour)}.jpg`]));
  assert.match(heroes[1].prompt, /selected variant colour \(темно-серый\)/);
  // 主图和详情图的提示词带上类目，参考图是商品主图的前 3 张
  assert.match(slots.find((slot) => slot.kind === 'main').prompt, /Ozon category: Юбка/);
  assert.equal(slots.find((slot) => slot.kind === 'gallery').references.length, 3);
});

test('split socks get one cover per style, and only the main image and one shared image', async () => {
  const { outputs } = await outputsOf('socks');
  const { slots } = planImages(outputs);
  assert.deepEqual(slots.map((slot) => [slot.id, slot.kind]), [
    ['style:款式01', 'hero'], ['style:款式02', 'hero'], ['style:款式03', 'hero'], ['main', 'main'], ['shared_gallery_1', 'gallery']]);
  assert.match(slots[0].prompt, /exact product and variant visible in the supplied reference image/);
});

test('a one-colour product gets no covers, only the main image and the shared images', async () => {
  const { outputs } = await outputsOf('skirt');
  outputs.sku.skus = outputs.sku.skus.filter((one) => one.colour === '黑色');
  outputs.copy.skuKeys = outputs.copy.skuKeys.filter((key) => key.includes('黑色'));
  assert.deepEqual(planImages(outputs).slots.map((slot) => slot.kind), ['main', ...Array(7).fill('gallery')]);
});

test('every image is saved as soon as it is generated; a retry only generates the ones that failed', async () => {
  const { outputs } = await outputsOf('skirt');
  const failing = fakeImageService({ fail: (_payload, n) => (n === 3 || n === 7 ? new Error('生图返回 400：内容审核未通过') : undefined) });
  const saved = [];
  await assert.rejects(createImagesStage({ send: failing.send }).run(imagesCtx(outputs, null, saved)),
    /已生成 10\/12 张，没生成出来：colour:черный：生图返回 400.*；shared_gallery_2：生图返回 400/);
  assert.equal(saved.length, 20, '每张生成完马上保存，转存完再存一次');
  assert.deepEqual([Object.keys(saved[0].results).length, Object.keys(saved[0].hosted).length], [1, 0], '生成完先存下生图服务给的地址');
  const retry = fakeImageService();
  const output = await createImagesStage({ send: retry.send }).run(imagesCtx(outputs, saved.at(-1)));
  assert.equal(retry.calls.length, 2, '只补没生成的两张');
  assert.deepEqual(output.slots.map((slot) => Boolean(slot.url)), Array(12).fill(true));
  assert.deepEqual(output.groups.map((group) => group.key), ['colour:бежевый', 'colour:темно-серый', 'colour:черный', 'colour:коричневый']);
});

test('an image request with an unknown outcome stops the batch instead of sending more', async () => {
  const { outputs } = await outputsOf('skirt');
  const service = fakeImageService({ fail: (_payload, n) => (n === 2 ? Object.assign(new Error('生图超时（240s）'), { outcome: UNKNOWN_OUTCOME }) : undefined) });
  await assert.rejects(createImagesStage({ send: service.send }).run(imagesCtx(outputs)), /已生成 1\/12 张/);
  assert.equal(service.calls.length, 2);
});

test('each image is hosted on ERP right after it is generated, and the output only has the hosted addresses', async () => {
  const { offerId, outputs } = await outputsOf('skirt');
  const service = fakeImageService();
  const order = [];
  const send = (type, payload) => {
    order.push(type === 'ss-erp:direct-image-host' ? 'host' : 'generate');
    return service.send(type, payload);
  };
  const output = await createImagesStage({ send }).run({ ...imagesCtx(outputs), productId: offerId });
  assert.deepEqual(order, Array(12).fill(['generate', 'host']).flat(), '生成一张、转存一张');
  assert.deepEqual(service.hosts[0], { url: 'https://img.example.test/generated/1.png', jobId: `${offerId}-colour:бежевый` });
  assert.deepEqual(output.slots.map((slot) => slot.url), Array.from({ length: 12 }, (_, index) => hostedUrl(index + 1)));
});

test('when hosting fails the stage stops at once; the next run hosts the kept image without generating it again', async () => {
  const { outputs } = await outputsOf('skirt');
  const saved = [];
  const unpaired = fakeImageService({ host: (_payload, n) => (n === 3 ? { url: '', hosted: false, reason: '设备未配对' } : undefined) });
  await assert.rejects(createImagesStage({ send: unpaired.send }).run(imagesCtx(outputs, null, saved)), {
    message: '已生成 3/12 张，转存 2 张；colour:черный 转存到 ERP 图床失败（设备未配对），后面的图先不生成。点「继续」先补转存，已生成的不重新生成',
  });
  assert.equal(unpaired.calls.length, 3, '转存失败后不再生成');
  const retry = fakeImageService();
  const output = await createImagesStage({ send: retry.send }).run(imagesCtx(outputs, saved.at(-1)));
  assert.equal(retry.hosts[0].url, 'https://img.example.test/generated/3.png', '先补转存上次生成的那一张');
  assert.equal(retry.calls.length, 9, '只生成没生成过的 9 张');
  assert.ok(output.slots.every((slot) => slot.url.startsWith('https://erp.example.test/hosted/')));
});

test('a provider address that expired before it was hosted is dropped, and that image is generated again next time', async () => {
  const { outputs } = await outputsOf('skirt');
  const saved = [];
  const expired = fakeImageService({ host: () => ({ url: '', hosted: false, reason: '下载图片失败：HTTP 403', sourceStatus: 403 }) });
  await assert.rejects(createImagesStage({ send: expired.send }).run(imagesCtx(outputs, null, saved)), {
    message: '已生成 0/12 张，转存 0 张；colour:бежевый 转存到 ERP 图床失败（下载图片失败：HTTP 403），生图服务给的临时地址已经失效。点「继续」会重新生成这一张（再扣一次费）',
  });
  assert.deepEqual(saved.at(-1), { results: {}, hosted: {} }, '过期的地址不留在进度里');
  const retry = fakeImageService();
  await createImagesStage({ send: retry.send }).run(imagesCtx(outputs, saved.at(-1)));
  assert.equal(retry.calls.length, 12);
});

test('a result with only image data is hosted at once; when that fails the image is generated again next time', async () => {
  const { outputs } = await outputsOf('skirt');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
  const saved = [];
  const dataOnly = fakeImageService({
    generated: () => ({ url: '', b64: png, model: 'gpt-image-2' }),
    host: (_payload, n) => (n === 2 ? { url: '', hosted: false, reason: 'ERP 图片托管失败' } : undefined),
  });
  await assert.rejects(createImagesStage({ send: dataOnly.send }).run(imagesCtx(outputs, null, saved)), {
    message: '已生成 1/12 张，转存 1 张；colour:темно-серый 转存到 ERP 图床失败（ERP 图片托管失败），生图服务只回了图片数据、没给地址，存不下来。点「继续」会重新生成这一张（再扣一次费）',
  });
  assert.deepEqual(dataOnly.hosts.map((one) => one.b64), [png, png], '图片数据直接交给后台转存');
  assert.deepEqual(saved.at(-1), { results: {}, hosted: { 'colour:бежевый': hostedUrl(1) } }, '图片数据不进状态记录');
});

test('the upload image check refuses source photos and colours that share a first image', () => {
  const allowed = new Set(['https://gen/1.png', 'https://gen/2.png']);
  assert.deepEqual(imageProblems([
    { offerId: 'A-S', colour: 'черный', images: ['https://gen/1.png'] },
    { offerId: 'B-S', colour: 'белый', images: ['https://gen/2.png'] },
  ], allowed), []);
  assert.deepEqual(imageProblems([
    { offerId: 'A-S', colour: 'черный', images: ['https://gen/1.png', 'https://cbu01.alicdn.com/x.jpg'] },
    { offerId: 'B-S', colour: 'белый', images: ['https://gen/1.png'] },
    { offerId: 'C-S', colour: 'белый', images: [] },
  ], allowed), [
    'A-S：有 1 张不是生成图或翻译图（没翻译的 1688 原图不能上传）',
    'C-S：没有图片',
    '变体图没有按颜色区分：2 个颜色只有 1 张不同的首图',
  ]);
});
