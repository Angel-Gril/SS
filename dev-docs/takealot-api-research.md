# Takealot 卖家接入与只读验收

## 当前范围

2027-01-01（北京时间）在独立分支完成本地接线。ERP「店铺管理 → Takealot 店铺」对应 `/shops/takealot`。每次粘贴卖家后台生成的 API Key，可单独测试连接、按状态查看报价和仓库库存、按南非日期查看销售明细。查询返回后可重新输入同店密钥翻页。未使用真实卖家授权，未验证线上店铺返回。

当前 Prisma `Platform` 仅有 OZON、YANDEX、KASPI、WILDBERRIES。这里不调用 `/api/shops`，不创建或复用其他平台店铺，不保存密钥、商品、订单或库存快照，不触发定时同步。未修改 schema、权限模型、扩展或部署配置。

## 官方证据与接口选择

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

## 调用方向与隔离

1. [页面](../apps/web/src/app/%28dashboard%29/shops/takealot/page.tsx) 复用 ERP 的 `api.post` 和现有 UI，[预览组件](../apps/web/src/components/shops/takealot-preview.tsx) 只渲染精简字段。密钥通过密码框输入，提交后立即清空，切换、离开或取消时丢弃旧请求结果。业务数据和翻页信息仅在当前页面内存中保留。
2. [Fastify 路由](../apps/server/src/routes/takealot.ts) 由 [index.ts](../apps/server/src/index.ts) 注册为 `POST /api/takealot/preview`。用 JSON 请求体传递 `apiKey` 和 `action`，允许 `seller`、`offers`、`sales` 三种操作。报价可带 `status`，销售必须带 `from`、`to`，列表翻页可附加 `cursor`。拒绝额外字段和查询参数。请求体上限 8 KiB，路由按 IP 每分钟上限 12 次。仅允许有效的 `account_session`、当前 USER 或 ADMIN 角色、有效操作人与归属账号。管理员没有跨店读取入口。
3. [服务](../apps/server/src/services/takealot.ts) 按 [共享字段合同](../packages/shared/src/takealot.ts) 投影响应。官方只发 GET，不转发 ERP 会话、Cookie 或自定义地址。先读取卖家身份，列表最多再读一页。两次请求共用 12 秒期限，禁止跟随重定向，响应按声明长度与实际流量分别限制为每次 512 KiB。校验 JSON 类型、数量、字段和回显密钥。平台 401/403 映射为 ERP 422，避免把平台拒绝误判为 ERP 退出。错误正文、底层异常和明文凭据不进入界面或日志。
4. 复用现有加密工具将官方游标、卖家 ID、有效期和上下文摘要封装为 10 分钟有效的 ERP 翻页信息。摘要绑定归属账号、操作人、ERP 会话、密钥、操作和筛选条件。翻页重新校验卖家，拒绝重复游标、跨账号、换密钥、换条件及过期请求。

## 本地验证与后续

- T2 使用 [Takealot Vitest](../apps/server/src/__tests__/takealot.test.ts) 先观察缺失或错误行为，再逐项实现。覆盖实际 Fastify 与 ERP 会话逻辑，使用合成 Redis、Prisma 和 HTTP 边界。24 项通过。连同 Ozon 店铺诊断、Yandex 路由和客户端回归共 4 文件 91 项通过。定向 TypeScript 无诊断，变更范围 ESLint 无错误，`index.ts` 有两条既有未使用导入提醒。
- T3 在隔离 Chrome 中运行 Next 开发页，将浏览器预览请求转交本地 Fastify 注入。使用合成用户、数据库及平台响应。1440×900、1024×768、390×844、360×800 从店铺管理侧栏进入，验证测试连接、拒绝访问后 ERP 仍可用、报价筛选与翻页、空结果、日期校验、销售明细和切换取消。检查未在浏览器存储及地址栏发现合成密钥，页面主体无横向溢出。320×740 下全局顶栏的扩展按钮会遮挡导航点击区域，在既有 Kaspi 页同样复现，直接进入本页后主流程通过。
- 实际卖家网络、密钥资格、平台响应字段缺省、数组序列化、限流响应头与真实分页仍需独立授权验证。未执行平台业务写入、生产部署或持久化接入。
- 下一步可在取得真实只读授权后核对卖家、报价和销售首尾页，匹配卖家后台同日数据。长期接入需要另外确认第三方集成商资料、枚举与租户店铺模型、加密凭证轮换、配额、Webhook 与幂等同步。商品创建、报价及库存变更、退货、结算、交运各自需单独设计和验收。

## 分支最终本机验证

已复现 320 像素顶栏遮挡菜单，调整窄屏间距后通过 320×740 菜单点击复测。实际 Next 生产构建、Fastify、隔离 PostgreSQL 16 与 Redis 7 通过网页账号会话测试，核验拒绝权限、卖家、报价、下一页和销售明细。卖家平台仅模拟出站 HTTP。已在 Sentry 采集前排除该模块请求体和平台请求跟踪。

- 本平台 25 项后端定向测试通过。加上 Ozon、同步预留、自动同步和商品状态回归共 92 项通过。导航、布局及 Yandex 操作相关 Web 检查 7 项通过。已核对 1440、1024、390、360、320 像素视口。
- shared、server、web 类型检查，Server 与 Next.js 构建、变更 ESLint 均无错误。Server 入口保留两条既有未用导入警告。Next.js 提示未发现 ESLint 插件。
- 全量 Vitest 为 7807 项通过、416 项跳过、5 项失败。在原始 `26f3285e` 单独检出复跑相同 5 个测试文件，失败用例逐项一致。3 个 Ozon 货盘测试缺少重复货号查询模拟，MCP 与订单导出测试缺少当前会员配置或账号模拟。临时副本中只补模拟后这 5 项可通过，未将无关测试调整混入此分支。
- `prisma validate` 通过。四树与基线 schema 同一 Git blob。原始 `prisma format --check` 未通过，临时格式化副本只涉及 User 模型的空格。没有修改 schema、迁移、主干或发布配置。
