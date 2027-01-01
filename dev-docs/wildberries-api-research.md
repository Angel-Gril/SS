# Wildberries 店铺接入与沙箱变更验证
## ERP 商品库与本机读取

从当前授权查询结果发起「另存商品」，先检查名称及可复用资料。报价和库存保持渠道独立。商品库的来源与权限见 [工作区说明](multi-platform-workspace.md)，本机只读快照见 [配置指南](local-market-read.md)。

2027-01-01（北京时间）在 `platform/wildberries` 分支核对。入口为「店铺管理 → 其他平台（只读预览）→ Wildberries 店铺」及 `/shops/wildberries`。默认中国站沙箱，另可手动选择俄罗斯站或正式店铺。页面可独立测试 Content、Marketplace，查看商品卡和最近 7 天的 FBS 配货单，手动逐页读取。

## 俄语刊登预检

入口为 `/wildberries/listings`。先从 ERP 商品库选择一件商品和一个明确规格，再选择 WB 中国或俄罗斯连接、Test 或正式只读 Base。读取父类目、搜索并明确选择叶类目，填写俄语标题、描述、WB 卖家货号、实际条码和尺码。包装从当前商品库版本读取，由运营确认实测后换算为整厘米和公斤，页面同时保留原始单位。预检重读选中页及官方属性，检查已知必填规则、数量和类型。预检后的页面草稿可继续编辑，下载生成仅供审查的离线 JSON。刷新或离开页面不会保存草稿，出口不会发送正式刊登请求。

商品库每条已保存记录可点「用于 Wildberries 刊登」。跳转只带内部商品编号和版本，刊登页用当前主账号从服务端重新读取。无效链接、跨账号、商品删除或版本变化后可直接从当前商品库手工选择。此操作不读取 WB，原手选流程继续可用。

出站只允许 [父类目](https://dev.wildberries.cn/docs/openapi/item-management#tag/categoriesSubcategoriesAndCharacteristics/operation/getV2ObjectParentAll)、[叶类目](https://dev.wildberries.cn/docs/openapi/item-management#tag/categoriesSubcategoriesAndCharacteristics/operation/getV2ObjectAll)、[叶类目属性](https://dev.wildberries.cn/docs/openapi/item-management#tag/categoriesSubcategoriesAndCharacteristics/operation/getV2ObjectCharcsSubjectId) 三类 GET。正式读取固定俄语，沙箱不传语言参数。Test 沙箱按 API 类别共享官方每秒预算。连接 ping 也消耗相同类别预算，并保留更严格的额外 ping 间隔。模拟回归按 API 合同验证了 ping 与同类别查询共用预算键。沿用 Content 的请求预算、重定向拦截和响应字节上限。请求要求 ERP 主账号和当前商品版本。站点、环境、商品规格或类目变化后重新核对。账号切换不复用旧资料。

`charcType=1` 填文本列表，`4` 填数值，`0` 不使用。`existNamedField=true` 或无法判断归属的必填字段需在卖家后台核对。图片候选只显示地址，不读取文件，许可证、KIZ、品牌使用权及全店货号和条码唯一性均须人工核对。按 [卖家手册](https://seller.wildberries.cn/instructions/ru/ru/material/how-to-create-card)，避免把 SEO 查询串写进描述。API 图片标准为至少 700×900、最多 32 MB，卖家后台手册为至少 700×933、最多 10 MB。预检未判定图片文件或许可合格，也不会创建商品卡、获取新条码或上传媒体。

以隔离 PostgreSQL、Redis、Fastify 和生产 Web 构建对模拟 WB Content 验证。Chrome 视口为 1440、390、320，核对同名叶类目、单规格、错误后保留文案、完整字段检查、下载及连接切换。未使用真实凭据或联调店铺。

## 第二阶段 · 价格、卖家仓与 FBS 面单

平台入口为 `/wildberries/products`、`/wildberries/prices`、`/wildberries/inventory` 和 `/wildberries/orders`。旧 `/shops/wildberries` 及其 `?tab=cards|prices|inventory|orders` 链接继续有效。旧页内商品卡可带入 WB 商品编号或至多 20 个尺码 ID。新路径跳转会清除令牌，经营数据不写入 URL，商品和尺码编号需在目标页填写。浏览和差异预览不会向正式店铺写数据，也不会修改 ERP 商品、订单或库存表。

以 [商品、价格及库存 OpenAPI](https://dev.wildberries.cn/docs/openapi/item-management)、[FBS OpenAPI](https://dev.wildberries.cn/docs/openapi/orders-fbs) 和 [沙箱规范](https://dev.wildberries.cn/sandbox) 为准。中国站官方 OpenAPI 的 `x-readonly-method` 标记了下表的查询语义，含以 POST 提交查询条件的接口。俄罗斯站沿用相应 `.ru` 正式或沙箱域名。任何区域均无自动跨站访问。

| ERP 功能 | WB 官方合同 | 目前边界 |
| --- | --- | --- |
| 价格与折扣 | `GET /api/v2/list/goods/filter`，正式或沙箱的 `discounts-prices-api` | 每页 20 项，或按 `filterNmID` 精确读取。可继续按 offset 读取，直到官方返回空页。若到本地数值上限仍为满页，将显示不完整而不伪造末页。显示 WB 原币、尺码价格、折扣价和 Club 折扣。正式只读 Base 最多 4 次/小时、至少隔 15 分钟。 |
| 卖家仓与库存 | `GET /api/v3/warehouses`、`POST /api/v3/stocks/{warehouseId}`，`marketplace-api` | 库存使用 `chrtIds`，不同于商品的 `nmID`。平台遗漏的记录显示未知。明确返回 0 才显示零库存。 |
| 普通 FBS 面单 | `POST /api/v3/orders/stickers?type=png&width=58&height=40` | 用当前令牌重读订单页、核对 ID、原生类型及 `confirm`/`complete` 再读取一张。PNG 以 580×400 像素和 512 KiB 为上限，解码后重编码才进入页面与下载。 |
| 跨境 FBS 面单 | `POST /api/v3/orders/stickers/cross-border` | 正式只读 Base 查询可返回待运单或可下载的 PDF。单文件不超过 1 MiB，验证 PDF 文件边界，浏览器不嵌入 PDF。官方沙箱不提供可用跨境 PDF。 |
| 价格改动预览 | `POST /api/v2/list/goods/filter` 按 `nmList` 读取单商品，生成未发送的 `POST /api/v2/upload/task` | 只放行统一商品价或统一折扣。正式价预览可复用同租户、同操作者、同区域、同令牌及商品最近 10 分钟的报价。界面说明预览取数方式。 |
| 库存改动预览 | 读取实际仓库及尺码当前值，生成未发送的 `PUT /api/v3/stocks/{warehouseId}` | 仅当前卖家可用的 FBS 仓及已知库存数量。单次改一个已核验的尺码，输入绝对数量 0–100000。缺记录、状态变化和无差异均拦截。 |

### 沙箱确认与回执

正式或云端无库存、价格写入入口。仅同时满足 `RUNTIME_MODE=local`、非 `NODE_ENV=production`、Redis 可用、显式设置 `WB_ENABLE_SANDBOX_WRITES=1` 且使用 Test 令牌，才生成有效五分钟的单件确认票。默认关闭。源配置见 [.env.example](../.env.example)。同一确认绑定 ERP 租户、操作者、区域、卖家和令牌摘要。原始令牌仅出现在单个请求中，Redis、浏览器存储和遥测均不保存原始令牌。

1. 先检查差异并核对仓库 / 商品和目标数量。填写确认勾选后发起一次沙箱提交。
2. Redis 先为确认编号建立尝试，再为对应卖家和仓库尺码 / 商品获得互斥权，最后从 WB 重新核对库存或价格。重复编号返回已有结果。跨租户、操作者、区域或令牌读取不到该记录。每个卖家最多每 15 秒一次确认。通过所有检查后才发送。平台响应不明时保留目标锁，避免误重发。
3. 库存调用的 HTTP 204 仅表示请求已接收，仍要重新读库存。改价回执先为待处理，按 `uploadID` 查询 `GET /api/v2/history/tasks`，确认商品数及成功数后重新读价格与折扣。没有读回一致结果时保持未知。只有预发送拒绝或有明确最终结果才释放目标锁。Redis 记录有时限，适用于本地沙箱验证。
4. 关闭弹窗自动展开原业务页的「复查已提交的沙箱操作」。刷新后，用原 ERP 账号、站点、Test 令牌和确认编号手工填入复查。回执最多保留 24 小时。复查只读取，不提交变更。未知时保留编号，勿重新提交。拿到回执后清除可能过时的列表，重新读取可见最新数据。

### 第二阶段验证及后续

- 43 项已有定向用例复用检查，并新增两项 T2 回归。先复现两个并发确认可在目标锁外读回、ERP 在发出请求之前限流误报未知，修正后全部通过。
- 隔离本机 Redis 7 的沙箱回执集成测试，以模拟 HTTP 验证了读回前响应丢失、重放不重写、归属校验、TTL、复查后结果持久化及保存内容无原始令牌。在专用 Redis 上执行 `$env:WB_VERIFY_REDIS_URL='redis://127.0.0.1:55617'` 和 `pnpm --filter server exec vitest run src/__tests__/wildberries-redis.integration.test.ts`。测试禁止默认端口或非 loopback 地址。
- 实际 Chrome 的 1440×920、390×844、360×800 页面以合成数据走通价格翻页、卖家仓与库存、普通 PNG 和跨境 PDF，并在 1440×920 旧入口及 390×844、320×800 新工作区复测路径跳转、沙箱回执丢失、关闭后复查、刷新后凭编号找回及无令牌留存。未访问业务平台。
- 本阶段还未使用真实或官方 Test 令牌，不承诺官方返回时间、平台费率或生产写入可用性。上架、托管授权、自动同步、正式改价/改库存、拣配和发货均待单独验收。没有数据库迁移、生产部署或分支合并。

## 第一阶段 · 商品和订单预览

- 原有 `WILDBERRIES` 枚举、店铺筛选及占位页已经存在。通用 `/api/shops` 会保存凭据，其连接测试仍为 Ozon 专用。本流程沿用 ERP 登录会话、导航、页面组件和 API 客户端，独立调用 `POST /api/wildberries/preview`，不创建店铺，不接受 `shopId`、`userId` 或外部地址，不调用 Ozon 或 Yandex 客户端。
- `packages/shared/src/wildberries-preview.ts` 维护输入、返回字段和拒绝不适用令牌的预检。浏览器提交前先检查，服务端独立重复检查。解码只用于排除错误类型、到期和缺少分类权限，WB 每次请求实际验证令牌。输入仅保留在当前页的密码框里供手动翻页，切换站点或环境、清空、离页均清除。更换令牌、切换数据类型、清空和离页会中止待处理的浏览器请求；过期结果不能覆盖新页面。
- `apps/server/src/index.ts` 装配 `routes/wildberries.ts`。通过 `authenticate` 校验已有网页登录会话、有效租户和店铺页角色 USER 或 ADMIN。无跨用户读取、平台数据缓存、后台同步、凭据存储、队列及业务写入。此处不改变旧通用店铺接口的行为。
- `services/wildberries-client.ts` 只使用固定 HTTPS 目标及原始 `Authorization` 头。禁止重定向及自动重试。ERP 请求体最多 16 KiB，令牌最多 8192 字符，每个 WB 请求超时 10 秒，解压后响应最多 4 MiB，单次预览最多两次 WB 请求。响应设为 `private, no-store`。只投影白名单字段，去除地址、备注、文件、媒体、金额及原始响应，不把 WB 401 当作 ERP 登出。无效请求体及平台错误使用固定提示。
- 限流沿用 ERP 每 IP 每分钟 12 次的路由限制，按卖家 ID 摘要、环境、分类和连接测试或列表区分 WB 间隔，跨站点保守共用。Redis 仅写短期节流标记，云端或生产环境在额度服务失效时拒绝请求。本地开发禁用 Redis 时使用有上限的临时计时表。429 读取 `X-Ratelimit-Retry`，按秒提示和冷却，无自动重发。

## WB 认证与第三方服务

依据 [WB 中国站令牌规范](https://dev.wildberries.cn/docs/openapi/api-information#tag/authorization/About-the-token)、[授权系统](https://dev.wildberries.cn/knowledge-base/articles/01a22a3f-a84d-74e8-918d-d0f23e2ca523/wb-api-authorization-system)、[卖家数据安全](https://dev.wildberries.cn/knowledge-base/articles/01a22a3f-e480-7f09-a4bc-a37fbb8d56b6/seller-data-security-when-working-with-wb-api)、[沙箱令牌](https://dev.wildberries.cn/knowledge-base/articles/01a2bae5-25d0-7b34-84a1-0387a0d6197d/test-token-and-the-wb-api-sandbox)及 [WB API 平台协议](https://legal.wildberries.ru/soglashenie-o-razmeschenii-avtorizovannykh-servisov-na-platforme-wb-api/country/ru/lang/ru/)第 2.2、4.2.8、6.2、9、11 节。协议为俄文版，俄罗斯站页面及协议通过公开文本转读核对。中国站文档直接读取。

| 令牌 | 官方标识 | 当前处理 |
| --- | --- | --- |
| Test | `acc=2`、`t=true`，无 `for` | 仅沙箱。测试令牌可访问沙箱开放的分类，不要求卖家另配分类。 |
| Base | `acc=1`、`t=false`，无 `for` | 仅手动选择正式环境。要求 `s` 第 30 位只读，商品取第 1 位 Content，订单取第 4 位 Marketplace。按不附服务密钥的有限权限处理。 |
| Personal | `acc=3`、`for=self` | 禁止第三方云服务使用。本入口连同本地版本统一拒绝，不引导上传。 |
| Service | `acc=4`、`for=asid:{服务 ID}` | 仅供对应目录服务。本分支没有服务身份、约定的 User-Agent 或服务密钥，拒绝使用。 |

令牌由卖家账号所有者在 [中国站](https://seller.wildberries.cn/api-integrations)或[俄罗斯站](https://seller.wildberries.ru/api-integrations)创建。官方标示有效期 180 天，同时以 `exp` 和 WB 实际验证为准。未加入目录的服务须遵守 Base 限制。若要以注册服务、目录服务或付费方法上线，还需核实适用市场的协议、主体资格、注册状态、服务密钥、约定的 User-Agent、费用与数据保护要求。本轮未验收上述商业准入。

## 第一阶段接口与字段

官方规格见 [CN 通用](https://dev.wildberries.cn/docs/openapi/api-information#tag/connectionCheck/operation/getPing)、[CN 商品卡](https://dev.wildberries.cn/docs/openapi/item-management#tag/listings/operation/postV2GetCardsList)、[CN FBS 配货单](https://dev.wildberries.cn/docs/openapi/orders-fbs#tag/fbsAssemblyOrders/operation/getV3Orders)、[CN FBS 状态](https://dev.wildberries.cn/docs/openapi/orders-fbs#tag/fbsAssemblyOrders/operation/postV3OrdersStatus)、[CN 沙箱](https://dev.wildberries.cn/sandbox)、[RU 通用](https://dev.wildberries.ru/en/docs/openapi/api-information)、[RU 商品](https://dev.wildberries.ru/en/docs/openapi/item-management)、[RU FBS](https://dev.wildberries.ru/en/docs/openapi/orders-fbs)。同时核对 [分页知识库](https://dev.wildberries.cn/knowledge-base/articles/01a22a41-4764-7ac6-be19-ecc37cf862ec/pagination-and-working-with-large-datasets-in-wb-api)、[限流知识库](https://dev.wildberries.cn/knowledge-base/articles/01a2b05b-d280-796a-8d66-78b799438738/wb-api-rate-limits)及[更新日志](https://dev.wildberries.cn/release-notes)。

各站点分别使用文档列出的 `content-api` 和 `marketplace-api` 域名，沙箱对应 `content-api-sandbox` 和 `marketplace-api-sandbox`。中国站后缀 `.wildberries.cn`，俄罗斯站后缀 `.wildberries.ru`。代码逐个列出全部八个目标，无跨站兜底。

| 操作 | WB 接口 | 读取与限制 |
| --- | --- | --- |
| 测试连接 | `GET /ping` | 按选中分类请求对应域名，检查 `Status=OK` 和 `TS`。每个主机官方 30 秒 3 次，ERP 间隔 10 秒。结果只证明该分类当次授权与连接。 |
| 商品卡 | `POST /content/v2/get/cards/list` | Content。升序、`withPhoto=-1`，正式环境带 `locale=zh`，沙箱不传语言。返回 `nmID`、标题、商家货号、品牌、类目、更新时间。官方每页上限 100，ERP 取 20，`cursor.total < limit` 结束，否则原样携带 `updatedAt + nmID`，校验游标推进并保留微秒。官方每分钟 100 次、间隔 600 毫秒。 |
| FBS 配货单 | `GET /api/v3/orders` | Marketplace。按 UTC Unix 秒指定 `dateFrom/dateTo`，官方仅近三个月、一次最多 30 天，ERP 固定首屏前 7 天，后续页保持同一结束时间，游标超过 24 小时重新查询。官方每页 1–1000，ERP 取 20，首个 `next=0`，后续取 WB 的 `next`，直到返回 0 或空数组。短页也可能有下页。展示原生 `id`、`article`、`nmId`、`warehouseId`、`deliveryType` 和创建时间。每条配货单代表一件商品。 |
| FBS 状态 | `POST /api/v3/orders/status` | 只查本次 WB 返回的配货单 ID，官方每次 1–1000 个。按 ID 匹配 `supplierStatus` 与 `wbStatus`，不映射为 Ozon 状态。状态缺失、限流或异常时保留列表并单独提示。Marketplace 类别按方法页每分钟 300 次，4XX 记 10 次，Base 按更保守的 400 毫秒间隔。沙箱每个方法组每秒 1 次。 |

WB 的 `int64` 可能超过 JavaScript 安全整数范围，本轮遇到此类 ID 会拒绝整页，防止舍入后查错订单。商品不含回收站。FBS 仅预览配货单，未提供跨仓合并、发货、面单或自动同步。

## 第一阶段本机验收

- T2 首轮 23 个用例在目标模块缺失时失败。后续增加短页继续读取及微秒级游标倒退，先观察到下一页为空和倒退仍返回 200，再修复。最终 WB 26 项通过，连同 Ozon 店铺诊断和 Yandex 路由共 67 项通过。命令为 `pnpm --filter server test src/__tests__/wildberries-preview.test.ts src/__tests__/ozon-api-capabilities-routes.test.ts src/__tests__/yandex-market-routes.test.ts`。
- T3 在隔离 Chrome 中打开真实 Next 页面，使用合成 ERP 会话及模拟 API。改动前为占位页。改动后在 1440×920、1024×768、390×844、360×800 共 28 次预览请求，覆盖个人令牌本地拦截、分类测试、商品翻页与空页、订单状态缺失、站点环境切换、正式模式失败与重试、请求中清空、换令牌清结果、离页和浏览器无持久化。窄屏按字段分行，实测主内容和表格无横向溢出。导航合同 `scripts/ui2-nav-dedup-and-logs.test.mjs` 的 UI-2a 单项通过。
- 未使用真实凭据、未请求 WB 业务接口、未确认沙箱或实店响应、未部署。下一步取得明确授权后，先以 Test 核实两站点、分类与分页，再选择正式只读 Base 小样本核实权限位、真实 ID 范围及状态。启用持久化店铺前需单独设计卖家身份核验、租户归属、密钥轮换和额度策略。官方 Seller Info 对无服务密钥的 Base 每 24 小时仅 1 次，不能将其作为高频连接测试。

## 第一阶段代码的回归基线

真实登录与菜单、Content 连接、商品卡、FBS 状态和清空已用本地 Next 生产构建、Fastify、隔离 PostgreSQL 16 和 Redis 7 复测。WB 端仅模拟出站 HTTP。拒绝额外查询参数，并在 Sentry 采集前排除 WB 请求体和平台请求跟踪。窄屏顶栏的菜单点击区域已修正。

- 本平台 28 项后端定向测试通过。加上 Ozon、同步预留、自动同步和商品状态回归共 95 项通过。导航、布局及 Yandex 操作相关 Web 检查 7 项通过。已核对 1440、1024、390、360、320 像素视口。
- shared、server、web 类型检查，Server 与 Next.js 构建、变更 ESLint 均无错误。Server 入口保留两条既有未用导入警告。Next.js 提示未发现 ESLint 插件。
- 全量 Vitest 为 7810 项通过、416 项跳过、5 项失败。在原始 `26f3285e` 单独检出复跑相同 5 个测试文件，失败用例逐项一致。3 个 Ozon 货盘测试缺少重复货号查询模拟，MCP 与订单导出测试缺少当前会员配置或账号模拟。临时副本中只补模拟后这 5 项可通过，未将无关测试调整混入此分支。
- `prisma validate` 通过。四树与基线 schema 同一 Git blob。原始 `prisma format --check` 未通过，临时格式化副本只涉及 User 模型的空格。没有修改 schema、迁移、主干或发布配置。

## 多店铺读取

本分支支持[本机多连接只读同步](managed-market.md)和手工关联商品规格。此页独立于旧单连接及正式业务写入。本分支不包含单独开发的 Yandex 新写接口，不能将本分支当作 Yandex 切换版本。
