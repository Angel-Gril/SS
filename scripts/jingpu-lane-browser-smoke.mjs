// 精铺上架通道入口的浏览器冒烟（本地夹具，不联网、不产生费用、不写 Ozon/ERP）。
//
// Chromium 按 manifest 加载 extensions/ss-erp，1688 商品页是拦截的夹具页面。证明：
//   - 1688 商品页上出现「精铺上架」标签，皮肤变量来自 shared/ui/tokens.css；
//   - 宿主页脚本模拟的点击打不开；真实点击后，同页全屏 iframe 打开 lanes/jingpu/workbench.html；
//   - 页面里的「关闭」收起 iframe，标签回来；
//   - 原来的「工作台」入口照常存在（两个入口互不影响）。
//
// 用法：node scripts/jingpu-lane-browser-smoke.mjs [--screenshot <png 路径>]
import assert from 'node:assert/strict';
import { centerOf, until, withLoadedExtensionBrowser } from './extension-browser-fixture.mjs';

const PAGE_URL = 'https://detail.1688.com/offer/990499606077.html';
const LANE_PAGE = 'lanes/jingpu/workbench.html';
const SCREENSHOT = process.argv.includes('--screenshot') ? process.argv[process.argv.indexOf('--screenshot') + 1] : '';

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>夹具收纳盒 - 1688</title></head>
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
  if (SCREENSHOT) await page.screenshot(SCREENSHOT);

  // 4. 页面里的「关闭」：iframe 在视口原点，按钮在 iframe 里的坐标就是页面坐标。
  //    iframe 是跨进程的，刚显示时浏览器可能还没有它的命中区域，这时鼠标事件落到外层页面、按钮收不到：
  //    先移动鼠标，等按钮进入悬停状态（说明事件已经能送到 iframe），再按下。
  const point = await inFrame(`(() => { const rect = ${closeButton}.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; })()`);
  await until(async () => {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    return inFrame(`${closeButton}.matches(':hover')`);
  }, 'close button receives the pointer');
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  await until(() => evaluate(`${frame}.hidden && ${tab}.getClientRects().length > 0`), 'lane frame closed and tab back');

  // 5. 原来的「工作台」入口照常存在
  await until(() => evaluate('!!document.getElementById("ss-erp-donor-workbench-trigger")'), '原「工作台」入口仍在');
  assert.deepEqual(page.pageErrors.filter((error) => error.includes('lanes/jingpu/')), [], '通道脚本不应报错');
  console.log(JSON.stringify({ ok: true, scope: 'LOADED_EXTENSION_LOCAL_FIXTURE', extensionId, lanePage: LANE_PAGE,
    otherPageErrors: page.pageErrors.length }));
});
