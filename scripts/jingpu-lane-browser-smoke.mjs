// 精铺上架通道入口的浏览器冒烟（本地夹具，不联网、不产生费用、不写 Ozon/ERP）。
//
// Chromium 按 manifest 加载 extensions/ss-erp，1688 商品页是拦截的夹具页面。证明：
//   - 1688 商品页上出现「精铺上架」标签，皮肤变量来自 shared/ui/tokens.css；
//   - 宿主页脚本模拟的点击打不开；真实点击后，同页全屏 iframe 打开 lanes/jingpu/workbench.html；
//   - 通道页面经入口认出商品；「开始」后第 1 阶段经 page-bridge 采集，页面上别的商品的 SKU 不会混进来，
//     停在「确认 SKU」；没读到进价的 SKU 不填进价不能确认，填上后确认，停在「类目」；
//   - 确认 SKU 时列出页面上的 1688 详情图，默认都不勾（P3e）：真实点击勾选，勾满 6 张后别的不能再勾，勾掉一张又能勾；
//     确认被拒（没填进价）后勾选还在；确认后勾的图按页面上的顺序进了第 2 阶段的产出，交给第 6b 阶段翻译（这里不调用阿里云）；
//   - 类目阶段向后台读 Ozon 类目树的消息通过了后台的消息来源校验（没有凭据，后台在联网前报错），页面显示类目搜索；
//   - 转存图片、同步上架结果的两条消息（P4a）通过了消息来源校验，到了后台的设备授权检查（没有配对 ERP 设备，联网前报错）；
//   - 「设置 → 直连密钥」默认收起，标题上写着哪几处没填；真实点击展开、输入后保存阿里云 Key（存进本机存储）、Ozon 店铺和
//     生图服务（经后台写入，不联网），存过的 Key 不回显；
//   - 页面里的「关闭」收起 iframe，标签回来；
//   - 原来的「工作台」入口照常存在（两个入口互不影响）；
//   - 审核的编辑表（裙子夹具的审核草稿）：16 行、默认价格，真实点击和输入改价格、在对话框里改标题、勾掉一行后确认，
//     交出去的内容带着这些修改。
//
// 用法：node scripts/jingpu-lane-browser-smoke.mjs [--screenshot <png 路径>]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { centerOf, until, withLoadedExtensionBrowser } from './extension-browser-fixture.mjs';
import { reviewed } from './jingpu-lane-publish-fixtures.mjs';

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
// 商品详情里的 7 张图（adapter 从 #detail 里取，宽高按真实详情图写）。浏览器把所有域名都解析失败，图片加载不出来，不联网
const DETAIL_IMAGES = [1, 2, 3, 4, 5, 6, 7].map((n) => `https://cbu01.alicdn.com/img/ibank/O1CN01smokeDetail${n}_!!2200000000000-0-cib.jpg`);
// 1×1 的 PNG，交给后台转存时不用下载
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>夹具收纳盒 - 1688</title>
  <script>window.__INIT_DATA__=${JSON.stringify(ownData)};</script>
  <script>window.__RECOMMEND__=${JSON.stringify(foreignData)};</script></head>
  <body style="margin:0;min-height:100vh;background:linear-gradient(120deg,#ffd9a8,#9fd3ff 55%,#ffc0d9)">
  <main><h1 class="title-text">夹具收纳盒</h1><div class="price">12.80</div>
  <div id="detail">${DETAIL_IMAGES.map((url) => `<img src="${url}" width="750" height="1000" alt="" style="width:60px;height:80px">`).join('')}</div>
  </main></body></html>`;

async function route(url) {
  return url.href === PAGE_URL ? { body: html, type: 'text/html' } : null;
}

await withLoadedExtensionBrowser({ route, interceptPatterns: ['https://detail.1688.com/*'] }, async (page) => {
  const { evaluate, cdp } = page;
  const extensionId = await page.extensionId();
  const lanePageUrl = `chrome-extension://${extensionId}/${LANE_PAGE}`;
  const tab = 'document.getElementById("ss-erp-jingpu-tab")';
  const frame = 'document.getElementById("ss-erp-jingpu-frame")';
  // 夹具用 --headless=new 起浏览器：--window-size 是整个窗口的大小，里面还有浏览器自己的界面（这台 Windows 上实测宽 18、
  // 高 152），网页区域只有 1422×848，而夹具把视口模拟成 1440×1000。通道页面是跨进程的 iframe，落在 848 以下的鼠标事件
  // 送不到它（P3e 加了详情图后「确认」按钮的中心在 y≈876）。先把窗口的网页区域调成和模拟的视口一样大。
  const { windowId } = await page.send('Browser.getWindowForTarget');
  const [viewWidth, viewHeight] = await evaluate('[innerWidth, innerHeight]');
  await cdp.send('Browser.setContentsSize', { windowId, width: viewWidth, height: viewHeight });
  await page.navigate(PAGE_URL);

  // 1. 标签出现，皮肤变量由 manifest 注入
  await until(() => evaluate(centerOf('#ss-erp-jingpu-tab')), '「精铺上架」标签');
  assert.equal(await evaluate(`${tab}.textContent`), '精铺上架');
  assert.equal(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--ss-brand").trim()'), '#18181b',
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
  const inFrame = async (expression) => (await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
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
  await until(() => inFrame('document.getElementById("jingpu-product").textContent === "1688 #990499606077"'
    + ' && !document.getElementById("jingpu-start").disabled'), 'lane page knows the product');
  // P4c：验证顶栏 4 步进度条与图片处理模式 3 选 1 持久化
  assert.equal(await inFrame('document.querySelectorAll("#jingpu-stepper li").length'), 4, '顶栏 4 步进度条');
  await pressInFrame('#jingpu-image-mode label:nth-child(2)', 'image mode ai-main-translate');
  await until(() => inFrame(`chrome.storage.local.get('ss-erp:jingpu:image-mode:v1').then((s) => s['ss-erp:jingpu:image-mode:v1']?.mode === 'ai-main-translate')`),
    'image mode persisted');
  await pressInFrame('#jingpu-start', 'start button');
  await until(() => inFrame('document.querySelectorAll("#jingpu-sku-rows tr").length === 4'), 'SKU choices shown', 30_000);
  assert.deepEqual(await inFrame(`[...document.querySelectorAll('#jingpu-sku-rows tr')].map((row) =>
    [...row.cells].slice(2, 5).map((cell) => cell.querySelector('input') ? '填进价' : cell.textContent))`),
  [['红色', 'M', '12.80'], ['红色', 'L', '12.80'], ['蓝色', 'M', '13.50'], ['蓝色', 'L', '填进价']], '只有本商品的 4 个 SKU');
  assert.equal(await inFrame('document.getElementById("jingpu-sku-translate")'), null, 'P4c 已移除确认 SKU 里的详情图盲勾区');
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
  // P4c：点击「查看过程」弹窗能看到完整 9 阶段明细并可关闭
  await pressInFrame('#jingpu-process-btn', 'open process modal');
  await until(() => inFrame('document.getElementById("jingpu-process-dialog").open'), 'process dialog open');
  assert.equal(await inFrame('document.querySelectorAll("#jingpu-stages li").length'), 10, '10 个阶段明细（含 6a/6b）');
  await pressInFrame('#jingpu-process-close', 'close process modal');
  await until(() => inFrame('!document.getElementById("jingpu-process-dialog").open'), 'process dialog closed');
  // Service Worker 后台异步上架队列：点击「后台队列」弹窗能正常读回空队列并关闭，且 SW 已成功加载队列模块
  await pressInFrame('#jingpu-queue-btn', 'open upload queue modal');
  await until(() => inFrame('document.getElementById("jingpu-queue-dialog").open'), 'queue dialog open');
  assert.deepEqual(
    await inFrame(`chrome.runtime.sendMessage({ type: 'ss-erp:jingpu-upload-queue-read', payload: {} })`),
    { ok: true, result: { schemaVersion: 1, jobs: [], activeCount: 0, alarmActive: false } },
    '后台上架队列在 Service Worker 内应已加载并可读',
  );
  await pressInFrame('#jingpu-queue-close', 'close upload queue modal');
  await until(() => inFrame('!document.getElementById("jingpu-queue-dialog").open'), 'queue dialog closed');
  // P4a：转存图片和同步上架结果的消息经消息来源校验到了后台（转存模块已加载），停在设备授权检查：浏览器里没有配对 ERP 设备，
  //   报「设备未配对」，不联网。转存给的是 1×1 的 PNG 数据，不用下载
  const sendFromLane = (type, payload) => inFrame(`chrome.runtime.sendMessage(${JSON.stringify({ type, payload })})`);
  assert.deepEqual(await sendFromLane('ss-erp:direct-image-host', { b64: TINY_PNG_B64, jobId: 'smoke' }),
    { ok: true, result: { url: '', hosted: false, reason: '设备未配对' } }, '转存的消息到了后台的转存模块');
  assert.deepEqual(await sendFromLane('ss-erp:direct-erp-sync', {
    sourcePlatform: '1688', sourceProductId: '990499606077', title: 'smoke', items: [{ offerId: 'smoke-1', images: [] }],
  }), { ok: false, error: '设备未配对' }, '同步的消息到了后台的设备授权检查');

  // 7. 设置弹窗（P4c）：顶栏角标显示缺 3 项；点开弹窗保存阿里云（视觉默认关闭）、两组 Ozon 店铺（顶栏下拉可见）和生图服务
  const statusOf = (form) => inFrame(`document.querySelector('#jingpu-settings-${form} [data-status]').textContent`);
  const keyInput = (form) => `#jingpu-settings-${form} input[name="apiKey"]`;
  const typeInto = async (selector, text) => {
    await pressInFrame(selector, selector);
    await inFrame(`document.querySelector(${JSON.stringify(selector)}).select()`);
    await page.send('Input.insertText', { text });
  };
  assert.equal(await inFrame('document.getElementById("jingpu-settings-badge").textContent'), '3', '缺 3 处配置');
  await pressInFrame('#jingpu-settings-btn', 'open settings modal');
  await until(() => inFrame('document.getElementById("jingpu-settings-dialog").open'), 'settings dialog open');
  assert.deepEqual([await statusOf('ozon'), await statusOf('aliyun'), await statusOf('image')],
    ['还没填', '还没填：标题和描述用规则生成；如已配置生图服务则详情图自动兜底汉译俄', '还没填']);
  assert.match(await statusOf('erp'), /未连接 ERP/);
  await pressInFrame('[data-settings-tab="ai"]', 'switch to AI settings tab');
  await typeInto(keyInput('aliyun'), 'sk-smoke-0123456789abcdef');
  await pressInFrame('#jingpu-settings-aliyun button[type="submit"]', 'save the Aliyun key');
  await until(async () => /已保存：文案 qwen3-max（视觉默认关闭）/.test(await statusOf('aliyun')), 'Aliyun key saved with vision off by default');
  assert.deepEqual(await inFrame(`chrome.storage.local.get('ss-erp:jingpu:aliyun:v1').then((stored) => {
    const saved = stored['ss-erp:jingpu:aliyun:v1'];
    return [saved.apiKey, saved.baseUrl, saved.visionModel, saved.textModel, saved.visionEnabled, document.querySelector(${JSON.stringify(keyInput('aliyun'))}).value];
  })`), ['sk-smoke-0123456789abcdef', '', '', '', false, ''], '视觉默认关闭，Key 存下后输入框清空');
  // 保存两家 Ozon 店铺，验证多店铺列表和顶栏下拉框
  await pressInFrame('[data-settings-tab="ozon"]', 'switch to Ozon settings tab');
  await typeInto('#jingpu-settings-ozon input[name="label"]', '测试店A');
  await typeInto('#jingpu-settings-ozon input[name="clientId"]', '1234567');
  await typeInto(keyInput('ozon'), 'smoke-ozon-api-key-0123456789');
  await pressInFrame('#jingpu-settings-ozon button[type="submit"]', 'save Ozon store A');
  await until(async () => /Client-Id 1234567/.test(await statusOf('ozon')), 'Ozon store A saved');
  await typeInto('#jingpu-settings-ozon input[name="label"]', '测试店B');
  await typeInto('#jingpu-settings-ozon input[name="clientId"]', '7654321');
  await typeInto(keyInput('ozon'), 'smoke-ozon-api-key-9876543210');
  await pressInFrame('#jingpu-settings-ozon button[type="submit"]', 'save Ozon store B');
  await until(async () => /Client-Id 7654321/.test(await statusOf('ozon')), 'Ozon store B saved');
  assert.equal(await inFrame('document.querySelectorAll("#jingpu-store-menu [role=option]").length'), 2, '顶栏自定义磨砂店铺菜单列出两家店');
  await pressInFrame('[data-settings-tab="ai"]', 'switch back to AI settings tab for image service');
  await typeInto('#jingpu-settings-image input[name="baseUrl"]', 'https://images.example.test/v1');
  await typeInto(keyInput('image'), 'smoke-image-key-0123');
  await pressInFrame('#jingpu-settings-image button[type="submit"]', 'save the image service');
  await until(async () => (await statusOf('image')) === '已保存：images.example.test，模型 gpt-image-2', 'image service saved with the default model');
  assert.deepEqual(await inFrame(`['ozon', 'image'].map((form) => document.querySelector('#jingpu-settings-' + form + ' input[name="apiKey"]').value)`),
    ['', ''], '存过的 Key 不回显');
  assert.equal(await inFrame('document.getElementById("jingpu-settings-badge").hidden'), true, '三处都填了，角标隐藏');

  // 关设置弹窗后真实点击顶栏自定义磨砂店铺胶囊，核对展开与收起
  await pressInFrame('#jingpu-settings-close', 'close settings before checking store picker');
  await until(() => inFrame('!document.getElementById("jingpu-settings-dialog").open'), 'settings closed');
  await pressInFrame('#jingpu-store-trigger', 'open custom frosted store menu');
  await until(() => inFrame('!document.getElementById("jingpu-store-menu").hidden'), 'custom frosted store menu visible');
  await pressInFrame('#jingpu-store-trigger', 'close custom frosted store menu');
  await until(() => inFrame('document.getElementById("jingpu-store-menu").hidden'), 'custom frosted store menu hidden');
  await pressInFrame('#jingpu-settings-btn', 'reopen settings for P5 legacy check');
  await until(() => inFrame('document.getElementById("jingpu-settings-dialog").open'), 'settings reopened');

  // P6b：旧版工作台按钮与高级回退区已彻底移除，1688 页面仅存精铺通道入口
  assert.equal(await evaluate('document.getElementById("ss-erp-donor-workbench-trigger")'), null, 'P6b 不再挂载旧版工作台按钮');
  assert.equal(await inFrame('document.getElementById("jingpu-legacy-advanced")'), null, 'P6b 设置页不再保留旧版工作台回退区');
  await pressInFrame('#jingpu-settings-close', 'close settings');
  await until(() => inFrame('!document.getElementById("jingpu-settings-dialog").open'), 'settings closed');
  await pressInFrame('#jingpu-close', 'close lane overlay');
  await until(() => evaluate(`${frame}.hidden && ${tab}.getClientRects().length > 0`), 'default jingpu tab visible');

  // 10. 审核的编辑表（第 7 阶段）：浏览器里没有真实的 Ozon 凭据，流程走不到审核，所以单独打开通道页面，
  //    用裙子夹具的审核草稿（scripts/jingpu-lane-publish-fixtures.mjs）画出编辑表，真实点击、输入后确认
  //    通道页面在新的标签页里单独打开（不嵌在商品页里时页面只提示、不连商品页），经它自己的调试会话求值和点击
  const { prepared } = await reviewed('skirt');
  const { targetId: reviewTarget } = await cdp.send('Target.createTarget', { url: lanePageUrl });
  const { sessionId: reviewSession } = await cdp.send('Target.attachToTarget', { targetId: reviewTarget, flatten: true });
  const inReview = async (expression) => (await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, reviewSession)).result.value;
  await until(() => inReview('document.readyState === "complete" && /请在 1688 商品页上/.test(document.getElementById("jingpu-notice").textContent)'), 'lane page alone');
  await inReview(`(async () => {
    const { createReviewView } = await import('./review-view.js');
    const $ = (id) => document.getElementById('jingpu-review' + id);
    window.reviewConfirmed = [];
    createReviewView({
      ui: { section: $(''), summary: $('-summary'), issues: $('-issues'), issuesBox: $('-issues-box'), issuesTitle: $('-issues-title'),
        editor: $('-editor'), gallery: $('-gallery'), stock: $('-stock'), warehouse: $('-warehouse'),
        dialog: $('-text'), dialogTitle: $('-text-title'), dialogValue: $('-text-value'), dialogSave: $('-text-save'), confirm: $('-confirm') },
      confirm: (value) => window.reviewConfirmed.push(value),
      report: (text) => { document.getElementById('jingpu-notice').textContent = text; },
    }).render({ lock: null, stages: { review: { status: 'waiting', attempts: 1, prepared: ${JSON.stringify(prepared)} } } });
  })()`);
  const rows = '#jingpu-review-editor .editor-table-body tbody tr';
  await until(() => inReview(`document.querySelectorAll(${JSON.stringify(rows)}).length === 16`), 'editor rows');
  assert.match(await inReview('document.getElementById("jingpu-review-summary").textContent'), /一张卡，16 个货号，默认上传 16 个/);
  const cell = (row, field) => `${rows}:nth-child(${row}) [data-field-key=${JSON.stringify(field)}]`;
  const reviewInput = (method, params) => cdp.send(method, params, reviewSession);
  // 编辑表很宽：先把元素滚进视口，再用真实鼠标点。左边 6 列是冻结列（共约 460px），横向居中会让后面的格子
  // 正好压在冻结的图片列底下，所以滚到右边缘；点之前确认鼠标落点上就是这个元素，不是盖在上面的别的格子
  const press = async (selector, label) => {
    await inReview(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', inline: 'end' })`);
    const point = await until(() => inReview(centerOf(selector)), `clickable ${label}`);
    const hit = await inReview(`(() => { const node = document.elementFromPoint(${point.x}, ${point.y});
      return document.querySelector(${JSON.stringify(selector)}).contains(node) || String(node && node.className); })()`);
    assert.equal(hit, true, `${label} 被盖住了，落点上是 ${hit}`);
    await reviewInput('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await reviewInput('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  await reviewInput('Page.bringToFront', {});
  assert.equal(await inReview(`document.querySelector(${JSON.stringify(cell(1, '价格，CNY'))}).value`), '96.00');
  // 改第 1 行的价格：点进输入框、全选后输入
  await press(cell(1, '价格，CNY'), 'price cell');
  await inReview(`document.querySelector(${JSON.stringify(cell(1, '价格，CNY'))}).select()`);
  await reviewInput('Input.insertText', { text: '99.5' });
  // 第 2 行的标题在对话框里改
  await press(`${rows}:nth-child(2) [data-editor-field-key="标题"] .editor-cell-preview`, 'title preview');
  await until(() => inReview('document.getElementById("jingpu-review-text").open'), 'title dialog');
  await inReview('document.getElementById("jingpu-review-text-value").select()');
  await reviewInput('Input.insertText', { text: 'Юбка женская мини' });
  await press('#jingpu-review-text-save', 'save title');
  // 勾掉最后一行
  // 对话框关上之前页面其余部分不可点：等它关上、新标题画进表格再点下一处
  //    （新标题短，重画后这一格是输入框，不再是预览按钮）
  await until(() => inReview(`!document.getElementById("jingpu-review-text").open
    && document.querySelector(${JSON.stringify(cell(2, '标题'))})?.value === "Юбка женская мини"`), 'title saved');
  await press(`${rows}:nth-child(16) .editor-row-upload-checkbox`, 'upload checkbox');
  await until(() => inReview(`document.querySelector(${JSON.stringify(`${rows}:nth-child(16)`)}).classList.contains('is-upload-disabled')`), 'row 16 unticked');
  // P4c：点右侧画廊第 1 个货号标签切回第 1 个货号，再把它的第 1 张图往右移一格，确认后交出的图片顺序跟着变
  await press('#jingpu-review-gallery .jingpu-gallery-offer:nth-child(1)', 'switch gallery back to offer 1');
  await until(() => inReview(`document.querySelector('#jingpu-review-gallery .jingpu-gallery-offer:nth-child(1)').classList.contains('is-active')`), 'offer 1 active');
  const firstTwoBefore = await inReview(`[...document.querySelectorAll('#jingpu-review-gallery .jingpu-gallery-thumb img')].slice(0, 2).map((img) => img.getAttribute('src'))`);
  assert.equal(firstTwoBefore.length, 2, '右侧画廊应渲染当前货号的缩略图');
  await press('#jingpu-review-gallery .jingpu-gallery-card:nth-child(1) .jingpu-gallery-ops button:nth-child(2)', 'move image 1 right');
  await until(async () => (await inReview(`document.querySelector('#jingpu-review-gallery .jingpu-gallery-card:nth-child(1) img').getAttribute('src')`)) === firstTwoBefore[1],
    'gallery image reordered');
  if (SCREENSHOT) {
    const { data } = await reviewInput('Page.captureScreenshot', { format: 'png' });
    writeFileSync(SCREENSHOT.replace(/\.png$/u, '-review.png'), Buffer.from(data, 'base64'));
  }
  await press('#jingpu-review-confirm', 'confirm review');
  const value = await until(() => inReview('window.reviewConfirmed[0]'), 'review confirmed');
  assert.deepEqual([value.items[0].price, value.items[1].name, value.items[15].upload, value.items[14].upload, value.stock, value.warehouseId],
    ['99.5', 'Юбка женская мини', false, true, 10, 77]);
  assert.deepEqual(value.items[0].images.slice(0, 2), [firstTwoBefore[1], firstTwoBefore[0]], '画廊调序后的图片顺序交给上传');
  assert.deepEqual(page.pageErrors.filter((error) => error.includes('lanes/jingpu/')), [], '通道脚本不应报错');
  console.log(JSON.stringify({ ok: true, scope: 'LOADED_EXTENSION_LOCAL_FIXTURE', extensionId, lanePage: LANE_PAGE,
    otherPageErrors: page.pageErrors.length }));
});
