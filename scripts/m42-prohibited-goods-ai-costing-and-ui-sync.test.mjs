// M42 RED -> GREEN 测试：
//   P0: 分级 Ozon 违禁品/敏货/大件风控引擎（prohibited-goods.js）+ 列表筛选/CSV 导出 + 精铺标签自动过滤与审核提示；
//   P1: M35 以图搜 1688 同款核价升级——自动剔除配件/空盒假低价并产出可信采购价、净利率与上架判定（RECOMMEND/CAUTION/SKIP）；
//   P2: ERP 系统公告与通知中心 UI 布局统一 + 顶栏喇叭/铃铛未读角标即时事件同步 + 公告全部已读接口。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { formatOzonHashtagValue } from '../extensions/ss-erp/shared/ozon/content-rating.js';

const require = createRequire(import.meta.url);

test('M42-P0-1: classifyOzonProductRisk accurately classifies BLOCK, SENSITIVE, OVERSIZE without false positives on normal goods', () => {
  const risk = require('../extensions/ss-erp/shared/ozon/prohibited-goods.js');
  assert.equal(typeof risk.classifyOzonProductRisk, 'function');

  // 1. BLOCK (红线禁售/禁运)
  const seatbelt = risk.classifyOzonProductRisk('跨境汽车安全带护肩套儿童防勒安全带固定器');
  assert.equal(seatbelt.level, 'BLOCK');
  const ruSeatbelt = risk.classifyOzonProductRisk('накладка на ремень детская адаптер ремня безопасности');
  assert.equal(ruSeatbelt.level, 'BLOCK');
  const vape = risk.classifyOzonProductRisk('电子烟烟弹 5000口');
  assert.equal(vape.level, 'BLOCK');
  const fireworks = risk.classifyOzonProductRisk('Фейерверк салют новогодний');
  assert.equal(fireworks.level, 'BLOCK');
  const medical = risk.classifyOzonProductRisk('FreeStyle Libre 血糖传感器探头');
  assert.equal(medical.level, 'BLOCK');

  // 2. SENSITIVE (敏感货提醒)
  const powerbank = risk.classifyOzonProductRisk('20000mAh 大容量充电宝 移动电源');
  assert.equal(powerbank.level, 'SENSITIVE');
  const perfume = risk.classifyOzonProductRisk('Женские духи парфюм 50мл');
  assert.equal(perfume.level, 'SENSITIVE');

  // 3. OVERSIZE (大件/易碎提醒)
  const sofa = risk.classifyOzonProductRisk('现代简约客厅布艺沙发三人位');
  assert.equal(sofa.level, 'OVERSIZE');
  const bike = risk.classifyOzonProductRisk('Горный велосипед 26 дюймов');
  assert.equal(bike.level, 'OVERSIZE');

  // 4. SAFE (零误杀正常商品：含金色/模型/厨房刀等常见词)
  for (const safeTitle of [
    '法式优雅高跟鞋2026夏季新款蝴蝶结凉鞋女',
    '水桶包包女2025秋冬新款小众女包磨砂绒斜挎小包',
    '宠物衣服秋冬狗狗衣服带帽卫衣豹纹毛绒外套',
    'Босоножки женские модель 2026 золотистые на каблуке',
    'Кухонный нож шеф-повара из нержавеющей стали',
  ]) {
    const r = risk.classifyOzonProductRisk(safeTitle);
    assert.equal(r.level, 'SAFE', `正常商品不应误判为风险品: ${safeTitle} -> ${JSON.stringify(r)}`);
  }

  // 5. Custom allow/block overrides
  const overriddenAllow = risk.classifyOzonProductRisk('现代简约客厅布艺沙发', { customAllow: ['沙发'] });
  assert.equal(overriddenAllow.level, 'SAFE');
  const overriddenBlock = risk.classifyOzonProductRisk('某自定义高危测试商品', { customBlock: ['自定义高危'] });
  assert.equal(overriddenBlock.level, 'BLOCK');
});

test('M42-P0-2: list-filter hides BLOCK items when hideProhibited=true, exports risk columns, and hashtag formatter strips BLOCK tags', () => {
  const tools = require('../extensions/ss-erp/shared/ozon/list-filter-and-export.js');
  const state = Object.assign(tools.createDefaultFilterState(), { hideProhibited: true });
  assert.equal(tools.hasActiveQuickFilter(state), true);

  const safeItem = { sku: '1001', title: 'Босоножки женские летние', priceRub: 1500 };
  const blockedItem = { sku: '1002', title: 'Накладка на ремень детская адаптер', priceRub: 500 };
  assert.equal(tools.matchesQuickFilter(safeItem, state), true);
  assert.equal(tools.matchesQuickFilter(blockedItem, state), false);

  const csv = tools.buildOzonListCsv([safeItem, blockedItem]);
  assert.ok(csv.includes('风险分级'), '导出 CSV 应包含风险分级列');
  assert.ok(csv.includes('禁售红线'), '违禁商品行应标出禁售红线');

  // Hashtag formatter must drop prohibited Russian hashtags (preventing FB_hashtag_prohibited)
  const formatted = formatOzonHashtagValue([
    'босоножки женские',
    'накладка на ремень детская',
    'заглушка ремня безопасности',
    'летняя обувь',
  ]);
  assert.ok(formatted.includes('#босоножки_женские'));
  assert.ok(formatted.includes('#летняя_обувь'));
  assert.ok(!formatted.includes('накладка_на_ремень_детская'), '必须自动过滤 Ozon 禁售标签');
  assert.ok(!formatted.includes('заглушка_ремня_безопасности'), '必须自动过滤安全带消音扣禁售标签');
});

test('M42-P1-1: evaluateSourceMatchVerdict filters out accessory & empty-box false lows and computes reliable margin verdict', () => {
  const mtop = require('../extensions/ss-erp/shared/source-search/mtop-image-search.js');
  assert.equal(typeof mtop.evaluateSourceMatchVerdict, 'function');

  // Case A (real 测试用的500条.xlsx row 3): Ozon Xiaomi Mi Band 9 Pro ¥365 vs 1688 watch straps ¥5.58 + real band ¥153~¥219
  const bandRes = mtop.evaluateSourceMatchVerdict({
    ozonTitle: 'Xiaomi Фитнес-браслет Mi Band 9 Pro 1.74 AMOLED',
    ozonPriceRub: 4562,
    rubPerCny: 12.5,
    commissionRate: 0.19,
    logisticsCny: 18,
    items: [
      { offerId: '1', title: '适用小米手环9/8Pro液态硅胶替换表带', priceCny: 5.58 },
      { offerId: '2', title: '小米手环9Pro原装拆机表带TPU配件', priceCny: 13.9 },
      { offerId: '3', title: '闪魔适用小米手环9Pro钢化膜保护膜贴膜', priceCny: 9.9 },
      { offerId: '4', title: '小米手环9 Pro智能运动手环NFC心率监测', priceCny: 219 },
      { offerId: '5', title: '小米手环9/9NFC运动健康手环睡眠心率', priceCny: 153 },
    ],
  });
  assert.equal(bandRes.filteredOutCount, 3, '应自动剔除表带/贴膜配件假低价');
  assert.ok(bandRes.reliableCostCny >= 153, `可信采购价应基于主机而非¥5.58表带，实际: ${bandRes.reliableCostCny}`);
  assert.ok(['RECOMMEND', 'CAUTION', 'SKIP'].includes(bandRes.verdict));

  // Case B (real 测试用的500条.xlsx row 4): Ozon Flower Knows cosmetic box vs 1688 ¥0.7 candy empty boxes
  const boxRes = mtop.evaluateSourceMatchVerdict({
    ozonTitle: 'Набор декоративной косметики Flower Knows подарочный набор',
    ozonPriceRub: 2230,
    rubPerCny: 12.5,
    items: [
      { offerId: '10', title: '喜糖盒子薰衣草欧式创意礼品盒空盒', priceCny: 0.7 },
      { offerId: '11', title: '欧式蛋糕桌摆喜糖盒空盒子包装盒', priceCny: 1.85 },
      { offerId: '12', title: '结婚婚礼喜糖盒伴手礼空盒', priceCny: 1.58 },
    ],
  });
  assert.equal(boxRes.verdict, 'SKIP', '全部命为空盒/喜糖盒非同款时应判定 SKIP 避免假暴利误导');
  assert.equal(boxRes.confidence, 'LOW');
});

test('M42-P2-1: announcements & notifications UI unified layout, read-all endpoint, and instant topbar badge sync', () => {
  const annPage = fs.readFileSync('apps/web/src/app/(dashboard)/announcements/page.tsx', 'utf8');
  const notifPage = fs.readFileSync('apps/web/src/app/(dashboard)/notifications/page.tsx', 'utf8');
  const popup = fs.readFileSync('apps/web/src/components/announcement-popup.tsx', 'utf8');
  const topbar = fs.readFileSync('apps/web/src/components/layout/topbar.tsx', 'utf8');
  const annRoute = fs.readFileSync('apps/server/src/routes/announcements.ts', 'utf8');

  assert.ok(!annPage.includes('max-w-4xl'), '系统公告页应移除偏左窄栏 max-w-4xl，与通知中心保持全宽一致');
  assert.ok(annPage.includes('ss-erp:announcements-updated'), '系统公告页标记已读应派发即时刷新事件');
  assert.ok(annPage.includes('/api/announcements/read-all'), '系统公告页应支持一键全部已读');
  assert.ok(annRoute.includes("'/read-all'"), '服务端 announcements.ts 应提供 POST /read-all 端点');
  assert.ok(notifPage.includes('ss-erp:notifications-updated'), '通知中心标记已读/全部已读/清除已读应派发即时刷新事件');
  assert.ok(popup.includes('ss-erp:announcements-updated'), '强制公告弹窗确认已读应派发即时刷新事件');
  assert.ok(topbar.includes('ss-erp:notifications-updated') && topbar.includes('ss-erp:announcements-updated'), 'topbar 应监听两类事件立刻刷新角标');
});
