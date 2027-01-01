# Noon 接入、上架预检与实店验收
## 第二阶段 · ERP 商品库与站点刊登

主入口为 /noon/listings。使用 [统一商品库](multi-platform-workspace.md) 的手工、采集、供货或已授权店铺资料。可批量建草稿，每次最多 20 件，独立配置 AE、SA、EG、Local 或 Global、英阿双语内容及搜索词、叶类目和属性、每规格尺码及实测包裹、候选图与定价。配置与权限符合时可申请本机文案候选、校验静态沙箱最小 UpsertProduct 结构。两项默认关闭。正式店铺保持只读。新增 PostgreSQL 草稿记录及商品库记录。只读同步可在 [本机配置指南](local-market-read.md) 验收。

### 复用采集类目映射

刊登草稿可为已核对的采集类目记住一个候选。仅处理来源版本未变化、存在完整来源类目及采集平台的商品。映射按 ERP 主账号、Noon 连接版本、来源平台和完整类目路径、站点及销售模式隔离。保存需在当前草稿确认，重新读取正式只读类目目录，并在保存事务中再核对版本与连接。沙箱、手工或无可核实类目的来源不写入映射。

打开新草稿可查询候选。采用后只编辑当前草稿，旧属性映射会清除。当前商品的类目是否适合、官方属性、刊登资格、图片、定价及库存仍须独立核对。凭据轮换保守地生成新范围。新增迁移 20270101033000_add_noon_category_mappings。使用隔离 PostgreSQL 和模拟官方目录完成三尺寸浏览器验收。

### 类目可选属性

刊登草稿的类目编辑增加必填和可选的正式规则查询。通过现有只读路由的 attributeSchema 操作读取同一个官方 ListCategoryAttributes，并对编码、类型、语言、枚举与计量单位做白名单投影。匹配规则基于完整编码。额外格式只提示在平台核对，浏览器不接收或执行正则。文件和 JSON 类属性需按平台后台核对。更换类目先确认清理旧映射，避免把两个类目的同名编码误认为同一含义。旧版必填项查询继续兼容。

### 草稿批次回执

新增迁移 20270101032000_add_noon_listing_batches。每次批量建草稿由 ERP 租户和操作 UUID 唯一标识，在同一 PostgreSQL 事务中保存范围及草稿。相同请求重试返回原草稿；改变站点、模式、排序或来源版本后使用原编号会得到 409。已按旧实现保存的批次仍可用原请求补建回执。列表可只读查看最近十批并打开仍可访问的原草稿。若某个来源或草稿不再可用，记录仍可核对，不会重建缺失项。

本机验证使用真实 PostgreSQL 与合成资料。两个会话并发同一批分别收到 201 和 200，返回同一组草稿。更改请求重试、切换 ERP 主账号和退出重开浏览器均已核对。同一批次记录在 Chrome 1440、390、320 像素验收。

## 第一阶段记录

以下为早期兼容入口及官方接口说明。早期「没有数据库结构、没有定时任务」仅描述当时的范围。

2027-01-01（北京时间）在 `platform/noon` 独立开发，入口为店铺管理下的 [Noon 店铺](../apps/web/src/app/%28dashboard%29/shops/noon/page.tsx)。本次只读，尚未部署。没有修改数据库结构、扩展、权限模型或 Ozon/Yandex 的同步计划。

## 两条可用路径

1. **无需 Noon 凭据的上架预检**。在 ERP 登录，选本人有权管理的启用中 Ozon 店铺，查询已同步的当前商品，每页勾选 1 至 20 件。核对卖家 SKU 建议、品牌和图片候选，填写 Noon 类目及英阿标题，重新预检后可下载 JSON 清单。切到平台查询再回来会保留本页编辑。清空返回、重新加载或离开页面则丢弃编辑。不会向 Noon、Ozon 或翻译服务提交资料。
2. **本机自有店铺的官方读取**。按下文配置后，点击平台查询，再主动测试连接或选择业务接口。服务账号文件只在本机 API 进程中读取。平台请求不保存店铺、凭据、商品、库存或客户资料，无定时任务。沙箱返回模拟字段，正式只读返回店铺数据。连接测试不能代表所有业务权限都可用。

### 本地环境配置

[卖家帮助中心](https://helpcenter.noon.partners/en/category/global-selling/noon-api-platform) 链接到 [官方 API 文档](https://noon-docs.noonpartners.dev/docs/getting-started/intro)。自有店铺在 [API Users](https://access.noon.partners/en/api-access) 为自己创建服务账号并授权必要读取角色，按[凭据指南](https://noon-docs.noonpartners.dev/docs/authentication/getting-credentials)下载 JSON。密钥只保存在仓库及 Web 可访问目录之外，由本机服务进程读取。不要贴到聊天、工单、网页、命令行或 Git。

在本地 API 进程的环境中按 [.env.example](../.env.example) 配置下列字段。项目使用 `dotenv/config`，直接以 `pnpm --filter server dev` 启动时需确保变量已传入该进程。修改后重启 API。

| 变量 | 配置含义 |
| --- | --- |
| `RUNTIME_MODE` | 必须为 `local`。云端不使用单一服务账号代理所有商家。 |
| `NOON_API_MODE` | 默认 `off`。明确选择 `sandbox` 或 `live-readonly`，未知值关闭。 |
| `NOON_OWNER_USER_ID` | 唯一允许访问该自有项目的 ERP 主账号 `User.id`。不使用手机号、昵称、店铺 ID 或头部截短的账号标识。 |
| `NOON_SERVICE_ACCOUNT_FILE` | 本机 JSON 绝对路径，不接受 UNC 地址。文件最多 64 KiB，含 `key_id`、`project_code`、`private_key`，若有 `type` 须为 `apijwt`。使用至少 2048 位 RSA 私钥。 |

未配置或账号不匹配时只提供本地商品预检。状态读取只显示启用的环境，不打开文件、不请求 Noon。显式查询才校验服务账号文件。浏览器不能覆盖账号、主机、环境或项目。密钥轮换后需主动重新测试，旧结果不作为授权凭据。

### 自有账号和 SaaS 授权

- [官方认证](https://noon-docs.noonpartners.dev/docs/authentication/authenticating-requests)要求 `User-Agent`，以 `RS256` 签署含 `sub=key_id`、当前 Unix 秒 `iat` 及每次随机 `jti` 的 JWT，登录体为 `token` 和 `default_project_code`。时钟偏差超过 5 分钟会被拒绝。登录返回会话 Cookie，只在同次 ERP 请求中复用。业务查询带 `X-Project`，不向 Web 转发 Cookie、用户名、服务账号标识或密钥。
- [静态沙箱](https://noon-docs.noonpartners.dev/docs/overview/sandbox)和正式环境都登录 `https://noon-api-gateway.noon.partners`。沙箱随后访问 `https://noon-sandbox-api-gateway.noon.partners`，正式读取仍使用前者。沙箱消耗项目额度，可能只返回空集合、占位文字或 0。它不能证明真实库存、权限或业务流程成功。本次验收没有真实登录 Noon 或访问真实沙箱。
- [多卖家接入](https://noon-docs.noonpartners.dev/docs/authorization/getting-credentials-oauth)要先注册为 Integrator，开通 OAuth Admin、User Admin 并获批 Integration Access 客户端。卖家不应向 SaaS 上传个人服务账号文件。[官方快速入门](https://noon-docs.noonpartners.dev/docs/authorization/quickstart-oauth)要求集成商先持有自己的认证会话，使用注册回调、一次性 state、PKCE S256 和 issuer 校验，经过 `/identity/oauth/v1/token/create` 和 `/identity/oauth/v1/token/exchange` 获得卖家项目专用服务账号。交换会创建账号并仅返回一次私钥。本阶段未实施账号创建、持久化或授权回调。
- 下一阶段应绑定 `tenant + actor + project_code + credential revision`，增加加密托管、撤销、额度、审计和并发核对。之后再接入 `Shop`、平台筛选、`SyncJob` 与 Worker，先人工核对快照，最后按平台显式启用自动同步。当前 Prisma 平台枚举没有 Noon，严禁将其写成 Ozon。

## 已接线的官方接口

[适配器](../apps/server/src/services/noon-client.ts)只提供以下固定方法。[读取模型](../packages/shared/src/noon.ts)对第三方响应做字段白名单、大小和数量控制。业务数据查询虽有 POST，均为只读语义。

| 用途 | 官方请求 | 页面与校验 |
| --- | --- | --- |
| 登录 | [POST /identity/public/v1/api/login](https://noon-docs.noonpartners.dev/docs/api-reference/authentication/auth-service-api-login) | 每次显式读取都生成新的 JWT，丢弃登录响应中的业务字段，不跨请求缓存会话。 |
| 连接 | [GET /identity/v1/whoami](https://noon-docs.noonpartners.dev/docs/api-reference/authentication/auth-service-whoami) | 校验 user_code 和 username，只返回是否成功。 |
| 站点报价 | [GET /offer/v1/product/{partner_sku}](https://noon-docs.noonpartners.dev/docs/offer/offer-quickstart) | 按卖家 SKU 核对响应身份。逐站展示原币、可售净库存、is_active、live_status 与 offer_issues，售价缺失单独显示。 |
| Global | [POST /xborder-pricing/v1/transfer-price/get](https://noon-docs.noonpartners.dev/docs/api-reference/xborder-pricing/xborder-pricing-service-batch-get-transfer-price) | 单个卖家 SKU，按项检查状态，分开显示 USD 供货价、建议零售价与定价状态。不能据此推算实际零售价格。 |
| 内容与图片审核 | [POST /content/v1/product/content/get](https://noon-docs.noonpartners.dev/docs/api-reference/content/content-service-get-content) | 使用 sku_parent，分语言显示完整度、缺失与无效属性、QC、图片可见性及审核。去除图片 URL、原始 attributes。 |
| 类目 | [POST /content/v1/categories/list](https://noon-docs.noonpartners.dev/docs/content/quickstart) | 返回完整类目代码，页面本地搜索显示前 50 个匹配项。 |
| 类目属性 | [POST /content/v1/categories/attributes/list](https://noon-docs.noonpartners.dev/docs/content/guides/discover-category-attributes) | 查询必填项、类型、单位、枚举、可本地化和多值信息。查询结果不自动替代人工映射。 |
| 仓库 | [POST /warehouse-platform/v1/warehouses/list](https://noon-docs.noonpartners.dev/docs/api-reference/warehouse_platform/warehouse-platform-service-list-warehouses) | next_token 放在请求体，保留仓库代码、名称、履约系统及启用状态。 |
| 库存 | [POST /stock/v1/stock-list](https://noon-docs.noonpartners.dev/docs/api-reference/stock/stock-service-get-stock) | 只读取指定仓库和卖家 SKU 组合。行级错误或缺行都不当作库存零。 |
| FBPI 配货 | [POST /fbpi/v1/fbpi-orders/list](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-list-fbpi-orders) | 仅集成仓。next_token 放在查询串，warehouse_code 在请求体，最多 50 单。校验仓库，保留平台、履约、配送三类原生状态，丢弃客户资料。 |

[路由](../apps/server/src/routes/noon.ts)要求有效 USER 或 ADMIN 网页主账号，凭据配置见 [noon-config.ts](../apps/server/src/services/noon-config.ts)。`GET /api/noon/status` 无外部调用。`POST /api/noon/preview` 仅接受白名单操作和与服务端一致的 mode，不允许附加查询串。请求体不超过 8 KiB、每 IP 每分钟 10 次，身份加查询共用 15 秒，单个业务响应不超过 2 MiB，禁止重定向、自动重试和跨项目回退。ERP 不缓存响应，Sentry 排除本模块请求体和外呼跟踪。HTTP 401/403 不触发 ERP 注销。遇到 429 停止读取，遵循 [Noon 以项目为单位的窗口限流](https://noon-docs.noonpartners.dev/docs/overview/rate-limiting)。仓库列表官方上限为每 60 秒 30 次且每 30 秒 15 次，应用限制不能替代项目内其他进程的额度协调。

## 与 Ozon 及 BCS 的对应关系

`POST /api/noon/drafts/preview` 在[服务](../apps/server/src/services/noon-drafts.ts)中直接按当前用户、启用中 Ozon 店铺、选中的 ERP 商品 ID 查询，复用 Ozon 商品状态判定与品牌提取。每分钟 20 次，每批最多 20 件。来源不存在、已归档、缺失或跨店时整批拒绝。Ozon 货号只提供卖家 SKU 建议，同批查重。图片只对可识别的 Ozon HTTPS 图片地址去重计数，不下载、不判断版权或可用性。Ozon 类目、平台 SKU、价格、库存和俄语标题均不自动映射。英阿标题为本地双语准备清单，字符检查不保证翻译质量，官方完整度按语言分别判定。

在用户许可的 BCS Noon 界面中只读观察到以下流程。当前为受限子账号，不能添加店铺，多个功能需要会员。没有开通、支付、授权、同步、重试、上架或读取其内部接口，无法判断其真实业务测试或发布进度。

| 界面观察 | 对 SS 的产品建议 |
| --- | --- |
| 店铺页区分授权、站点、仓库和启用状态 | 连接成功、业务权限、仓库准入和市场站点分别记录。 |
| 在线商品分 FBN/FBP、Global，按 Live、Not Live、Offer Issues、QC Issues 筛选 | 售卖与内容审核分开查询，Global 的美元供货价和各国家零售价分开。避免把“已启用”当作“在售”。 |
| 采集箱按来源、采集方式和状态过滤，记录页可按 PSKU、店铺、上架状态筛选 | 先复用现有商品快照和采集链，再做目标类目与尺寸映射、内容校验、分阶段送审与单项恢复。 |
| 上架模板、改图模板、违禁词、促销和定价工具有入口 | 后续应分别建立规则来源、版本和费率生效日期。仅看到入口，无法据此确认公式或平台 API 能力。 |

### 后续开放顺序

1. 先在获准的测试项目核对认证、PSKU、sku_parent、仓库与实店回包，逐项对账。跨境项目优先验证 Global 定价权限；普通站点优先核对国家与展示价。
2. [商品提交说明](https://noon-docs.noonpartners.dev/docs/content/guides/submit-product)指明已有 partner_sku 可能直接更新原商品，多 SKU 需要尺寸。发布前须做全店冲突检查、授权确认、幂等和失败恢复。按[上线流程](https://noon-docs.noonpartners.dev/docs/content/guides/go-live)核对每种语言的必填属性、图片审核、QC 与额度。HTTP 200 仍可能保存了带错误的商品，不可盲重试。
3. [FBPI 说明](https://noon-docs.noonpartners.dev/docs/fbpi/what-is-fbpi)仍要求在 Seller Lab 准备商品并手工完成 manifest。Content API 的存在不证明每个 FBPI 项目有上架权。按[集成商流程](https://noon-docs.noonpartners.dev/docs/fbpi/integrator-onboarding)单独验收 Webhook、集成仓、回执、运单、打包与交接。FBN 由平台履约，不能套用 FBPI 订单流程。库存变更是绝对数量，价格、促销、上架和发货写入均未开放。

## 分支最终本机验证

本地临时 PostgreSQL 16 回放 167 次迁移，Redis 7 保存独立会话。通过 ERP 正常登录，验证未登录、退出后、他人店铺、停用店铺、其他平台、缺失和归档商品。浏览器实测选店、搜索、翻页、双语编辑、重新预检、下载清单与平台查询，包括 403、缺价、已确认零库存、Global 供货价、父商品、类目要求及 FBPI 翻页。模拟上游由进程内拦截提供，未向 Noon 发出请求。环境模板使用临时生成的本地密钥完成 91 项解析，未读取原工作目录的 .env。

- 本平台 43 项后端定向测试通过。加上 Ozon、同步预留、自动同步和商品状态回归共 110 项通过。导航、布局及 Yandex 操作相关 Web 检查 7 项通过。已核对 1440、1024、390、360、320 像素视口。
- shared、server、web 类型检查，Server 与 Next.js 构建、变更 ESLint 均无错误。Server 入口保留两条既有未用导入警告。Next.js 提示未发现 ESLint 插件。
- 全量 Vitest 为 7825 项通过、416 项跳过、5 项失败。在原始 `26f3285e` 单独检出复跑相同 5 个测试文件，失败用例逐项一致。3 个 Ozon 货盘测试缺少重复货号查询模拟，MCP 与订单导出测试缺少当前会员配置或账号模拟。临时副本中只补模拟后这 5 项可通过，未将无关测试调整混入此分支。
- `prisma validate` 通过。四树与基线 schema 同一 Git blob。原始 `prisma format --check` 未通过，临时格式化副本只涉及 User 模型的空格。没有修改 schema、迁移、主干或发布配置。

## 从商品库进入刊登

点击某件商品的「用于 Noon 刊登」直接进入 /noon/listings。链接只含该商品的编号与保存版本，页面重新核对主账号、商品归属及版本；不会从链接读入店铺认证、价格、库存或产品文案。遇到过期或无权限时仍可手动选品。选择目标国家并明确点击创建后才保存 ERP 草稿。已使用本机 ERP 与 Chrome 1440、390、320 像素验证。

## 多店铺读取

本分支支持[本机多连接只读同步](managed-market.md)和手工关联商品规格。此页独立于旧单连接及正式业务写入。本分支不包含单独开发的 Yandex 新写接口，不能将本分支当作 Yandex 切换版本。
