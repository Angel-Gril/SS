// M35 + M33 抽屉重构 RED -> GREEN 测试：
//   1. M33 UX 重构：融入现有 SS_ERP_DOCK 统一悬浮胶囊，右侧滑出 360px 筛选与批量抽屉 + 一键快捷筛选胶囊 + 仅激活态极简底角状态胶囊
//   2. M35 方案 C（L3 本地主力）：纯 JS MD5 + MTOP 签名 + DNR 动态改头规则 + 1688 两步图搜解析 + Ozon 实时净毛利测算 + 遇登录/滑块/429 立即停下不重试
//   3. M35 接线契约：service-worker.js 先查 ERP L1/L2 缓存/商用 API，未命中再走本地 L3 MTOP 并异步回写 L1 共享缓存；Ozon 列表卡片与详情面板均支持「搜1688核价」浮窗
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

test('M35-1: pure-JS MD5 and Alibaba MTOP signing match RFC 1321 and standard MTOP sign format', () => {
  const mod = require('../extensions/ss-erp/shared/source-search/mtop-image-search.js');
  assert.equal(mod.md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(mod.md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(mod.md5Hex('message digest'), 'f96b697d7cb7938d525a2f31aaf161d0');

  const signed = mod.signMtopRequest('tok123_1700000000000', 1700000000123, '12574478', '{"a":1}');
  assert.equal(signed.token, 'tok123');
  assert.equal(signed.sign, mod.md5Hex('tok123&1700000000123&12574478&{"a":1}'));
});

test('M35-2: parse1688ImageSearchOffers and estimateOzonQuickMargin normalize offers and compute margin accurately', () => {
  const mod = require('../extensions/ss-erp/shared/source-search/mtop-image-search.js');
  const raw = {
    data: {
      offerList: [
        {
          id: 758327979016,
          information: { subject: '跨境自动宠物喂食器二合一猫碗' },
          tradePrice: { offerPrice: { valueString: '10.88' } },
          tradeQuantity: { quantityBegin: 2, gmvValue: { integer: 3500 } },
          company: { name: '义乌市萌宠源头工厂' },
          image: { imgUrl: 'https://cbu01.alicdn.com/img/ibank/test1.jpg' },
        },
        {
          offerId: '993705843994',
          subject: '大容量运动水杯680ml',
          price: '6.50',
          moq: 3,
          shopName: '永康杯业',
          imgUrl: '//cbu01.alicdn.com/img/ibank/test2.jpg',
        },
      ],
    },
  };

  const offers = mod.parse1688ImageSearchOffers(raw);
  assert.equal(offers.length, 2);
  assert.equal(offers[0].offerId, '758327979016');
  assert.equal(offers[0].priceCny, 10.88);
  assert.equal(offers[0].minOrderQty, 2);
  assert.equal(offers[0].shopName, '义乌市萌宠源头工厂');
  assert.equal(offers[0].detailUrl, 'https://detail.1688.com/offer/758327979016.html');
  assert.equal(offers[1].imageUrl, 'https://cbu01.alicdn.com/img/ibank/test2.jpg');

  const margin = mod.estimateOzonQuickMargin({
    ozonPriceRub: 1000,
    costCny: 20,
    rubPerCny: 12.5, // 1000 RUB = 80 CNY
    commissionRate: 0.22,
    logisticsCny: 18,
  });
  assert.equal(margin.revenueCny, 80);
  assert.equal(margin.profitCny, 24.4);
  assert.equal(margin.marginPct, 30.5);
});

test('M35-3: search1688ByImageLocal runs 2-step MTOP upload + offer query and halts cleanly on captcha/login without retry', async () => {
  const mod = require('../extensions/ss-erp/shared/source-search/mtop-image-search.js');

  // 1. 正常 2 步成功
  const calls = [];
  const resOk = await mod.search1688ByImageLocal({
    imageUrl: 'https://cdn1.ozone.ru/s3/multimedia-1/sample.jpg',
    imageBase64: 'ZmFrZQ==',
    readCookieToken: async () => 'abc123_1700000000',
    ensureDnrRules: async () => true,
    fetcher: async (url) => {
      calls.push(url);
      if (url.includes('mtop.1688.imageservice.putimage')) {
        return { ok: true, status: 200, json: async () => ({ ret: ['SUCCESS::调用成功'], data: { imageId: 'IMG_998877' } }) };
      }
      if (url.includes('imageSearchOfferResultViewService')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              offerList: [{ id: 1234567890, information: { subject: '同款保温杯' }, tradePrice: { offerPrice: { valueString: '15.5' } }, company: { name: '源头厂' }, image: { imgUrl: 'https://cbu01.alicdn.com/a.jpg' } }],
            },
          }),
        };
      }
      throw new Error('unexpected url ' + url);
    },
  });
  assert.equal(resOk.ok, true);
  assert.equal(resOk.provider, 'local_mtop');
  assert.equal(resOk.items.length, 1);
  assert.equal(resOk.items[0].priceCny, 15.5);
  assert.equal(calls.length, 2);

  // 2. 遇霸下滑块风控 RGV587_ERROR 必须立刻停止并给滑块/登录引导，绝不自动重试
  let captchaCalls = 0;
  const resCaptcha = await mod.search1688ByImageLocal({
    imageUrl: 'https://cdn1.ozone.ru/s3/multimedia-1/sample2.jpg',
    imageBase64: 'ZmFrZQ==',
    readCookieToken: async () => 'abc123_1700000000',
    ensureDnrRules: async () => true,
    fetcher: async () => {
      captchaCalls += 1;
      return { ok: true, status: 200, json: async () => ({ ret: ['RGV587_ERROR::SM::哎哟喂,被挤爆啦'], data: { url: 'https://s.1688.com/punish' } }) };
    },
  });
  assert.equal(resCaptcha.ok, false);
  assert.equal(resCaptcha.captchaRequired, true);
  assert.equal(captchaCalls, 1, '遇滑块风控绝不可自动重试');

  // 3. 本地无 _m_h5_tk Cookie 时明确返回 loginRequired，不发无意义请求
  let noCookieCalls = 0;
  const resNoCookie = await mod.search1688ByImageLocal({
    imageUrl: 'https://cdn1.ozone.ru/s3/multimedia-1/sample3.jpg',
    imageBase64: 'ZmFrZQ==',
    readCookieToken: async () => '',
    ensureDnrRules: async () => true,
    fetcher: async () => { noCookieCalls += 1; return { ok: true, status: 200, json: async () => ({}) }; },
  });
  assert.equal(resNoCookie.ok, false);
  assert.equal(resNoCookie.loginRequired, true);
  assert.equal(noCookieCalls, 0);
});

test('M35-4: M33 unified SS_ERP_DOCK right drawer UX + M35 source-image-search wiring in extension & server', () => {
  const overlay = fs.readFileSync('extensions/ss-erp/content/ozon-list-overlay.js', 'utf8');
  const policy = fs.readFileSync('extensions/ss-erp/shared/message-security/runtime-message-policy.js', 'utf8');
  const sw = fs.readFileSync('extensions/ss-erp/background/service-worker.js', 'utf8');
  const serverRoute = fs.readFileSync('apps/server/src/routes/extension-device.ts', 'utf8');

  assert.ok(overlay.includes('filter-batch-drawer'), 'M33 筛选与批量应融入统一悬浮胶囊 SS_ERP_DOCK');
  assert.ok(overlay.includes('ss-erp-ozon-filter-pill'), '常态零遮挡，仅筛选/勾选激活时显示极简底角状态胶囊');
  assert.ok(overlay.includes('data-preset='), '抽屉应提供一键快捷筛选标签（评分≥4.5 / 蓝海 / 热销等）');
  assert.ok(overlay.includes('source-image-search'), 'Ozon 列表卡片应支持一键「搜1688核价」浮窗');
  assert.ok(policy.includes('ss-erp:ozon-source-image-search'), '消息白名单应放行 ss-erp:ozon-source-image-search');
  assert.ok(sw.includes('ss-erp:ozon-source-image-search'), 'service-worker 应处理 ss-erp:ozon-source-image-search（L1/L2 -> L3 -> 回写 L1）');
  assert.ok(serverRoute.includes('/source-image-search'), 'ERP 服务端应提供 /source-image-search 统一缓存与商用 API 槽位');
});
