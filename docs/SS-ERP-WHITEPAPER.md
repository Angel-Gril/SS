# SS ERP（松鼠跨境 ERP）系统全链路架构、功能与接口白皮书

> **文档性质**：系统技术白皮书 / 全量功能说明书 / 人工安全与代码审计基线 / 计算机软件著作权登记参考材料  
> **适用版本**：`v1.0.554`（含 M48–M53 租户配置隔离、Worker 故障隔离、运维埋点诊断看板、轻量会员权益、订单一键采购与财务安全加固）  
> **更新日期**：2026-12-23  
> **适用范围**：SS ERP Web 前端（Next.js 15）、Fastify 5 后端服务、BullMQ 后台工作集群、PostgreSQL 16 数据层及 Chrome Manifest V3 浏览器扩展（含「精铺上架直连通道」）

![SS ERP 官网与产品总览](assets/preview-landing.png)

---

## 目录

1. [软件著作权登记与项目基础概览](#1-软件著作权登记与项目基础概览)
2. [系统总体架构与可视化拓扑](#2-系统总体架构与可视化拓扑)
3. [核心业务端到端全链路与交互时序](#3-核心业务端到端全链路与交互时序)
4. [关键自研算法与核心源码示例](#4-关键自研算法与核心源码示例)
5. [浏览器扩展与「精铺直连通道」技术规范](#5-浏览器扩展与精铺直连通道技术规范)
6. [Web 前端功能模块、实景界面与页面全景（88 页）](#6-web-前端功能模块实景界面与页面全景88-页)
7. [后端 API 接口全景目录与契约示例（98 组路由 / 629 端点）](#7-后端-api-接口全景目录与契约示例98-组路由--629-端点)
8. [后台异步 Worker 与定时任务矩阵（27 个生产进程）](#8-后台异步-worker-与定时任务矩阵27-个生产进程)
9. [数据库架构、ER 关系与实体清单（146 Model / 77 Enum）](#9-数据库架构er-关系与实体清单146-model--77-enum)
10. [安全架构、权限模型与平台风控合规](#10-安全架构权限模型与平台风控合规)
11. [Ed25519 签名发布、备份门禁与生产运维体系](#11-ed25519-签名发布备份门禁与生产运维体系)
12. [人工审计核查清单与软著材料提取指引](#12-人工审计核查清单与软著材料提取指引)

---

## 1. 软件著作权登记与项目基础概览

### 1.1 基本登记信息参考

| 项目 | 内容 |
| --- | --- |
| 软件全称 | 松鼠跨境电商多平台智能运营管理系统（简称：SS ERP / 松鼠跨境 ERP） |
| 配套客户端软件 | SS ERP 松鼠跨境卖家助手浏览器扩展（Chrome Manifest V3） |
| 当前发布版本 | `v1.0.551`（ERP 服务端与扩展协同发布版本号） |
| 软件定位 | 面向俄语区及欧亚跨境电商卖家的全链路多平台 SaaS 运营 ERP（以 Ozon 为核心深度支持，兼容 Yandex Market，预留 Wildberries / Kaspi 管理框架） |
| 技术栈 | Node.js `>=22.23.4` · TypeScript `5.7` · Next.js `15.5` · React `18.3` · Fastify `5.12` · Prisma `6.2` · PostgreSQL `16` · Redis `7` · BullMQ `5.34` · Chrome MV3 |
| 运行环境 | **服务端**：Linux (Ubuntu/Debian) + Node.js + PostgreSQL + Redis + Nginx/Cloudflare；**客户端**：Chrome >= 114 / Edge 现代浏览器 |

![平台核心能力矩阵](assets/preview-capabilities.png)

### 1.2 自有源码规模统计（不含第三方依赖与构建产物）

以下数据直接统计自 `v1.0.551` 仓库源码文件，可直接用于软著登记表「源程序量」填报及审计核验：

| 模块目录 | 职责说明 | 文件数 | 代码行数（行） |
| --- | --- | ---: | ---: |
| `apps/server/src` | Fastify 后端 API、业务 Service、27 个 Worker 及 Vitest 单测 | 1,093 | 386,999 |
| `apps/server/prisma` | Prisma 数据模型定义与全量 SQL 迁移脚本 | 164 | 30,770 |
| `apps/web/src` | Next.js 15 App Router 用户工作台、货代仓端与平台管理后台 | 258 | 83,242 |
| `packages/shared` | 前后端共享类型契约、状态机与校验 Schema | 20 | 19,161 |
| `extensions/ss-erp` | Chrome MV3 扩展源码（含精铺直连通道 41 文件 / 7,808 行） | 237 | 114,905 |
| `scripts` | 自动化测试套件、Ed25519 签名打包、备份恢复演练与部署门禁脚本 | 443 | 110,112 |
| **合计** | **全仓库自有源码与工程验证资产** | **2,215** | **745,189** |

### 1.3 核心技术创新点（软著创新性陈述参考）

1. **浏览器端「精铺直连」零共享代理上架架构**：货源采集（1688/淘宝/天猫/拼多多）、多模态视觉理解、三层类目漏斗召回、AI 俄文 SEO 文案与多变体合卡、6 路并发 AI 套图、原生 `.mp4` 视频转码与 Ozon 导入均在卖家本机浏览器隔离沙箱内按店铺 `clientId` 独立执行，规避云端共享代理 IP 关联风险；ERP 仅负责设备授权、图床托管与最终台账回写。
2. **跨类目 Ozon 多变体智能合卡引擎**：依据 Ozon 真实类目属性规范，自动识别传统服装「尺码 × 颜色（`4295 × 10096`）」以及非服装类目 `9048` 合并属性 + `is_aspect` 变体维度（`10096/10097` 颜色名称、`8513/22126/11051` 包装件数），发生同色/组合装碰撞时自动生成无中文的唯一俄文 `10097` 并按 `10097` 独立出首图。
3. **跨境真实运费阶梯利润反算定价 + 促销防亏本自动防守闭环**：内嵌真实 GUOO FBS 重量/体积运费档、俄罗斯尾程费、Ozon 类目佣金与单件最低保底毛利反算模型；商品上架回写 ERP 后，后台 `promotion-auto-guard` Worker 自动关联精铺进价，每小时巡检并移出被 Ozon 平台强制拉入的亏本大促。
4. **三级违禁品与敏货风控 + 原生货源视频双通道转码注入**：内置 `BLOCK / SENSITIVE / OVERSIZE` 三级风控引擎联动列表筛选、CSV 导出、`#Хештеги` 过滤与审核预警；捕获货源与跟卖竞品 `.mp4` 视频直传至 Ozon 官方媒体中心并双注入复杂属性 `21841/21837` 与 Rich Content `raVideo`（`11254`）。
5. **Ed25519 扩展防篡改签名发布与数据库恢复演练强制门禁**：全自动生成源码哈希清单、离线 Ed25519 分离签名、跨环境域名严格校验与部署前临时库真实恢复认证，任一门禁不通过即物理阻断切流。

---

## 2. 系统总体架构与可视化拓扑

### 2.1 分层系统架构图（Mermaid）

```mermaid
flowchart TB
  subgraph Client["客户端层（卖家浏览器）"]
    Web["Web 工作台<br/>Next.js 15 / React 18<br/>88 个页面路由"]
    Ext["Chrome MV3 扩展 (SS ERP)<br/>精铺直连通道 / 选品浮窗<br/>SW 30s 后台队列"]
  end

  subgraph Edge["安全接入层"]
    GW["Nginx / Cloudflare<br/>TLS 终止 · CORS 白名单<br/>Helmet · RateLimit"]
  end

  subgraph Core["核心应用层 (Fastify 5 + TypeScript)"]
    API["98 组路由插件 / 629 端点<br/>Zod 边界校验 · 租户隔离<br/>JWT / Cookie / 设备 Bearer"]
    Services["核心领域服务层<br/>商品元数据 · 促销防守 · 视频转存<br/>AI 成本预扣结算 · 宿主监控"]
  end

  subgraph Async["异步作业集群 (BullMQ + Redis 7)"]
    Workers["27 个独立 Worker (worker.ts)<br/>商品/订单/财务/广告同步<br/>促销自动防守 · 留存清理 · 定时备份"]
  end

  subgraph Storage["持久层与存储"]
    PG[("PostgreSQL 16<br/>146 Model / 77 Enum<br/>AES-GCM 凭据加密")]
    Redis[("Redis 7<br/>任务队列 / 限流 / 缓存")]
    OSS[("阿里云 OSS / 本地静态图床<br/>CDN 代理分发")]
  end

  subgraph External["外部生态服务"]
    Ozon["Ozon Seller & Media API"]
    Yandex["Yandex Market Partner API"]
    AI["阿里云 Qwen / 多模态视觉<br/>AI 生图与图片翻译"]
    Source["1688 / 淘宝 / 天猫 / 拼多多"]
  end

  Web -->|HTTPS| GW
  Ext -->|Bearer API| GW
  Ext -->|本机直连隔离| Ozon
  Ext -->|页面采集| Source
  Ext -->|直连模型 Key| AI
  GW --> API
  API --> Services
  Services --> PG
  Services --> Redis
  Services --> OSS
  Redis --> Workers
  Workers --> PG
  Workers --> Ozon
  Workers --> Yandex
  Workers --> AI
```

### 2.2 双生产域与多运行模式对比

| 运行环境 | 域名与接入方式 | 典型定位 | 关键运行参数 |
| --- | --- | --- | --- |
| **国际/海外生产（COM）** | `https://ss-erp.com` / `https://admin.ss-erp.com`（Cloudflare） | 主生产环境（Hosted Pilot + 多店 SaaS） | `VERIFY_ORIGIN_MODE=cloudflare`、`AI_MEDIA_ROLLOUT_EXPECTATION=hosted-pilot` |
| **中国大陆生产（CN）** | `https://ss-erp.cn` / `https://admin.ss-erp.cn`（直连 TLS） | 大陆低延迟独立节点 | `VERIFY_ORIGIN_MODE=direct`、`AI_MEDIA_ROLLOUT_EXPECTATION=off` |
| **本地/私有化（Local）** | `http://127.0.0.1:3001` / `3000` | 本地开发与离线自托管 | 扩展 `local` 构建目标，启用本地图床与 Cookie 适配 |

---

## 3. 核心业务端到端全链路与交互时序

### 3.1 链路 A：精铺扩展直连上架 9 阶段流水线

```mermaid
flowchart LR
  S1["1. 货源采集<br/>1688/淘宝/天猫/PDD<br/>主图/SKU/件重尺/.mp4"] --> S2["2. SKU 确认<br/>过滤0库存与无效价<br/>可选勾选详情翻译图"]
  S2 --> S3["3. 类目三层漏斗<br/>ERP众包映射 →<br/>双语AI召回 → 规则"]
  S3 --> S4["4. 多模态视觉<br/>材质/工艺/卖点/<br/>包装尺寸估算"]
  S4 --> S5["5. 文案与多变体合卡<br/>9048/8292 + 10097/<br/>8513/22126 + AI SEO"]
  S5 --> S6A["6a. 6路并发AI套图<br/>独立首图 + 共享图<br/>即时转存ERP图床"]
  S6A --> S6B["6b. 译图与视频直传<br/>Ozon媒体中心上传<br/>注入21841与raVideo"]
  S6B --> S7["7. 利润定价与审核<br/>GUOO运费+佣金反算<br/>三级违禁风控校验"]
  S7 --> S8["8. 分步幂等上传<br/>SW 30s 后台队列<br/>poll→price→stock"]
  S8 --> S9["9. ERP 同步回写<br/>写回 directListing<br/>打通促销防守成本"]
```

### 3.2 链路 B：浏览器扩展 ↔ ERP ↔ Ozon 跨端交互时序图

```mermaid
sequenceDiagram
  autonumber
  actor Seller as 卖家浏览器 (1688/淘宝商品页)
  participant WB as 精铺工作台 iframe<br/>(lanes/jingpu/workbench.html)
  participant SW as Extension Service Worker<br/>(runtime-message-policy)
  participant ERP as SS ERP 后端<br/>(Fastify + PostgreSQL)
  participant Ozon as Ozon Seller API<br/>(按店铺 clientId 隔离)

  Seller->>WB: 点击悬浮标签「精铺上架」
  WB->>SW: ss-erp:direct-category-mapping (查询众包类目缓存)
  SW->>ERP: GET /api/extension-device/category-mapping (Bearer)
  ERP-->>SW: 返回历史高命中 categoryId / typeId
  WB->>SW: ss-erp:direct-ozon-attributes (读取目标类目属性与俄文字典)
  SW->>Ozon: POST /v1/description-category/attribute
  Ozon-->>WB: 返回 is_aspect / 9048 / 10096 / 10097 / 22126 架构
  WB->>SW: 并发生成 AI 套图并托管转存
  SW->>ERP: POST /api/images/upload (OSS/CDN 永久链接)
  ERP-->>WB: 返回 https://.../raw/2026/12/*.png
  WB->>SW: 审核提交 -> fastHandoff 移交 SW 后台队列
  SW->>Ozon: POST /v2/product/pictures/import & /v3/product/import
  loop chrome.alarms 每 30 秒自动轮询 (遇 429/502 立即暂停)
    SW->>Ozon: POST /v1/product/import/info & /v3/product/info/list
    SW->>Ozon: POST /v1/product/import/prices & /v2/products/stocks
  end
  Ozon-->>SW: model_info.count = N, status = Продаётся
  SW->>ERP: POST /api/collect/direct-sync (回写货号/售价/进价/PID)
  ERP-->>Seller: /collect/source 展示「精铺已上架」+ /promotions 自动纳管成本
```

### 3.3 其余 6 大业务闭环摘要

| 业务链路 | 核心入口与模块 | 端到端闭环逻辑 |
| --- | --- | --- |
| **Ozon 选品与跟卖视频转存** | `ozon-list-overlay.js`, `mtop-image-search.js`, `source-video-transfer.ts` | 前台实时透视销量/利润/三级违禁品；搜 1688 同款由 `evaluateSourceMatchVerdict` 去配件噪音输出 `推荐上架/谨慎评估/建议放弃`；跟卖上架双层自动下载竞品 VOD `.mp4` 重传至目标店铺 Ozon CDN。 |
| **多店商品同步与异常筛查** | `workers/product-sync.ts`, `routes/shop.ts`, `/products` | 同步在线商品状态、`ozonErrors`（重复 SPU / 审核删图 / 图文拒审）与 `ozonModelCount`；支持 `/products`「异常/拒审」一键筛选、行内改价改库存、批量归档与 AI SEO 优化。 |
| **促销防亏本自动防守** | `workers/promotion-auto-guard.ts`, `product-promotions.ts`, `/promotions` | 每小时巡检 Ozon 进行中活动，通过 `buildPromotionCostLookup` 同时关联手工 SKU 与精铺回写货号进价，跌破毛利红线自动踢出活动或设保护价。 |
| **订单履约与货代贴单协同** | `workers/order-sync.ts`, `/orders/*`, `/warehouse/*`, `/provider/*` | 自动拉单核算成本 → 发货备货/面单打印/揽收车次（`OzonCarriageOperation`） → 国内自营仓或货代服务商扫码入库/质检/出库/回传单号。 |
| **财务核算与 SaaS 计费** | `workers/finance-sync.ts`, `exchange-rate-sync.ts`, `/finance/*`, `/admin/payments` | 同步 Ozon 财务流水与每日汇率计算实结毛利；支持多渠道在线支付与人工码充值、AI 媒体预扣冻结（`AiCostReservation`）与结算对账（`AiCostSettlement`）。 |
| **Yandex Market 多平台适配** | `routes/yandex-market.ts`, `yandex-product-operations.ts`, `product-manager.tsx` | 支持商品/库存/订单同步、调价前实时现价预览哈希校验（防并发覆盖）、仓组库存安全确认与上下架管理。 |

---

## 4. 关键自研算法与核心源码示例

以下核心代码片段均摘自 `v1.0.551` 真实源码，用于技术审计与软著核心算法说明。

### 4.1 跨类目多变体合卡判定（`extensions/ss-erp/shared/ozon/variant-key.js:32-67`）

传统铺货脚本往往只允许服装类目合卡，导致家居/日百/美妆/厨具多 SKU 被拆成单品卡。SS ERP 按 Ozon 真实 `9048 / 8292` 与 `is_aspect` 规范统一判定：

```javascript
export function detectVariantSupport({ fields, skuCount }) {
  const list = Array.isArray(fields) ? fields : [];
  const collections = list.filter(isCollectionField);
  const explicitAspects = list.filter(isExplicitAspectField);
  const colour = collections.find((field) => COLOUR_RE.test(fieldName(field))) || null;
  const size = collections.find((field) => SIZE_RE.test(fieldName(field))) || null;
  const hasModelMerge = list.some((field) => fieldIdOf(field) === MODEL_MERGE_ATTR_ID); // 9048
  const hasCardMerge = list.some((field) => fieldIdOf(field) === CARD_MERGE_ATTR_ID);   // 8292

  // 1. 服装/鞋靴类：尺码 + 颜色同时在集合属性里，按「尺码 × 颜色」成组；
  // 2. 非服装类目（家居/日百/美妆/厨具等）：具备 9048 合并属性且有 is_aspect 变体维度（如 10096/10097/22126）
  const supportedBySizeAndColour = Boolean(size) && Boolean(colour);
  const supportedByModelMerge = hasModelMerge && (explicitAspects.length > 0 || Boolean(colour));
  const supportedByCardAspect = hasCardMerge && explicitAspects.length > 0 && Boolean(colour);
  const supported = supportedBySizeAndColour || supportedByModelMerge || supportedByCardAspect;

  const variantFieldObjs = supportedBySizeAndColour
    ? [size, colour].filter(Boolean)
    : (explicitAspects.length ? explicitAspects : [colour].filter(Boolean));
  const variantFields = [...new Set(variantFieldObjs.map(fieldName).filter(Boolean))];
  return { supported, variantFields, colourField: colour ? fieldName(colour) : '', sizeField: size ? fieldName(size) : '' };
}
```

### 4.2 真实跨境运费阶梯利润反算定价引擎（`extensions/ss-erp/shared/ozon/jingpu-pricing.js:206-277`）

结合单件实采重量尺寸、GUOO FBS 运费档、俄罗斯尾程费、Ozon 佣金、目标毛利率与单件最低保底毛利反算安全售价，杜绝低价品倒贴运费：

```javascript
if (mode === 'profit_template') {
  const calc = calculatePricing({
    procurementCostCny: base,
    ...metrics, // 由单件 weightG / widthMm / heightMm / depthMm 换算
    commissionRate,
    targetMarginRate,
    frontDiscountRate,
    domesticFeeCny,
    adRate: 0,
    otherRate,
    preferredMode,
  });
  const selected = calc?.selected || null;
  const crossBorderFeeCny = selected ? selected.crossBorderFeeCny : fallbackCrossBorderFeeCny(metrics);
  const fixedCostsCny = money(base + domesticFeeCny + crossBorderFeeCny);

  let price = selected ? selected.salePriceCny : solveMinProfitPriceCny({
    fixedCostsCny,
    minProfitCny: Math.max(minProfitCny, base * (targetMarginRate / 100)),
    commissionPct: commissionRate,
    otherPct: otherRate,
  });
  // 二次保底校验：确保低客单小件（如 ¥3 抹布）单件净赚不低于 minProfitCny
  if (minProfitCny > 0) {
    const floorPrice = solveMinProfitPriceCny({ fixedCostsCny, minProfitCny, commissionPct: commissionRate, otherPct: otherRate });
    if (floorPrice > price) price = floorPrice;
  }
  let oldPrice = frontDiscountRate > 0 && frontDiscountRate < 90
    ? money(price / (1 - frontDiscountRate / 100))
    : money(price * ((Number(pricing?.oldPricePercent) || DEFAULT_PRICING.oldPricePercent) / 100));
  if (oldPrice > price && isLowPriceDiscountTooSmall(price, oldPrice)) {
    oldPrice = money(price + OZON_LOW_PRICE_SAFE_GAP); // 防 Ozon <=¥25 折扣差过小拒审
  }
}
```

### 4.3 三级违禁品与敏货风控分类器（`extensions/ss-erp/shared/ozon/prohibited-goods.js:160-224`）

同时支持自定义黑名单（`customBlock`）与白名单豁免（`customAllow`），返回最高风险等级（`BLOCK > SENSITIVE > OVERSIZE > SAFE`）：

```javascript
function classifyOzonProductRisk(input, options) {
  var opts = options && typeof options === 'object' ? options : {};
  var rawText = typeof input === 'string'
    ? input
    : [input && input.title, input && input.name, input && input.category, input && input.description].filter(Boolean).join(' ');
  var haystack = normalizeText(rawText);
  if (!haystack) return Object.assign({ matches: [], categories: [], reason: '' }, LEVEL_META.SAFE);

  var allowSet = new Set((Array.isArray(opts.customAllow) ? opts.customAllow : []).map(normalizeText).filter(Boolean));
  var hits = [];
  for (var i = 0; i < RISK_GROUPS.length; i += 1) {
    var group = RISK_GROUPS[i];
    for (var j = 0; j < group.keywords.length; j += 1) {
      var kw = group.keywords[j];
      if (!allowSet.has(normalizeText(kw)) && containsKeyword(haystack, kw)) {
        hits.push({ level: group.level, category: group.category, keyword: kw });
        break;
      }
    }
  }
  if (!hits.length) return Object.assign({ matches: [], categories: [], reason: '' }, LEVEL_META.SAFE);
  var rank = { BLOCK: 3, SENSITIVE: 2, OVERSIZE: 1, SAFE: 0 };
  hits.sort(function (a, b) { return rank[b.level] - rank[a.level]; });
  return Object.assign({ matches: hits, reason: hits.slice(0, 3).map((h) => `${h.category}(${h.keyword})`).join('；') }, LEVEL_META[hits[0].level]);
}
```

### 4.4 Chrome MV3 特权消息沙箱授权策略（`extensions/ss-erp/shared/message-security/runtime-message-policy.js:543-557`）

所有直连 Ozon / AI 生图 / 同步消息均强制校验发送者精确来源，杜绝恶意页面伪造消息：

```javascript
// 直连通道（Ozon / 生图 / 上架 / 翻译 / 转存 / 同步）只允许精铺通道页面（lanes/jingpu/workbench.html）
// 嵌在来源商品页 iframe（frameId > 0）里发起；其中 4 条直连密钥配置读写消息额外放行本扩展顶层设置页（pages/settings.html）。
if (DIRECT_API_TYPES.has(messageType)) {
  var isLaneFrame = sender?.id === runtimeId
    && sender?.url === 'chrome-extension://' + runtimeId + '/lanes/jingpu/workbench.html'
    && sender?.origin === 'chrome-extension://' + runtimeId
    && Number.isSafeInteger(sender?.tab?.id)
    && Number.isSafeInteger(sender?.frameId) && sender.frameId > 0
    && typeof sender?.documentId === 'string' && Boolean(sender.documentId);
  var isTopSettingsConfig = SETTINGS_DIRECT_CONFIG_TYPES.has(messageType)
    && sender?.id === runtimeId
    && sender?.url === 'chrome-extension://' + runtimeId + '/pages/settings.html'
    && sender?.origin === 'chrome-extension://' + runtimeId
    && sender?.frameId === 0
    && typeof sender?.documentId === 'string' && Boolean(sender.documentId);
  return __trace('direct-api', isLaneFrame || isTopSettingsConfig);
}
```

### 4.5 精铺成本回写关联与促销防守查表（`apps/server/src/services/product-promotions.ts:192-231`）

```typescript
export function buildPromotionCostLookup(rows: PromotionCostSupplyRow[]) {
  const byOfferOrSku = new Map<string, number>();
  const byProductId = new Map<string, number>();

  for (const row of Array.isArray(rows) ? rows : []) {
    const baseCost = Number(row?.purchasePrice);
    const hasBase = Number.isFinite(baseCost) && baseCost > 0;
    const sku = String(row?.sku || '').trim();
    if (sku && hasBase && !byOfferOrSku.has(sku)) byOfferOrSku.set(sku, baseCost);

    // 同步索引精铺扩展回写的 directListing.items[].offerId 与 Ozon productId
    const items = Array.isArray(objectRecord(objectRecord(row?.metadata).directListing).items)
      ? objectRecord(objectRecord(row?.metadata).directListing).items : [];
    for (const rawItem of items) {
      const item = objectRecord(rawItem);
      const itemCostRaw = Number(item.costCny ?? item.purchasePrice);
      const itemCost = Number.isFinite(itemCostRaw) && itemCostRaw > 0 ? itemCostRaw : (hasBase ? baseCost : 0);
      if (!(itemCost > 0)) continue;
      if (String(item.offerId || '').trim()) byOfferOrSku.set(String(item.offerId).trim(), itemCost);
      if (String(item.productId || '').trim()) byProductId.set(String(item.productId).trim(), itemCost);
    }
  }
  return {
    resolve(target: { offerId?: string | null; sku?: string | null; productId?: string | number | null }): number {
      return byOfferOrSku.get(String(target?.offerId || '').trim())
        ?? byOfferOrSku.get(String(target?.sku || '').trim())
        ?? byProductId.get(String(target?.productId ?? '').trim())
        ?? 0;
    },
  };
}
```

### 4.6 零子进程开销宿主监控遥测（`apps/server/src/services/ops-host-telemetry.ts:51-70`）

无需 fork `df`/`openssl` 外部命令，直接通过 Node.js 原生 `fs.statfsSync`、`crypto.X509Certificate` 与 `tls.connect` 实现毫秒级运维探针：

```typescript
export function summarizeDiskStatfs(
  stat: { blocks: number | bigint; bfree: number | bigint; bavail: number | bigint; bsize: number | bigint },
  mount = '/',
): DiskTelemetry {
  const bsize = Number(stat.bsize || 0);
  const totalBytes = Number(stat.blocks || 0) * bsize;
  const freeBytes = Number(stat.bavail || stat.bfree || 0) * bsize;
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedPct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
  const status: TelemetryStatus = usedPct >= 85 ? 'error' : usedPct >= 70 ? 'warn' : 'ok';
  return {
    status, mount, totalBytes, usedBytes, freeBytes, usedPct,
    detail: `已用 ${formatBytesHuman(usedBytes)} / ${formatBytesHuman(totalBytes)}（${usedPct}%），剩余 ${formatBytesHuman(freeBytes)}`,
  };
}
```

---

## 5. 浏览器扩展与「精铺直连通道」技术规范

### 5.1 扩展目录结构（Manifest V3）

| 目录 | 核心文件与职责 |
| --- | --- |
| `background/` | `service-worker.js`（消息路由中心、直连 Ozon/AI/生图/视频上传代理、SW 后台队列驱动）、`collect-background.js`（ERP 采集与跟卖视频转存协同） |
| `content/` | `page-bridge.js`（页面隔离数据与多路由 `__ICE_APP_CONTEXT__` 切片提取）、`donor/adapter-1688.js`（1688 解析）、`ozon-list-overlay.js` & `ozon-panel.js`（Ozon 选品/违禁/搜同款/利润浮窗）、`pdd-orders-backfill.js`、`erp-collect-bridge.js` |
| `lanes/jingpu/` | **精铺直连独立通道（41 文件 / 7,808 行，受 `jingpu-lane-boundary.test.mjs` 静态守卫约束：单文件 ≤600 行、总目录 ≤8000 行、零 `setTimeout` 硬等、零 `.click()` 模拟点击、零 `globalThis` 调试泄漏）** |
| `shared/ozon/` | 可复用领域算法库（`variant-key.js`、`attribute-plan.js`、`jingpu-pricing.js`、`pricing-calculator.js`、`prohibited-goods.js`、`category-ai-ranker.js`、`direct-video-upload.js`、`content-rating.js`、`publish-steps.js`、`source-adapters.js`、`direct-prompt-plan.js` 等） |
| `shared/message-security/` | `runtime-message-policy.js`、`runtime-message-authorization.js`（发送方来源白名单与 frameId/documentId 强校验） |
| `pages/` | `popup.html/js`（快速入口与后台上架队列）、`settings.html/js`（全局设置）、`media-editor.js`（图片编辑） |

### 5.2 双构建目标与签名分发中心

![扩展下载与签名分发中心](assets/preview-download.png)

- **Cloud 包**（`ss-erp-cloud-<ver>-com.zip` / `-cn.zip`）：固化对应生产域名至 `deployment-defaults.js`，仅允许 `Bearer` 令牌通信、剔除本地开发源并强制通过 `verify-extension-package.mjs --strict` 452 项安全门禁。
- **Local 包**（`ss-erp-local-<ver>.zip`）：指向 `http://127.0.0.1:3001`，保留本地 Cookie 适配，供私有化或离线部署使用。

---

## 6. Web 前端功能模块、实景界面与页面全景（88 页）

前端基于 **Next.js 15.5 App Router + React 18 + Tailwind CSS + TanStack Query v5** 构建，共 **88 个页面路由**。以下附核心业务模块实景界面（已做账号脱敏处理）及全量路由表：

### 6.1 经营工作台与数据总览（`/dashboard`）

实时聚合多店铺月度订单量、待发货/超期预警、跨币种折算 CNY 销售额、预估毛利、近 30 天销售与订单双轴趋势图以及今日待办中心。

![经营工作台与数据总览](assets/wp-dashboard.png)

### 6.2 货源采集与精铺直连回写（`/collect/source`）

统一管理 1688 / 淘宝 / 天猫 / 拼多多采集商品；精铺直连上架商品自动展示绿色「精铺已上架 N 货号」状态、同步货号与目标 Ozon 商品中心快捷入口。

![货源采集与精铺直连状态](assets/wp-collect-source.png)

### 6.3 多平台在线商品中心与「异常/拒审」筛查（`/products`）

支持 Ozon 与 Yandex Market 多店铺切换、按仓查库存、行内即时改价/改库存、rFBS 佣金与毛利显示，以及顶部 **「异常/拒审」** 一键筛查 Ozon 违规删图、重复 SPU 与审核失败商品。

![在线商品中心与异常拒审筛选](assets/wp-products.png)

### 6.4 Ozon 促销防亏本自动防守（`/promotions`）

拉取店铺全部进行中的 Ozon 大促活动，结合精铺回写与手工成本实时检测毛利红线，支持单品/批量踢出亏本品及开启 **每小时后台定时自动防守**。

![Ozon 促销防亏本自动防守](assets/wp-promotions.png)

### 6.5 订单履约与国内中转仓协同（`/orders`）

覆盖采购备货 → 国内在途 → 仓库处理 → 出库发运 → 异常件全状态流转，联动面单打印、17TRACK 追踪与 Ozon 揽收车次确认。

![订单履约中心](assets/wp-orders.png)

### 6.6 后台实时运维监控中心（`/admin/ops`）

每 30 秒自动刷新 PostgreSQL、Redis、独立 Worker 模式、Runtime Mode、CORS、**服务器磁盘占用**、**最近自动备份时效与体积**、**SSL 证书剩余天数**、定时数据留存清理状态、核心数据库大表 Top 8 及告警 Webhook 配置。

![后台运维实时监控中心](assets/wp-admin-ops.png)

### 6.7 全部 88 个 Web 页面路由清册

| 角色 / 业务域 | 页数 | 页面路由清册 |
| --- | ---: | --- |
| **公开与认证** | 10 | `/`, `/landing`, `/download`, `/login`, `/register`, `/forgot-password`, `/admin/login`, `/setup`, `/privacy`, `/terms` |
| **卖家总览与消息** | 5 | `/dashboard`, `/announcements`, `/notifications`, `/help`, `/agent` |
| **店铺与仓点配置** | 8 | `/shops/ozon`, `/shops/ozon/analytics`, `/shops/ozon/sync-center`, `/shops/yandex`, `/shops/wildberries`, `/shops/kaspi`, `/warehouses`, `/ozon-pickup-points` |
| **选品、采集与加工** | 8 | `/selection-pool`, `/collect`, `/collect/source`, `/collect/batch`, `/catalog`, `/competitor-monitor`, `/follow-patrol`, `/image-processing` |
| **上品、商品与货源** | 6 | `/listing`, `/listing-logs`, `/products`, `/products/[id]/edit`, `/supply/goods`, `/supply/domestic` |
| **营销、广告与客服** | 4 | `/promotions`, `/advertising`, `/business-insights`, `/chat` |
| **订单、退货与快递** | 10 | `/orders`, `/orders/ship`, `/orders/carriage`, `/orders/logistics`, `/orders/returns`, `/orders/stats`, `/orders/blacklist`, `/domestic-addresses`, `/express/issues`, `/express/returns` |
| **库存与国内仓作业** | 11 | `/inventory`, `/warehouse`, `/warehouse/inbound`, `/warehouse/inspection`, `/warehouse/outbound`, `/warehouse/scan`, `/warehouse/scan-in`, `/warehouse/scan-out`, `/warehouse/print`, `/warehouse/tracking`, `/warehouse-commands` |
| **财务与团队权限** | 6 | `/finance`, `/finance/profit`, `/finance/logistics`, `/settings/staff`, `/settings/sub-accounts`, `/user-color-tags` |
| **服务商 / 货代仓端** | 3 | `/provider`, `/provider/warehouse`, `/provider-invites` |
| **超级管理员后台** | 17 | `/admin/ops`, `/admin/security`, `/admin/settings`, `/admin/integrations`, `/admin/ozon-probe`, `/admin/users`, `/admin/accounts`, `/admin/payments`, `/admin/solo-billing`, `/admin/fee-templates`, `/admin/logistics-rules`, `/admin/warehouse-templates`, `/admin/warehouse-commands`, `/admin/ozon-pickup-points`, `/admin/service-tags`, `/admin/announcements`, `/admin/dashboard-content`, `/admin/catalog`（注：含登录及动态页共 88 个构建路由） |

---

## 7. 后端 API 接口全景目录与契约示例（98 组路由 / 629 端点）

### 7.1 统一响应格式与路由分组总表

后端所有业务端点统一返回标准信封 `{ "code": 1 | 0, "msg": "string", "data": ... }`，错误均携带明确业务提示与 HTTP 状态码。

| 业务域 | 路由前缀汇总 | 认证机制 | 核心能力 |
| --- | --- | --- | --- |
| **探针与认证** | `/health`, `/ready`, `/api/setup`, `/api/auth`, `/api/admin/auth`, `/api/user`, `/api/staff`, `/api/app-version` | 公开 / JWT / Admin 会话 | 存活与就绪探针、注册登录、子账号权限、法律协议签署 |
| **扩展设备与工作台** | `/api/extension-device/*`（13 组子路由）, `/api/extension`, `/api/extension-config`, `/api/extensions` | 配对码 / 设备 Bearer | 设备令牌轮换与吊销、类目众包映射、精铺视频/生图/定价/套图云端协同、签名包分发 |
| **多平台店铺与商品** | `/api/shops`, `/api/products`, `/api/yandex-market`, `/api/ozon-sync`, `/api/ozon-analytics`, `/api/ozon-api-capabilities` | JWT / Cookie | 店铺授权、在线商品分页与 `anomalyOnly=1` 筛选、单品/批量调价与改库存、Yandex 现价预览锁、全店佣金同步 |
| **采集、上品与媒体** | `/api/collect`, `/api/listing`, `/api/source-listing-workflows`, `/api/source-candidates`, `/api/source-capture-views`, `/api/ai-images`, `/api/images`, `/api/watermark-templates`, `/cdn`, `/api/cdn` | JWT / 设备 Bearer | 货源入库与精铺回写、竞品视频转存 `/videos/retransfer`、V2 发布工作台、AI 生图/编辑/翻译/套图、图床 CDN 分发 |
| **订单、物流与仓储** | `/api/orders`, `/api/ozon-carriage`, `/api/returns`, `/api/issues`, `/api/logistics`, `/api/ozon-logistics`, `/api/domestic-addresses`, `/api/logistics-bills`, `/api/logistics-rules`, `/api/ozon-pickup-points`, `/api/inventory`, `/api/warehouse`, `/api/warehouse-commands`, `/api/provider`, `/api/invite` | JWT / Cookie | 订单履约、揽收车次、退货问题件、国内中转仓作业、物流计费规则发布、货代服务商协同 |
| **财务、营销与通知** | `/api/finance`, `/api/account`, `/api/recharges`, `/api/payments`, `/api/dashboard`, `/api/dashboard-content`, `/api/business-insights`, `/api/advertising`, `/api/chat`, `/api/mcp`, `/api/announcements`, `/api/notifications`, `/api/notices`, `/api/supply`, `/api/catalog`, `/api/user-service-tags`, `/api/search`, `/api/export` | JWT / 支付验签 | 财务对账、余额与充值支付、促销防守扫描与定时配置、广告分析、客服自动跟进、公告/通知与导出 |
| **平台治理与运维** | `/api/admin`, `/api/admin/system-config`, `/api/admin/ops`, `/api/admin/system-status`, `/api/admin/payments`, `/api/admin/warehouse`, `/api/admin/logistics-rules`, `/api/admin/extension-rollout`, `/api/admin/ozon-publisher-parity`, `/api/admin/ozon-publisher-rollout`, `/api/admin/ai-prompt-templates`, `/api/admin/ai-cost-reconciliations`, `/api/admin/ai-provider-reconciliations` | Admin 会话（`admin.` 域） | 租户与热配置、实时宿主监控（磁盘/备份/SSL）、AI 提示词与成本对账、发布器一致性与灰度门禁 |

### 7.2 核心接口真实请求 / 响应契约示例

#### 示例 1：服务就绪健康探针（`GET /ready`）

```json
{
  "status": "ready",
  "checks": { "db": "ok", "redis": "ok" },
  "deployment": { "gitCommit": "5c3f57e275f44cf57b0cca213b62cac8e959ff11" }
}
```

#### 示例 2：在线商品异常/拒审一键筛查（`GET /api/shops/:id/products?statusFilter=current&anomalyOnly=1`）

```json
{
  "code": 1,
  "msg": "ok",
  "data": {
    "total": 2,
    "statusFilter": "current",
    "statusCounts": { "current": 279, "archived": 0, "missing": 0, "all": 279 },
    "rows": [
      {
        "id": "cmxx...",
        "platformProductId": "7447369473",
        "offerId": "1092402435936-1",
        "title": "Стакан для зубных щеток из нержавеющей стали 304",
        "price": "38.70",
        "currency": "CNY",
        "stock": 10,
        "ozonStatusName": "未在售",
        "ozonStatusTone": "danger",
        "ozonModelCount": 0,
        "hasOzonIssues": true,
        "ozonErrors": [
          {
            "code": "SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT",
            "label": "重复 SPU 拦截",
            "description": "同款商品重复（店铺 4494016 货号 109240243593611）"
          }
        ]
      }
    ]
  }
}
```

#### 示例 3：后台运维实时宿主遥测（`GET /api/admin/system-status/ops`）

```json
{
  "code": 1,
  "data": {
    "version": "1.0.551",
    "nodeEnv": "production",
    "checks": { "db": { "status": "ok" }, "redis": { "status": "ok" }, "workers": { "status": "separated" } },
    "retention": { "dryRun": false, "syncSuccessDays": 14, "syncFailedDays": 30 },
    "hostTelemetry": {
      "disk": { "status": "ok", "usedPct": 29, "detail": "已用 32.3 GB / 111.9 GB（29%），剩余 79.7 GB" },
      "backup": { "status": "ok", "available": true, "ageHours": 1, "detail": "最近备份：1 小时前 58.9 MB (ss_erp_20261222_065049.sql.gz)" },
      "ssl": { "status": "ok", "host": "ss-erp.com", "daysRemaining": 62, "detail": "ss-erp.com 剩余 62 天（到期 2027-02-21）" }
    }
  }
}
```

#### 示例 4：精铺非服装多变体合卡 + 原视频直传 Ozon 导入载荷（`POST /v3/product/import` 精简示意）

```json
{
  "items": [
    {
      "offer_id": "999987239209-1",
      "description_category_id": 29183107,
      "type_id": 97576,
      "name": "Заколка для волос плюшевая со стразами в форме снежинки, боковая заколка для челки",
      "price": "26.70",
      "old_price": "40.05",
      "currency_code": "CNY",
      "weight": 80,
      "width": 100,
      "height": 50,
      "depth": 100,
      "images": ["https://app.ss-erp.com/api/cdn/users/.../hero-1.png", "https://app.ss-erp.com/api/cdn/users/.../main.png"],
      "attributes": [
        { "id": 9048, "values": [{ "value": "999987239209" }] },
        { "id": 10097, "values": [{ "value": "бежевый" }] },
        { "id": 11254, "values": [{ "value": "{\"content\":[{\"widgetName\":\"raVideo\",\"video\":{\"url\":\"https://ir.ozone.ru/sc-temporary/...mp4\"}}],\"version\":0.3}" }] },
        { "id": 21841, "complex_id": 100001, "values": [{ "value": "https://ir.ozone.ru/sc-temporary/...mp4" }] }
      ]
    },
    {
      "offer_id": "999987239209-3",
      "description_category_id": 29183107,
      "type_id": 97576,
      "name": "Заколка для волос плюшевая со стразами в форме снежинки, боковая заколка для челки",
      "price": "44.70",
      "old_price": "67.05",
      "currency_code": "CNY",
      "images": ["https://app.ss-erp.com/api/cdn/users/.../hero-3.png", "https://app.ss-erp.com/api/cdn/users/.../main.png"],
      "attributes": [
        { "id": 9048, "values": [{ "value": "999987239209" }] },
        { "id": 10097, "values": [{ "value": "бежевый, 1 пара" }] }
      ]
    }
  ]
}
```

---

## 8. 后台异步 Worker 与定时任务矩阵（27 个生产进程）

独立入口 `apps/server/src/worker.ts` 依托 BullMQ + Redis 7 运行，并通过 `worker-registry.ts` 支持 30 秒优雅停机（`SIGTERM` / `SIGINT`）：

| 分组 | Worker 文件 | 职责与运行策略 |
| --- | --- | --- |
| **平台核心同步（7）** | `product-sync.ts`, `order-sync.ts`, `shop-auto-sync.ts`, `finance-sync.ts`, `exchange-rate-sync.ts`, `advertising-sync.ts`, `warehouse-command-poll.ts` | 按店铺隔离拉取 Ozon/Yandex 商品（含 `ozonErrors` 与 `ozonModelCount`）、订单、财务流水、每日汇率、广告报表及仓配指令回执轮询。 |
| **自动运营守护（4）** | `promotion-auto-guard.ts`, `chat-auto-followup.ts`, `category-keywords-feedback.ts`, `scheduled-dispatch.ts` | 每小时巡检 Ozon 促销自动移出亏本商品（打通精铺成本）、买家消息自动跟进、类目真词池反哺更新、定时任务统一调度。 |
| **AI 媒体与图片处理（7）** | `ai-image-generation.ts`, `ai-image-edit.ts`, `ai-image-translation.ts`, `ai-image-suite-generation.ts`, `source-capture-image-transfer.ts`, `ai-provider-reconciliation.ts`, `extension-byok-upload-cleanup.ts` | 异步执行生图/重绘/翻译/套图、采集图片转存 OSS、供应商账单对账、临时 BYOK 暂存文件过期清理。（另含按需规划模块 `ai-media-planning.ts`） |
| **上架发布与对账（3）** | `listing-task-refresh.ts`, `browser-one-click-listing.ts`, `ozon-publish-reconciliation.ts` | 追踪平台导入任务状态、驱动浏览器一键发布任务与 V2 发布结果对账。 |
| **账务与系统运维（6）** | `solo-billing.ts`, `recharge-timeout.ts`, `data-retention-cleanup.ts`, `oss-cleanup.ts`, `notification-cleanup.ts`, `database-backup.ts` | 独立账单结算、超时充值单关闭、历史同步/快照自动留存清理（14d 成功 / 30d 失败 + `VACUUM`）、OSS 孤立对象回收、过期通知清理、定时数据库备份。 |

---

## 9. 数据库架构、ER 关系与实体清单（146 Model / 77 Enum）

### 9.1 核心领域实体关系图（Mermaid ER Diagram）

```mermaid
erDiagram
  User ||--o{ Shop : owns
  User ||--o{ SupplyGoods : collects
  User ||--o{ ExtensionDeviceSession : pairs
  User ||--o{ UserAccount : has
  Shop ||--o{ Product : syncs
  Shop ||--o{ Warehouse : manages
  Shop ||--o{ Order : receives
  Shop ||--o{ SyncJob : executes
  Shop ||--o{ OzonFinanceTransaction : records
  SupplyGoods ||--o{ SourceCaptureSubject : snapshots
  SourceCaptureSubject ||--o{ SourceListingWorkflow : drafts
  SourceListingWorkflow ||--o{ OzonPublishAttempt : publishes
  Order ||--o{ OrderTrackingEvent : tracks
  Order ||--o| OrderCostSnapshot : snapshots
  UserAccount ||--o{ Transaction : logs
  UserAccount ||--o{ RechargeOrder : recharges
  User ||--o{ AiMediaSuite : generates
  AiMediaSuite ||--o{ AiCostReservation : freezes
  AiCostReservation ||--o{ AiCostSettlement : settles
```

### 9.2 全部 146 个数据模型按业务域分布

| 数据域 | 模型数 | 核心代表 Model |
| --- | ---: | --- |
| 1. 账户、会话与审计 | 6 | `User`, `Session`, `LegalAcceptance`, `AuditLog`, `SystemConfig`, `AppVersion` |
| 2. 店铺、商品与类目字典缓存 | 13 | `Shop`, `Warehouse`, `ShopDeliveryMethod`, `Product`, `OzonCategoryCatalog*`, `OzonAttributeDefinitionCache`, `OzonAttributeDictionaryCache`, `OzonAnalyticsCache`, `ShopAnalyticsSnapshot` |
| 3. 货源采集与选品池 | 11 | `SupplyGoods`, `SourceCaptureSubject`, `SourceCaptureSnapshot`, `SourceCandidate`, `SourceQuote`, `SourceOzonCategoryMapping*`, `ProductSelectionRule`, `ProductSelectionPoolItem`, `PlatformCatalogItem`, `CatalogDistributionListing` |
| 4. V2 上架工作流、一致性与灰度治理 | 16 | `SourceListingWorkflow*`, `SourceListingDraftVersion`, `SourceListingPublishIntent`, `OzonPublishAttempt*`, `OzonPublisherParity*`, `OzonPublisherRollout*`, `YandexOfferPublishOperation` |
| 5. AI 媒体、提示词、资产血缘与成本结算 | 26 | `AiPromptTemplate/Revision/TestRun/Release`, `AiImageJob`, `MediaAsset`, `MediaAssetLineage`, `AiMediaWorkflow*`, `AiMediaPlan*`, `AiMediaSuite*`, `AiTranslationCache`, `AiUsageDaily*`, `AiCostReservation`, `AiCostSettlement`, `AiProviderReconciliationEvent`, `WatermarkTemplate` |
| 6. 扩展设备配对、授权与 BYOK 审计 | 15 | `ExtensionDevicePairingCode`, `ExtensionDeviceSession`, `ExtensionDeviceRefreshFamily/Credential`, `ExtensionDeviceShopGrant`, `ExtensionDeviceAssignmentGrant`, `ExtensionCommandGrant/Receipt`, `ExtensionByokExecutionBatch*`, `ExtensionDeviceSecurityEvent` |
| 7. 物流规则引擎与官方费率采集 | 17 | `LogisticsRuleChannel/Revision/Release/Assignment/Event`, `ShopDeliveryMethodRuleBinding`, `OfficialSellerFormulaResolution`, `LogisticsCaptureTask/Candidate*`, `LogisticsOfficialInputUnitContract`, `LogisticsScopeBootstrap/CompanyProbe`, `ShopOzonCompanyBinding`, `WarehouseOzonOriginBinding` |
| 8. 订单、退货、揽收与物流账单 | 11 | `Order`, `OrderTrackingEvent`, `OzonCarriageOperation`, `Return`, `ExpressIssue`, `LogisticsBill`, `CainiaoPackage`, `OzonPickupPoint`, `DomesticAddressTemplate`, `WarehouseTemplate`, `WarehouseUpdateCommand` |
| 9. 本地仓储与货代服务商 | 7 | `InventoryItem`, `InventoryRecord`, `WarehouseLog`, `ProviderClient`, `ServiceTagConfig`, `UserServiceTag`, `SyncJob` |
| 10. 资金账户、支付充值与利润统计 | 13 | `UserAccount`, `Transaction`, `BalanceLog`, `PaymentProvider`, `RechargeOrder`, `PaymentNotifyLog`, `ManualPaymentQRCode`, `ExchangeRate`, `OzonFinanceTransaction`, `OrderCostSnapshot`, `AccountMonthlyStat`, `ShopBillingConfig`, `SoloBillingSnapshot` |
| 11. 公告、通知与内容运营 | 5 | `Announcement`, `AnnouncementRead`, `Notification`, `Notice`, `DashboardContentBlock` |

---

## 10. 安全架构、权限模型与平台风控合规

![系统安全登录与角色隔离入口](assets/preview-login.png)

1. **多层次认证与租户隔离**：
   - Web 端使用 `HttpOnly` Cookie + JWT 会话，超级管理后台强制隔离至 `admin.` 独立子域；
   - 浏览器扩展通过一次性配对码换取短期 `Bearer` 设备会话令牌（支持刷新族轮换与单设备即时吊销），云端构建严格禁止 Cookie 同步；
   - 全量数据库读写在 Prisma 查询层强制绑定 `userId` / `shopId`，杜绝越权访问（IDOR）。
2. **输入边界与防注入**：
   - 全量 HTTP 路由使用 `Zod` 严格校验入参；ORM 层采用 Prisma 参数化查询；外部媒体拉取执行协议与域名白名单防 SSRF；
   - Ozon/Yandex API Key、AI 模型密钥与运维告警 Webhook 均经加密落库，日志输出打码，零明文硬编码。
3. **浏览器扩展安全门禁**：
   - `runtime-message-policy.js` 严格校验 `sender.id`、`sender.url`、`frameId > 0` 与 `documentId`；
   - `verify-extension-package.mjs` 执行 452 项静态检查（扫描 `eval` / `new Function` / 敏感文件 / 未授权主机权限 / Manifest V3 合规）。
4. **电商平台风控与审计留痕**：
   - `prohibited-goods.js` 三级违禁词与 `#Хештеги` 过滤；内衣/泳装平铺防露肤生图护栏；上传队列遇 `429/502` 立即暂停保护账号；
   - 生产环境开启 `AuditLog`（`security_audit_log_enabled=true`），关键管理与资金操作全量留痕。

---

## 11. Ed25519 签名发布、备份门禁与生产运维体系

```mermaid
flowchart LR
  Commit["Git main 提交<br/>(PR 审查 + 单测全绿)"] --> Pack["package-extension-release.mjs<br/>纯净快照构建 Cloud / Local 包<br/>生成 SHA-256 & Evidence"]
  Pack --> Sign["sign-extension-release.mjs<br/>离线 Ed25519 私钥分离签名<br/>公钥环验签通过"]
  Sign --> GH["发布 GitHub Release<br/>上传 COM / CN / Local 签名包"]
  Sign --> Backup["生产 VPS 备份与恢复演练<br/>backup-db.sh + 临时库实测恢复<br/>产出 commit 绑定 attestation.json"]
  Backup --> Deploy["deploy.sh / deploy-pilot.sh<br/>非特权构建 → 校验签名与备份认证<br/>原子切换 current 软链 → 重启服务"]
  Deploy --> Verify["验收与自愈<br/>GET /ready (db/redis ok)<br/>/admin/ops 磁盘/备份/SSL 全绿"]
```

- **存储自愈与防磁盘告警**：线上已启用 `data-retention-cleanup`（14 天成功 / 30 天失败同步任务实清 + `VACUUM`）、每日 04:30 `/usr/local/sbin/ss-erp-prune-ops-artifacts.sh`（自动保留最新 10 份数据库备份与发布包）以及 `systemd-journald` 200M 日志上限。

---

## 12. 人工审计核查清单与软著材料提取指引

### 12.1 人工审计一键核验命令清单

| 审计维度 | 执行命令 / 检查入口 | 合格标准 |
| --- | --- | --- |
| 精铺通道边界与体积守卫 | `node --test scripts/jingpu-lane-boundary.test.mjs` | 0 违规（单文件 ≤600 行、总目录 ≤8000 行） |
| 扩展安全与 MV3 合规门禁 | `node scripts/verify-extension-package.mjs` | 0 失败、0 警告（452 项全通过） |
| 精铺核心业务回归测试 | `node --test scripts/m44-*.mjs scripts/m45-*.mjs scripts/m46-*.mjs scripts/m47-*.mjs` | 全部测试用例 PASS |
| 服务端单测与编译构建 | `pnpm --filter server test && pnpm --filter server build` | Vitest 与 tsup 构建零报错 |
| 前端类型检查与生产构建 | `pnpm --filter web build` | 88/88 页面编译与类型检查通过 |
| 双生产环境实时健康核查 | `GET /ready`、`/admin/ops`、`/admin/security` | `db/redis: ok`、磁盘 <70%、备份 <26h、SSL >21d、审计日志开启 |

### 12.2 申请计算机软件著作权（软著）材料提取建议

1. **《软件说明书 / 用户操作手册》**：可直接以本文档第 1、2、3、5、6、10 章为正文基础（已内置 10 张高清晰度脱敏实景截图与 5 张标准 Mermaid 架构/时序/ER 流程图），导出为 Word / PDF 即可满足软著图文说明书要求（建议 18~28 页）。
2. **《源程序鉴别材料（前后各 30 页，约 3,000 行）》**：按逻辑顺序连续摘取核心原创业务代码（每页 ≥50 行，去掉大段空行与注释）：
   - **前 30 页（服务端入口与核心业务）**：`apps/server/src/index.ts` → `apps/server/src/services/product-sync-metadata.ts` → `apps/server/src/services/product-promotions.ts` → `apps/server/src/workers/promotion-auto-guard.ts` → `apps/server/src/services/source-video-transfer.ts` → `apps/server/src/services/ops-host-telemetry.ts`；
   - **后 30 页（扩展精铺直连算法引擎）**：`extensions/ss-erp/shared/ozon/variant-key.js` → `extensions/ss-erp/shared/ozon/attribute-plan.js` → `extensions/ss-erp/shared/ozon/jingpu-pricing.js` → `extensions/ss-erp/shared/ozon/prohibited-goods.js` → `extensions/ss-erp/shared/ozon/direct-video-upload.js` → `extensions/ss-erp/lanes/jingpu/review.js` → `extensions/ss-erp/lanes/jingpu/upload.js`。
3. **登记一致性核对**：确保软件申请表中的软件全称、版本号（如 `V1.0` 或 `V1.0.551`）、开发完成日期与页眉页脚、说明书封面完全一致。
