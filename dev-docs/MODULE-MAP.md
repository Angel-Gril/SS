# SS ERP 架构与扩展开发地图（Module Map）

> 本文件面向已投入生产的 SS ERP，用于快速定位「算法在哪里改」「新功能接在哪里」「改完跑哪条守卫」。

---

## 1. 浏览器扩展（`extensions/ss-erp/`）

### 核心硬守卫（改代码前必知）
- **精铺通道边界**（`scripts/jingpu-lane-boundary.test.mjs`）：
  - `lanes/jingpu/` 单文件 ≤ 600 行、`workflow.js` ≤ 400 行、目录总计 ≤ 8,000 行；
  - 禁止 `.click()`、禁止 `globalThis.__SSERP_`、除 `retry.js` 外禁止 `setTimeout/setInterval`；
  - **纯算法一律放 `shared/ozon/`**，`lanes/jingpu/` 只放阶段编排与界面。
- **Service Worker 加载配额**（`scripts/jingpu-lane-p6b.test.mjs`）：
  - `background/service-worker.js` 同步 `importScripts` 文件数严格 ≤ 70；
  - 新增后台纯算法/抓取模块放到 `shared/ozon/`，需要 SW 运行时优先由 `background/collect-background.js` 协同 `importScripts` 加载（Classic UMD 写法，不写 `export`）。
- **包与权限白名单**（`scripts/verify-extension-package.mjs`、`scripts/extension-release-contract.mjs`）：
  - 新增消息类型必须同步登记 `shared/message-security/runtime-message-policy.js`；
  - 新增域名/权限必须同步更新 `manifest.json`、`scripts/build-extension-package.mjs`、`scripts/verify-extension-package.mjs`。

### 常见算法修改入口
| 领域 | 核心文件 | 说明 |
|---|---|---|
| 类目树与打分推荐 | `shared/ozon/category-detect.js`、`pages/donor/ozon-category-search.js` | 7 天压缩缓存、同义词打分与意图保护 |
| 类目属性规划与变体裁剪 | `shared/ozon/attribute-plan.js`、`shared/ozon/attribute-prefill.js` | 规则预填、颜色/尺码/性别/视觉兜底、`8292` 合卡保护 |
| 属性字典匹配与缓存 | `shared/ozon/dictionary-match.js` | 逐级放宽匹配 + 7 天本地字典缓存 |
| 颜色与尺码映射 | `shared/ozon/color-lexicon.js`、`shared/ozon/size-map.js` | 唯一颜色真源、男/女/牛仔/童装/鞋码俄码换算 |
| 黑/绿标定价与 VAT 反算 | `shared/ozon/pricing-formula.js`、`shared/ozon/page-product.js` | 配合云端热配置 `GET /api/extension-config/hot-config` |
| Ozon 风控熔断与局部去 CSP | `shared/ozon/risk-control-guard.js` | 规则 `9001`（仅 Ozon 主框）与阶梯 UA 规则 `9002` |
| 内容评级（富内容/尺码表/标签） | `shared/ozon/content-rating.js` | `11254` v0.3 富内容、`13164` v0.1 尺码表、`23171` `#Хештеги` |
| 类目真词与市场雷达 | `shared/ozon/category-keywords.js`、`shared/ozon/market-radar-and-reviews.js` | 7 天真词池、1688 图搜雷达、竞品中差评痛点提取 |
| 跟卖巡查与竞品店铺扫描 | `shared/ozon/patrol-and-competitor.js` | 走静默 `www.ozon.ru` 标签页 + 折叠弹窗解析 |
| 防雷同 Canvas 与水印 | `shared/ozon/anti-dup-canvas.js`、`shared/ozon/fleet-ui.js` | 多店铺货防撞款、角落水印、转存 ERP 图床 |
| 精铺 9 阶段编排 | `lanes/jingpu/workflow.js`、`lanes/jingpu/stages.js` | 采集 → 选 SKU → 类目 → 视觉 → 文案 → 生图/翻译 → 审核 → 上传 → 同步 |

---

## 2. 服务端（`apps/server/src/`）

### 核心扩展入口
| 领域 | 路由 / 服务 / Worker | 说明 |
|---|---|---|
| Ozon 卖家 API 客户端 | `services/ozon-client.ts` | Seller API v1/v2/v3/v4、OpenAPI 分析、促销止损 |
| 广告同步（Performance API） | `services/ozon-advertising-sync.ts`、`routes/advertising.ts`、`workers/advertising-sync.ts` | 按每批 10 计划分批拉取报表与 SKU 指标（路由与每 6h Worker 共用） |
| 店铺自动同步与退避 | `services/shop-auto-sync.ts`、`workers/order-sync.ts`、`workers/product-sync.ts` | 订单增量/Webhook 快路径、商品 12h 冷热分层、永久失效 Key 24h 退避（更新凭证即恢复） |
| 采集/改款/水印/发布 | `routes/collect.ts` + `routes/collect/*.ts`、`services/apparel-aspect-fit.ts` | 模块化拆分（变体清洗、类目、媒体/水印、3:4 服饰适配、批采） |
| 经营诊断/促销防守/SEO | `routes/business-insights.ts`、`workers/promotion-auto-guard.ts`、`services/ozon-category-keywords.ts` | 促销红线巡检、跨币种净利诊断、真词预览与回写 |
| 买家消息与自动催单 | `routes/chat.ts`、`workers/chat-auto-followup.ts` | 话术/翻译/黑名单 + 催护照/催取件/邀好评幂等引擎 |
| AI Agent / 远端 MCP | `routes/mcp.ts` | Streamable HTTP JSON-RPC 2.0、按租户与单 Hash 键隔离存储、受控写工具 |
| 系统配置与运维监控 | `config/system-config-schema.ts`、`routes/system-status.ts`、`services/ops-alert.ts` | Zod 校验与加密落库、PostgreSQL Top 8 大表监控、Webhook 去重告警 |
| 定时留存清理与备份 | `workers/data-retention-cleanup.ts`、`workers/database-backup.ts` | 自动清理过期 `sync_jobs`/缓存/历史类目快照；备份异常触发 Ops Webhook |

> **新增定时任务**：新建 `workers/<name>.ts` 并在 `apps/server/src/worker.ts` 注册启动与 `registerWorker` / `registerTimer` 优雅退出。
> **新增系统配置项**：在 `config/system-config-schema.ts` 同时补齐 `SystemConfigSchema` 与 `SystemConfigMeta`（敏感字段标 `sensitive: true, encrypted: true`）。

---

## 3. Web 前端（`apps/web/src/`）

- **布局与导航**：`components/layout/sidebar.tsx`（运营/管理双态侧栏）、`components/layout/topbar.tsx`、`components/layout/workspace-tab-bar.tsx`（新增页面时同步补充 `ROUTE_LABELS` 中文标题）。
- **公共下拉组件**：运营页面与高频弹窗统一使用 `components/ui/select-menu.tsx`（`<SelectMenu />`），避免原生 `<select>` 风格割裂。
- **店铺与分组筛选**：`components/shops/platform-shop-filter.tsx`（支持按 `groupName` 店铺分组一键筛选）。
- **请求封装**：`lib/api.ts`（内置 GET 并发去重、短 TTL 读缓存与写操作自动失效）。

---

## 4. 改完必跑验证命令（在仓库根目录执行）

```bash
# 1) 精铺边界守卫 + 扩展通道单测
node --test scripts/jingpu-lane-*.test.mjs

# 2) 扩展包三模式校验（源码 / Cloud 严格 / Local）
node scripts/verify-extension-package.mjs

# 3) 服务端类型检查 + 单测 + 构建
NODE_OPTIONS=--max-old-space-size=6144 pnpm --dir apps/server exec tsc --noEmit
pnpm --dir apps/server exec vitest run src/__tests__/m19-ads-mcp-ops-alert.test.ts
pnpm --dir apps/server build

# 4) Web 类型检查 + Next.js 生产构建
pnpm --dir apps/web exec tsc --noEmit
pnpm --dir apps/web build

# 5) 发版前全量 8 项离线总门禁
node scripts/jingpu-release-acceptance.mjs
```
