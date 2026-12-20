// M34 RED -> GREEN 测试（基于真实淘宝/天猫/拼多多商品页实测发现的 4 个根因修复）：
//   1. 拼多多新版 mobile.pinduoduo.com 页面水合后会把 window.rawData 清为 null，真实数据在 #main.__reactContainer$... 的 MobX store.initDataObj 中，
//      且数组是 MobX ObservableArray（Array.isArray 为 false、.slice() 可用）；同时字符串价（"1.66"、"100"）本身是元、不得误除以 100；
//   2. 淘宝/天猫新版 item.taobao.com 把权威商品树放在 window.__ICE_APP_CONTEXT__.loaderData.home.data.res，page-bridge.js 需精简切片为 __taobaoIceDetail 避免超 500KB 截断；
//   3. source-adapters.js 精准解析 __taobaoIceDetail 的 skuBase/skuCore/subPrice/SKU图/industryParamVO，并把 .jpg_q50.jpg_.webp / _760x760q30.jpg_.webp 还原为高清原图；
//   4. 精铺 entry.js + collect.js 对淘宝/天猫/拼多多实测数据端到端输出完整 sku_matrix。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { normalizeMarketplaceCapture, extractTaobaoIceMarketplace } from '../extensions/ss-erp/shared/ozon/source-adapters.js';
import { checkCapture } from '../extensions/ss-erp/lanes/jingpu/collect.js';

const require = createRequire(import.meta.url);

// 模拟 MobX ObservableArray：Array.isArray(x) === false，但支持 .length 与 .slice()
function mobxArray(items) {
  const arr = items.slice();
  return {
    length: arr.length,
    slice: (...args) => arr.slice(...args),
    [Symbol.iterator]: () => arr[Symbol.iterator](),
  };
}

test('M34-1: PDD readPddWindowRawData recovers goods/skus/gallery/props from React fiber + MobX ObservableArray when window.rawData is null and preserves yuan string prices', () => {
  const { readPddWindowRawData } = require('../extensions/ss-erp/content/pdd-orders-backfill.js');

  const fakeGoods = {
    goodsID: 899637091730,
    goodsName: '秋款多巴胺木耳边袜子短袜春秋波点少女ins潮短款可爱低帮透气袜',
    minGroupPrice: '1.66',
    topGallery: mobxArray([
      { url: 'https://img.pddpic.com/mms-material-img/2025-06-22/a.jpeg' },
      { url: 'https://img.pddpic.com/mms-material-img/2025-06-22/b.jpeg' },
    ]),
    detailGallery: mobxArray([
      { url: 'https://img.pddpic.com/mms-material-img/2025-06-22/d1.jpeg' },
    ]),
    goodsProperty: mobxArray([
      { key: '面料俗称', values: mobxArray(['涤纶']) },
      { key: '筒高', values: mobxArray(['短筒']) },
    ]),
    skus: mobxArray([
      {
        skuId: 1854351157921,
        groupPrice: '7.58',
        normalPrice: '9.99',
        skuPrice: 758,
        quantity: 1000,
        thumbUrl: 'https://img.pddpic.com/mms-material-img/2025-09-19/thumb1.jpeg',
        specs: mobxArray([
          { spec_key: '颜色', spec_value: '10双混装超值装' },
          { spec_key: '组合', spec_value: '超值划算' },
        ]),
      },
      {
        skuId: 1854351157923,
        groupPrice: '100', // 恰好是 >=100 的整元字符串，绝不能误除以 100 变成 1 元！
        normalPrice: '120',
        skuPrice: 10000,
        quantity: 500,
        thumbUrl: 'https://img.pddpic.com/mms-material-img/2025-09-19/thumb2.jpeg',
        specs: mobxArray([
          { spec_key: '颜色', spec_value: '礼盒装' },
        ]),
      },
    ]),
  };

  const fakeFiber = {
    child: {
      memoizedProps: {
        store: {
          initDataObj: {
            goods: fakeGoods,
            mall: { mallName: '枝旺财针织' },
          },
        },
      },
    },
  };
  const fakeMain = { '__reactContainer$test123': fakeFiber };
  const fakeWin = {
    rawData: null,
    document: {
      querySelector: (sel) => (sel.includes('#main') ? fakeMain : null),
    },
  };

  const parsed = readPddWindowRawData(fakeWin);
  assert.ok(parsed, 'window.rawData 为 null 时应从 #main React fiber 恢复拼多多商品数据');
  assert.equal(parsed.goodsId, '899637091730');
  assert.equal(parsed.mallName, '枝旺财针织');
  assert.equal(parsed.minGroupPrice, 1.66, '字符串元价 "1.66" 不得再除以 100');
  assert.equal(parsed.images.length, 3, '应展开 MobX ObservableArray 拿到 topGallery + detailGallery');
  assert.equal(parsed.attributes.length, 2, '应展开 MobX goodsProperty 与 values');
  assert.equal(parsed.skus.length, 2, '应展开 MobX skus');
  assert.equal(parsed.skus[0].price, 7.58);
  assert.equal(parsed.skus[1].price, 100, '整元字符串 "100" 不得被误除以 100 变成 1 元');
  assert.deepEqual(parsed.skus[0].specMap, { 颜色: '10双混装超值装', 组合: '超值划算' });
});

test('M34-2: page-bridge.js extracts compact __taobaoIceDetail from window.__ICE_APP_CONTEXT__', () => {
  const bridgeSrc = fs.readFileSync('extensions/ss-erp/content/page-bridge.js', 'utf8');
  assert.ok(bridgeSrc.includes('__ICE_APP_CONTEXT__'), 'page-bridge.js 应读取新版淘宝/天猫 __ICE_APP_CONTEXT__');
  assert.ok(bridgeSrc.includes('__taobaoIceDetail'), 'page-bridge.js 应精简提取 __taobaoIceDetail 避免大对象触发 500KB 截断');
});

test('M34-3: extractTaobaoIceMarketplace + normalizeMarketplaceCapture parse full Taobao/Tmall SKUs, subPrice, SKU images, params, and upgrade .jpg_q50.jpg_.webp URLs', () => {
  const iceDetail = {
    item: {
      itemId: '958401094519',
      title: 'pinkyo原创豹纹毛绒星星蝴蝶结凉鞋日系涩谷辣妹中古风厚底高跟鞋',
      images: [
        'https://img.alicdn.com/imgextra/i2/125005921/O1CN01fb0g6K1tbsBLNzmSv_!!125005921.jpg_760x760q30.jpg_.webp',
        'https://gw.alicdn.com/imgextra/O1CN01SPl94XKwyzH2vHAO_!!125005921-0-picasso.jpg_q50.jpg_.webp',
      ],
    },
    seller: { shopName: 'pinkyo手作' },
    skuBase: {
      props: [
        {
          pid: '1627207',
          name: '颜色分类',
          values: [{ vid: '28336', name: '棕色', image: 'https://gw.alicdn.com/bao/uploaded/i3/125005921/O1CN01EDGtSg1tbsBPjmvtt_!!125005921.jpg_.webp' }],
        },
        {
          pid: '20549',
          name: '尺码',
          values: [{ vid: '147478970', name: '34' }, { vid: '296172561', name: '35' }],
        },
      ],
      skus: [
        { skuId: '5001', propPath: '1627207:28336;20549:147478970' },
        { skuId: '5002', propPath: '1627207:28336;20549:296172561' },
      ],
    },
    skuCore: {
      sku2info: {
        '0': { price: { priceText: '208' }, subPrice: { priceText: '171' }, quantity: 200 },
        '5001': { price: { priceText: '208' }, subPrice: { priceText: '171' }, quantity: 50 },
        '5002': { price: { priceText: '218' }, quantity: 30 },
      },
    },
    plusViewVO: {
      industryParamVO: {
        enhanceParamList: [
          { propertyName: '鞋头款式', valueName: '露趾' },
          { propertyName: '跟底款式', valueName: '厚底' },
        ],
        basicParamList: [
          { propertyName: '风格', valueName: '日系辣妹' },
        ],
      },
    },
  };

  const rawMarketplace = extractTaobaoIceMarketplace(iceDetail);
  assert.ok(rawMarketplace);
  assert.equal(rawMarketplace.title, iceDetail.item.title);
  assert.equal(rawMarketplace.variants.length, 2);
  assert.equal(rawMarketplace.attributes.length, 3);

  const product = normalizeMarketplaceCapture(rawMarketplace, {
    platform: 'taobao',
    productId: '958401094519',
    pageUrl: 'https://item.taobao.com/item.htm?id=958401094519',
  });
  assert.equal(product.sku_matrix.length, 2);
  assert.equal(product.sku_matrix[0].specs.color_name_cn, '棕色');
  assert.equal(product.sku_matrix[0].specs.size_name_cn, '34');
  assert.equal(product.sku_matrix[0].price.amount, 171, '有平台加补到手价 subPrice 时应优先用 171');
  assert.equal(product.sku_matrix[1].price.amount, 218, '无 subPrice 时回退 priceText 218');
  assert.equal(product.sku_matrix[0].stock_quantity, 50);
  assert.equal(product.global_data.images[0], 'https://img.alicdn.com/imgextra/i2/125005921/O1CN01fb0g6K1tbsBLNzmSv_!!125005921.jpg', '应剥离 _760x760q30.jpg_.webp 拿到原图');
  assert.equal(product.global_data.images[1], 'https://gw.alicdn.com/imgextra/O1CN01SPl94XKwyzH2vHAO_!!125005921-0-picasso.jpg', '应剥离 _q50.jpg_.webp 拿到原图');
  assert.equal(product.sku_matrix[0].sku_image_url, 'https://gw.alicdn.com/bao/uploaded/i3/125005921/O1CN01EDGtSg1tbsBPjmvtt_!!125005921.jpg', '应剥离 _.webp 尾缀');

  // 端到端通过 collect.js checkCapture 核验
  const checked = checkCapture({
    pageUrl: 'https://item.taobao.com/item.htm?id=958401094519',
    bridgeUrl: 'https://item.taobao.com/item.htm?id=958401094519',
    rawMarketplace: { taobaoIceDetail: iceDetail },
  }, '958401094519', 'taobao');
  assert.equal(checked.offerId, '958401094519');
  assert.equal(checked.product.sku_matrix.length, 2);
});

test('M34-4: donor-marketplace-normalizer accepts mobile.pinduoduo.com/goods.html without throwing 来源商品网址无效', () => {
  require('../extensions/ss-erp/shared/contracts/source-product-capture-v2.js');
  require('../extensions/ss-erp/shared/collectors/source-product-core.js');
  require('../extensions/ss-erp/shared/collectors/donor-marketplace-normalizer.js');
  const donor = globalThis.SS_ERP_DONOR_MARKETPLACE_CAPTURE;
  const out = donor.normalizePdd({
    url: 'https://mobile.pinduoduo.com/goods.html?goods_id=899637091730',
    host: 'mobile.pinduoduo.com',
    documentTitle: '拼多多',
    sources: [{
      goods: {
        goodsID: 899637091730,
        goodsName: '秋款多巴胺木耳边袜子短袜',
        minGroupPrice: 166,
        topGallery: [{ url: 'https://img.pddpic.com/a.jpeg' }],
        skus: [{ skuId: 1854351157921, groupPrice: 758, quantity: 1000, thumbUrl: 'https://img.pddpic.com/t.jpeg', specs: [{ spec_key: '颜色', spec_value: '10双装' }] }],
      },
    }],
  });
  assert.ok(out && out.title, 'mobile.pinduoduo.com/goods.html 必须正常放行并解析，不能报 来源商品网址无效');
});
