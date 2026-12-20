// M36 RED -> GREEN 测试：
//   1. 修复云端配对扩展读写 ERP 24h 共享销量缓存断链（优先走 readExtensionDeviceCollectOperation -> /api/extension-device/ozon-sales-insights/*，保留旧 JWT 兜底）；
//   2. 服务端挂载设备级 /api/extension-device/ozon-sales-insights/batch-get 与 batch-cache（L1 共享缓存 -> L2 可插拔外部商业销量数据源 -> 自动回写 L1）；
//   3. ozon-analytics.ts 同步支持 external-sales 来源与 L2 缺失回源；
//   4. ozon-list-overlay.js 识别 external-sales / erp-cache 来源并展示清晰数据来源徽章。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('M36-1: collect-background.js reads/writes Ozon shared sales insights via paired extension-device API with legacy fallback', () => {
  const bg = fs.readFileSync('extensions/ss-erp/background/collect-background.js', 'utf8');
  assert.ok(bg.includes('/api/extension-device/ozon-sales-insights/batch-get'), '批量读销量缓存应优先走配对设备端点 /api/extension-device/ozon-sales-insights/batch-get');
  assert.ok(bg.includes('/api/extension-device/ozon-sales-insights/batch-cache'), '批量回写销量缓存应优先走配对设备端点 /api/extension-device/ozon-sales-insights/batch-cache');
  assert.ok(bg.includes('external-sales'), 'aggregateOzonProductInsights 应保留并标注 external-sales 数据源');
});

test('M36-2: server extension-device.ts and ozon-analytics.ts expose M36 L1+L2 Ozon sales insight endpoints', () => {
  const devRoute = fs.readFileSync('apps/server/src/routes/extension-device.ts', 'utf8');
  const analyticsRoute = fs.readFileSync('apps/server/src/routes/ozon-analytics.ts', 'utf8');
  assert.ok(devRoute.includes('/ozon-sales-insights/batch-get'), 'extension-device 应暴露 /ozon-sales-insights/batch-get');
  assert.ok(devRoute.includes('/ozon-sales-insights/batch-cache'), 'extension-device 应暴露 /ozon-sales-insights/batch-cache');
  assert.ok(analyticsRoute.includes('external-sales'), 'ozon-analytics 缓存 schema 应放行 external-sales 来源');
  assert.ok(analyticsRoute.includes('resolveOzonSalesInsightsBatch'), 'ozon-analytics /cache/batch-get 应复用统一 L1+L2 聚合服务');
});

test('M36-3: ozon-list-overlay.js renders external-sales badge cleanly alongside Premium and ERP cache', () => {
  const overlay = fs.readFileSync('extensions/ss-erp/content/ozon-list-overlay.js', 'utf8');
  assert.ok(overlay.includes("sources.includes('external-sales')"), '列表卡片应识别并展示 external-sales 数据源徽章');
});
