# 更新日志

项目的显著变更在此人工整理，格式遵循 [Keep a Changelog 1.1.0](https://keepachangelog.com/zh-CN/1.1.0/)。
浏览器扩展采用 `major.minor.patch` 版本号；整个 ERP 尚未声明严格遵循语义化版本规范。
版本日期表示官网公开发布日期；仅提交、签名或部署的变更保留在 `Unreleased`，不视为公开发布。
本文件从 `1.0.395` 起整理已核实的公开版本；未在官网公开的候选版本不列为已发布版本。

## [Unreleased]

- （暂无未发布变更；新提交请关联对应 GitHub Issue 编号。）

## [1.0.565] - 2027-01-02

### Added (M65 — 本地多平台以图搜同款批量补查 + L2 云端图搜 OneBound 适配器 + 后台 L2 总开关)

- **扩展本地多平台以图搜同款**：
  - 1688 复用 H5 MTOP 直连；新增先下载主图并统一转 JPEG（webp 在 1688 图搜返回空结果），Ozon 图片域名不可达时退回国内镜像域名；Ozon 主图下载带 8 秒超时。
  - 淘宝：通过淘宝自己的图片链接图搜结果页（`s.taobao.com/search?imgSearchUrl=…`）返回结构化候选（价格、销量、店铺、主图）；无淘宝登录态时该方法同样能返回结果。实测 1 个 SKU 约 2~6 秒返回 20 条。
  - 拼多多批发：登录后调用 `pifa.pinduoduo.com` 页面内上传与搜索请求，仅在成功时返回批发价（分转元）；未登录时直接返回「需要登录」而不发请求。修复了页面模块导出名变化导致旧拼多多页面桥失效的问题。**拼多多已登录路径未在本机实测。**
  - 闲鱼：网页版（goofish.com）未提供以图搜接口，未纳入本地补查，界面已注明。
- **按 SKU 取 Ozon 主图**：新增扩展消息 `ss-erp:ozon-product-main-image`（仅 ERP 页面可发），复用静默 Ozon 标签页 + 风控熔断的 quick 采集；批次明细新增 `PATCH …/items/:itemId/image` 回填（已有主图不覆盖）。
- **本地批量补查调度**（`/collect/costing` 批次面板）：严格串行，每次调用间隔按距上次调用满 3.5 秒动态等待；只补查未审核、非剪枝、尚无采购价的条目；遇未登录 / 滑块 / 429 / 502 立即停止并保留已查到的其它平台结果，可再次点击从剩余条目续跑。新增 `GET …/batches/:batchId/local-research-queue`。
- **多平台候选写入**：`apply-candidates` 按 1688 → 拼多多批发 → 淘宝零售排序；报价池只取 1688 批发价（无 1688 时退到拼多多批发），淘宝/拼多多批发价只作为备选候选展示；L1 缓存按平台分开写入。
- **L2 云端图搜适配器**：内置万邦 OneBound 适配器（`SOURCE_IMAGE_SEARCH_API_URL=https://api-gw.onebound.cn/1688/` + `SOURCE_IMAGE_SEARCH_API_KEY` + `SOURCE_IMAGE_SEARCH_API_SECRET`，先 `upload_img` 再 `item_search_img`，仅支持 1688，密钥不出现在响应/错误里）；`rateLimited` 限流码（4008/4013）与 HTTP 429/502 一样熔断本次批次剩余 L2 调用。**未配置真实密钥，未对 OneBound 生产接口实测。**
- **后台 L2 云端图搜总开关（默认关闭）**：后台「设置 → 功能开关 → L2 云端图搜」（SystemConfig `feature_cloud_image_search`，默认 `false`）。关闭时即使批次勾选 L2、环境变量已配置，批次 Worker、批量核价接口和扩展设备图搜接口也不调用商用云端图搜，只走 L0 映射 / L1 缓存 / 本地扩展 L3；核价页 L2 勾选项显示「不可用」并提示开启路径。

## [1.0.564] - 2027-01-01

### Fixed (M64 修补 — 本地扩展补查闭环与 L2 熔断)

- 修复「本地扩展补查 (L3)」在 ERP 页面被扩展消息白名单拦截、点击无效的问题（`1.0.563` 已部署但未在官网公开，该按钮在其中不可用）。
- 修复补查成功后快审抽屉仍保留旧采购价和货源的问题；补查替换报价后须重新人工确认，已导入商品不再允许替换。
- 修复 L2 图搜熔断后未搜索的商品被误记为已处理、无法「重试失败」的问题；HTTP 4xx/5xx 同样计为可重试失败。
- 去掉界面上没有实测依据的「省 40%~60% / 省一半图搜额度」文案。

## [1.0.563] - 未公开发布（2027-01-01 仅部署服务端）

### Added & Improved (M64 — Web→扩展 L3 本地补查闭环、L2 商用图搜适配增强与 429/502 熔断)

- **Web 快审台一键唤起本地扩展补查（L3 闭环）**：
  - `/collect/costing` 快审抽屉新增「本地扩展补查 (L3)」按钮：通过 `sendToExtension` 调用已配对的 SS ERP 浏览器扩展执行 1688 H5 MTOP 以图搜同款（复用 `ss-erp:ozon-source-image-search`），无需打开 1688 网页；
  - 新增 `POST /api/source-candidates/batches/:batchId/items/:itemId/apply-candidates`：校验批次/条目租户归属，标准化扩展回传的候选报价并持久化，同步回写 L1 24h 团队共享缓存，随后用统一含税引擎权威重算结论与利润。
- **L2 商用图搜适配增强（`apps/server/src/services/source-image-search.ts`）**：
  - `normalizeSourceImageOffers` 兼容多种常见商用图搜返回结构（`data.offerList` / `result.items` / `offers` / `list`），支持 `offer_id` / `offerTitle` / `price` 对象 / `tradePrice` / `picUrl` / `companyName` / `detail_url` 等字段别名；
  - `queryPluggableCloudImageSearch` 支持 `SOURCE_IMAGE_SEARCH_API_TIMEOUT_MS` 超时控制（默认 15s），单次调用不重试；
  - 批次 Worker 对 L2 上游返回 HTTP 429/502 立刻熔断本次批次剩余 L2 调用，避免继续冲击风控，失败条目可通过「重试失败」恢复。
- **核价公式计算基准**：1,000 条随机合成数据的纯公式计算耗时 6.6ms，不含数据库、队列与图搜；真实清单的剪枝比例和图搜命中率尚未测量。

## [1.0.562] - 2026-12-25

### Added & Improved (M63 — 搜前最高采购价剪枝、持久化核价批次中心、候选快审台与 L0 自有映射库)

- **扩展导出 `.xlsx` 补齐主图链接列（`extensions/ss-erp`）**：
  - `list-filter-and-export.js` 导出标准 `.xlsx` 新增第 18 列「主图链接」（`A1:R` 自动筛选），导出后直接拖入 ERP `/collect/costing` 即可自动携带 Ozon 主图触发 L0/L1/L2 供数链路。
- **搜前最高可接受采购价反算与智能剪枝（`packages/shared`）**：
  - `ozon-costing-engine.ts` 新增 `computePreSearchPurchaseBudget`：在图搜前先按 Ozon 售价、真实重量/体积重运费档、含税 VAT（默认 22%）、佣金、杂费和目标毛利率反算「保本采购上限」与「达标最高可接受采购价」，低于阈值直接 0 成本剪枝跳过图搜，并对缺重商品采用理论最低运费（¥3.12）乐观兜底防误杀；修复缺重但含长宽高三维尺寸时按体积重计费。
- **持久化核价批次中心（PostgreSQL + BullMQ）与 L0 团队映射库（`apps/server`）**：
  - 新增迁移 `20261225120000_add_costing_batches_and_verified_mappings`：创建 `costing_batches`、`costing_batch_items`（带 `(batch_id, user_id)` 复合租户一致外键）及 `verified_source_mappings`（L0 人工确认 `Ozon SKU ↔ 货源` 映射资产库）；
  - 新增 BullMQ 后台 Worker `workers/costing-batch.ts`（单批支持 1～2,000 SKU 断点续跑、原子抢占防并发重复、条件更新防覆盖人工审核、按 `batchId` 去重、暂停/恢复/只重试失败、调参 0 搜图秒级重算）及路由 `routes/costing-batches.ts`。
- **候选池键盘快审工作台（`apps/web`）**：
  - `/collect/costing` 升级为持久化批次中心，新增左右分栏快审抽屉 `costing-fast-review-drawer.tsx`，支持最多 12 个候选供应商对照与红绿预算标注、键盘快捷键极速审核（`1~6` / `Enter` / `X` / `S` / `J/K` / `Esc`）、确认同款自动沉淀 L0 映射库、导出完整二次 `.xlsx` 与一键批量导入待上架库。

## [1.0.561] - 2026-12-25

### Added & Fixed (M62 — 统一含税多因子核价引擎、列表三态筛选/XLSX 导出与批量核价工作台)

- **统一含税核价引擎与零依赖 `.xlsx` 编解码（`packages/shared`）**：
  - 新增 `ozon-costing-engine.ts`：统一俄罗斯含税倒算 VAT（默认 22%，支持 0% / 5% / 22%）、GUOO/RETS 分段运费与跨档建议价收敛、去极值多报价采购价池（最多 12 报价去最高最低 + `±40%` 离群过滤 + 3 级兜底）、套装/多件装及重量/容量/尺寸冲突识别、多因子决策状态机（默认目标毛利 20%、>80% 超高毛利错款预警）；
  - 新增 `xlsx-codec.ts`：零外部依赖标准 OOXML `.xlsx` 读写与智能表头映射，直接兼容各类中英文核价模板及扩展导出清单，内置防公式注入。
- **扩展端全入口核价升级与 Ozon 列表三态筛选/XLSX 导出（`extensions/ss-erp`）**：
  - 修复 `ozon-panel.js` 详情页 VAT 卡片错传 `costRMB` 导致漏算成本及写死 5% 文案缺陷，接入 `0% / 5% / 22%` 一键切换与含税倒算；
  - `source-costing/panel-core.js` & `source-costing-panel.js` 接入含税 VAT 对比与多件装/规格冲突告警；
  - `list-filter-and-export.js` & `ozon-list-overlay.js` & `mtop-image-search.js` 升级：列表新增三态筛选（命中 / 数据不足 / 过滤）与宽松模式开关、17 列零依赖标准 `.xlsx` 导出，1688 同款核价抽屉接入真实重量运费档、实时汇率、去极值采购价与本地即时 VAT 切换。
- **ERP 服务端权威重算与 `/collect/costing` 批量核价工作台（`apps/server` & `apps/web`）**：
  - `source-candidates.ts`：`POST /sync` 服务端权威重算利润；新增 `POST /batch-costing`（实时汇率 + 并发查 L1 团队缓存/L2 商用图搜）与 `POST /batch-import-to-collect`（事务按精确 SKU 去重入库、拦截淘汰商品、国内货源导流 `/collect/source`）；
  - Web 端新增 `/collect/costing` 批量核价工作台，支持 `.xlsx`/`.csv` 导入与粘贴、多 Sheet 切换、分批核价、导出二次 `.xlsx` 及勾选一键导入待上架库。

## [1.0.560] - 2026-12-24

### Added & Improved (M61 — Ozon 跨国卖家卡前置识别、错误词典与一键转独立建卡)

- **前置识别中国跨境卡 vs 俄罗斯本土卖家卡**：新增共享模块 `packages/shared/src/ozon-seller-origin.ts`（`inferOzonSourceSellerOrigin` / `summarizeFollowSellerOriginRisk`），采集入库自动落盘 `metadata.sourceSellerOrigin`；`POST /api/collect/publish-ozon` 对含俄本土源卡的 `follow`（`import-by-sku`）前置拦截或按需自动转 `/v3/product/import` 独立建卡（原产国自动设为中国 `Китай`）；采集上架弹窗支持自动切换「复制商品（独立建卡）」并展示风险提示与自动回退开关。
- **跨国卖家卡错误字典补齐**：`packages/shared/src/ozon-error-hints.ts` 新增高优先级规则 `OZON_CROSS_COUNTRY_SELLER_COPY_FORBIDDEN` 及 `isCrossCountrySellerCopyError`，精准匹配中/俄/英跨国复制报错并给出明确指引。
- **上架日志一键转独立建卡闭环**：新增 `POST /api/listing/tasks/:id/convert-to-clone` 与 `ListingJobDetailDialog` 顶部/单条失败项「一键转独立建卡（原产国改中国）」按钮，点击自动标记俄本土源卡并跳入 `/collect?convertCloneIds=...` 打开 `clone` 模式确认上架弹窗。

## [1.0.559] - 2026-12-23

### Changed & Hardened (M59–M60 — `orders` 拆包唯一键迁移 + 第三批外围模块双引擎审计整改)

- **`orders` 表 Ozon 拆包原生表结构迁移与财务归属隔离（M59）**：
  - `schema.prisma` 与前向迁移 `20261223120000_order_unique_posting_number`：`Order.postingNumber` 升级为非空唯一键 `@@unique([shopId, postingNumber])`（保留 `@@index([shopId, platformOrderId])`），迁移前置 fail-fast 校验空值与重复，绝不静默篡改包裹号；
  - `order-sync.ts`、`order-sync-direct.ts`、`yandex-order-sync.ts` 全链路切至 `shopId_postingNumber`；`ozon-finance-accrual.ts` 精确按 `postingNumber` 隔离拆包财务流水避免同父订单跨包裹重复计费；`ozon-order-sync-contract.ts` 按本地业务日分键缓存汇率消除跨日错算。
- **P0 跨租户修复与外围业务并发/原子性整改（M59 / M60 — Claude + Codex 双向盲审）**：
  - `logistics-bill.ts`：修复普通用户传 `?shopId` 跨租户查询 IDOR；已结算账单 `PUT`/`DELETE` 原子限定 `status: 'pending'`（409）并加严格 Zod 类型范围校验；批量结算返回 `updateMany` 真实结算数；
  - `inventory.ts`、`warehouse-command.ts`、`warehouse-template.ts`、`warehouse-command-poll.ts`：库存出库条件原子防负库存与省略旧成本、初始化事务化；仓库指令凭证前置解密、`accept`/`reject` 原子抢占、禁止撤回 `accepted/running`、校验非空 `operation_id`、单指令异常隔离与 `accepted`/`running` 超时收敛；
  - `services/recharge.ts`、`routes/recharge.ts`、`issue.ts`、`supply.ts`：手工充值凭证提交条件原子更新、统一密钥去空白并拒绝空密钥验签、严格校验凭证图地址；异常件关闭/编辑防并发覆写；货源非 CNY 采购价按 `Prisma.Decimal` 精确折算写入 `originalPrice`/`originalCurrency`/`exchangeRateUsed`/`priceNeedsReview`；
  - `lib/shop-config-lock.ts`、`advertising.ts`、`ozon-advertising-sync.ts`、`promotion-auto-guard.ts`、`chat-auto-followup.ts`：统一店铺配置行锁局部合并；广告统计批次失败保留上一份完整快照；促销防守遍历全部活动按游标分页并按真实回执区分退促/保护/失败；自动跟进保护异常日志、游标分页扫描并标记 `pending_dispatch` 不再伪造 `sentAt`。

## [1.0.558] - 2026-12-23

### Fixed & Hardened (M57–M58 — 第二轮双引擎审计与并发一致性全量收口)

- **子账号配额并发锁、fail-closed 保护与同步防漏（Task A）**：
  - `staff.ts`、`invite.ts` 在根账号 `FOR UPDATE` 行锁下重读主账号最新套餐与活跃子账号数（含 `SUSPENDED -> ACTIVE` 恢复复核），杜绝并发超额与停用恢复绕过；
  - `entitlement.ts`、`shop.ts`、`staff.ts`、`invite.ts`、`mcp.ts` 改用 `getStrictConfig('feature_membership_enforcement')`（配置读取异常时 fail-closed 返回 503）；
  - `shop-auto-sync.ts` 排除单笔 Webhook 推送记录避免饿死 30 分钟兜底增量轮询；`product-sync.ts` 对照平台 `list.total` 复核抓取完整性，未抓全不误清库存且游标异常直接失败重试。
- **核心业务路由并发一致性与计算修复（M57 / M58）**：
  - `platform-catalog.ts`：月度结算取消 `take: 300` 截断汇总改为全量聚合；货盘发布校验同店货号跨商品碰撞，失败分支保护 `submitted/active/succeeded/imported_no_warehouse` 不被覆写；
  - `product.ts`：显式指定仓库更新遇到 `WAREHOUSE_WRONG_STATUS` 时禁止自动跨仓改写其他仓库存；单件改价未传 `minPrice`/`oldPrice` 时保持原值不误清空；
  - `order.ts`：采购回填按 `orderId > platformOrderId > purchaseOrderId` 唯一定位并拒绝多条歧义写入；更换采购单未带新金额时清空旧采购金额；服务标签严格校验全为启用态非空字符串；
  - `return.ts`：退件审核改用 `status: 'pending_review'` 原子条件更新（并发返回 409）且拒绝时清空 `acceptedAt`；
  - `business-insights.ts`、`chat.ts`、`yandex-market.ts`：所有 `shop.config` 写入统一加 `shops` 行锁重读合并防覆盖；修复 `/relist` 误写零售价为人民币采购价、`/seo-optimize/apply` 禁止回退假价格 `'100'` 与硬编码 `vat: '0'`、以及经营诊断的 KZT 汇率、`offerId` 映射、退货 `quantity` 与混合价订单分摊。

## [1.0.557] - 2026-12-23

### Security & Stability (M56 — Claude + Codex 双引擎审计全量整改)

- **P0 跨租户权限与资金安全修复**：
  - `apps/server/src/routes/staff.ts` & `warehouse.ts`：普通卖家创建子员工归属 `USER` 角色，仓库端严格区分平台直属 `STAFF` 与仓主下属 `STAFF`，彻底阻断跨租户访问他人店铺/订单；
  - `apps/server/src/routes/warehouse.ts`：`POST /api/warehouse/scan-out` 事务内原子抢占出库状态防重复扫码双扣，预付/月结均改用条件原子扣款消除并发丢账；
  - `apps/server/src/routes/provider.ts`：`POST /api/provider/warehouse/bill-order` 禁止自计费、校验单价边界、事务内原子防重并校验客户余额条件原子扣款。
- **P1 同步数据完整性、MCP 与会员边界修复**：
  - `apps/server/src/workers/order-sync.ts`：Ozon 拆包订单（同 `order_id` 多 `posting_number`）按包裹独立落库不互相覆盖（兼容存量历史订单、无需删店重建），SoloSeller 扣费改用事务内条件原子扣款防止扣成负余额；
  - `apps/server/src/workers/product-sync.ts`：以 `getProductList` 全量商品 ID 判存防止详情接口偶发缺失误标 `MISSING` 清库存，新增分页游标判重/判空防死循环；
  - `apps/server/src/workers/finance-sync.ts`：无 Redis 内联同步补齐月报刷新；
  - `apps/server/src/routes/mcp.ts`：`POST /api/mcp` 校验账号启用状态与 `agent_mcp` 会员门禁，密钥管理拦截子账号并校验 `shopIds` 归属；
  - `apps/server/src/services/membership.ts`、`account.ts`、`admin.ts`、`invite.ts`：保护永久有效会员不被卡密/延期覆写为有限天数、禁止未到期旗舰版误降档、禁止 0 元自助续费、接入 `maxSubAccounts` 子账号上限，并将套餐全局配置与卡密签发收紧至超级管理员。
- **前端体验、埋点精准度与精铺定价边界修复**：
  - `apps/web/src/lib/api.ts`、`telemetry.ts`、`landing/page.tsx`：引入 `cacheEpoch` 与 `inFlightGets` 失效隔离、新增 `noAuthRedirect` 并将落地页登录探测修正为 `/api/user/me`、修复 `TIMEOUT` 埋点上报、`apiDownload` 校验 `res.ok`、前后端 `durationMs <= 600000` 对齐及 `ops-metrics` 排除 3xx；
  - `register/page-client.tsx`、`dashboard/page.tsx`、`finance/page.tsx`、`finance/profit/page.tsx`、`vat-profit-estimator.tsx`：解耦注册页验证码与套餐加载、清理倒计时定时器、补齐异步 `try/finally` 与切店防乱序、更换凭证清空旧图、VAT 速算器超限显式提示；
  - `extensions/ss-erp/shared/ozon/jingpu-pricing.js`：先按持久化精度规整费率再校验总和 `< 90%`，并修正超大件兜底分支按含税售价目标毛利率反算。

## [1.0.556] - 2026-12-23

### Added

- **ERP 会员功能权益、使用时长管理与兑换码（卡密）闭环（M54）**：
  - **可配置套餐与 ERP 功能权限矩阵**：新增 `membership_plans_config` 配置项与 `GET/PUT /api/admin/membership/plans`，管理员可在 `/admin/users` →「套餐与功能配置」中直接编辑三档套餐月价、店铺上限、子账号上限、勾选 7 项进阶 ERP 功能（促销自动防守、跟卖巡查、竞品店铺监控、广告分析、智能经营诊断、Agent/MCP 接入、数据批量导出）并一键切换总拦截开关 `feature_membership_enforcement`（默认关闭，不阻断存量用户）；新增统一门禁 `requireFeatureEntitlement` 接入对应路由；
  - **使用时长快捷管理与到期提醒**：新增 `POST /api/admin/users/:id/membership/extend`（在 `/admin/users` 编辑弹窗直出 `+7天试用` / `+30天` / `+90天` / `+365天` 按钮，叠加剩余天数且不降档）；新增 `MembershipExpiryBanner` 在付费会员到期前 7 天或已到期时于顶部温和提醒并支持当次会话关闭；
  - **会员时长兑换码（卡密）**：新增非破坏性 Prisma 迁移 `20261223060000_add_membership_redeem_codes`（`membership_redeem_codes` 表），管理员可在 `/admin/users` →「时长兑换码」批量生成/复制/作废卡密，用户在 `/finance` 输入卡密经事务条件原子核销并自动叠加使用时长；
  - **新用户注册自动赠送免费试用与首页/注册页/工作台展示**：新增 `membership_signup_trial_days`（默认 7 天，设 0 关闭）与 `membership_signup_trial_tier`（默认 `PRO`）、公开接口 `GET /api/auth/public-plans`；`/landing` 官网首页新增「套餐与试用」分区与首屏试用引导，`/register` 显示注册立赠免费试用提示，`/dashboard` 工作台新增当前会员与剩余时长紧凑条；
- **俄罗斯跨境 22% 增值税（VAT）利润核算与定价支持（M55）**：
  - `GET /api/finance/profit` 与 `/finance/profit` 利润分析页新增跨境增值税率参数（支持 `0% / 10% / 22% 俄VAT` 一键切换，按含税价剥离公式 `售价 × VAT / (1 + VAT)` 核算税额与税后净利），并新增可折叠「单品含税利润与售价速算器」（实时给出税后净利、保本最低售价与目标净利建议售价）；
  - 扩展精铺利润反算定价模板（`shared/ozon/jingpu-pricing.js` / `settings-render.js` / `workbench.html`）新增可选 `vatRate`（默认 `0%`，可填 `22%`），反算售价与亏本预警自动扣减增值税。

## [1.0.555] - 2026-12-23

### Fixed

- **官网发布离线全量门禁修复（`POST /api/shops` 会员配额入参、Topbar 徽章字段与全量 `tsc` 清零）**：
  - 修复 `apps/server/src/routes/shop.ts` 中 `POST /api/shops` 调用 `checkShopCreationQuota` 漏经 `resolveEffectiveMembership` 的入参缺陷；
  - 修复 `apps/server/src/services/ops-metrics.ts` 严格索引类型检查与 `topbar.tsx` / `AuthUser` 会员展示字段（`label` / `daysRemaining`）对齐；
  - 更新 `scripts/jingpu-lane-bench-fixes.test.mjs` B5 断言以匹配 M47 利润反算定价模板扩展字段，全量 `pnpm release:jingpu:gate` 门禁（含 6GB 堆全仓库 `server tsc --noEmit`）全部通过。

## [1.0.554] - 2026-12-23

### Security

- **财务手动充值接口越权修复、CSV 导出防注入与 Webhook 恒定时间校验（M53）**：
  - `POST /api/finance/recharge`（`apps/server/src/routes/finance.ts`）修复缺失管理员角色校验导致普通用户可直接自助增加 `User.balance` 的高危漏洞，强制限制 `role === 'ADMIN'` 并记录 `AuditLog`；
  - `apps/server/src/routes/ozon-sync.ts` 对 `/notify/:shopId/:token` 通知密钥改为 `crypto.timingSafeEqual` 恒定时间比对，防止时序侧信道探测；
  - `apps/server/src/routes/export.ts` 修复 CSV 导出公式注入风险（中和 `=`/`+`/`@`/`-非数字` 开头单元格）与非法日期参数导致的 500 报错；
  - `apps/server/src/routes/account.ts` 会员余额扣款改为事务内条件原子扣减防并发双花，并禁止子账号直接消费主账号余额开通会员。

### Added

- **系统可维护性埋点与接口诊断看板（M50）**：
  - 新增 `apps/server/src/services/ops-metrics.ts`（纯内存有界统计、零数据库膨胀，汇总 HTTP 路由请求量 / P95 延迟 / 2xx-4xx-5xx / 慢请求 >1500ms、近 30 条脱敏异常流、客户端埋点与错误归集）；
  - 新增 `POST /api/telemetry/events`（鉴权 + 60/min 限流 + Zod 校验 + 邮箱/手机号/密钥脱敏）及 `POST /api/admin/system-status/ops/telemetry/reset`；
  - 前端新增 `apps/web/src/lib/telemetry.ts`（防抖批量上报、全局 `window.error`/`unhandledrejection` 捕获、`trackPageView`、`trackFeatureUse`）、Dashboard 级 React 错误边界 `apps/web/src/app/(dashboard)/error.tsx`，以及 `/admin/ops` 实时「系统埋点与接口维护看板」。
- **轻量可选会员权益与配额系统（M51）**：
  - Prisma 增量迁移 `20261223020000_add_user_membership_fields` 为 `users` 新增 `membership_tier`（默认 `FREE`）、`membership_expires_at`、`membership_note`；
  - 新增 `apps/server/src/services/membership.ts`（基础版/专业版/企业版三档套餐、到期自动降级、管理员豁免、可选店铺上限配额）；
  - 新增 `POST /api/account/membership/upgrade` 余额事务开通/续费、`/finance` 会员权益与套餐卡片、Topbar 轻量套餐徽章、`/admin/users` 会员管理列与编辑弹窗，以及 `feature_membership_enforcement`（默认关闭，不阻断存量用户开店）。
- **订单列表与打包发货页「一键原货源采购」链接（M52）**：
  - 新增 `apps/server/src/services/order-source-lookup.ts`，在 `GET /api/orders` 中一次批量关联 `SupplyGoods`（含精铺直连 `metadata.directListing` 的 `offerId`/`productId`），自动还原 1688/淘宝/天猫/拼多多采购链接与参考进价，并在 `/orders` 与 `/orders/ship` 商品行直出「采购」按钮。

### Fixed & Improved

- **后台 Worker 容错隔离与被封店铺永久退避（M49 / M53）**：
  - `apps/server/src/services/shop-auto-sync.ts` 扩展永久凭据/封禁错误正则覆盖中文 Ozon 403 提示，避免已受限店铺每 6 分钟反复重试；
  - `apps/server/src/workers/order-sync.ts` 与 `product-sync.ts` 对永久凭据错误抛出 BullMQ `UnrecoverableError` 停止无效 3 次重试；
  - `apps/server/src/workers/finance-sync.ts` 与 `solo-billing.ts` 实现单店铺/单用户 `try/catch` 故障隔离，避免单个失效店铺或异常账号中断全量每日财务同步与月度账单快照。

## [1.0.553] - 2026-12-23

### Fixed & Improved

- **超管系统设置租户业务数据隔离与 AI 媒体配置收拢（M48）**：
  - `apps/server/src/routes/system-config.ts` 新增 `isInternalTenantDataConfigKey`，在 `GET /api/admin/system-config` 中过滤按用户/店铺落库的业务数据键（`buyer_blacklist_v1:*`、`competitor_shop_monitor_v1:*`、`follow_sale_patrol_v1:*`、`chat_auto_followup_log:*`、`mcp_api_keys_v1*`、`mcp_key_hash_v1:*`、`extension_telemetry_rollup_v1`），防止租户业务数据泄漏至超管「系统设置 → 通用」面板；
  - `apps/web/src/components/admin/settings/ai-settings-panel.tsx` 将云端托管生图/图片翻译的 6 项开关、额度与单价配置统一移入底部默认折叠抽屉，顶层仅保留日常活跃的文本 AI 服务与文本额度。

## [1.0.552] - 2026-12-22

### Changed & Documentation

- **超管系统设置 AI 面板收拢优化**：
  - `apps/web/src/components/admin/settings/ai-settings-panel.tsx` 顶层保留日常活跃的「AI 文本服务（客服与网页端翻译/文案）」「功能与额度」与「AI 用量诊断」，将云端托管 AI 生图、图片翻译 Provider、Prompt Registry 与已退役旧版 BYOK 开关统一收拢进默认折叠的高级抽屉并显示启用状态徽章。
- **新增系统全链路白皮书**：
  - 新增 `docs/SS-ERP-WHITEPAPER.md` 及 6 张脱敏实景截图（含 5 张 Mermaid 架构/时序/ER 图、核心自研源码与 JSON 契约、88 页前端清册、98 组路由 / 629 端点、27 个 Worker、146 Prisma Model 盘点及软著/审计指引）。

## [1.0.551] - 2026-12-22

### Added & Improved

- **精铺利润反算定价模板与亏本预警（M47-1）**：
  - 新增 `extensions/ss-erp/shared/ozon/jingpu-pricing.js`（由 `lanes/jingpu/pricing.js` 桥接复用），在兼容原有固定倍率模式基础上新增 `profit_template` 利润反算定价模板：直接复用 `shared/ozon/pricing-calculator.js` 真实 GUOO FBS 重量/体积运费档、俄罗斯尾程费、Ozon 类目佣金、国内运费、汇损杂费、目标毛利率与单件最低保底毛利；
  - `review.js` 先解析每 SKU 包装件重尺再精准算价，并在固定倍率模式下出现预估负毛利时自动弹出「亏损预警」；设置弹窗与 `settings-render.js` 支持完整参数配置与实时试算回显。
- **淘宝/天猫 `loaderData` 多路由 SKU 切片兼容（M47-2）**：
  - `extensions/ss-erp/content/page-bridge.js` 遍历 `__ICE_APP_CONTEXT__.loaderData` 非 `home` 路由键，避免新版详情页漏采全量 `skuBase / skuCore`。
- **ERP 促销自动防守打通精铺成本 + 商品中心异常/拒审一键筛查（M47-3）**：
  - `apps/server/src/services/product-promotions.ts` 新增 `buildPromotionCostLookup`，接入 `promotion-auto-guard.ts` 与 `business-insights.ts`，同步索引精铺回写的 `directListing.items[].offerId / productId` 成本，防止精铺商品落入 `MISSING_COST` 漏防；
  - `product-sync-metadata.ts` 落库中文可读的 `ozonErrors` 与 `ozonModelCount`；`GET /api/shops/:id/products` 支持 `anomalyOnly=1`；前端 `/products` 商品中心新增「异常/拒审」一键筛选按钮与行内 Ozon 异常标签（重复 SPU / 审核删图 / 图文拒审）。

## [1.0.550] - 2026-12-22

### Fixed

- **3 商品真机实测暴露的 4 项精铺细节修复（M46）**：
  - **货号后缀去连字符防畸形**（`shared/publish/direct-lane.js`）：`offerSuffix` 剥离首尾 `-`/`_` 并强制至少包含字母或数字，修复中文规格带连字符（如 `机器人-上青色`）拼出 `894922303583--` 畸形货号的问题；
  - **扩展总数量/单件数 `isAspect` 多变体合卡**（`shared/ozon/attribute-plan.js`、`lanes/jingpu/style-split.js`）：补齐 Ozon 耗材/清洁类目（如抹布 `17028718/96024`）的 `22126`（`Общее количество, шт`）与 `11051`（`Единиц в одном товаре`），`1条/2条/3条` 自动同卡合为 1 张多变体卡；
  - **保留括号内件数/对数特征**（`shared/ozon/attribute-plan.js`）：在剥离促销括号前先提取 `【1对】` / `【2个装】` 等数量，准确转译为俄文 `1 пара` / `2 шт.` 写入 `10097`；
  - **真拆卡共享 AI 标题自动区分件数**（`lanes/jingpu/copy.js`）：当确实无可用变体维度而拆成多张卡时，为带不同件数的各张卡自动附加 `, 1 шт.` / `, 3 шт.` 等俄文数量后缀，避免多张独立卡标题完全相同。

## [1.0.549] - 2026-12-22

### Fixed & Improved

- **精铺上品质量与抗拒审加固（M45）**：
  - **货号后缀去噪**（`shared/publish/direct-lane.js`）：`offerSuffix` 自动剥离促销括号 `【...】`、不锈钢标号（`304`/`316`）、容量/重量单位（`500ml`/`100g`）与年份噪音，避免非尺码商品生成 `-304` 之类异常货号，同时完整保留服装尺码与款式型号后缀；
  - **件数/数量型 `isAspect` 多变体合卡**（`shared/ozon/attribute-plan.js`、`lanes/jingpu/style-split.js`）：无 `10097` 且同色多件数（如 `1个装/3个装/5个装`）的日百/耗材类目自动解析并填充 `8513`（`Количество в упаковке, шт`），共享 `9048` 合为一张多变体卡；
  - **Ozon 拒审原因中文转译**（`shared/ozon/publish-steps.js`）：自动解析 `SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT`（展示冲突店铺 ID 与旧货号）及 `inappropriate_image_photo_rejected`（含 0 图警告止损与换图提示）；
  - **内衣/泳装/个护防删图棚拍约束**（`shared/ozon/direct-prompt-plan.js`、`lanes/jingpu/variant-images.js`）：针对贴身与敏感类目自动注入平铺 / 隐形人台 / 禁止露肤与人体特写约束，降低 Ozon 审核删图率；
  - **首次导入后库存等待态补全**（`lanes/jingpu/upload.js`、`upload-queue-worker.js`）：将 `PRODUCT_HAS_NOT_BEEN_TAGGED_YET` 与 `ITEM_NOT_FOUND` 纳入 `STOCK_LATER` 后台每 30 秒自动续传，无需手动重设库存。

## [1.0.548] - 2026-12-22

### Fixed

- **非服装类目多变体同卡合并 + 唯一俄文 `10097` 变体区分 + AI 标题兜底（M44）**：
  - `extensions/ss-erp/shared/ozon/variant-key.js` 支持按 Ozon 真实类目规范识别 `9048` 合并属性与 `isAspect` 变体维度（家居/日百/美妆/厨具等非服装类目不再被误判 `VARIANT_UNSUPPORTED` 拆成单品卡）；
  - `extensions/ss-erp/shared/ozon/attribute-plan.js`、`style-split.js`、`variant-images.js` 新增同色/多色组合冲突时自动生成无中文的唯一俄文 `10097`（`Название цвета`），并优先按 `10097` 为各款式独立生成首图；
  - `extensions/ss-erp/lanes/jingpu/copy-ai.js` 与 `copy.js` 在拆卡且规则标题过短（`<20` 字符）时升级调用 AI 生成完整俄文 SEO 标题。
- **采集详情「上架检查」兼容精铺扩展已上架商品**：
  - `apps/web/src/components/collect-source/source-listing-check-section.tsx` 识别 `directListing.listed` 时直接展示精铺直连上架状态、货号明细与商品中心入口，跳过旧 V2 草稿接口，消除 `Owned source product was not found` 与假阻断。
- **Yandex 商品管理弹窗加载态与操作引导**：
  - `apps/web/src/components/yandex/product-manager.tsx` 增加店铺币种/仓库加载态、失败重试按钮与调价预览两步操作提示，避免加载中显示 `售价（—）` 与无提示置灰。
- **运维状态页备份时间戳字段兼容**：
  - `apps/server/src/services/ops-host-telemetry.ts` 兼容 `backup-status.json` schemaVersion 3 的 `lastBackupAt` / `lastLocalBytes` / `lastLocalSize` 字段，准确展示最近备份小时数与体积。

## [1.0.547] - 2026-12-22

### Added

- **后台运维面板实时宿主监控卡片（M43）**：
  - 服务端新增 `apps/server/src/services/ops-host-telemetry.ts` 并接入 `GET /api/admin/system-status/ops`（零子进程开销：基于 `fs.statfsSync` 监控根目录磁盘占用与告警阈值、读取本地自动备份状态文件计算备份时效与体积、优先读取本机证书并兜底 15 分钟缓存的公网 TLS 握手探针监控 SSL 证书剩余天数）；
  - 前端 `apps/web/src/app/(dashboard)/admin/ops/page.tsx` 在顶部状态网格新增「服务器磁盘」「最近自动备份」「SSL 证书」三张实时监控卡片。

## [1.0.546] - 2026-12-21

### Added & Fixed

- **Ozon 违禁品 & 跨境敏货三级风控引擎（M42-P0）**：
  - 新增 `extensions/ss-erp/shared/ozon/prohibited-goods.js`（去噪分级覆盖 `BLOCK` 平台禁售/禁运红线、`SENSITIVE` 敏感货带电液体提示、`OVERSIZE` 大件/易碎提醒，支持自定义 `customBlock`/`customAllow`）；
  - 接入 Ozon 列表/店铺右侧筛选抽屉（新增「隐藏违禁品」一键快捷标签与复选框，Excel CSV 导出新增「风险分级」「风险原因」列）、精铺 `#Хештеги` 自动剔除 `FB_hashtag_prohibited` 高危标签以及审核页风控预警提示。
- **M35「搜 1688」同款核价去噪与上架可行性判定（M42-P1）**：
  - `extensions/ss-erp/shared/source-search/mtop-image-search.js` 新增 `evaluateSourceMatchVerdict`，自动剔除表带/贴膜/空盒/喜糖盒/极低价配件干扰，基于有效同款 25 分位可信进价与 Ozon 售价实算净利率并输出 `推荐上架 / 谨慎评估 / 建议放弃` 判定，展示在 `ozon-list-overlay.js` 搜同款浮窗顶部。
- **系统公告与系统通知 UI 统一 + 顶栏未读角标即时归零（M42-P2）**：
  - `apps/server/src/routes/announcements.ts` 新增 `POST /api/announcements/read-all`；
  - `apps/web/src/app/(dashboard)/announcements/page.tsx` 移除 `max-w-4xl` 偏左窄栏，统一为与 `/notifications` 一致的全宽单卡列表并补齐 `全部 / 未读` 筛选与「全部已读」按钮；
  - `topbar.tsx`、`notifications/page.tsx`、`announcements/page.tsx` 与 `announcement-popup.tsx` 接入 `ss-erp:notifications-updated` / `ss-erp:announcements-updated` 事件，点选已读后顶栏红点即时归零。

## [1.0.545] - 2026-12-21

### Fixed

- **增强 AI 语义类目树宽召回与多色参考图反问 400 自动单图重试（M41）**：
  - `extensions/ss-erp/shared/ozon/category-ai-ranker.js`：`recallOfficialLeaves` 过滤俄文停用词（`для/из/на/по/...`），新增俄文中心词 + 路径词干部分匹配与中文双字词干/近义词（`衣服↔服装`、`狗/猫→宠物`）路径加权，解决 `Одежда для собак / 宠物衣服` 等多词查询漏召回官方叶子（如 `17028966/96063` `Одежда для животных / 宠物服装`）的问题；
  - `extensions/ss-erp/shared/ozon/direct-image-client.js`：扩展 `STOCHASTIC_MISSING_IMAGE_RE` 覆盖多色参考图触发的模型反问选色/澄清类 HTTP 400（`Уточните` / `какой цвет` / `выберите` / `which color` / `please clarify` / `哪种颜色` / `请确认`），自动降级单张主参考图并强化提示词直接出图，无需人工点击重试。

## [1.0.544] - 2026-12-21

### Fixed

- **修复淘宝 / 天猫 / 拼多多非 1688 平台精铺生图与视觉分析参考图为空的根因 Bug（M40）**：
  - `extensions/ss-erp/shared/ozon/source-adapters.js`：`normalizeMarketplaceCapture` 现统一输出 `global_data.media_gallery = { main_images, detail_images, video_urls }`（对齐 1688 数据契约，使 `lanes/jingpu/{images,image-mode,translate,vision}.js` 全部拿到真实商品主图与详情图），并将拼多多 `/ad-promotion/` 与 `/gaudit-image/` 广告/审核图自动降权排到真实商品图之后；
  - `extensions/ss-erp/lanes/jingpu/images.js`：`planImages` 新增 `global_data.images` 与选中 SKU 图兜底，兼容历史已采集缓存，杜绝非 1688 平台空参考图误走纯文生图导致 GPT-Image-2 返回 400 `Пожалуйста, загрузите фотографию...`；
  - `extensions/ss-erp/shared/ozon/content-rating.js`：`pickPrimarySourceVideoUrl` 同步兼容 1688 的 `global_data.media_gallery.video_urls`；
  - `extensions/ss-erp/shared/ozon/direct-image-client.js`：遇到上游随机 400「请上传参考图」重试时按 `singleRefIndex` 轮换不同参考图，不再死磕第 0 张。

## [1.0.543] - 2026-12-21

### Added & Fixed

- **Ozon 复制跟卖自动转存竞品视频——浏览器端与服务端双层转存闭环（M39）**：
  - 服务端转存与保留：`apps/server/src/services/ozon-rich-content.ts` 放行中国卖家后台 `ir-*.ozonstatic.cn` / `ir-*.ozone.ru` 临时视频链接并补齐标题属性 `21837`；`apps/server/src/services/source-video-transfer.ts` 新增 `isOzonTemporaryVideoUrl` 与 `retransferCompetitorVod` 模式，自动将竞品 VOD（`v-*.ozone.ru/vod/*.mp4` / `cdnvideo.v.ozone.ru/vod/*.mp4`）下载并经 `getOzonCdnStorageBackend(shopId)` 重传至目标店铺官方媒体中心；
  - `apps/server/src/routes/collect/publish-media-helpers.ts` 与 `apps/server/src/routes/collect.ts`：修复 `stripUnsupportedClonedOzonVideoAttrs` 在白牌跟卖（`followBrand: false`）下误删本店铺已转存 `sc-temporary/*.mp4` 的问题，并在 `/publish-ozon` 中调整为先剔除竞品旧视频属性、再注入本店铺新转存视频（同时放行 `POST /api/collect/:id/videos/retransfer` 支持 `ozon` 商品手动重传）；
  - 扩展端直传优先层：`extensions/ss-erp/shared/ozon/direct-video-upload.js` 新增 `pickPrimaryOzonCompetitorVideoUrl` 与 `reuploadOzonCompetitorVideo`，在 `background/collect-background.js`（`enrichOzonWorkbenchPublishProductData`）中优先尝试经已登录 Ozon 卖家后台转存竞品视频，失败或本机直连受限时无感交由 ERP 服务端兜底转存。

## [1.0.542] - 2026-12-21

### Added

- **精铺通道货源主视频自动采集、直传 Ozon 官方媒体中心与双注入上架（M38）**：
  - 多平台 `.mp4` 主视频采集：`extensions/ss-erp/shared/ozon/source-adapters.js` 新增统一清洗 `collectCleanMp4Urls`，自动提取淘宝/天猫 `__ICE_APP_CONTEXT__`（`componentsVO.headImageVO.videos` / `item.videos`）、1688 及拼多多（`content/pdd-orders-backfill.js`、`lanes/jingpu/entry.js` 提取 `videoGallery` / `video`）中的合法 HTTPS `.mp4` 视频链接至 `global_data.video_urls`，过滤 `.m3u8` 与非法源链接；
  - Ozon 官方媒体中心直传：新增 `extensions/ss-erp/shared/ozon/direct-video-upload.js` 并接入 `service-worker.js`（`ss-erp:direct-video-upload`），由扩展后台拉取 `<= 50MB` MP4 并校验 `ftyp` 魔数，复用本机已登录 Ozon 卖家后台标签页（`seller.lotmi.cn` / `seller.ozon.ru` 等）POST `/api/media-storage/upload-file` 获取官方临时视频地址（自动依次回退 `payload.companyId` → `ozonClient.readCredentials().clientId` → 卖家后台 `sc_company_id` cookie）；未开卖家后台或转存失败时优雅降级，绝不阻断商品图片上架；
  - 审核阶段自动双注入：`extensions/ss-erp/shared/ozon/content-rating.js` 与 `lanes/jingpu/review.js` 校验官方临时视频链接白名单后，同时写入 Ozon 复杂视频属性 `21841` / `21837`（`complex_id: 100001`）与 Rich Content `raVideo` 播放器模块，并在真实 Ozon 店铺完成端到端上架验证。

## [1.0.540] - 2026-12-21

### Fixed

- **修复 Ozon `#Хештеги` 含连字符触发 `BR_hashtags_symbols_validation` 拒审（M37）**：`extensions/ss-erp/shared/ozon/content-rating.js` 的 `formatOzonHashtagValue` 现严格把任何非 `[\p{L}\p{N}_]` 字符（如俄文复合词连字符 `#мэри-джейн`、`#серо-голубые`）规范替换为 `_` 并按 900 字符边界整词截断，彻底消除标签符号拒审。
- **修复淘宝/天猫 WebP 及 4000×4000 超大参考图触发 GPT 生图 400「请上传参考图」（M37）**：`extensions/ss-erp/shared/ozon/direct-image-client.js` 新增 `normalizeReferenceBlobForEdit`，将 `img.alicdn.com` 返回的 `image/webp` 或超 400KB 大图在 Service Worker 内经 `createImageBitmap + OffscreenCanvas` 统一转为最长边 `1024px` 的标准 JPEG，并对上游偶发「请上传参考图 / Пожалуйста, загрузите фотографию」HTTP 400 自动切单参考图补试最多 2 次（401/403/429 绝不重试）。
- **修复生图临时图床国内超时跳过 ERP 服务端代拉且陷入死循环（M37）**：`extensions/ss-erp/shared/ozon/direct-image-host.js` 将浏览器侧单图下载超时由 60s 优化为 20s，并将 `signal timed out` / `timeout` 纳入 ERP 服务端代拉降级触发条件（可无损救回 `results-v3.shyfai.cn` 等本机超时图床，零重复扣费），双端均不可达时标 `sourceStatus: 410` 防止死循环。

## [1.0.539] - 2026-12-20

### Added & Fixed

- **修复云端配对扩展 Ozon 共享销量缓存静默失效真 BUG + 可插拔外部商业 Ozon 销量数据源中台（M36）**：
  - 根因修复：`extensions/ss-erp/background/collect-background.js` 此前用旧式用户 JWT（`getStoredErpConnection()`）请求 `/api/ozon-analytics/cache/*`，导致云端配对设备扩展的 24h 销量缓存读写一直静默失效；现新增 `resolveErpSalesInsightConnection()` 优先走云端配对设备会话调用 `/api/extension-device/ozon-sales-insights/batch-get` 与 `batch-cache`（保留旧 JWT 兜底），彻底恢复全团队 24h 共享月销量/GMV/转化/佣金缓存；
  - 服务端新增零迁移聚合服务 `apps/server/src/services/ozon-external-sales.ts` 与设备级端点 `POST /api/extension-device/ozon-sales-insights/{batch-get,batch-cache}`（并同步升级 `/api/ozon-analytics/cache/batch-get`）：按 **Ozon 官方 Seller Premium（本地优先）→ L1 ERP 24h 团队共享缓存 → L2 可插拔外部授权商业数据源（环境变量 `OZON_EXTERNAL_SALES_API_URL` / `OZON_EXTERNAL_SALES_API_TOKEN` / `OZON_EXTERNAL_SALES_API_MODE=auto|generic|shopbang-compat`，自动清洗并回写 L1 共享缓存）** 优雅降级；
  - `extensions/ss-erp/content/ozon-list-overlay.js` 区分展示 `Premium`、`外部数仓`（`external-sales`）与 `ERP 共享`（`erp-cache`）来源徽章。

## [1.0.538] - 2026-12-20

### Added & Fixed

- **Ozon 列表/店铺页右侧筛选与整店批量抽屉 + Excel 导出（M33）**：新增 `extensions/ss-erp/shared/ozon/list-filter-and-export.js` 与 `shared/ozon/patrol-and-competitor.js` 的 `crawlOzonShopCatalog` 分页全量采集能力（支持 `nextPage` 游标遍历、跨页 SKU 去重与 12 小时风控熔断断点保留）；在 `content/ozon-list-overlay.js` 中将筛选与批量能力融入现有统一悬浮胶囊 `SS_ERP_DOCK`（常态 0 遮挡，点「筛选 / 批量」右侧滑出 360px 抽屉，内置 5 枚一键快捷筛选标签、价格/评分/评论/月销/跟卖/关键词筛选、7 维排序预览表、卡片勾选、一键导出 UTF-8 BOM 防公式注入 Excel CSV 与分批 10 条/次采入 ERP，收起抽屉时仅在有筛选或勾选时显示极简底角状态胶囊）。
- **淘宝 / 天猫 / 拼多多多平台精铺采集与上架全链路修复（M34）**：
  - 修复 `content/pdd-orders-backfill.js`、`lanes/jingpu/entry.js`、`shared/collectors/donor-marketplace-normalizer.js` 与 `content/source-network-page-hook.js`：放行 `mobile.pinduoduo.com/goods.html` 域名、跳过空壳 `window.__PDDPreRender` 并从 React Fiber (`#main.__reactContainer$...`) 展开 MobX ObservableArray 恢复完整 SKU/主图/属性（同步兼容 `skuPayload.sku` 兜底），修复字符串元价被误除以 100 的定价 Bug；
  - 修复 `content/page-bridge.js` 与 `shared/ozon/source-adapters.js`：从新版淘宝/天猫 `window.__ICE_APP_CONTEXT__.loaderData.home.data.res` 精简切片提取 `__taobaoIceDetail`（避免超 500KB 截断），精准解析全量多规格 SKU、平台到手价 `subPrice`、SKU 图与 `industryParamVO` 属性，并剥离 `.jpg_760x760q30.jpg_.webp` / `_q50.jpg_.webp` 还原高清原图。
- **方案 C 混合架构 Ozon 一键以图搜 1688 同款核价（M35）**：
  - 服务端新增零迁移服务 `apps/server/src/services/source-image-search.ts` 与 `GET/POST /api/extension-device/source-image-search`（L1 复用 `OzonAnalyticsCache` 24h 团队共享缓存 + L2 预留可插拔商用图搜 API 环境变量槽位 `SOURCE_IMAGE_SEARCH_API_URL` / `SOURCE_IMAGE_SEARCH_API_TOKEN`）；
  - 扩展端新增 `extensions/ss-erp/shared/source-search/mtop-image-search.js`（纯 JS MD5 + MTOP 签名 + MV3 `declarativeNetRequest` 动态改头 + 1 次轻量 `_m_h5_tk` 自动签发，遇滑块/未登录/429 立即停下不自动重试），并在 Ozon 列表卡片新增「搜1688」按钮，页内直接弹出同款进价与预估净毛利浮窗。

## [1.0.537] - 2026-12-20

### Added & Fixed

- **AI 协助补填缺失的 Ozon 必填属性 + 字典 ID 强校验纠偏（M32）**：`lanes/jingpu/copy-ai.js` 与 `shared/ozon/title-ai.js` 在第 5 阶段同一次 SEO 调用内优先纳入缺失的非敏感必填属性（如宠物类目 `专为 / Предназначено для`、美妆 `使用范围` 等，最多传 40 条官方字典候选项；严禁条码/认证/海关编码等敏感字段由 AI 编造）；`lanes/jingpu/copy.js` 为所有 AI 补填的必填/可选字典属性补齐真实 `dictionary(id)` 严格查表写入 `dictionaryValueIds`（未精确命中真实字典项则直接丢弃，零假 ID）。
- **修复后台上架队列「移除 / 暂停 / 继续 / 解锁重试」按钮点击无效真 BUG（M32）**：`lanes/jingpu/dom.js` 的 `element()` 此前直接 `Object.assign` 赋值 `'data-q-action'` / `'data-q-id'` 导致未写入 HTML 属性、`button[data-q-action]` 选择器永远匹配不到；现对 `data-*`/`aria-*`/`role` 统一改走 `setAttribute`，彻底修复后台队列全部操作按钮（包括移除上架失败/重复上架的历史任务）。
- **无 1688 面包屑时按 AI 提炼 `coreZh` 兜底沉淀众包类目映射（M32）**：`shared/ozon/category-ai-ranker.js` 与 `category-detect.js` 在 1688 采集不到 `source_category` 时，自动以 AI 提炼出的标准核心品类名 `coreZh` 作为 `mappingKey` 读写本地缓存与 ERP 众包映射库。

## [1.0.536] - 2026-12-20

### Added

- **终局 3 层 AI 语义类目匹配引擎（M31，告别无限手工枚举）**：
  - **Layer 1 众包历史映射缓存**：新增服务端零迁移服务 `apps/server/src/services/ozon-category-mapping.ts`（复用 `OzonAnalyticsCache`，90 天 TTL）与 `GET/POST /api/extension-device/category-mapping`，并接入精铺专属消息 `ss-erp:direct-category-mapping`；卖家每次确认类目自动沉淀 `1688 来源类目 → Ozon (categoryId, typeId)`，同源品类后续直接秒中。
  - **Layer 2 + 3 轻量 AI 语义提炼与 Ozon 7,341 官方树双语精排**：新增 `extensions/ss-erp/shared/ozon/category-ai-ranker.js`，调用快速模型（如 `qwen3.8-flash`，关闭思考约 1～2 秒）从杂乱 1688 标题里提炼核心中俄标准品类名，在 Ozon 实时 7,341 条官方中俄双语叶子树里宽召回 Top-30 真实官方叶子后再精排 Top-3（严禁造假 ID；未配 Key 或超时无损降级回本地打分）。
- **审核页「换新货号重传（+v2）」安全出口（M31）**：`lanes/jingpu/review.js` 与 `review-view.js` 保留默认防覆盖已有/归档 Ozon 商品的安全锁；当审核页检测到已上架或已归档重名货号时，显式展示「换新货号重传（+v2）」按钮，点击后自动重签 `offerBase`、逐项 `offerId` 与 `8292` 合并型号名并作为新卡片安全上传。

## [1.0.535] - 2026-12-20

### Fixed

- **系统性修复 Ozon 类目推荐短词误撞与跨品类错推（M30）**：重构 `pages/donor/ozon-category-search.js` 推荐打分引擎——提取 2/3/4 字中文品类词并按长度阶梯加权（根治 `运动水壶` 输给炊具烧水壶 `水壶 / Чайник`、`加湿器` 输给 `桌面`、`吸管杯` 撞成卫浴 `虹吸管`、`保温杯` 撞成马克杯 `杯子 / Кружка`）；禁止泛单字后缀（`袋`/`包`/`杯`/`管` 等）在无真实 2+ 字词命中时跨品类乱推（根治 `眼袋`→`箭袋/睡袋/纸袋`、`单肩包/饺子包`→`茶包/面包`）；对场景修饰词叶子（`桌面`/`厨房`/`车载` 等）降权并补齐 1688↔Ozon 高频跨境同义词组与跨行业防撞守卫；同步升级 `shared/ozon/category-detect.js` 手动搜索支持多词空格分词与同义词回退检索。
- **修复俄文 AI 标题词形破坏并增加偶发中文/缺名词 1 次自动纠错重试（M30）**：为 `shared/ozon/title-ai.js` `polishRuTitle` 补齐俄语西里尔词边界与前置介词保护（根治 `шёлковой` 被破坏成 `из шёлкаовой`、`полиэстеровая` 被破坏成 `из полиэстераовая` 等形容词/变格词损坏）；强化零汉字系统提示词；`lanes/jingpu/copy-ai.js` 对首次混入汉字或缺类目词的 AI 标题自动带错误原因重试 1 次，并让 `titleProblem` 支持俄语常见复数/变格词尾屈折（如 `Сумка`→`сумки/сумок`、`Бутылка`→`бутылки`），不再轻易作废高质量 AI 标题回退为 2 字规则短标题。
- **修复 Ozon 全部图片拒审导致后台队列死循环轮询 90 次的问题（M30b）**：`shared/ozon/publish-steps.js` 在商品 `images=0` 且 Ozon 返回 `warning_all_image_failed` 或图含汉字 `DESCRIPTION_DECLINE`（虽标为 `ERROR_LEVEL_WARNING` 但永久卡死 `PRODUCT_HAS_NOT_BEEN_TAGGED_YET`）时立刻暴露为致命错误，驱动后台队列第 1 轮快速止损并透出明确拒审原因；`lanes/jingpu/translate.js` 对 `wan2.7-image*` 翻译兜底补齐俄文拼写局限提示。

## [1.0.534] - 2026-12-20

### Added

- **Ozon 2026 合规俄文电商信息图（Инфографика）8 套行业模板引擎**：新增 `shared/ozon/infographic-templates.js`，覆盖 `auto` 智能匹配 + 6 大核心行业俄文信息图模板（服饰内衣、家居厨具收纳、3C 数码小家电、美妆个护、母婴玩具、运动户外宠物）+ `pure_studio` 纯净无字棚拍，并在精铺首页提供持久化「详情图模板」下拉选择器。
- **AI 详情图俄文脚本联合策划（`planInfographicScripts`）**：生图前自动结合视觉分析 JSON 报告、1688 真实属性与 SKU 尺码，为第 2～8 张详情展示图定制俄文主标题、真实卖点/参数标注与三视图/放大镜构图指令，并严格过滤中文与 Ozon 2026 违禁词（价格/折扣/外链/联系方式/CTA/物流承诺/`Честный знак`）。
- **选项 1 主图防审策略 + 多角度详情参考图接入**：封面/分色首图始终保持干净无字高清商业主图，第 2～8 张详情展示图启用 `allowRussianInfographic` 通道放行清晰俄文西里尔排版；同步将 1688 `detail_images` 纳入多角度参考池，并补充 `素雅肤`/`肤` 颜色映射防误拆卡。

## [1.0.533] - 2026-12-20

### Added & Fixed

- **扩展 1688 颜色词典至 31 组精确色系，根治多色多码服饰误拆卡**：在 `shared/ozon/color-lexicon.js` 补齐 `肤色`/`裸色`/`肉色`（`бежевый`）、`浅蓝`/`雾霾蓝`（`голубой`）、`奶白`/`象牙白`（`кремовый`）、`浅绿`/`薄荷绿`（`светло-зеленый`）、`浅粉`/`樱花粉`（`светло-розовый`）、`香芋紫`（`сиреневый`）、`玫红`（`фуксия`）、`浅灰`（`светло-серый`）、`青色`/`湖蓝`（`бирюзовый`）、`香槟`（`золотистый`）、`焦糖`/`摩卡`（`коричневый`）等高频词，避免因颜色回退撞车导致 5 色 20 SKU 被误拆为 5 张卡。
- **阿里云模型自动识别与一键选配**：新增 `shared/ozon/aliyun-model-picker.js` 并接入 `lanes/jingpu/settings-view.js`，拉取 `/models` 时自动过滤音频/视频/生图/路由模型并按版本智能启用最佳视觉（如 `qwen3.8-flash`）与旗舰文案模型（如 `qwen4-max`）；保存 Key 且模型栏留空时自动探测匹配可用模型，避免套餐网关 `qwen3-max 404`。

## [1.0.532] - 2026-12-19

### Fixed

- **彻底根治第三方生图 CDN 转存 `Failed to fetch`（`gpt-image-2.6-cdn` 等任意中转域名全通）**：服务端 `POST /api/extension-device/images` 新增 SSRF 防护的 `sourceUrl` 公网图片代拉转存（复用 `downloadPublicImage` + `inspectBoundedImageBuffer` + 同款限流与每日配额）；扩展 `shared/ozon/direct-image-host.js` 在浏览器拉取第三方生图 CDN 遇 CORS/权限拦截时自动改走服务端代拉写入 R2/OSS，零全局权限弹窗且省去本机二次上传耗时。
- **全量扩展权限盲区一次扫清**：云端白名单补齐 Ozon 商品图 CDN `https://*.ozone.ru/*`（修通站内以图搜同款与参考图抓取）；完整设置页 `pages/settings.js` 补齐保存自定义 AI/生图域名时的精确单域名按需授权；`direct-image-client.js` 允许公开无鉴权参考图跟随 CDN 重定向（保持所有带鉴权 API 严格 `redirect: 'error'`）。

## [1.0.531] - 2026-12-19

### Fixed

- **修复云端扩展阿里云套餐域名与自定义生图接口 `Failed to fetch`**：将 `https://*.qianwenaiapi.com/*` 加入云端默认白名单（零弹窗直通）；在 `settings-view.js` 恢复对第三方自定义 AI/生图域名在点击手势内的精确单域名按需授权；`ss-erp:direct-ai-models` 缺权限时给出可读中文引导。
- **Ozon 类目树断网自动降级内置 7,341 条官方类目快照**：当本地 7 天类目缓存为空且直连 `api-seller.ozon.ru` 遭遇网络断连或超时，自动降级使用内置官方类目快照（搜「内衣」等照常秒出并提示检查代理转发），同时保留 `429`/`502`/无凭据/空树严格报错。

### Added

- **直连密钥本地 JSON 一键导出与恢复**：在「设置 → 直连密钥」顶部新增「导出配置 / 导入恢复」（纯本地文件、绝不含 ERP 设备令牌、绝不上传服务端），重装扩展或换机 1 秒还原全部 Ozon 多店铺、水印、阿里云、生图多配置档与定价倍率。

### Security

- 升级生产依赖修复高危安全通告：`next` 至 `^15.5.31`、`@sentry/nextjs` 与 `@sentry/node` 至 `^10.78.2`、`ws` 至 `8.23.4`、`@prisma/config>effect` 至 `3.22.6`（`pnpm audit --audit-level=high --prod` 零高危通过）。

### Changed

- 完成 GitHub 仓库正规化治理：新增 Issue/PR 审核与回滚模板、`CONTRIBUTING.md`、`SECURITY.md`、`.github/release.yml` 及 4 场景线上回滚 SOP（`docs/git-workflow.md`），升级 `README.md` 实景画廊与 Mermaid 架构图，全量 6 项 CI（含 `docker` 封存双镜像构建）在 `main` 全绿通过。

## [1.0.530] - 2026-12-19 (`78c3ad1f`)

### Changed

- **扩展安装包体积缩减 76.5%（4.70 MB → 1.10 MB）**：`package-extension-release.mjs` 透传主仓库路径，使快照构建可正确加载 `esbuild` 对全部 JS/CSS 做无损空白与注释压缩；`package-extension-package.mjs` 改用确定性 DEFLATE（`level: 6`，图片等已压缩二进制保持 STORE），`verify-extension-archive.mjs` 与服务端 `extension-release-set.ts` 对称兼容 STORE 与带 `maxOutputLength` 防护的 DEFLATE 归档。
- 源码基线版本号 `extensions/ss-erp/manifest.json` 对齐至现役正式版本。

## [1.0.529] - 2026-12-18 (`c6710d0f`)

### Fixed

- **修复 1688 货源采集 `Maximum call stack size exceeded` 爆栈缺陷**：修复 `shared/collectors/source-product-core.js` 中 `normalize1688ImageValues` / `extract1688ImageUrlsFromText` 在 URL 查询参数包含 `url=` 或 `src=` 时无限递归的问题，增加纯 URL 直收与环路/深度保护。

### Changed

- **1688 货源核价面板瘦身与开箱可用**：面板从 `460px × 满屏` 优化为 `356px × 自适应` 并避让右下角悬浮按钮；接入 `default-logistics-snapshot.js` 开箱参考运费，支持未关联 Ozon 时直接手填售价试算，并新增 1688 DOM 主图兜底驱动「Ozon 市场雷达」。

## [1.0.528] - 2026-12-18 (`90ee075b`)

### Changed

- **扩展图标与控件视觉统一**：使用主站矢量徽标重新生成 `icon{16,48,128}.png` 商务蓝扩展图标；新增通用圆角磨砂自定义下拉组件 `shared/ozon/custom-select.js`，替换精铺设置弹窗、审核页、Popup 与设置页的原生 OS `<select>`，并统一精铺工作台所有文本与数字输入框样式。

## [1.0.527] - 2026-12-18 (`2de73e62`)

### Changed

- **统一主域路由**：CN / COM 双站统一收口至主域 `ss-erp.cn` / `ss-erp.com`（`/` 永远展示官网，工作台迁至 `/dashboard`），旧 `app.*`、`admin.*`、`www.*` 书签及扩展一键连接自动 301/307 无缝收口主域。
- **重塑认证前端（登录 / 注册 / 找回密码）**：上线商务蓝系互动流墨 Canvas 背景 + 悬浮双栏毛玻璃卡片（`AuthFluidShell`），移除公开登录页多余的管理员入口与内部术语；修复 Cloudflare Turnstile 加载时的空白占位问题。

## [1.0.526] - 2026-12-18 (`7e10f318`)

### Added

- **免抓 HAR 三级核价运费体系**：支持「店铺实时表 → ERP 云端 6 档标准运费表 → 扩展内置参考表」开箱即算，并新增从已登录 4 域卖家后台一键直拉实时运费模板。
- **Ozon 商品详情页嵌入式紧凑选品条**：在标题下方提供 SKU 一键复制、绿/黑标价与折合人民币、采集、站内查同款与快速打开核价。

### Changed

- **Ozon 国内物流点加速与数据补齐**：后端新增 60 秒仓库分组内存缓存与 4 域名同步支持，补齐 CN 站 `20,902` 条活跃发运点数据；扩展整体视觉对齐商务蓝 `#2563EB`，`ss-dock` 隐藏当前页不适用标签。

## [1.0.525] - 2026-12-17 (`68a524c7`)

### Changed

- **M19 生产可维护性收口**：Ozon 广告报表支持 >10 计划分批聚合且路由/Worker 复用同一服务；MCP API Key 改为单 Hash 隔离存储并支持按店授权与草稿删除；精铺算法下沉 `shared/ozon/` 腾出目录余量并沉淀 `dev-docs/MODULE-MAP.md`；新增加密运维 Webhook 备份异常告警与高频 5 组件 `<SelectMenu>` 统一。

## [1.0.521 - 1.0.524] - 2026-12-17 (`74d5f805` ~ `868c57cf`)

### Added & Fixed

- **M16 ～ M18b 全栈性能与稳定性升级**：商品自动同步 12h 冷热分层、单品订单 DB 侧过滤、类目过期快照自动清理、永久失效 API Key 24 小时退避与更新凭证即时恢复、双站 Redis `maxmemory 512mb` 持久化保护、静默标签页跟卖/竞品防 403 模块、自定义矢量 `<BrandMark />` 与 `/admin/ops` 数据库体积监控。

## [1.0.514 - 1.0.519] - 2026-12-16 (`af100ae5` ~ `db6c8a77`)

### Added

- **M9c ～ M15 全链路业务闭环**：Ozon 内容评级高分引擎（`11254` v0.3 JSON 富内容、`13164` 尺码表、真实 `23171` `#Хештеги` 20 标签）、7 天共享类目真词库 + OpenAPI 本店出词反哺 + 一键 SEO 真词优化、1688 Ozon 市场雷达与竞品差评痛点背书、服饰 3:4 自动比例适配、`/chat` 自动催单助手、利润排行看板、持久化买家黑名单、跟卖巡查与竞品店铺监控、4 卖家域名全覆盖与固定 RSA 公钥扩展 ID。

## [1.0.490 - 1.0.513] - 2026-12-07 ~ 2026-12-15 (`12593e9f` ~ `91bc297d`)

### Added

- **精铺上架通道（P0 ～ P6b）与全面升级（M1 ～ M9b）正式落地**：在 `extensions/ss-erp/lanes/jingpu/` 重建四平台精铺直连工作台与 Service Worker 后台异步多店上架队列，移除旧退役 BYOK/托管代码（净减 14 万行）；升级现代商务蓝浅色 ERP 驾驶舱、官网首页、多标签页工作台、知识与佣金中心、中俄互译客服消息、拼多多/1688 采购单静默回填、Ozon 局部去 CSP 与动态风控脱困、促销自动防守、智能经营诊断、远端 MCP Server 与 Ozon Performance 广告分析。


## [1.0.485] - 2026-11-03

### Fixed

- 修复托管图片已应用到草稿后仍显示“待应用/尚未开始”的状态冲突；读回当前草稿的独立assignment，已应用结果保持展开，重新打开直接进入结果预览，状态读取失败不触发重复生图或应用。
- 套图验收工具在响应交给扩展前持久保存原始回执，避免 Worker 空闲、立即刷新或晚到网络失败丢失首次 assignment；捕获失败继续保留未知结果，不自动重试付费请求。

## [1.0.483] - 2026-11-03

### Added

- 商品分析自带 API 增加 DashScope `qwen3.5-plus` 模型选项。
- 系统设置新增订单及商品/价格/库存自动同步，两类默认每5分钟执行一次，可独立关闭或调整间隔；支持 Ozon/Yandex，并合并同店同类型的重复同步请求。
- 多平台店铺选择支持名称搜索、收藏置顶、平台及连接状态展示；订单、商品、物流、退货、异常件和利润页面统一使用“平台 → 店铺”筛选。
- Yandex 接入店铺连接、商品/类目/价格/库存读取、Ozon 来源商品搬运草稿、目录校验与受控提交；真实店铺上架仍未执行。
- Yandex 商品管理支持批量改价预览、按仓改库存、隐藏与恢复，并明确共享价格或仓库的影响范围。
- Yandex 原生订单工作台支持装箱、备货、配送与取消流程，接入 FBS/Express 首程交接与 PDF/Excel 文档，以及 DBS 配送目录与运单；真实平台履约写入尚未验收。
- 超级管理员“扩展与托管访问”设置支持按用户、店铺、设备、平台分配功能和托管 AI 范围，保留配置版本冲突检查与审计。

### Changed

- 采集、商品分析、套图、翻译、BYOK、SKU 和视频操作改为工作台内确认；费用、目标与候选留在同一工作区。关闭、取消或草稿/选图/模型/报价变化会结束旧确认。
- 组包交仓入口面向当前账号所有 ACTIVE Ozon 店铺，服务端继续检查归属、仓库、订单状态及平台实时可用动作。
- Yandex API 统一使用业务级并发和频率限制、请求体上限、分页及文档字节校验；写入保留幂等与未知结果核对。

### Fixed

- DashScope 兼容端点的 Qwen 3.5 商品分析关闭多余思考输出；无官方属性字段时不再提供虚假的属性编号示例。
- 草稿保存后读回不再重复采集来源页；过程窗口未打开时不序列化完整来源 JSON。
- 修复后台二级菜单切换时重复读取会话导致整页闪烁，保留实时路由权限校验。
- 修复店铺筛选未应用到订单导出/统计、商品切店被首店覆盖、删除店铺残留商品，以及客服切店残留旧会话。
- 修复 Yandex mapping 实际类目漏读、价格库存同步误用 Ozon 窗口、共享库存未知值被误作零，以及目录游标分页与逐商品错误误报。
- 修复配送目录、A9_HORIZONTALLY 标签及批次标记校验；Yandex 履约使用原生状态，不将 Yandex 订单号当作 Ozon posting。


## [1.0.472] - 2026-10-27

### Changed

- COM/CN 应用与官网 Cloud/Local 下载公开更新至 `ee6b8999 / 1.0.472`；正式 QA04、双区 REL-04 canary、website approval、CAS、匿名 distribution probe 和最终 publication verifier 均通过。
- COM 保持现有 hosted pilot 店铺/设备范围，CN 保持 AI、BYOK、Ozon dark；真实两图原件不重跑，Provider/Ozon/新增费用为 0。

### Fixed

- QA04 补充验收正确处理套图后 offline、历史 UI/导航复用及撤销设备会话的只读收缩，禁止权限增长或历史业务证据改写。

## [1.0.470] - 2026-10-26

### Fixed

- 修复正式 QA04 套图验收的 START/CONTINUE、双审核、首次 store-draft assignment 与幂等回放原始回执捕获，补齐审核后数据库只读回读和当前资格证据。
- 修复独立来源页导航验收对扩展 iframe 的 CDP 目标 ID 与 Frame ID 混用问题，保留真实验证码拒绝边界，不绕过人机验证。

### Changed

- COM/CN 应用与官网 Cloud/Local 下载公开更新至 `999d7b12 / 1.0.470`；双区备份恢复、VPS verifier、REL-04 canary、website approval、CAS 和匿名 distribution probe 均通过。
- 本次没有新增 Provider 请求、套图费用或 Ozon 写入；远端备份仍按既有策略未配置。

## [1.0.466] - 2026-10-24

### Fixed

- 官网签名器与下载服务兼容每台试点设备各自的店铺授权证据，严格检查设备完整名单、店铺范围和摘要；保留旧版证据兼容性，不扩大设备权限。

## [1.0.465] - 2026-10-23

本版本首次在 CN 官网公开；当时 COM 下载仍为 1.0.461。后续 1.0.466 已完成兼容修复并统一两区公开版本。

### Added

- 新增“订单管理 → 组包交仓”：选择仓库、新建箱子或托盘、扫码加单、移除订单、托盘装卸、确认组包以及货签和交接文件预览打印。
- 新增组包异步操作记录、幂等重放、重连核对和人工关闭未知跟踪，保留原平台结果与操作者记录，避免未知请求重复发送。
- 店铺编辑页增加 Ozon API Key 到期和逐功能权限检查；新增公开 API 规格离线检查工具，提示路径、弃用字段、Beta 和更新公告变化。

### Changed

- 迁移 Ozon Seller API 订单同步到 `/v4/posting/fbs/list`，统一 cursor 分页、金额币种归一化和无效响应拒绝。
- 迁移商品图片、促销、聊天、面单、退货和财务接口到当前官方合同；图片与面单任务只有在终态成功后才更新本地状态。
- 更新 rFBS 配送费用字段，增加退货分页、财务 accrual 快照和旧账防重复计入保护。

### Fixed

- 普通订单打印优先使用 Ozon 返回的小面单，兼容仅返回普通面单的店铺，避免强制要求 big_label 而拒绝可用结果。
- 面单预览的操作栏与关闭按钮分开排列；切换订单后忽略旧请求，关闭时释放 PDF 资源，避免重叠和旧图误显示。
- 修复旧 Ozon 接口停用导致的订单同步 400、退货漏页、面单旧路径和图片异步任务误报成功。

### Security

- 升级已有正式安全补丁的图片解析、HTTP客户端、multipart及构建依赖，更新对应锁定覆盖；保留上游尚未发布修复的braces告警。
- Release服务固定使用独立安装的Node22.23.4，安装前核验运行时版本和root可信路径；Docker基础镜像同步固定到安全补丁版，旧系统Node保留供回滚。
- 受限部署验收可显式核对每台设备各自的店铺授权，名单必须精确且处于原试点范围内；不再要求所有设备同时授权全部试点店铺，不改变服务端权限。

## [1.0.461] - 2026-10-17

### Fixed

- 多店试点的发布验收按真实批准名单核验实际操作店铺，不再要求整个试点只有一家店；保留原始套图和收费证据，验收脚本修复无需重复付费生图。
- 佣金同步读取 Ozon 动态帮助正文中的普通类目费率表；备用费率和失败刷新不再显示为最新官方同步成功，保留上次成功数据和时间。
- 佣金核价保留品牌与商品类型条件；品牌未知、类型不明确或同名费率冲突时提示核对，避免误用特殊品牌或 WHD 费率。
- 修复 Ozon 列表展开按钮无响应、旧模块残留调用中断工具栏与动态卡片监听；恢复列表和详情页独立“采集/跟卖”入口，仍需明确点击且不自动上架。
- 采集仅以 ERP 实际保存回执确认成功，超时或结果不明时阻止重复提交；切换商品后不再沿用旧商品按钮。
- 扩展更新后的旧页面配置读取错误可被正常处理，并显示刷新提示；补齐佣金帮助文档目标域名的精确访问权限。

### Added

- 按 Git 改动选择本地验证范围，支持私有执行日志、耗时及严格限定的本地检查恢复；未知或高风险改动保留完整检查。
- 正式套图验收支持在指定文档或纯样式改动后复用完整原始套图证据，同时要求当前模型/价格配置一致；样式改动另需当前签名候选的界面证据。

### Changed

- COM/CN 应用与官网 Cloud/Local 下载公开更新至 `efd4f4ad / 1.0.461`；正式 QA04 合法复用 460 的完整两图原件，双区 canary、签署批准、CAS 和四包匿名下载验签通过，没有新增生图费用。
- QA04 完整离线流程复用本次已经成功的全仓类型检查，避免内部 preflight 重复执行；独立 preflight 仍保持完整。

## [1.0.458] - 2026-10-16

### Changed

- COM/CN 应用及官网 Cloud/Local 下载公开切换到 `2e97c9d39ed6eb075830ad6aabe5d386cbdc8761 / 1.0.458`；来源页采集、两图套图、审核、草稿应用、幂等及四包匿名下载验收通过。
- 订单状态筛选统一到上方履约流程，放大阶段及二级筛选按钮，移除下方重复状态栏；保留全部订单、店铺、日期和搜索入口。

### Fixed

- 官网下载接口支持 COM 已批准的固定六项试点配置，与发布批准合同保持一致；CN 六项组合及额外权限仍被拒绝。
- 部署输入门禁的测试夹具兼容 Windows 换行转换；保留原始 Git 字节、未知 ignored source 和隐藏源码改动的严格校验。
- 精铺工作台的类目、属性、定价、俄文文案和商品分析窗口恢复为有界的同窗面板，内容独立滚动，避免透明全屏遮罩和多个窗口叠加。
- 发布验收支持来源页同窗采集与图片处理证据，并核对 COM 已批准的固定配置组合；继续验证店铺、设备、审核、单张收费和原请求幂等，不增加 Ozon 发布权限。
- 商品 AI 分析能力不可用或连续准备已停止时，不再自动重新打开属性窗口或恢复后续流程；分析结果与当前店铺、草稿和 SKU 绑定。
- 托管 GPT Image 2 套图接受已验证的 `1086x1448` 完整 3:4 竖图，并等比例归一化到 `900x1200`；保留原始尺寸、哈希和供应商回执，仍拒绝未验证尺寸。
- 单个 SKU 生图时保留共享来源图片的全部规格归属，避免多尺码共用照片被误报为来源已变化；输出仍限定所选 SKU。
- Ozon 已备货订单依据平台待发货状态自动进入国内在途；ERP 确认备货使用 V4 接口并核对平台结果，未知结果查询时不重复提交。
- 订单详情统一显示四个履约阶段，修正发货截止时间被误认为实际发货及物流创建事件时间的问题，备货操作不再直接标记配送中。
- COM 应用部署可显式核对已批准的改图、重绘、翻译及商品发布开关组合，保留原店铺/设备权限和独立官网发布门禁。

## [1.0.456] - 2026-10-10

### Added

- 来源图片异步分页转存到 ERP-owned OSS/R2，精铺自动切换自有显示地址并保留未保存编辑；原始地址、快照 hash、媒体 key 和 SKU 归属不变。
- 订单支持服务端“确认已备货”审计动作，列表、详情和履约管线共用店铺、日期、搜索、物流及采购筛选。

### Changed

- 订单履约统一为采购备货、国内在途、仓库处理、出库发运和异常；仓库处理展开待打包/待发货，出库发运展开配送中/已送达，异常展开取消/其他异常。
- 未确认备货的订单归采购备货，确认后进入国内在途；到仓入库并入仓库处理。
- COM/CN 应用及官网 Cloud/Local 下载公开切换到 `e978c9bd3a30132e2a6a1a33951f44c922403842 / 1.0.456`；COM 保持原 DOTH hosted pilot 和商品分析，CN 保持 direct/RDS dark。

### Fixed

- 来源图片统一使用无 Referer 或匿名跨域加载，失败显示占位；自有转存避免依赖来源站点防盗链。
- 套图参考 owner 重新验证来源溯源及对象存储字节后复用转存资产，避免不同 JPEG 编码误报参考图冲突。
- Count 套图先完成尺寸准入，再记成功图片费用；未交付的尺寸失败可受审计关闭，未结算预扣释放，已有 CHARGE 保留。
- 无供应商任务 ID 的超时请求支持管理员受审计终止 ERP 恢复并释放未交付图片预扣；原 dispatch、错误及供应商输出/费用 UNKNOWN 保留，旧请求不自动重试。

## [1.0.448] - 2026-10-09

### Added

- 精铺图片处理在确认开始后自动展示当前套图过程、槽位进度和候选，历史任务默认折叠并可展开查看。
- ERP 草稿入口统一打开来源页精铺工作台，按快照、店铺、草稿版本和 SKU 绑定；保留审核与发布 owner。
- 指定 count 服务支持人民币报价、套图独立配置及普通生图/改图/局部重绘；凭据修订与费用在服务端冻结管理。

### Fixed

- 指定 `gpt-image-2-count` 单张请求按原精铺只采用第一张有效图片，仍只下载和计费一张；无效首图和超出已验证数量的响应继续拒绝。
- 已接受但未交付的 count 套图支持受审计放弃恢复，释放 ERP 预扣并保留供应商任务身份、失败和未知供应商费用事实。
- 候选预览使用匿名跨域请求，并按实际冻结配置及原图核验支持审核和草稿应用；修复旧归一化检查和 CORP 空预览。
- 已验证的 GPT2 套图输出按 3:4 全画幅缩放，主图/场景使用明确编辑指令；普通改图保留真实原件尺寸并保护局部重绘遮罩外像素。
- CN 全暗时认可已保存但未启用的自定义图片服务，保持下载和官网批准策略一致。

### Changed

- COM/CN 应用、签名包和官网 Cloud/Local 下载公开切换到 `66c9396c48e3b934a18257fca945363be0c742e6 / 1.0.448`。
- COM 保持 DOTH hosted pilot 与 `qwen-vl-max` 商品分析，CN 继续 direct/RDS dark。

## [1.0.434] - 2026-10-07

### Added

- 精铺商品准备支持分阶段托管流程：AI 筛图、商品视觉和属性/俄文候选分别保存检查点，支持阶段恢复、真实等待反馈和明确手工继续。

### Fixed

- 后阶段分析改用有界上下文和专用流式传输，未发送的设备权限拒绝不再被误报为未知 Provider 结果。
- 旧草稿 SKU key 与当前采集 key 格式不一致时，工作台按来源 SKU ID恢复当前行，同时保留旧 key进行服务端写回。
- 来源图片超出当前 ERP 草稿快照时，分析阶段显示明确的快照变化原因，并提供重新采集和新建草稿的恢复路径，不再停在笼统等待状态。

### Changed

- 商品准备、分析、类目、属性候选、俄文文案和定价编辑统一使用工作台内嵌面板；仅保留费用确认、候选审核和明确应用等必要确认边界。

## [1.0.432] - 2026-10-06

### Fixed

- 类目保存会等待权威草稿刷新和编辑器读回后再继续商品准备，避免类目已保存但流程仍使用旧版本。
- 类目属性读取完成后明确显示“确认类目并继续”，并统一过程窗口、类目窗口和准备工具栏的按钮样式。
- 旧版本属性读取被替代时丢弃旧响应并读取当前版本，避免错误阻断连续分析；相同类目字段顺序变化不会导致失效。
- 过程窗口提供当前步骤的继续入口，类目等待时可直接返回确认，日志不会覆盖当前流程状态。

## [1.0.430] - 2026-10-06

### Fixed

- 商品 AI 分析入口接入同窗商品准备：缺草稿时选择 SKU 并创建草稿，确认官方类目后继续分析；已有候选先恢复。
- 类目、属性和草稿详情的只读请求不再互相阻挡；重复读取共享响应，保存后的读取等待原状态刷新。
- 连续 AI 分析等待正在读取的官方字段，避免字段未返回就显示“尚未就绪”；分析准备失败可明确重新读取。
- 工作台展示实际准备步骤和当前草稿操作，替换笼统的“正在处理上一项操作”提示。

## [1.0.429] - 2026-10-06

### Fixed

- 精铺草稿上下文暂时不可读时先核对最新状态；点击“重新读取”后等待编辑器恢复再提示成功。
- 草稿上下文暂时不可读时显示设备会话、来源快照或草稿读取原因，避免把读取失败误报为草稿已变化。
- 同一草稿读取失败后停止自动循环，明确刷新可恢复；迟到的旧读取不覆盖新草稿，已确认保存回执正常推进版本。

## [1.0.427] - 2026-10-05

### Added

- 精铺工作台公开支持连续商品 AI 准备：图片筛选、商品视觉 JSON、官方属性候选和俄文文案候选均在同一窗口展示。
- COM 托管商品分析启用 `qwen-vl-max`，结果保持待确认候选；CN 继续保持 direct/RDS 暗态。
- 商品准备保存阶段检查点，未知结果只能只读恢复；恢复点会重新核对当前来源页面、设备和草稿绑定。

### Changed

- 精铺基础信息与 AI 连接设置合并到同一工作台，高级诊断按需展开。
- Cloud/Local 扩展包及 COM/CN 官网下载指针统一绑定 `3fdc5c43 / 1.0.427`。

### Fixed

- 修复商品分析和检查点消息被最终扩展消息策略拒绝的问题。
- 修复工作台注册状态短暂失效后无法保存或恢复分析检查点的问题。
- 去掉工作台外层重复灰色遮罩和来源页滚动锁，恢复原精铺的透明 iframe 外壳。
- 商品分析属性应用保留 AI 来源、官方字典和审核依据，避免覆盖已确认的来源或手工事实。

## [1.0.424] - 2026-10-05

### Added

- 精铺支持按可信采集资料匹配逐 SKU 官方属性，预览来源后明确应用；无可用建议时可继续手工补充。
- 精铺定价支持选择当前店铺仓库、路线和物流方式，按已保存包装计算运费并核对售价价档。
- 精铺增加同窗连续准备与多店顺序处理，缺资料或审核时暂停，确认后继续；不会自动发布商品。
- 精铺支持复制来源 SKU 为独立编辑行，并在同窗保存独立价格、包装、属性和图片；复制行可幂等核对和单独移除。
- 淘宝、天猫和拼多多采集复用 native capture v2，保留真实 SKU/规格、库存、图片和来源证据。
- 精铺图片窗口增加“看图生成视觉 JSON”：选择当前 SKU 来源图，预览分析结果后应用到可编辑提示词。
- 已创建草稿支持同窗增删来源 SKU，保留原版选择弹窗和原请求核对；选择变化后重新校验价格、属性、文案、图片和发布确认。
- 精铺同窗定价工具按 SKU 采购成本、确认运费、佣金、广告费和目标销售毛利计算 CNY/RUB 售价及划线参考价，支持费用预览和批量填表。
- 精铺俄文标题与描述接入 ERP 托管文案生成服务，结果先保存为待审核候选，在同窗编辑、预览并明确审核。

### Changed

- 来源商品页的扩展弹窗主入口直接打开当前页精铺工作台；货源核价保留为独立次操作。

### Fixed

- 托管计划选择单张参考图后仍可安全预览并应用已审核套图，冻结选择证明与完整设备素材授权分别核对，原草稿 binding 和幂等回执保持不变。
- 托管套图的 PostgreSQL 验收夹具同步当前草稿 authority 接线，保留计划幂等、目标变更拒绝与零费用断言。
- 复制行必须具有完整草稿来源证明与原操作回执；缺失证明时拒绝，避免不完整草稿被视为可用副本。
- 采集或建草稿回执丢失后可核对原快照和精确 SKU 草稿，避免卡死或重复创建。
- 修复切换店铺、关闭窗口或变更路线后迟到的属性/物流响应误用；费用变化、报价过期会撤销旧自动运费及定价预览。
- 修复物流请求结束后定价按钮仍禁用，以及属性保存成功被只读刷新失败误报为未知操作；保存被拒绝不会自动推进连续流程。
- 修复淘宝/PDD 采集时推荐商品串入、分币价格、零库存和 kg 包装单位误读。
- 设备 transport 接入文案/视觉分析的精确接口及有界长请求时间，避免页面接线正常但实际 Worker 拒绝新路径或过早超时。
- 草稿、SKU、费用或币种变化后撤销旧定价预览；未知文案生成保留原操作键核对，避免自动重新生成。
- 移除弹窗旧采集和“打开 ERP 继续”入口，避免采集编辑流程被引向另一张 ERP 网页；商品页变化或工作台未响应时显示失败。

## [1.0.421] - 2026-10-04

### Added

- 公开发布带受限图片翻译 pilot 合同的扩展 Cloud/Local 包；COM 保持 DOTH 逐图审核，CN 保持 dark。

- 托管图片翻译支持经过真实中文→俄文样本评审的受限试点，所有输出先进入候选，审核通过后才能应用；保留密集标题和尺寸表的已知质量限制。
- 精铺图案水印复用当前账号和店铺模板，支持缩放、原透明通道、六种位置、预览和草稿应用。
- 主图与富内容视频增加按 SKU 设置、保存、清除及幂等核对；已上传到 Ozon 的官方视频随既有发布流程编译，发布预览包含视频。
- 扩展托管图片翻译接入单张报价确认、冻结凭据、CNY 费用预留、审核应用和重启恢复。

### Changed

- 精铺工作台补齐原版同窗水印设置、来源视频预览和“AI 主图＋翻译”顺序：主图单张报价与审核完成后才能提交图片翻译。
- 1688 来源视频保留在 canonical capture，并按 SKU 过滤预览；已上传到 Ozon 的官方视频可绑定草稿并随商品发布。
- 托管计划支持显式 hero-only `galleryGoals: []`，只生成当前 SKU 主图并保留原套图默认行为。
- 精铺图片管理改为原版逐 SKU 表格：缩略图、任务状态、同窗来源/结果管理与 SKU 切换；图片处理统一主按钮，创作方向与视觉 JSON 收入可选展开区。
- 精铺工作台继续直接对齐 `jp20260803` 的类目树、推荐卡片、属性预览和套图主操作；后台类目检索改用完整官方目录与来源商品推荐，不再只对四个名称字段做 `includes()` 后取前 50 项。

### Fixed

- 官网下载消费者与发布签名门禁统一接受显式翻译试点合同，修复受限三项 operation 的签名包被下载接口误拒绝为 404；未增加额外 operation 权限。
- 官方扩展图片工作台的计划按钮直接调用既有设备/草稿 plan-binding 客户端，保留精确上下文、目标选择和幂等身份，修复旧来源页监听器移除后按钮无响应。
- 发布前 Provider 合同校验与受限翻译能力保持一致；继续拒绝未审核端点、额外编辑操作、文本生图和参考图数量扩大。
- 正式套图验收复用既有受限 pilot operation 合同，允许显式加入翻译，并继续拒绝执行前后权限漂移或店铺、设备范围扩大。
- 无视频的发布预览保持旧版扩展响应合同，有视频时才返回新增绑定，避免旧版严格解析拒绝空数组字段。
- 未知翻译请求继续保留原请求与预留，防止配置变化被误判为未提交并重复派发。
- 视频纳入草稿与发布预览哈希；切换店铺、快照、类目或 SKU 时撤销旧视频确认。
- 修正五个 Wanx 测试夹具对无扩展名 TypeScript 依赖的复制，保持原业务断言与安全检查。
- 水印处理使用 ERP 服务端原图、草稿、店铺和设备权限校验，预览哈希、幂等应用与失败回滚均有审计；不产生 AI 生图费用。
- 图片审核成功后立即确认结果，后续只读刷新失败保留成功状态并提供重新读取，不再误报审核超时或重复提交。
- 精铺工作台接收后台最多五个官方类目推荐，避免商品匹配四至五个候选时整份类目响应被拒绝；推荐卡仍展示前三项。
- 官方类目树 transport 与服务端 2 MiB 有界响应合同对齐；普通状态响应仍保持 512 KiB 上限，超出类目预算继续拒绝。
- 托管套图将采集参考图转换为安全素材 ID，后台按当前设备、店铺、快照和 SKU 精确还原，修复“准备套图”被拒绝后长时间无响应。
- 套图输入在发出前校验；编译参考图期间阻止重复提交和草稿变化后继续提交。
- 类目推荐优先具体商品类型，修复长袖 T 恤、连帽卫衣和收纳盒被泛词、重复同义词或足球类目干扰的排序。
- 托管套图支持已验证的 Wanx 800×800 输出，保留原图实际尺寸并归一化为 900×1200。
- 为尺寸校验失败但 Provider 已成功的套图增加原任务恢复：复用原任务、原预留和审核流程，不重发生图或重复结算，保留原失败审计。
- 恢复后的套图子任务继续出现在来源工作台的候选历史中，支持当前草稿直接审核。

## [1.0.405] - 2026-10-03

### Fixed

- 官网发布校验允许合法设备会话过期或撤销后的数量减少，继续拒绝设备数量增加以及账号、店铺、操作或策略变化。
- 精铺工作台恢复整页自然滚动，保留 SKU 表和来源图片库的局部滚动；移除表格垂直滚轮强制逐行跳动，边界可继续滚动外层工作台。
- “继续编辑”与“基础信息”按钮回到当前工作台上下文，不再重新采集或打开错误的俄文文案窗口。
- 图片翻译改为独立的“仅翻译”模式，按用户勾选的来源图片批量提交并阻止重复/未知结果盲重试；生产尚未开放时显示服务端原因并禁用提交。
- 类目选择增加加载、空结果、过期响应和明确选择门禁，不能再把目录第一项当作商品类目保存。
- 自带 API 首次注册失败后提供可恢复的扩展连接入口，并保持已有候选、提示词和图片选择。

## [1.0.403] - 2026-10-03

### Changed

- 来源商品页默认打开基于原精铺工具改造的工作台，保留商品表格、SKU 选择和图片交互；不再需要预览开关或商品白名单。
- 利润核价面板只负责成本、利润计算与找货源，物流、Cookie 和选品等独立功能继续保留。

### Removed

- 从安装包和页面入口移除旧采集、生图、草稿审核和上架工作台，避免多个入口重复跳转 ERP。
- 移除 Ozon 商品详情与列表中的旧一键上架和 ERP 批量采集入口。

### Fixed

- 部署解包后先规范 release 文件权限，避免部署校验拒绝目录的组或其他用户写权限。

## [1.0.401] - 2026-10-02

### Added

- 提供受控预览的 donor 工作台适配版，接通 1688 采集、草稿编辑、托管套图审核与发布预览；普通入口当时仍使用旧面板。
- 为历史失败套图增加受审计的终止恢复和费用对账收口，保留已结算费用并释放未交付预留。

### Changed

- 双区 COM/CN 均绑定 `8bab3486cf5c434617fa1798b6e8a5a4e9ebbce4`，扩展版本为 `1.0.401`。
- 官网分发通过双区 REL-04 canary、website approval、CAS 和匿名 cloud/local 下载探针。

### Fixed

- 正式 QA04 读回区分 execution 与 target runtime，避免历史恢复状态污染发布证据。
- CN dark canary 使用无店铺账号验证，保持 AI、BYOK 与 Ozon 默认关闭。
- 保留托管计划的结构化来源媒体引用，修复历史套图未交付预留的释放投影并保留已结算费用。

## [1.0.395] - 2026-09-30

### Added

- 增加按商品白名单开放的扩展工作台预览，提供店铺草稿创建、图片处理与审核交接，并显示逐槽 ERP 费用。

### Changed

- 统一来源页图片工作台入口；桌面卡片居中并保留视口边距，采集和 ERP 核价继续使用各自入口。

### Fixed

- Cloud 扩展打开采集工作流时使用安装包中的 ERP 地址，避免残留 localhost 配置导致错误跳转。
- 修复来源数据刷新期间工作台打不开的问题；入口先响应，再读取云端状态。
- 修复 Wanx 套图提示词重复规则和冗长字段路径，保留商品事实及输入长度限制。
- 正确归一化已验证的 Wanx 输出尺寸，避免已生成的图片因尺寸差异被拒绝。
- 修复 1688 工作台验收对独立扩展 iframe 的识别，避免正确打开的工作台被误判为失败。

[Unreleased]: https://github.com/Angel-Gril/SS/compare/ee6b8999ea0aa6b1227b22c10433a70b4c485a3d...HEAD
[1.0.472]: https://github.com/Angel-Gril/SS/compare/999d7b12d95c0937735aab20a4ad262d87a6c8be...ee6b8999ea0aa6b1227b22c10433a70b4c485a3d
[1.0.461]: https://github.com/Angel-Gril/SS/compare/2e97c9d39ed6eb075830ad6aabe5d386cbdc8761...efd4f4ad4fd513db6dcaf72c0c7617271c311d4b
[1.0.458]: https://github.com/Angel-Gril/SS/compare/e978c9bd3a30132e2a6a1a33951f44c922403842...2e97c9d39ed6eb075830ad6aabe5d386cbdc8761
[1.0.456]: https://github.com/Angel-Gril/SS/compare/66c9396c48e3b934a18257fca945363be0c742e6...e978c9bd3a30132e2a6a1a33951f44c922403842
[1.0.448]: https://github.com/Angel-Gril/SS/compare/149855518f39e0475571e8ab6fc382530a177b7f...66c9396c48e3b934a18257fca945363be0c742e6
[1.0.429]: https://github.com/Angel-Gril/SS/compare/3fdc5c430bd1d04990ba3894c2225449a855a867...566f146b9dc494bb581f6cf1d97b2b1757ac7b05
[1.0.427]: https://github.com/Angel-Gril/SS/compare/46e17e00622753a8f37ff501697a3cc8d2324baa...3fdc5c430bd1d04990ba3894c2225449a855a867
[1.0.424]: https://github.com/Angel-Gril/SS/compare/4df9ec387b75c0f26c8a483c42d33940c03a892c...46e17e00622753a8f37ff501697a3cc8d2324baa
[1.0.421]: https://github.com/Angel-Gril/SS/compare/0d695279369e8fcb4cf71563c4d8a8510b580481...4df9ec387b75c0f26c8a483c42d33940c03a892c
[1.0.403]: https://github.com/Angel-Gril/SS/compare/8bab3486cf5c434617fa1798b6e8a5a4e9ebbce4...fdee810303d1216d2f587d4c09c9a9f59766abed
[1.0.395]: https://github.com/Angel-Gril/SS/commit/3723f5dd1a175537a183bd750f8c168a2f742baf
[1.0.401]: https://github.com/Angel-Gril/SS/commit/8bab3486cf5c434617fa1798b6e8a5a4e9ebbce4
