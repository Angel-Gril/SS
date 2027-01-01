# Takealot 卖家接入与只读验收
## ERP 商品库与本机读取

从当前授权查询结果发起「另存商品」，先检查名称及可复用资料。报价和库存保持渠道独立。商品库的来源与权限见 [工作区说明](multi-platform-workspace.md)，本机只读快照见 [配置指南](local-market-read.md)。

## 平台工作区

侧栏「Takealot 工作区」优先进入 `/takealot/products`。仓库对账、销售、发货任务与连接分别使用 `/takealot/inventory`、`/takealot/orders`、`/takealot/fulfillment`、`/takealot/shops`。原 `/shops/takealot?tab=…` 兼容，报价精确查询仍可从商品页进入。两组路由共用同一操作组件和服务端合同，切换页面不携带 API Key。新路由已用 Next 生产构建在 1440/320px 核对，旧入口完整流程使用本机模拟上游验证。

## 刊登准备与目录报价

Takealot 工作区新增 [刊登准备](/takealot/listings)。从 ERP 商品库选择已审核的商品，资料可来自采集、供货、手工和已授权店铺。新商品资料与已有目录商品的报价分别准备。检查和下载都不会访问 Takealot、写入商品库或触发同步。

- **新商品资料。** 编辑南非站英文标题、描述、品牌、搜索词候选和后台类目备注。可复核、增减、排序商品库图片候选，每行保留一个无查询参数的 HTTPS 图片 URL，第一张作为主图候选。本地检查 URL 格式和去重，人工确认权属、规格和顺序。每个选中规格填写库存单位对应的条码并保留前导零，可录入平台确认的非纯数字条码。规格、内部 SKU 和实测包裹长宽高及重量从当前商品库版本读取，以毫米和克保存。父商品包裹尺寸不会代替变体尺寸。
- **已有目录商品报价。** 先在 Seller Portal 核对目录条码、实物规格和本店是否已有报价，再填卖家 SKU、售价及可选建议零售价。报价必须是整兰特，`345` 表示 345 ZAR。建议零售价不低于售价是 ERP 检查策略。系统区分本地检查和卖家人工确认，结果不包含库存、交期、平台密钥、发送命令或商家授权。
- **下载。** 输出 `ss-erp-takealot-*.json` 及格式版本 1，供人工核对，不能直接导入 Seller Portal。清单保存来源商品版本、目标站点和经过检查的资料。英文与图片规则按 ERP 通用检查执行。平台类目、类目属性、搜索词政策、变体分组、条码豁免、新建商品审批和图片尺寸要求仍待核验。草稿保留在当前页面，刷新、离开或切换账号会清除。
- **接口边界。** [预检路由](../apps/server/src/routes/takealot-listing-preview.ts) 使用 `POST /api/takealot/listing-preview`。仅使用当前主账号网页会话，强制提交意图账号头，服务端按账号读取商品，核对所选规格和当前版本。路由拒绝额外字段，限制请求为 48 KiB、每分钟 30 次。请求和结果不写数据库或 Redis。页面在请求前后都从服务端校验当前账号，下载前重跑预检。原商品库、店铺和只读同步流程保持兼容。

### 从商品库直达

在「商品库 → 我的商品」的一条已存商品上选择「用于 Takealot 刊登」。相对链接只携带商品编号和该行版本，例如 `/takealot/listings?productId=…&sourceRevision=…`。页面使用当前主账号向同域 ERP 商品库发起带账号检查的详情 GET，要求服务端返回相同编号及版本，并在展示前再次核对账号。即使商品在 GET 查询后返回，只要期间账号已变化就会抛弃结果。查看预检以及下载仍依赖现有服务端复核，不会自动触发。

多余参数、重复字段、无效编号以及不可访问或已更新的商品均不带入。页面清空选择和链接查询，再允许当前主账号手选。点击「更换商品」同样清空链接。浏览器前进或后退到同一商品链接会重新核对账号与版本。URL 不带凭据、价格、图片或商品正文。此入口不调用 Takealot，不保存草稿，也不修改商品库。

本机使用 Next 生产构建、隔离 Fastify/PostgreSQL/Redis 和合成账号。Web 定向 9 项通过。在真实 Chrome 320×740、390×844、1440×900 验证列表入口、归属详情读取、带入、换品及手选，无页面横向溢出。另校验浏览器历史导航、失效与越权、重复参数和在途账号切换。记录未出现第三方请求。

### 公开 API 范围

重新读取 [Marketplace v1 文档](https://marketplace-api.takealot.com/v1/docs) 内嵌 OpenAPI 3.1.1，版本 1.0.0，18 个路径，原始定义 SHA-256 为 `64659800dc96931dfcb9d25d64f796fee25b8f129e34c80b85ac3f6a6ce24178`。

| 需求 | 核实结果 |
| --- | --- |
| 本店报价与目录匹配 | `GET /offers` 及按报价 ID、卖家 SKU、条码查询的 GET 读取当前商家的报价。查不到报价不能证明 Takealot 目录没有同款。公开 v1 没有全站目录搜索 |
| 新增卖家报价 | `POST /offers` 使用条码、卖家 SKU、售价、建议零售价、交期和卖家仓库存填报价。请求禁止额外属性。样例条码包含字母和连字符。公开规范的 `barcode` 将 `required: true` 置于属性内，具体必填项仍待实店核对 |
| 批量报价 | `POST /offers/batch` 的新报价条码明确须已在 Takealot Catalogue。HTTP 201 返回批次 ID 和状态，逐项结果另读 `GET /offers/batch/{batch_id}`。文档未固定批次上限、逐项结果结构或幂等语义。批量库存字段和单条字段不同 |
| 新建目录商品与变体 | 公开 v1 没有目录商品创建、更改类目属性或新建变体组的接口。已有报价的 `tsin_id`、`title` 和用于分组的 `productline_id` 为只读 |
| 图片和规格 | `image_url` 是只读封面。产品长宽高为厘米、重量为克，都是已刊内容的只读属性。没有图片上传或商品尺寸写入的公开接口。ERP 清单的实测包裹数据单独维护 |

未登录卖家账号。[Seller Portal 的 API 入口](https://sellers.takealot.com/api/seller-api) 在匿名浏览器中转到登录页。现阶段没有获得官方商品模板或可供 ERP 使用的远程沙箱。后续在持有卖家授权的前提下向平台取得新建商品目录、类目和媒体规则。正式报价写入前另核验卖家授权、条码匹配、去重和可售条件、超时读回、绝对数量及多仓合并或替换行为。批量前另核验上限、逐项回执和失败恢复。

### 刊登准备本地验证

- 九项 Fastify 新场景先确认旧路由不存在，再随实现通过。另回归确认 Unicode 大小写折叠不能绕过报价 SKU 的 ASCII 字符范围。连同原报价与库位读取、商品库、Redis 同步等定向回归共 6 个文件 94 项通过。新改动范围 ESLint、shared/server 类型检查与 Next 生产构建通过。
- Chrome 1440×900、390×844、320×740 启动真实 Next、Fastify、合成账号和隔离 PostgreSQL/Redis。两条流程各在三个尺寸实际下载并解析清单，核对条码前导零、独立规格数据和整兰特值。测试覆盖未审核图片、错误金额、版本变化、一般账号切换和有效应答返回前切换账号。零横向溢出，未发送平台业务请求。截图和脚本保存在本轮验证目录，全部是合成业务数据。

## 阶段二：多页商品、仓库对账与履约读取

2027-01-01（北京时间）在原独立分支扩展 `/shops/takealot`。支持深链接 `?tab=seller`、`offers`、`catalog`、`warehouse`、`sales`、`shipments`。本阶段账号、数据库和平台均无业务写入。密钥仍仅供本次请求，切换标签会清空结果和密钥。

### 商品同步与导出

- [List Offers](https://marketplace-api.takealot.com/v1/docs#tag/Offers) 指定 `order_by=offer_id`。ERP 每批最多 5 页、每页 20 条，读取官方 `continuation_token` 直至结束或达到批次上限。首个请求可读平台匹配总数，后续页跳过计数请求。支持同筛选条件继续下一批，没有跨页或后台商品持久化。
- 每批按升序检查 Offer ID，处理重复游标、乱序或重复报价；下一批绑定前一批最后 Offer ID、原店铺凭据、账号、会话及筛选条件。平台拒绝或任何一页格式无效时不返回该批部分结果，也不自动重试。
- 同步预览比单页报价增加条码和平台更新时间，时间由官方给出，可能未覆盖最近全部变更。公开 v1 没有按更新时间增量报价查询的合同。页面不承诺全量一致快照或时间增量。
- 勾选生成 CSV 后，沿用现有 `batch_export` 权益检查。仅导出已完成的本批次，包含卖家 ID、报价、条码、SKU、价格、更新时间和仓库库存信息。下载前保留数字标识的前导零，对公式起始文本和引号安全转义。CSV 无凭据或官方游标。

### 仓库对账与库存预检

| 操作 | 官方证据 | ERP 行为 |
| --- | --- | --- |
| 读卖家仓列表 | [Seller](https://marketplace-api.takealot.com/v1/docs#tag/Seller) 的 `GET /seller` 支持 `expands=warehouses` 与 `leadtime_enabled` | 返回 ID、名称和区域，省略仓库地址。清单缺失与空清单分别提示 |
| 读指定报价库存 | [Offers](https://marketplace-api.takealot.com/v1/docs#tag/Offers) 的 `GET /offers/{offer_id}` 明确支持 `seller_warehouse_stock`、`takealot_warehouse_stock`、`replenishment_blocks` 三种展开 | 按卖家仓 ID 对账，保留 0，缺失记未知，提示报价中出现的清单外仓；同时显示平台分区可用、在途、收货中和补货上限 |
| 卖家仓库存本地预检 | [Update offer by ID](https://marketplace-api.takealot.com/v1/docs#tag/Offers) 的 `PATCH /offers/{offer_id}` 声明 `seller_warehouse_stock[{seller_warehouse_id,quantity_available}]` | 服务器只发 GET。复核卖家、Leadtime、非休假、可识别报价及仓库、原库存与目标整数。变化时生成未发送的单仓报文示例，相同数量不生成请求 |

平台仓库存无法通过此 PATCH 字段修改。官方未说明单仓数组是否覆盖其他卖家仓条目，未发现平台预检或沙箱端点。只生成格式示例，不将本地校验通过解释为平台接受或已提交。正式库存写入须另行验证数组语义、授权店铺、竞争更新检测及回读对账。

### 销售与发货任务

- [Sales](https://marketplace-api.takealot.com/v1/docs#tag/Sales) 读取客户销售明细，补充订单 ID、库存来源区域筛选。保留南非时间范围和平台状态，不从销售行推断卖家发货、到仓、履约或结算状态。
- [Shipments](https://marketplace-api.takealot.com/v1/docs#tag/Shipments) 的 `GET /shipments` 和 `GET /shipments/{shipment_id}` 读取发往 Takealot 设施的任务。列表区分客户订单、补货、混合任务，并按发出和取消标记筛选。详情重新校验卖家身份，显式展开 `booking` 与 `shipment_items`，展示任务/PO、目的地、预约、应发、实发、实收和损坏数量。
- 当前 Marketplace v1 只有发货任务列表和详情读取，未公开确认发货、预约创建、打印标签等写入或取件合同。这些操作仍由卖家后台完成。

### 实现与阶段二验收

- [服务](../apps/server/src/services/takealot.ts)、[导出](../apps/server/src/services/takealot-catalog-export.ts)、[共享 DTO](../packages/shared/src/takealot.ts) 和 [库存及发货信息](../apps/web/src/components/shops/takealot-operations.tsx) 分别负责平台调用、CSV 格式、边界字段和视图。沿用当前 Fastify 路由。支持的新增动作是 `catalog`、`warehouse`、`stock-check`、`shipments`、`shipment-detail`。官方调用全部固定为 GET，沿用请求体 8 KiB、路由每 IP 每分钟 12 次限制、每次官方响应 512 KiB、行动共用 12 秒总时限与关闭连接取消。
- T2 在既有 Vitest 24 项通过后，按能力先观察红测再实现。42 项 Takealot 业务与权限用例、1 项遥测用例和相邻平台回归合计 5 文件 110 项通过。变更范围 ESLint 无告警或错误，定向 TypeScript 无诊断。HTTP 层实测断开连接可终止后续分页。
- T3 在隔离 Chrome 1440×900、390×844、320×740 下运行真实 Next 页面并调用本地 Fastify 路由，身份、存储和平台出站使用合成数据。已完成深链接、5 页批次、实际 CSV 下载回读、跨店游标拒绝、续批、仓库零值与未知值、库存变化拒绝和正常预检、发货任务和预约、销售筛选、后退状态隔离及取消。全流程无页面横向溢出，官方模拟请求均为 GET，未发送真实请求。实际卖家端使用权限、库存字段差异、分页和订货流程仍需已授权店铺验证。

## 阶段一：原有只读预览范围

2027-01-01（北京时间）在独立分支完成本地接线。ERP「店铺管理 → Takealot 店铺」对应 `/shops/takealot`。每次粘贴卖家后台生成的 API Key，可单独测试连接、按状态查看报价和仓库库存、按南非日期查看销售明细。查询返回后可重新输入同店密钥翻页。未使用真实卖家授权，未验证线上店铺返回。

当前 Prisma `Platform` 仅有 OZON、YANDEX、KASPI、WILDBERRIES。这里不调用 `/api/shops`，不创建或复用其他平台店铺，不保存密钥、商品、订单或库存快照，不触发定时同步。未修改 schema、权限模型、扩展或部署配置。

## 阶段一官方证据与接口选择

- [Seller Portal → API Integrations → Seller API](https://sellers.takealot.com/api/seller-api) 的公开说明与 [Marketplace API 文档](https://marketplace-api.takealot.com/v1/docs) 一致。认证头为 `X-API-Key`，正式地址为 `https://marketplace-api.takealot.com/v1`。店铺通过密钥识别。门户说明密钥仅生成时可见，并提示使用第三方集成商时填写其联系资料。店铺管理操作需要卖家权限，本次只查阅公开内容。
- 核对时间为 2026-12-31 至 2027-01-01（北京时间）。文档页内嵌 `__redoc_definition` 的 OpenAPI 为 3.1.1，`info.version` 为 1.0.0，共 18 个路径。对提取的对象执行 `JSON.stringify` 后，UTF-8 内容的 SHA-256 为 `64659800dc96931dfcb9d25d64f796fee25b8f129e34c80b85ac3f6a6ce24178`。版本号仅指文档自报值。
- [旧 Seller API Swagger](https://seller-api.takealot.com/api-docs/swagger.json) 仍可访问，使用 `Authorization`、`/v2/offers` 和页码分页。旧排障文案也提及 `Authorization`。当前门户的认证章节与 Endpoint Documentation 指向新合同，代码仅使用新合同。实际旧接口停用时间未验证，无自动回退或双发。
- 门户明确无卖家沙箱。当前 OpenAPI 列出的 localhost 为平台本地开发地址，不作为 ERP 可选地址。门户建议控制频率、增量消费 Webhook；官方限流随端点与负载变化，可参考 `X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`。本阶段只做人工触发的单页查询，429 直接提示稍后重试，不自动轮询或重试。

| 接口 | 官方合同 | 本阶段行为 |
| --- | --- | --- |
| [GET /seller](https://marketplace-api.takealot.com/v1/docs#tag/Seller) | 返回当前卖家对象，可使用数组参数 `fields`、`expands` | 每次先核对卖家。仅返回 `seller_id`、`display_name`、`account_verified`、`on_vacation`。认证或休假字段缺失时显示未知，不推断店铺资格 |
| [GET /offers](https://marketplace-api.takealot.com/v1/docs#tag/Offers) | `limit` 默认 100，范围 1 至 1000。可按状态筛选。库存需显式展开 | 读取 `offer_id`、`tsin_id`、`sku`、`title`、`status`、`selling_price`、`rrp`，分别展示 `seller_warehouse_stock` 和 `takealot_warehouse_stock` 中的 `quantity_available`。缺失显示「—」，保留真实零值 |
| [GET /sales](https://marketplace-api.takealot.com/v1/docs#tag/Sales) | `limit` 默认 20，范围 1 至 100。日期使用 `order_date__gte`、`order_date__lte`，南非标准时间，含首尾两天 | 默认近 7 天，ERP 限 30 天。返回订单 ID、明细 ID、下单时间、原生状态、报价 ID、SKU、数量、售价和出货区域。按明细展示，不推算订单总额或利润 |

`fields` 和 `expands` 采用 OpenAPI 的 query 数组默认序列化方式，即同名参数重复出现。售价和建议零售价原值为南非兰特整数。报价状态限定为 `buyable`、`not_buyable`、`disabled_by_seller`、`disabled_by_takealot`。两个列表均使用 `limit=20`、`include_count=true`，从 `items` 读取记录，`count` 可缺省，只有 `continuation_token` 能指示下一页。未把 Ozon SKU、卢布、库存汇总或履约状态套用到 Takealot。

## 阶段一调用方向与隔离

1. [页面](../apps/web/src/app/%28dashboard%29/shops/takealot/page.tsx) 复用 ERP 的 `api.post` 和现有 UI，[预览组件](../apps/web/src/components/shops/takealot-preview.tsx) 只渲染精简字段。密钥通过密码框输入，提交后立即清空，切换、离开或取消时丢弃旧请求结果。业务数据和翻页信息仅在当前页面内存中保留。
2. [Fastify 路由](../apps/server/src/routes/takealot.ts) 由 [index.ts](../apps/server/src/index.ts) 注册为 `POST /api/takealot/preview`。用 JSON 请求体传递 `apiKey` 和 `action`，允许 `seller`、`offers`、`sales` 三种操作。报价可带 `status`，销售必须带 `from`、`to`，列表翻页可附加 `cursor`。拒绝额外字段和查询参数。请求体上限 8 KiB，路由按 IP 每分钟上限 12 次。仅允许有效的 `account_session`、当前 USER 或 ADMIN 角色、有效操作人与归属账号。管理员没有跨店读取入口。
3. [服务](../apps/server/src/services/takealot.ts) 按 [共享字段合同](../packages/shared/src/takealot.ts) 投影响应。官方只发 GET，不转发 ERP 会话、Cookie 或自定义地址。先读取卖家身份，列表最多再读一页。两次请求共用 12 秒期限，禁止跟随重定向，响应按声明长度与实际流量分别限制为每次 512 KiB。校验 JSON 类型、数量、字段和回显密钥。平台 401/403 映射为 ERP 422，避免把平台拒绝误判为 ERP 退出。错误正文、底层异常和明文凭据不进入界面或日志。
4. 复用现有加密工具将官方游标、卖家 ID、有效期和上下文摘要封装为 10 分钟有效的 ERP 翻页信息。摘要绑定归属账号、操作人、ERP 会话、密钥、操作和筛选条件。翻页重新校验卖家，拒绝重复游标、跨账号、换密钥、换条件及过期请求。

## 阶段一本地验证与后续

- T2 使用 [Takealot Vitest](../apps/server/src/__tests__/takealot.test.ts) 先观察缺失或错误行为，再逐项实现。覆盖实际 Fastify 与 ERP 会话逻辑，使用合成 Redis、Prisma 和 HTTP 边界。24 项通过。连同 Ozon 店铺诊断、Yandex 路由和客户端回归共 4 文件 91 项通过。定向 TypeScript 无诊断，变更范围 ESLint 无错误，`index.ts` 有两条既有未使用导入提醒。
- T3 在隔离 Chrome 中运行 Next 开发页，将浏览器预览请求转交本地 Fastify 注入。使用合成用户、数据库及平台响应。1440×900、1024×768、390×844、360×800 从店铺管理侧栏进入，验证测试连接、拒绝访问后 ERP 仍可用、报价筛选与翻页、空结果、日期校验、销售明细和切换取消。检查未在浏览器存储及地址栏发现合成密钥，页面主体无横向溢出。320×740 下全局顶栏的扩展按钮会遮挡导航点击区域，在既有 Kaspi 页同样复现，直接进入本页后主流程通过。
- 实际卖家网络、密钥资格、平台响应字段缺省、数组序列化、限流响应头与真实分页仍需独立授权验证。未执行平台业务写入、生产部署或持久化接入。
- 下一步可在取得真实只读授权后核对卖家、报价和销售首尾页，匹配卖家后台同日数据。长期接入需要另外确认第三方集成商资料、枚举与租户店铺模型、加密凭证轮换、配额、Webhook 与幂等同步。商品创建、报价及库存变更、退货、结算、交运各自需单独设计和验收。

## 阶段一分支最终本机验证

已复现 320 像素顶栏遮挡菜单，调整窄屏间距后通过 320×740 菜单点击复测。实际 Next 生产构建、Fastify、隔离 PostgreSQL 16 与 Redis 7 通过网页账号会话测试，核验拒绝权限、卖家、报价、下一页和销售明细。卖家平台仅模拟出站 HTTP。已在 Sentry 采集前排除该模块请求体和平台请求跟踪。

- 本平台 25 项后端定向测试通过。加上 Ozon、同步预留、自动同步和商品状态回归共 92 项通过。导航、布局及 Yandex 操作相关 Web 检查 7 项通过。已核对 1440、1024、390、360、320 像素视口。
- shared、server、web 类型检查，Server 与 Next.js 构建、变更 ESLint 均无错误。Server 入口保留两条既有未用导入警告。Next.js 提示未发现 ESLint 插件。
- 全量 Vitest 为 7807 项通过、416 项跳过、5 项失败。在原始 `26f3285e` 单独检出复跑相同 5 个测试文件，失败用例逐项一致。3 个 Ozon 货盘测试缺少重复货号查询模拟，MCP 与订单导出测试缺少当前会员配置或账号模拟。临时副本中只补模拟后这 5 项可通过，未将无关测试调整混入此分支。
- `prisma validate` 通过。四树与基线 schema 同一 Git blob。原始 `prisma format --check` 未通过，临时格式化副本只涉及 User 模型的空格。没有修改 schema、迁移、主干或发布配置。

## 多店铺读取

本分支支持[本机多连接只读同步](managed-market.md)和手工关联商品规格。此页独立于旧单连接及正式业务写入。本分支不包含单独开发的 Yandex 新写接口，不能将本分支当作 Yandex 切换版本。
