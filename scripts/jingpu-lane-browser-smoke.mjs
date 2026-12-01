// 精铺上架通道入口的浏览器冒烟（本地夹具，不联网、不产生费用、不写 Ozon/ERP）。
//
// Chromium 按 manifest 加载 extensions/ss-erp，1688 商品页是拦截的夹具页面。证明：
//   - 1688 商品页上出现「精铺上架」标签，皮肤变量来自 shared/ui/tokens.css；
//   - 宿主页脚本模拟的点击打不开；真实点击后，同页全屏 iframe 打开 lanes/jingpu/workbench.html；
//   - 通道页面经入口认出商品；「开始」后第 1 阶段经 page-bridge 采集，页面上别的商品的 SKU 不会混进来，
//     停在「确认 SKU」；没读到进价的 SKU 不填进价不能确认，填上后确认，停在「类目」；
//   - 类目阶段向后台读 Ozon 类目树的消息通过了后台的消息来源校验（没有凭据，后台在联网前报错），页面显示类目搜索；
//   - 页面里的「关闭」收起 iframe，标签回来；
//   - 原来的「工作台」入口照常存在（两个入口互不影响）。
//
// 用法：node scripts/jingpu-lane-browser-smoke.mjs [--screenshot <png 路径>]
import assert from 'node:assert/strict';
import { centerOf, until, withLoadedExtensionBrowser } from './extension-browser-fixture.mjs';

const PAGE_URL = 'https://detail.1688.com/offer/990499606077.html';
const LANE_PAGE = 'lanes/jingpu/workbench.html';
const SCREENSHOT = process.argv.includes('--screenshot') ? process.argv[process.argv.indexOf('--screenshot') + 1] : '';

// 页面数据：本商品 2 色 × 2 码（蓝色/L 没有价格），另有推荐位里别的商品的 SKU，采集不应该用到它
const skuModel = (entries) => ({
  skuProps: [{ prop: '颜色', value: [...new Set(entries.map(([colour]) => colour))].map((name) => ({ name })) },
    { prop: '尺码', value: [...new Set(entries.map(([, size]) => size))].map((name) => ({ name })) }],
  skuInfoMap: Object.fromEntries(entries.map(([colour, size, price, skuId]) => [`${colour}&gt;${size}`,
    { specAttrs: `${colour}&gt;${size}`, skuId, canBookCount: 50, ...(price ? { price } : {}) }])),
});
const ownData = { offerId: 990499606077, skuModel: skuModel([
  ['红色', 'M', '12.80', 'fixture-red-m'], ['红色', 'L', '12.80', 'fixture-red-l'],
  ['蓝色', 'M', '13.50', 'fixture-blue-m'], ['蓝色', 'L', '', 'fixture-blue-l']]) };
const foreignData = { offerId: 700000000001, skuModel: skuModel([['别家红色', '别家XL', '1.00', 'foreign-sku']]) };
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>夹具收纳盒 - 1688</title>
  <script>window.__INIT_DATA__=${JSON.stringify(ownData)};</script>
  <script>window.__RECOMMEND__=${JSON.stringify(foreignData)};</script></head>
  <body style="margin:0;min-height:100vh;background:linear-gradient(120deg,#ffd9a8,#9fd3ff 55%,#ffc0d9)">
  <main><h1 class="title-text">夹具收纳盒</h1><div class="price">12.80</div></main></body></html>`;

async function route(url) {
  return url.href === PAGE_URL ? { body: html, type: 'text/html' } : null;
}

await withLoadedExtensionBrowser({ route, interceptPatterns: ['https://detail.1688.com/*'] }, async (page) => {
  const { evaluate, cdp } = page;
  const extensionId = await page.extensionId();
  const lanePageUrl = `chrome-extension://${extensionId}/${LANE_PAGE}`;
  const tab = 'document.getElementById("ss-erp-jingpu-tab")';
  const frame = 'document.getElementById("ss-erp-jingpu-frame")';
  await page.navigate(PAGE_URL);

  // 1. 标签出现，皮肤变量由 manifest 注入
  await until(() => evaluate(centerOf('#ss-erp-jingpu-tab')), '「精铺上架」标签');
  assert.equal(await evaluate(`${tab}.textContent`), '精铺上架');
  assert.equal(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--ss-brand").trim()'), '#6654f5',
    '皮肤变量来自 shared/ui/tokens.css');

  // 2. 宿主页脚本模拟的点击打不开：点击处理是同步的，click() 返回时就能看到结果
  assert.equal(await evaluate(`(() => { ${tab}.click(); return !!${frame}; })()`), false, '模拟点击不应打开页面');

  // 3. 真实点击：同页全屏 iframe 打开通道页面，标签收起
  await page.clickAt(centerOf('#ss-erp-jingpu-tab'), 'jingpu tab');
  await until(() => evaluate(`!!${frame} && ${frame}.src === ${JSON.stringify(lanePageUrl)} && !${frame}.hidden`), 'lane frame open');
  assert.equal(await evaluate(`${tab}.getClientRects().length`), 0, '页面打开期间标签收起');
  assert.deepEqual(await evaluate(`(() => { const rect = ${frame}.getBoundingClientRect();
    return [Math.round(rect.width) === innerWidth, Math.round(rect.height) === innerHeight]; })()`), [true, true], 'iframe 覆盖整个视口');

  // 进入 iframe 的执行环境，确认加载的是通道页面本身
  const target = await until(async () => ((await cdp.send('Target.getTargets')).targetInfos || [])
    .find((item) => item.type === 'iframe' && item.url === lanePageUrl), 'lane frame target');
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const inFrame = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result.value;
  const closeButton = 'document.getElementById("jingpu-close")';
  await until(() => inFrame(`document.readyState === "complete" && !!${closeButton} && !${closeButton}.hidden`), 'lane page ready');
  assert.equal(await inFrame('document.title'), '精铺上架');

  // iframe 里的真实点击：iframe 在视口原点，元素在 iframe 里的坐标就是页面坐标。
  // iframe 是跨进程的，刚显示时浏览器可能还没有它的命中区域，这时鼠标事件落到外层页面、元素收不到：
  // 先移动鼠标，等元素进入悬停状态（说明事件已经能送到 iframe），再按下。
  const pressInFrame = async (selector, label) => {
    const node = `document.querySelector(${JSON.stringify(selector)})`;
    await inFrame(`${node}.scrollIntoView({ block: 'center' })`);
    const point = await inFrame(`(() => { const rect = ${node}.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; })()`);
    await until(async () => {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      return inFrame(`${node}.matches(':hover')`);
    }, `${label} receives the pointer`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  const notice = () => inFrame('document.getElementById("jingpu-notice").textContent');
  const stageStatus = (id) => inFrame(`[...document.querySelectorAll('.jingpu-stage')][${['collect', 'sku', 'category'].indexOf(id)}].className`);

  // 4. 通道页面通过入口认出商品；「开始」后采集，只用本商品的数据，停在「确认 SKU」
  await until(() => inFrame('document.getElementById("jingpu-product").textContent === "1688 商品 990499606077"'
    + ' && !document.getElementById("jingpu-start").disabled'), 'lane page knows the product');
  await pressInFrame('#jingpu-start', 'start button');
  await until(() => inFrame('document.querySelectorAll("#jingpu-sku-rows tr").length === 4'), 'SKU choices shown', 30_000);
  assert.deepEqual(await inFrame(`[...document.querySelectorAll('#jingpu-sku-rows tr')].map((row) =>
    [...row.cells].slice(2, 5).map((cell) => cell.querySelector('input') ? '填进价' : cell.textContent))`),
  [['红色', 'M', '12.80'], ['红色', 'L', '12.80'], ['蓝色', 'M', '13.50'], ['蓝色', 'L', '填进价']], '只有本商品的 4 个 SKU');
  assert.match(await stageStatus('collect'), /is-done/);
  assert.match(await stageStatus('sku'), /is-waiting/);
  if (SCREENSHOT) await page.screenshot(SCREENSHOT);

  // 5. 没填进价不能确认；填上后确认，流程停在「类目」
  await pressInFrame('#jingpu-sku-confirm', 'confirm button');
  await until(async () => /没有读到进价/.test(await notice()), 'missing cost is refused');
  await pressInFrame('#jingpu-sku-rows input.jingpu-price', 'price input');
  await page.send('Input.insertText', { text: '13.20' });
  await pressInFrame('#jingpu-sku-confirm', 'confirm button');
  await until(async () => /is-waiting/.test(await stageStatus('category')), 'stops at the category stage');
  // 类目树的请求经后台的消息来源校验到了直连客户端（被拦时报「不允许的扩展消息来源」）；
  // 浏览器里没有 Ozon 凭据，客户端在发请求前就报错，不联网
  assert.match(await notice(), /尚未配置 Ozon 直连凭据/);
  assert.match(await stageStatus('sku'), /is-done/);
  assert.equal(await inFrame('document.getElementById("jingpu-sku").hidden'), true);
  assert.deepEqual(await inFrame(`[document.getElementById("jingpu-category").hidden,
    document.getElementById("jingpu-category-empty").hidden]`), [false, false], '没有候选时显示类目搜索');

  // 6. 页面里的「关闭」
  await pressInFrame('#jingpu-close', 'close button');
  await until(() => evaluate(`${frame}.hidden && ${tab}.getClientRects().length > 0`), 'lane frame closed and tab back');

  // 7. 原来的「工作台」入口照常存在
  await until(() => evaluate('!!document.getElementById("ss-erp-donor-workbench-trigger")'), '原「工作台」入口仍在');
  assert.deepEqual(page.pageErrors.filter((error) => error.includes('lanes/jingpu/')), [], '通道脚本不应报错');
  console.log(JSON.stringify({ ok: true, scope: 'LOADED_EXTENSION_LOCAL_FIXTURE', extensionId, lanePage: LANE_PAGE,
    otherPageErrors: page.pageErrors.length }));
});
