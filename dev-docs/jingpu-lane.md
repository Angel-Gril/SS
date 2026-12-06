# 精铺上架通道（`lanes/jingpu`）

> 2026-12-01 建立，分支 `feat/jingpu-lane`（基于 `feat/local-category-ux-slim`）。本文件是精铺上架通道目录、边界、入口与流程骨架的唯一 owner。
> 分阶段计划（P0～P6）与产品决定见维护者本地的 `D:\AI Agent\4\JINGPU-PLAN.md`，不在仓库里。

## 目标

在同一个扩展里按精铺上架工具（`jp20260803`）的流程结构重建上架流程。新代码只放在 `extensions/ss-erp/lanes/jingpu/`。
旧的上架工作台与上架面板冻结，作为备用：新流程在真实店铺验证通过之前，两套入口并存，旧入口不变。

## 边界（由 `scripts/jingpu-lane-boundary.test.mjs` 强制检查）

- 通道内的文件只能引用：`lanes/jingpu/**`、`shared/ozon/**`、`shared/publish/direct-lane.js`、
  `pages/donor/ui/modules/product-editor*.js`、`content/donor/adapter-1688.js`、`content/page-bridge.js`（P2a 加入）、
  `pages/donor/ui/modules/sku-upload-selection.js`（P2a 加入）、`pages/donor/ozon-category-search.js`（P2c 补做加入，第 3 阶段的
  类目推荐；它再引用同目录约 540 KB 的官方快照 `ozon-categories-data.js`，通道文件不直接引用快照）、`shared/ui/tokens.css`。
  检查覆盖 import、export from、动态 import、HTML 的 src/href、CSS 的 `@import` 与 `chrome.runtime.getURL`；
  动态 import 与 getURL 只能写字面量路径。
- 不出现 `SS_ERP_BYOK_`、`SS_ERP_HOSTED_`、`globalThis.__SSERP_`；不用程序点击按钮（`.click()`）。
- 计时器（`setTimeout`、`setInterval`）只允许在 `lanes/jingpu/retry.js`。
- 单个文件不超过 600 行，`workflow.js` 不超过 400 行，整个目录不超过 8000 行。
- 旧面板 `pages/donor/direct-lane-panel.js` 只许减少：上限是建立通道时的 3286 行。
- manifest 里只有一个内容脚本加载通道文件，它只加载通道文件、`shared/ui/tokens.css` 和采集器 `content/donor/adapter-1688.js`
  （P2a 加入，排在 `entry.js` 前面），只在 `https://detail.1688.com/*` 上运行。旧「工作台」的内容脚本组也加载同一个 adapter，
  两份在同一个隔离环境里，后载入的那份覆盖 `SS_ERP_DONOR_STRATEGIES.adapter1688`，代码相同。

一个扩展只有一个后台脚本，所以后台仍照常加载旧模块；隔离只在页面这一侧。通道的网络请求复用后台已有的
`ss-erp:direct-*` 消息（P2b 起）。P3e 起后台多加载一个 `shared/ozon/image-translate-client.js`，多了图片翻译的两条消息
（见「图片翻译（P3e）」）。P4a 起后台再多加载一个 `shared/ozon/direct-image-host.js`，多了对 ERP 的两条消息
（见「图片转存和结果同步（P4a）」）。

后台的消息来源校验（P2b 开头放行）：`shared/message-security/runtime-message-policy.js` 的 direct-api 分支除了旧工作台
`pages/precision-workbench.html`，只多放行 `lanes/jingpu/workbench.html` 这一个路径，约束相同：本扩展、同源、嵌在标签页里的
iframe（`frameId > 0`）、有 `documentId`，地址不带查询串和锚点。通道页面不在 `runtime-message-authorization.js` 的任何 surface 里，
校验走那里的 legacy 分支落到这条规则，所以 authorization 文件没改。通道页面只多了 `ss-erp:direct-*` 这一组，precision-frame 注册、
product-analysis、preparation-checkpoint 仍只认旧工作台。测试：`scripts/jingpu-lane-message-source.test.mjs`。
P3e 加的 `ss-erp:direct-image-translate`、`ss-erp:direct-image-translate-task` 也只放行通道页面，约束相同；旧工作台发不出
（authorization 的 `PRIVATE_PREPARATION_TYPES` 里没有这两条）。P4a 加的 `ss-erp:direct-image-host`、`ss-erp:direct-erp-sync` 同样处理。

## 入口

| 事项 | 文件 |
| --- | --- |
| 1688 商品页上的悬浮标签「精铺上架」与同页全屏 iframe | `extensions/ss-erp/lanes/jingpu/entry.js`、`entry.css` |
| 通道页面（P2a 起：阶段状态、开始/继续、放弃本次运行、确认 SKU；P3d 起：设置 → 直连密钥，`settings-view.js`；P3e 起：确认 SKU 时勾要翻译的详情图） | `extensions/ss-erp/lanes/jingpu/workbench.html`、`workbench.js`、`workbench.css` |
| 设计变量 | `extensions/ss-erp/shared/ui/tokens.css`（取自 `feat/extension-direct-unified`） |

- 只在 1688 商品详情页（`/offer/<id>.html`）显示标签。iframe 在第一次点开时才创建，页面加载时不载入通道页面。
- 标签只响应真实点击：宿主页脚本模拟的点击打不开。
- 「关闭」由通道页面发消息 `ss-erp:jingpu-close` 给嵌入它的 1688 页面；入口只认本页 iframe、扩展自身来源发来的这条消息。
- 通道页面只对 `https://detail.1688.com/*` 开放（web_accessible_resources）。打包时保持不变，不像其它资源组那样加上
  ERP 与各平台地址：`scripts/extension-release-contract.mjs` 的 `EXTENSION_JINGPU_LANE_WEB_RESOURCE_MATCHES`，
  `scripts/build-extension-package.mjs` 按它写入，`scripts/verify-extension-package.mjs` 校验它是精确集合。
- 标签暂时是一个独立的悬浮按钮。`feat/local-category-ux-slim` 没有统一悬浮入口（`content/ss-dock.js` 只在
  `feat/extension-direct-unified` 上）。是否把入口迁到统一悬浮入口，在后续阶段另行决定。

## 流程骨架（P1）

只有流程和状态记录，外部依赖（存储、互斥、各阶段的实现、发消息）全部由调用方注入。页面在 P2a 接上它（见下一节）。

| 文件 | 内容 |
| --- | --- |
| `lanes/jingpu/stages.js` | 阶段表：顺序、哪些阶段等人确认、哪些有副作用、失败时怎么处理 |
| `lanes/jingpu/run-store.js` | 每个来源商品一条状态记录，键名 `ss-erp:jingpu:run:v1:<平台>:<商品号>` |
| `lanes/jingpu/workflow.js` | 按阶段表执行；暂停、续跑、运行锁、放弃本次运行 |
| `lanes/jingpu/messages.js` | 发给后台的 `ss-erp:direct-*` 消息分「只读」和「有副作用」两类 |
| `lanes/jingpu/retry.js` | 只读消息的退避重发；通道里唯一可以用计时器的文件 |

| # | id | 阶段 | 等人确认 | 有副作用 | 失败时 |
| --- | --- | --- | --- | --- | --- |
| 1 | `collect` | 采集 | | | 记为失败并停下，下次从这一阶段续跑 |
| 2 | `sku` | 确认 SKU | 是 | | 记为失败并停下 |
| 3 | `category` | 类目 | 是 | | 记下错误，照样停下来等人手动选 |
| 4 | `vision` | 视觉分析 | | | 记下错误，标为跳过，接着往下走 |
| 5 | `copy` | 文案和属性 | | | 记为失败并停下 |
| 6a | `images` | AI 套图 | | 是 | 记为失败并停下 |
| 6b | `translate` | 图片翻译 | | 是 | 记为失败并停下（P3e 起，原来是跳过：翻译结果要隔一会儿再查，没出来时也停下等「继续」；单张失败由阶段实现自己丢掉那张） |
| 7 | `review` | 审核 | 是 | | 记为失败并停下 |
| 8 | `upload` | 上传 | | 是 | 记为失败并停下 |
| 9 | `sync` | 同步 | | 是 | 记下错误，标为跳过，不影响已经完成的上架 |

- 阶段实现 `handlers[id]`：`run(ctx)` 执行这一阶段；有副作用的阶段必须有 `check(ctx)`，**每次重试前**先调用它查询外部状态，
  返回从哪里继续；等人确认的阶段必须有 `accept(value, ctx)`，校验人提交的内容。缺了哪个，创建流程时就报错。
- 阶段内的进度用 `ctx.save(progress)` 立刻写进记录，下次重试时在 `ctx.progress` 里拿到。「每张生成完马上保存」「从失败的那一步续跑」
  「只重传失败的货号」都靠它，具体规则在 P2、P3 的阶段实现里。
- 阶段状态：`pending` 待开始、`running` 进行中、`waiting` 等人确认、`done` 完成、`failed` 失败、`skipped` 跳过。
  方案列的五种之外多了 `waiting`，表示停下来等人。读回的记录形状不对时报错，不会用新记录覆盖它。
- 运行锁：`start({ platform, productId, confirm })` 先在记录里写下本次运行的 `runId` 再执行；另一次运行还持有锁时返回
  `locked`，什么都不做。开始、继续、提交确认都调用它，界面不驱动流程。锁在本次运行停下时释放（完成、等人确认、暂停、失败），
  没有超时：页面在阶段进行中被关掉，重开后看到的是 `locked`，要由人调用 `abandon` 放弃那次运行。放弃后进行中的阶段记为失败、
  下次重试；被放弃的运行之后再写记录会被拒绝，结果不会盖掉新的运行。
- 「查锁再上锁」放在注入的互斥里。页面里计划用 `navigator.locks.request`：各标签页里的通道页面都在扩展自己的来源下，互相之间也互斥。
- `pause`：做完当前阶段后停下并释放锁，下次 `start` 从下一阶段继续。
- 消息分类（方案第 10 节第 1 条）：只读的是 `direct-ozon-probe`、`direct-ozon-credentials-read`、`direct-ozon-attributes`、
  `direct-ozon-attribute-values`、`direct-image-probe`、`direct-image-provider-read`、`direct-publish-verify`、`direct-publish-build`，
  `direct-ozon-post` 的四个读接口（不含设库存的 `/v2/products/stocks`），`direct-publish-step` 的 `poll`、`products`、`verify`，
  以及查图片翻译任务的 `direct-image-translate-task`（P3e）。
  只读消息遇到传输断开（port closed、后台还没在听）时按 250、500、1000、2000 毫秒退避重发。其余消息（图片导入、商品导入、
  设价格、设库存、生图、提交图片翻译、AI 文本、写配置，P4a 的转存图片和同步上架结果，以及以后新加的消息）只发一次，传输断开时报
  `UNKNOWN_OUTCOME`，交给所在阶段重试前的 `check`。后台回 `ok: false` 时原样报错，不重发。

## 采集和确认 SKU（P2a）

页面接上了流程：`workbench.js` 用 `chrome.storage.local` 存状态记录、`navigator.locks.request` 做互斥，`handlers.js` 交出各阶段实现。
P2a 接上第 1、2 阶段，P2b 接上第 3 阶段（见下一节）；其余阶段执行到就报「还没接上」停下。

| 文件 | 内容 |
| --- | --- |
| `lanes/jingpu/collect.js` | 第 1 阶段：核对入口回来的采集结果是这个商品的；本页与入口之间的两条消息 |
| `lanes/jingpu/sku.js` | 第 2 阶段：采集到的 SKU → 给人选的草稿；校验人勾选的 SKU 和补填的进价 |
| `lanes/jingpu/handlers.js` | 交给 `workflow.js` 的十个阶段实现 |
| `lanes/jingpu/entry.js` | 入口在 1688 商品页上采集：向 page-bridge 要数据，交给 adapter 解析 |

- 消息：通道页面用 `chrome.tabs.getCurrent()` 找到所在标签页，`chrome.tabs.sendMessage(tab, msg, { frameId: 0 })` 发给顶层页面的
  入口。`ss-erp:jingpu-page-info` 回当前地址，`ss-erp:jingpu-capture` 回 `{ pageUrl, bridgeUrl, product }`。入口只回应
  `sender.id` 是本扩展、`sender.url` 是 `lanes/jingpu/workbench.html` 的消息。宿主页脚本发不出这类消息。
- 采集只信 page-bridge 按 offerId 隔离过的数据（方案第 10 节第 2 条）：入口注入 `content/page-bridge.js`（节点 id 与
  `collect-content-script.js` 相同，已经有就不再注入），要一次 `GET_PAGE_STATE`，把回复作为 `scrape({ pageState })` 交给 adapter。
  adapter 收到 `pageState` 时：SKU 模型先取 `targetedInlineEvidenceSources[].skuModel`，再取 `knownGlobals`；类目路径、类目 ID、
  视频只取 `targetedInlineEvidenceSources` 里的；不扫全部内联脚本；不再发第二次请求、不等 8 秒。DOM 照常读。不传 `pageState`
  （旧「工作台」）时行为不变。
- 等 page-bridge 回复不设超时：先问一次，脚本节点载入完成时再问一次（同一个 requestId，只收第一份）。一直没有回复时那次运行停在
  「进行中」，由人点「放弃本次运行」。
- `collect.js` 要求采集后的页面地址、page-bridge 看到的地址、adapter 记下的来源地址三处的商品号都等于这个商品，否则第 1 阶段失败。
  page-bridge 的回复走 `window.postMessage`，宿主页脚本能伪造；伪造的也只是这个页面自己的数据，三处核对挡住的是串商品。
- adapter 读不到价格时给 `null`（以前给 `"0"`）。旧流程的 `donor-1688-capture.js` 本来就把 0 当作没有价格，行为不变。
- 确认 SKU：草稿的标识是 adapter 的 `sku_unique_id`（有原生 skuId 用原生的，否则是由颜色和尺码派生的固定值）；两个 SKU 标识相同就报错，
  不合并。库存为 0 的默认不勾，显示「无货」。勾选的 SKU 都要有进价：页面上读到的进价不能改，读不到的必须填大于 0 的数。
  第 2 阶段的产出是 `{ skus: [{ key, colour, size, priceCny, priceSource, stock, image }] }`，`priceSource` 是 `source` 或 `manual`。
  P3e 起产出多了 `translate`：勾上要翻译的详情图地址（见「图片翻译（P3e）」）。
- 夹具 `scripts/fixtures/jingpu/1688-real-cases.json`：984846846501（裙子，4 色 × 4 码）与 1087518215857（袜子，55 个款式 × 均码）
  的颜色、规格数量、价格分组取自提交记录 d0b4d414、6495bd2a、66fa770a、74ba9c4e、e26912ab；尺码名、款式名、裙子进价、skuId
  没有记录，是占位值，文件里逐项写明。不登录打开公开商品页被跳到登录页，没有取到真实的页面数据。

## 类目和字典（P2b）

第 3 阶段接进页面；字典模块写好、有测试，第 5 阶段（P2c）接入时用。规则从旧面板 `pages/donor/direct-lane-panel.js` 搬来，
只搬规则，不搬面板里的固定等待和全局变量。

| 文件 | 内容 |
| --- | --- |
| `lanes/jingpu/category-detect.js` | 第 3 阶段：读 Ozon 类目树，推荐最多 3 个候选；按名称搜索；校验人选的类目 |
| `lanes/jingpu/category-view.js` | 页面上的类目选择区：候选、搜索、确认 |
| `lanes/jingpu/dictionary-match.js` | 取属性字典（翻页、缓存）；文本对字典值 |
| `lanes/jingpu/dom.js` | 页面共用的建节点小工具 |

- 类目树：`direct-ozon-post` 读 `/v1/description-category/tree` 两次，俄文（`DEFAULT`）必须有，中文（`ZH_HANS`）读不到就只用俄文。
  每个页面读一次，留在内存里；读失败不留，下次再读。叶子按树递归取，`categoryId` 取最近一层带 `description_category_id` 的祖先。
- 推荐（P2c 补做起，维护者 2026-12-01 决定）：旧工作台的同义词打分 `pages/donor/ozon-category-search.js` 的 `recommendCategories`，
  在内置官方快照上把商品标题和 1688 类目一起打分（1688 类目权重 0.45），取前 20 个，只留读回的类目树里有的；类型名含
  「蝴蝶 / 蕾丝 / 花边 / 绣花」的垫底（旧面板的规则，打分会让「蝴蝶结蕾丝连衣裙」的「蝴蝶」和类型名全等、排到连衣裙前面）。
  没有中文树时候选的中文名和路径取自快照。P2b 时用的是旧面板 `resolveCategoryFromText` 的规则（要求标题里有完整的类型名）。
- 候选依次取：旧工作台确认过的类目（`ss-erp:direct-lane:category:<商品号>`，必须还在类目树里）、打分的结果，
  去重后最多 3 个。一个都没有时不报错，页面提示按名称搜索。候选形状 `{ categoryId, typeId, ruName, zhName, path, from }`，
  `from` 是 `legacy`、`recommend` 或 `search`。推荐的第一个默认选中，仍要人点「确认类目」。
- 和旧面板排第一的不一样的地方（测试里逐条写明）：裙子夹具的标题「半身裙女短款A字裙」旧面板认不出，打分按「裙」给出几个同分的裙类，
  短裙 93283 在前三（第一是衬裙）；俄文标题（「Юбка」等）打分不认，没有候选，旧面板能认——1688 标题是中文，俄文名可以在搜索框里搜。
- 确认：提交 `{ categoryId, typeId }`，必须是推荐的候选之一，或者在类目树里（搜索结果）。产出就是那个候选。推荐失败（读不到类目树）时
  阶段停下等人（`manual`），页面上的搜索会重新读类目树，读到后照样能选。
- 字典（旧面板 `dictionaryFor`、`matchDictionaryValue`、`lookupColourValue`）：按「类目 | 类型 | 属性」分开取和存。
  `direct-ozon-attribute-values` 单个属性地翻页（每页 1000 条，最多 5 页，用 `lastValueId`），因为 Ozon 不按查询词过滤。
  完整的字典（不超过 2000 条）存进 `chrome.storage.local` 的 `ss-erp:jingpu:dict:v1:<类目>:<类型>:<属性>`，7 天内直接用；
  实时读失败时用存过的那份，没有就报错。翻了 5 页还没完的返回 `complete: false`，不存。旧面板的 3、6、12、18 秒固定等待不搬；
  旧面板只存前 400 条，这里不截断。
- 文本对字典值：归一化全等 → 互相包含 → 数值最近（一样近取字典里排在前面的）→ 前两字相同 → 首字相同；按名精确查是不分大小写全等。
  旧面板的顺序是「全等 → 包含 → 首字 → 数值最近 → 前两字」，P2c 补做时改了两处：数值尺码只要首位数字相同就先命中排在最前的那一行
  （130 对 [116, 122, 128, 134] 得到 116，现在是 128）；前两字相同的行首字一定相同，前两字那一级永远轮不到（现在排在首字前面）。
- 夹具：中文类目树由仓库里的 Ozon 官方快照 `pages/donor/ozon-categories-data.js` 现拼；俄文类型名和字典值只收提交记录里写下的
  （`scripts/fixtures/jingpu/ozon-recorded.json`，逐项注明来源）。对照测试从冻结的旧面板原样取出函数源码在 vm 里跑。

和旧面板不同的地方：
- 旧面板的类目树缓存在第二次读取时丢掉中文树（`loadOzonTypes` 命中缓存时只返回俄文表），之后中文标题一律匹配不到；
  测试里记下了这一点。新模块每页读一次，两份树一直都在。对照测试比的是旧面板第一次调用的结果。
- 旧面板先用视觉报告里的俄文「类型」猜类目；通道里视觉分析（第 4 阶段）排在类目后面，所以只用标题和 1688 类目。
- 类目推荐和字典匹配的顺序见上面两条。

## 文案和属性（P2c）

第 5 阶段接进页面，接入 P2b 的字典模块。规则从旧面板 `buildPlan`、`attributesFromRules` 里属于属性、标题、描述的部分搬来，
不搬面板里的固定等待、全局变量和输入框。第 4 阶段视觉分析还没接上，执行到就失败、跳过，流程越过它到第 5 阶段。

| 文件 | 内容 |
| --- | --- |
| `lanes/jingpu/attribute-plan.js` | 类目属性 + 规则 + 字典 → 每个 SKU 的属性行，按旧面板的顺序拆成规则选值、四段兜底、成组判断和剔除、颜色归一和补字典文本 |
| `lanes/jingpu/copy.js` | 第 5 阶段：读类目属性，调 `attribute-plan.js`，生成规则标题和描述，描述写进属性 4191 |

- 输入：第 1 阶段的商品标题、第 2 阶段确认的 SKU、第 3 阶段选定的类目（带俄文类型名 `ruName`）。类目属性用 `direct-ozon-attributes`
  读，字典用 `dictionary-match.js`（俄文 `DEFAULT`）。读不到类目属性或字典时这一阶段失败，下次从这一阶段重跑；字典有页面内和
  7 天的本地缓存，重跑不会全部重读。
- 属性：`shared/ozon/attribute-prefill.js` 的 `planPrefill`、`planVariantPrefill` 给出要填的属性，按字典选值（品牌用实测过的
  「Нет бренда」ID 兜底，类型 8229 按 type_id 选）；变体行先占位，产品级行按 SKU 展开（直连客户端读回的属性一律标成 SKU 归属）。
  规则没填上的依次兜底：规格名里没有颜色词时用标题里的颜色、没有就米色；尺码 4295 优先，均码对「универсальный」；性别看标题里
  有没有「男」；还没有颜色时用标题和规格名里的颜色，每个 SKU 优先用自己的。之后按 `shared/ozon/variant-key.js` 判断能不能合成一张卡，
  剔除只有一个取值的非必填集合属性；加上描述行；颜色换成俄文字典值，只有字典 ID 的行补上文本。字典里对不上的行照旧保留、标
  `unresolved`，由上传前的预检报出来。
- 标题：`shared/ozon/title-rules.js` 的 `buildRuTitle`，类目俄文名在最前，性别取已填的性别属性，最长 200 字。
- 描述：旧面板没有 AI 时的兜底「标题. 类目俄文名」，在句子边界收尾、去掉链接。P3d 起填了阿里云 Key 时标题和描述由 AI 写、
  规则把关，见下文「密钥设置、视觉分析和 AI 文案（P3d）」。
- 产出 `{ title, description, rows, variant, blockers, singleCard, skuKeys, duplicateSkus, unresolved }`。一行属性是
  `{ attributeId, skuKey, value, dictionaryValueIds, unresolved }`，`skuKey` 为 null 是产品级。规格名（颜色 / 尺码）相同的 SKU 只规划
  第一个，其余记在 `duplicateSkus`。
- 夹具 `scripts/fixtures/jingpu/ozon-attribute-cases.json`：裙子和袜子所在类目的属性和俄文字典。提交记录写下的值照抄（裙子的 4 个颜色
  ID 和标题、袜子的均码 ID 和标题、品牌兜底 ID、类型 = type_id），其余属性名、必填标记、字典值是占位，文件里逐项写明。

和旧面板不同的地方：
- 字典读失败时这一阶段失败；旧面板把读失败当成空字典往下走（规则选值时字典为空再带查询词查一次），读不到尺码字典时按 3、12、18、24 秒
  等待重试（测试里记下了）。
- 尺码兜底用 SKU 自己的尺码；旧面板取规格名「/」后的最后一段，没有尺码的 SKU 会拿颜色名去对尺码字典。
- 类目不能把多个 SKU 合成一张卡时不报错，记进 `blockers`，属性不剔除，交给后面的阶段（拆卡在 P3）；旧面板直接报错停下。
- 没搬：视觉报告补属性和找颜色（P3d 补上）；ERP 草稿属性合并（`mergeWorkspaceValues`，通道不读
  ERP 草稿）；已上架商品从 Ozon 读属性（`planFromOzon`，要先有货号，P3 定货号时一起做）；`collectAttributePairs`（只给标题按钮用，
  `buildPlan` 的标题不用它；P3d 给 AI 标题用时搬了）；旧面板里结果上不起作用的几处：服装类目 200000933 的性别兜底（后面的性别兜底覆盖它）、最后一段颜色兜底里的
  「兜底 2」（它前面刚给每个 SKU 补上颜色，永远不执行）、给标题补名词（规则标题本来就以类目名开头）、尺码和颜色兜底里匹配不上后
  再按名精确查一次（前面的匹配已经包含精确相等）。

已知问题（规则照搬，没有改）：
- 尺码兜底补上的行不清掉规则留下的未解析尺码行。袜子的款式名「款式01」里的 01 会被规则当成尺码，留下一行未解析的 4295，
  旧面板一样。
- 颜色归一改写的是已有的行，未解析标记不变。
- 旧面板只取颜色字典的前 400 个值，裙子的「灰色」在真实上架时落到「темно-серый」；通道取完整字典，同样的输入可能得到「серый」。
  夹具里的颜色字典只有记录下的 4 个值，测不出这一点。

## 生图、审核、上传（P3）

第 6a、7、8 阶段接进页面。规则从旧面板 `buildSplitPlans`、`runColourHeroes`、`runStyleHeroes`、`computeImagePlan`、`runPublish`、
`runSplitPublish`、`rememberPublished` 里属于规则的部分搬来，不搬固定等待、全局变量和输入框。各文件开头的注释写着细则和与旧面板的差别。

| 文件 | 内容 |
| --- | --- |
| `lanes/jingpu/style-split.js` | 要不要按款式拆卡（按规则判断，理由写进产出）；卡号 = 货号前缀 + 款式序号，单货号的卡货号就是卡号；8292 按卡号填 |
| `lanes/jingpu/variant-images.js` | 要生成哪些图：每组一张封面（拆卡按款式、多色按颜色），主图 + 7 张共享详情图（拆卡时只要 2 张）；每个 SKU 最多 15 张；上传前的图片硬校验 |
| `lanes/jingpu/images.js` | 第 6a 阶段：逐张发 `direct-image-generate`，每张生成完就存；重试只补没生成的；结果不确定时停下不接着发 |
| `lanes/jingpu/review.js` | 第 7 阶段：用 `shared/publish/direct-lane.js` 的 `planDirectItems` 拼每个货号的草稿，默认价格进价 × 3、折扣前 × 1.5；确认时校验 |
| `lanes/jingpu/review-view.js`、`review.css` | 审核页：旧工作台的编辑表 `pages/donor/ui/modules/product-editor.js`，可改价格、包装、标题，勾掉不上传的货号 |
| `lanes/jingpu/upload.js` | 第 8 阶段：图片 → 逐卡导入 → 查结果 → 查商品 → 价格 → 库存，经 `direct-publish-step`；每个货号单独记进度 |
| `lanes/jingpu/ledger.js` | 上架台账：一个货号做完才记；旧面板的台账 `ss-erp:published-sources:v1` 只读，用来拦下换前缀重发 |

- 第 5 阶段（`copy.js` 的 `planCopyWithSplit`）在这里决定拆不拆卡，拆时每张卡按卡号再规划一遍属性、标题、描述。
- 上传不等待：旧面板提交图片后固定等 40 秒、轮询每轮 4～6 秒、限流时 20～60 秒；这里每次「继续」只查一轮，没好的留给下一次。
- 中断后只重传没完成的货号：导入失败的重新导入；导入请求结果不确定的先按货号查 Ozon，已建出来的不再导入；图片只提交一次；
  价格只给新建出来的货号设；库存被拒（还在审核）时价格保留，下次只设库存。
- P3 时第 9 阶段同步还没接上，生成图是生图服务给的临时地址；两者都在 P4a 接上（第 6b 图片翻译在 P3e 接上）。

方案第 10 节第 3 条（P3 新增）里没做的两项：「三份颜色表合并成一份」和「`direct-ozon-client` 的 ownership 改读 Ozon 真实返回的值」。
两项都要改通道目录以外的共享代码（`shared/ozon/`，旧面板也在用），这次没动。第 1 项（上传前硬校验、价格按货号设）在 `review.js` 和
`variant-images.js`；第 3 项（提示词按类目区分）沿用 `direct-prompt-plan.js` 已有的类目名写法，没有另做按类目的提示词。

## 密钥设置、视觉分析和 AI 文案（P3d）

第 4 阶段接进页面，第 5 阶段的标题和描述改由 AI 写、规则把关，页面上加「设置 → 直连密钥」。只改通道目录和两个共享文件，后台和消息来源
校验没动：AI 请求走后台已有的 `ss-erp:direct-ai-text`（只要求地址是 https，manifest 的 `https://*/*` 已覆盖），Ozon 店铺和生图服务的
读写走已有的 `direct-ozon-credentials-*`、`direct-image-provider-*`（P2b 已放行）。

| 文件 | 内容 |
| --- | --- |
| `lanes/jingpu/models.js` | 默认模型（视觉 `qwen3.6-flash`、文案 `qwen3-max`、翻译 `qwen-mt-image`、生图 `gpt-image-2`）和阿里云官方地址，只定义在这里；阿里云这一处的校验和存取（`ss-erp:jingpu:aliyun:v1`） |
| `lanes/jingpu/settings-view.js` | 「设置 → 直连密钥」三处：Ozon 店铺、阿里云 API Key（地址和两个模型名在「高级」里）、生图服务 |
| `lanes/jingpu/vision.js` | 第 4 阶段：视觉模型看 1688 主图，产出 `{ model, images, report, summary }` |
| `lanes/jingpu/copy-ai.js` | 第 5 阶段的 AI 标题和描述，以及检查 AI 标题的规则 |

- 阿里云（2026-12-01 定：按量计费，地址可改）：视觉、标题、描述共用一把 Key，走 OpenAI 兼容协议；地址和两个模型名留空用 `models.js`
  的默认值。Key 存在 `chrome.storage.local`，发 AI 请求时随消息交给后台。套餐 Key（`sk-sp-`）不拦，保存后提示阿里云只许用在 AI 编程
  工具里。旧面板的 `ss-erp:title-ai:v1` 不迁移。存过的 Key 不回显；Ozon 和生图服务要连 Key 一起重填（后台读回不带 Key），阿里云的
  Key 留空保存时沿用已存的。设置默认收起，标题上写着还有哪几处没填；单独打开通道页面时不显示（后台只收嵌在商品页里的通道页面发的消息）。
- 第 4 阶段：请求和解析用 `shared/ozon/vision-ai.js`（超时会再试一次，多一次费用）。入参照旧面板 `runVisionDescription`：最多 3 张
  https 主图；SKU 表带规格名里认出的颜色和尺码；类目属性必填的排前面、取前 12 个让模型写「属性观察」，读不到属性时照样看图。
  没填 Key、没有 https 主图、模型失败时记下原因、标为跳过，流程照常往下走。
- 视觉报告补属性（照旧面板 `buildPlan`）：找颜色时视觉总结和标题一起看；规则和兜底都没填的属性按「属性观察」查字典补上（扁平和嵌套
  两种答法拍平后按名字找属性，值按 `; , 、 / |` 拆开逐个对），只查有字典的属性。补上的非必填属性只有一个取值时，照旧在成组判断时剔除。
- 标题（2026-12-01 定：AI 写，规则把关）：用 `shared/ozon/title-ai.js`，给 AI 的属性照旧面板「生成标题」按钮（视觉报告的属性对，再用
  规划出的性别、材质、类型、颜色盖掉同名的）。AI 标题里没有类目名词（类目俄文名的第一个词，ё 当 е）、带中文或者没写成时用规则标题。
  按款式拆卡时每张卡用规则标题，不调 AI。
- 描述：AI 写，参考视觉总结和核心卖点，在句子边界收尾、去掉链接；没写成时用规则描述。拆卡时只给整个商品写一段，各张卡共用。
- 第 5 阶段的产出多了 `titleSource`、`descriptionSource`（`ai` / `rule`）和 `textNotes`（用了 AI 还是规则、为什么），审核页把
  `textNotes` 排在「要注意的地方」最前面。AI 请求没有可查询的外部状态：失败或结果不确定都退回规则版，不让这一阶段失败；阶段重跑时会再调一次。
- `shared/ozon/vision-ai.js` 的 `describeProductWithAi` 和 `title-ai.js` 的两个生成函数加了可选参数 `send`：给了就经通道的
  `messages.js` 发消息，不给时照旧 `chrome.runtime.sendMessage`，旧面板的调用不变。
- 夹具 `scripts/fixtures/jingpu/vision-report-cases.json`：合成的视觉报告（仓库和提交记录里没有存下过模型的真实回复），形状照提示词的
  输出结构和旧面板注释里的两种「属性观察」写法；给裙子类目补了材质（必填）、季节（非必填）两个规则不填的属性，ID 和字典值是占位。

和旧面板不同：
- 视觉在类目之后，视觉报告的「类型」不再参与认类目；类目俄文名为空时也不用它顶替。
- 旧面板上架时一直用规则标题（AI 标题只在「生成标题」按钮里生成，`buildPlan` 会用规则标题盖掉）；这里通过检查的 AI 标题会用上。
- 旧面板按「属性观察」补属性时每个属性的错误各自吞掉；这里字典读失败时这一阶段失败，和别的字典一样。
- 给 AI 标题的属性不取字典里对不上的行。

已知问题（没有改）：
- 视觉模型按中文回答「属性观察」时值对不上俄文字典（规则不做中俄对照，旧面板一样）；夹具里写成俄文才测得出补属性。
- 「款式01」里的 01 在视觉提示词的 SKU 表里也被当成尺码。
- 第 4 阶段一旦跳过（例如当时没填 Key），之后填上 Key 也不会对这个商品重跑；流程里没有「重新开始」。

## 图片翻译（P3e）

第 6b 阶段接进页面：确认 SKU 时勾的 1688 详情图（尺码表、参数图这类）用阿里云 `qwen-mt-image` 把图上的中文换成俄文，只翻译文字、
不重画整张图。这一段改了后台：OpenAI 兼容协议里没有图片翻译，只能走阿里云的原生异步接口（提交任务，再按任务号查结果）；页面里直接
请求阿里云会被 CORS 挡住，所以和 AI 文本一样放在后台。

| 文件 | 内容 |
| --- | --- |
| `shared/ozon/image-translate-client.js` | 后台的翻译客户端，`service-worker.js` 用 `importScripts` 加载：一条消息只做一件事，提交一张图的任务，或查一次任务；不轮询、不等待 |
| `lanes/jingpu/translate.js` | 第 6b 阶段：逐张提交、任务号马上存进记录；每次「开始」「继续」对没完成的任务各查一次 |
| `lanes/jingpu/sku.js`、`workbench.html`、`workbench.js`、`workbench.css` | 确认 SKU 时列出详情图缩略图，点缩略图勾选 |

- 勾选（2026-12-02 定：确认 SKU 时一起勾）：「确认 SKU」的表下面列出采集到的详情图（https、去重，最多 40 张），默认都不勾，最多勾 6 张：
  每个货号最多 15 张图，生成图要占 9 张（封面、主图、7 张共享详情图）。勾满后没勾的不能再勾。确认时只认列出来的图，按页面上的顺序
  交给第 6b 阶段。没勾的详情图不上传。
- 后台的两条新消息：`ss-erp:direct-image-translate` 提交一张图的任务（有副作用），`ss-erp:direct-image-translate-task` 查一次任务（只读）。
  提交时超时、断网或回复读不出任务号报 `UNKNOWN_OUTCOME`；阿里云回了错误（HTTP 4xx、5xx）时任务没建，按普通错误报，带 HTTP 状态和
  阿里云的错误码。请求超时用 `AbortSignal.timeout`（提交 20 秒、查询 15 秒），不用计时器。
- 地址：翻译接口的地址由设置里的阿里云地址推出，把 `…/compatible-mode/v1` 换成同一主机的 `…/api/v1`（`models.js` 的 `aliyunApiBase`）；
  留空用官方北京地址（`qwen-mt-image` 只在北京地域提供）。推不出来、没填 Key、没勾图时这一阶段直接完成，不调用阿里云，原因写进说明。
- 不等待：第一次运行提交全部勾的图后就停下；之后每点一次「继续」，没完成的任务各查一次，还有没出来的就再停下，提示隔一会儿再点，
  做法和上传一样。所以 6b 失败时改成停下：标成跳过的阶段不会再跑，已提交的任务就查不回来了。
- 单张失败（阿里云回了错误、任务失败或过期、结果地址不能用）就不用这张，原因写进产出给审核页看，不影响套图和别的图。查询断网时
  任务留到下次再查。查询被限流（HTTP 429）时这一轮不再发，剩下的下次再查、再提交（阿里云文档：查询接口默认每秒 1 次）。
- 提交结果不确定时停下，不接着发；重试前 `check` 把这一张改回待提交、重新提交。阿里云那边如果其实已经建了任务，这张会多扣一次费
  （每张 0.003 元，失败的不计费）。
- 结果图：阿里云 OSS（`*.aliyuncs.com`）给的 http 地址改用同一地址的 https（上传硬校验只认 https），别处不是 https 的地址不用。
  地址 24 小时有效；P4a 起翻译好后在同一次运行里转存到 ERP 图床。
- 审核：翻译图排在生成的共用图后面，拆卡时每张卡都带，上传硬校验认它们。翻译的说明（翻译了几张、哪几张没翻译成和原因、阿里云说
  图上没有文字的几张）接在文案说明后面。

和精铺不同：不轮询（精铺每 1.5 秒查一次、最多查 28 秒）；不带精铺那份汽车配件术语表；领域提示照抄精铺给俄文用的那段（接口只收英文）。

## 图片转存和结果同步（P4a）

方案的 P4 拆成两段（2026-12-03 定）：P4a 只写代码，全部用假实现测试，不调用真实服务；P4b 等服务端部署好、你授权以后在测试店铺做
真实验证。P4a 接上 ERP 的两个设备接口（服务端从 `feat/extension-direct-unified` 拣选：`c8595aa` → `fe63fa56`，`6070fb1` → `6b41043e`）：

| 文件 | 内容 |
| --- | --- |
| `apps/server/src/routes/extension-device.ts`、`services/image-upload-ingest.ts` | `POST /api/extension-device/images`：设备令牌 + `capture:write`，收 dataUrl，落到存储 owner（对象存储优先，按配置回退 Ozon 登录态）。账号路由 `upload-base64` 原有的严格校验（规范 base64、内容和声明的格式一致、只用本人的店铺、404 照传）合进共用的 `storeDataUrlImage` |
| `apps/server/src/services/direct-listing-sync.ts` | `POST /api/extension-device/direct-listings`：按来源商品覆盖写货源商品记录的 `metadata.directListing`，没有就新建一条 `collected` 记录；不写 Ozon |
| `shared/ozon/direct-image-host.js` | 后台的转存模块（取自 direct-unified，改了两处，见文件开头）：下载 https 地址或收下 base64，交给 ERP 图片接口；转存不成时回 `hosted: false` 和原因，下载原图的 HTTP 错误带 `sourceStatus` |
| `background/service-worker.js` | 设备令牌的 POST 抽成 `postExtensionDeviceJson`（设备采集照用，错误码和文字不变）；两条新消息 `ss-erp:direct-image-host`、`ss-erp:direct-erp-sync` |
| `lanes/jingpu/image-host.js` | 通道里转存一张图：只认 `hosted` 为真、https 的结果 |
| `lanes/jingpu/images.js`、`translate.js` | 第 6a、6b 阶段出图后马上转存，产出里只放转存后的地址 |
| `lanes/jingpu/sync.js` | 第 9 阶段：把上架结果同步到 ERP |

- 转存时机（2026-12-03 定：出图后马上转存）：第 6a 阶段每生成一张，先存下生图服务给的地址，再转存，转存后的地址也马上存
  （进度 `{ results, hosted }`）；第 6b 阶段翻译结果出来后在同一次运行里转存（条目多了 `hosted`）。两个阶段的产出里只有转存后的地址，
  审核和上传的图片硬校验因此只认转存过的图；没连 ERP 设备授权（或缺商品采集权限）时这两个阶段过不去。
- 转存失败：这一阶段停下，原来的地址留在进度里，下次「继续」只补转存，不重新生成、不重新翻译。第 6a 阶段转存失败时后面的图先不生成
  （多半是 ERP 没连上，接着生成只会多扣费、多攒几张会过期的临时地址）。
- 原来的地址过期（转存时下载报 HTTP 4xx，408、429 除外）：这张再也转存不了。第 6a 阶段把它从进度里去掉，下次重新生成；第 6b 阶段
  改回待提交，下次重新翻译。提示里写明会再扣一次费。
- 生图服务只回 base64（没给地址）：当场把 base64 交给后台转存。转存不成时这张存不下来（状态记录在 `chrome.storage.local`，一共 10 MB），
  下次重新生成，提示里写明。P3 起只认 https 地址、遇到 base64 直接报错，现在至少转存成功时不丢。
- 转存请求结果不确定（后台断开）也按转存失败处理：重转时 ERP 最多多存一份同样的图，不会多扣生图费。
- P4a 之前的状态记录：第 6a 阶段做到一半的（进度里只有 `results`）下次「继续」先补转存；第 6a、6b 阶段已经做完的不会再跑，
  产出里还是生图服务、阿里云 OSS 给的临时地址，审核的硬校验照样认它们。没做迁移，通道里也没有「重新开始」。
- 第 9 阶段同步：经 `ss-erp:direct-erp-sync` 发一次，载荷照 direct-unified 的 `buildDirectListingSyncPayload`：来源平台和商品号、商品页
  地址（去掉查询串和锚点）、第一个货号的标题、类目和类型号，每个做完的货号带 Ozon 商品号、售价、折扣前价格、币种和转存后的图（最多
  15 张）。一次最多 100 个货号（ERP 的上限），多出来的写进产出的 `notes`。不带 `shopId`：通道用的是「设置 → 直连密钥」里的 Ozon 店铺，
  不知道它在 ERP 里是哪个店铺。失败时记下错误、标为跳过，流程照样做完（方案第 2 节：不影响已经完成的上架）；跳过的阶段不会再跑，
  同步没成的要另外补。`check` 不查：ERP 按来源商品覆盖写，重发不会多出记录，ERP 也没有查询接口。

## 真实验证与修复（P4b，2026-12-06）

COM 线上 ERP（`ss-erp.com`，R2 对象存储）已按标准 `scripts/deploy.sh` 部署到 `9280bbba`（146 表恢复演练、0 迁移、官网下载 pointer 未动），
新接口 `/api/extension-device/images` 与 `/api/extension-device/direct-listings` 均已上线。在隔离 Chromium 浏览器里用真实 1688 商品
`830772411954` 与授权测试店铺 `4494016` 跑通第 1～9 阶段全流程，暴露并按 RED → GREEN 修复了 4 个真实环境问题：

- `content/donor/adapter-1688.js`：1688 全品统一阶梯价商品（`tradeModel.skuTradeSupported === false` 或 `orderParamModel.orderParam.skuParam.skuPriceType === 'rangePrice'`）的 `skuInfoMap` 条目里不带单条 `price`，改为只在明确全品统一价时读取起批价兜底；按 SKU 定价但缺价时仍保留 `null`。
- `shared/ozon/direct-ozon-client.js`：`AbortController.abort()` 超时抛出的 `AbortError`（`signal is aborted without reason`）现统一识别为可读的「Ozon 请求超时」；大响应体 `/v1/description-category/tree` 超时放宽到 60 秒。
- `lanes/jingpu/settings-view.js`：云端构建包把 `https://*/*` 放进 `optional_host_permissions`，保存阿里云与生图服务时在提交事件首个 `await` 之前同步调用 `chrome.permissions.request` 申请对应站点权限，被拒时明确提示。
- `lanes/jingpu/attribute-plan.js`：兜底找颜色/尺码/性别属性时只选带字典的属性（`dictionaryId > 0`），并在 `colourFromText` 中优先 `10096`，避免连衣裙类目里排在前面的自由文本属性 `10097`（颜色名称）触发 Ozon 404 `dictionary not found`。

真实全流程结果（`830772411954` → Ozon 店铺 `4494016`，隔离浏览器配对 COM 设备会话）：
- 真实 1688 页面标签与旧「工作台」按钮无重叠，自动读出统一进价 `25.50`；真实 Ozon 类目树推荐出 `连衣裙 / Платье`（`200000933 / 93182`）；
- 第 4 步视觉（`qwen3.6-flash`）与第 5 步 AI 文案（`qwen3.8-max`）跑通，零未解析属性；
- 第 6a 步在 `shinyapi.com/v1`（`gpt-image-2-cdn`）生成全部 8 张图并转存到 COM R2（8 条 `https://app.ss-erp.com/api/cdn/...` 均返回 `HTTP 200 image/png`；中途未配对时成功停在第 1 张并续跑补转存、未重复生图）；
- 第 6b 步用套餐 Key（`token-plan.cn-beijing.maas.aliyuncs.com`）测 `qwen-mt-image` 返回 `HTTP 404 Model not exist`（套餐网关不含翻译模型），阶段按规则安全丢弃该张并继续；
- 第 8 步上传到 Ozon 店铺 `4494016` 成功建品：`product_id = 7258760645`、`sku = 6591793736`、`offer_id = 830772411954-1`，售价 `76.50 CNY` / 折扣前 `114.75 CNY`，库存 `10`（仓库 `1020005015672420`），状态 `Продаётся`（`moderate_status: approved`），全部 8 张图已被 Ozon 从 COM R2 拉取成功（`errors: []`）；
- 第 9 步同步到 COM ERP 成功写入 `supply_goods` 记录 `cmxbm6u5600005o2bzltjwlfq`（含 `metadata.directListing` 与 8 张 R2 链接）。

## 体验收口与宽屏分栏工作台（P4c，2026-12-06）

按维护者 2026-12-06 确认的 A/B/C/D（方案 1）落地，全部保持在 `lanes/jingpu/` 边界内（仅 `background/service-worker.js`
的 `ss-erp:direct-image-host` 透传可选 `shopId`）：

| 模块 | 内容 |
| --- | --- |
| `lanes/jingpu/stores.js` | 本地多 Ozon 店铺列表（`ss-erp:jingpu:ozon-stores:v1`），保存备注名、`clientId`、`apiKey` 与可选 `erpShopId`；顶栏下拉一键切换，切换时同步写后台 Ozon 凭据；有 `erpShopId` 时自动带入图片转存（兼容本地 ERP 的 `ozon-cdn` 兜底）和第 9 阶段同步 |
| `lanes/jingpu/image-mode.js` | 三种图片处理模式单选（`ai-suite` AI 套图 / `ai-main-translate` AI 主图+翻译 / `translate-only` 仅翻译，存 `ss-erp:jingpu:image-mode:v1`）与分辨率/宽高比预过滤（排除 `<200×200`、极端横幅/长条图、图标动图，优先接近 3:4 竖版） |
| `lanes/jingpu/sku.js`、`workflow.js` | 单 SKU 且有货并已读到进价时经 `autoAccept` 自动跳过确认 SKU、直达选类目；取消确认 SKU 里的 14 张详情图盲勾区 |
| `lanes/jingpu/models.js`、`vision.js` | 第 4 阶段视觉分析默认关闭（`visionEnabled: false`），设置弹窗里保留勾选开关按需开启 |
| `lanes/jingpu/workbench.html`、`workbench.css`、`modals.css`、`workbench.js` | 方案 1 宽屏磨砂分栏工作台：全屏半透明遮罩 + 居中宽屏固定三段式外壳（固定顶栏：店铺下拉 + 4 步聚焦进度条 + 查看过程/设置弹窗 + 收起；独立滚动主工作区：准备与图片模式 → SKU/类目 → 实时出图缩略图 → 审核左表右图同屏 → 上架完成；固定底栏）；原 9 阶段明细收进「查看过程」弹窗 |
| `lanes/jingpu/review.js`、`review-view.js`、`review.css` | 审核屏左 55% 编辑表 + 右 45% 可视化图片画廊：按货号切图预览大图、单张前移/后移/删除、从全部货号移除，确认上传继续执行托管图硬校验；支持 `translate-only` 仅翻译图草稿 |

## 极速性能优化（P4d，2026-12-06）

基于第 2 个授权商品 `993256553541`（8 SKU，2 色 × 4 码，在店铺 `4494016` 全链路开售并同步 COM ERP `cmxbope0q00015o2b4m7o3d91` 含 `shopId`）
的毫秒级实测剖面（总耗时 ~690s：6a 串行 10 图 425.2s 占 61.6%，5 步 `qwen3.8-max` 思考模式 152.1s 占 22.5%，8 步 Ozon 审核等待 ~105s 占 15.2%），
实施 4 项定向优化：

- `shared/ozon/ai-text-client.js`、`title-ai.js`：透传并默认开启 `enable_thinking: false`，关闭千问 3.x 隐式深度思考（实测 `qwen3.8-max` 单次响应从 55～97 秒降至 ~1.1 秒）。
- `lanes/jingpu/attribute-plan.js`：对 `fullScan: false` 且有实测兜底 ID 的品牌属性 31（`Нет бренда = 126745801`）直接命中，省掉每品 5 次 Ozon 字典翻页（约 2.3 秒）。
- `lanes/jingpu/images.js`、`handlers.js`、`image-mode.js`、`variant-images.js`：第 6a 步改为「首张探路 + 3 路受控并发管线化转存」（未配对 ERP 时仍在第 1 张停下不浪费并发费用；遇 `UNKNOWN_OUTCOME`、转存失败或 429/502 立即停止派发新槽位；所有 `ctx.save` 串行化无竞争）；同时支持按需选择共享详情图张数（4 / 5 / 7 张）。
- `lanes/jingpu/upload.js`、`workbench.html`、`workbench.js`：新增纯判定 `canAutoContinueUpload` 与可选的「每 30 秒自动查 Ozon 审核」开关，底层走 MV3 `chrome.alarms`（无 `setTimeout`、无程序点击，审核通过自动设库存并同步 ERP，遇 429/502 或硬错自动停止）。

## 默认入口切换（P5，2026-12-06）

1688 商品详情页默认只显示「精铺上架」淡紫磨砂悬浮胶囊（`lanes/jingpu/entry.css`），旧版深绿「工作台」按钮（`#ss-erp-donor-workbench-trigger`）
默认隐藏，退进「设置 → 高级：旧版工作台（备用）」（`workbench.html`、`workbench.js`、`entry.js`、`donor-workbench-bridge.js`）：
- 勾选「在 1688 页面显示旧版『工作台』备用悬浮按钮」（`ss-erp:jingpu:show-legacy-workbench:v1`）可即时切回显示旧按钮；
- 点「临时打开旧版工作台」经 `chrome.tabs.sendMessage` 发 `ss-erp:jingpu-open-legacy`（`donor-workbench-bridge.js` 严格校验 `sender.id` 和 `lanes/jingpu/workbench.html` 来源，宿主页无法伪造，也不用 `.click()`），收起新通道并直接打开旧版 iframe；
- PDD / 淘宝等非 1688 站点不加载 `lanes/jingpu/`，旧工作台行为不变。

### P4d + P5 随机多 SKU 真实上架实测（`925390227078`，2026-12-06）

在隔离浏览器对随机选取的多 SKU 1688 商品 `925390227078`（纯棉圆领短袖 T 恤，99 个 SKU / 10 色，勾选 2 色 × 3 码 = 6 个 SKU）执行全链路实测（Ozon 店铺 `4494016` / `bini`，COM 线上 ERP）：
- 默认入口核验通过：真实 1688 页仅显示「精铺上架」淡紫胶囊，旧版工作台悬浮按钮 `display: none`；
- 第 1 步采集 `0.52s`、第 3 步类目树与搜索 `Футболка` (`200000933/93244`) `2.59s`、第 4 步视觉默认关闭 `0ms` 跳过；
- 第 5 步文案与属性由 P4d 优化前 `156.9s` 压到 **`7.72s`**（`enable_thinking: false` + 品牌 31 直用 `Нет бренда / 126745801` 免翻 5 页，提速约 **20.3 倍**）；
- 第 6a 步 10 张全套 AI 生图 + COM R2 转存由 P4d 优化前 `421s` 压到 **`177.2s`**（含第 1 张探路长尾 73.5s，后 9 张经 3 路并发管线化转存仅 `103.7s`，等效 `11.5s/张`）；
- 第 8～9 步开启「每 30 秒自动查 Ozon 审核」（`chrome.alarms`）零人工介入在 `+33.0s / +62.6s / +93.2s` 自动续跑完成，总计 `95.2s` 完成后自动清除闹钟；6 个货号（`7260005113`～`7260005216`）在 Ozon 全部 `Продаётся` / `approved` / 库存 `10` / 各 9 张图且 `0` 报错，COM ERP 写入 `cmxbsm4ue00025o2bt25hb64k`；总耗时由优化前约 `11.5 分钟` 压到 **`4.75 分钟`**。

## 删除旧代码第 1 批（P6a，2026-12-06）

按方案第 10 节第 5 条前置与 `HANDOFF-2026-11-11.md` 第一阶段计划执行首批瘦身（保留 `precision-workbench` 与 P5 高级备用入口完好）：
- **前置保护（`service-worker.js`）**：加固 `installByokReadinessRuntime()`、清空会话与 `tabs.onRemoved` 回调，在缺少 BYOK / precision-frame 模块时安全降级（`HANDLE_VERIFIER` 返回 `null`、`RESPONSE_SECRET_VALUES` 返回 `[]`、不注册无效处理器），不再阻塞或抛错。
- **删除 23 个独立旧文件**：独立 AI 生图工作台页面 `pages/ai-image-workbench*.html/js/css`（9 个）、BYOK 批量执行栈与独立工作区状态 `shared/byok/*batch*` / `workbench-workspace-state.js`（9 个）、独立托管工作台页面与分发/注册层 `shared/hosted/ai-image-suite-workbench-{runtime-client,client-registry,runtime-dispatcher}.js` / `candidate-preview-consumer.js` / `workspace-projection.js`（5 个）。
- **清理后台与消息安全**：`service-worker.js` 同步 `importScripts` 由 `123` 降至 `114`（移除 9 个后台脚本、8 个工厂函数、批量生命周期端口 `ss-erp:ai-image-workbench-batch-lifecycle` 与 `relaySourceAiImageSuiteCommand`）；`runtime-message-policy.js` 与 `runtime-message-authorization.js` 不再识别 `/pages/ai-image-workbench*.html`、移除 `HOSTED_WORKBENCH` / `BATCH_*` 与 `ss-erp:source-listing-workbench-ai-image-suite-relay`。
- **包校验与测试**：`scripts/verify-extension-package.mjs` 改为拒绝这 23 个已退役文件回流；删除 31 个仅覆盖已删模块的旧测试脚本并同步 `scripts/preflight.mjs` 与相关契约测试；新增 `scripts/jingpu-lane-p6a.test.mjs`。

## 实战收口与极速升级（P5-fix，2026-12-06）

针对 P4d+P5 真实上架复盘（5 张实操截图 + Ozon 只读核查）定位并按 RED → GREEN 落地 6 项修复与体验升级：
- **多变体同卡合并修复（`attribute-plan.js`、`attribute-prefill.js`、`direct-ozon-client.js`、`review.js`）**：Ozon 服装类目真实返回 `8292`（合并至一张卡片）为 `is_required: false`，此前被 `pruneForVariants` 按「单值非必填集合属性」整行误删导致 6 个 T 恤 / 8 个裙子 SKU 全被拆成独立单品卡（`count: 1`）。现永久豁免 `8292` / `9048` 合并属性、`attribute-prefill.js` 优先 `8292`、`direct-ozon-client.js` 透出真实 `isAspect` / `isCollection`，并在 `review.js` 上传前硬校验拦截缺少一致 `8292`/`9048` 的未拆卡多变体。
- **多颜色商品中性标题（`copy-ai.js`）**：同卡存在 2 个及以上颜色时，自动从共享标题提示词里省略 `10096` 与视觉单色字段，避免白款标题被写入首 SKU 的 `черная` / `хаки`。
- **CDN 缩略图裂图修复（`apps/server/src/routes/cdn-proxy.ts`）**：`/api/cdn/*` 显式返回 `Cross-Origin-Resource-Policy: cross-origin`，解决 `helmet` 默认 `same-origin` 导致扩展页面跨源 `<img>` 全裂的问题（需部署服务端生效）。
- **Ozon 类目 7 天本地缓存 + 混合词推荐修复（`category-detect.js`、`category-view.js`、`ozon-category-search.js`）**：扁平压缩后的中俄双语类目树持久化缓存在 `ss-erp:jingpu:ozon-tree:v1`（7 天有效，跨商品页 0 次打 Ozon，附「刷新类目」手动按钮）；修复中英混合词（`T恤`、`长袖T恤`、`A字裙` 等）分词丢失，使 `短袖T恤…落肩上衣` 命中 `T恤 (93244)` 第 1 且 `长袖T恤` 仍命中 `93148`。
- **界面与全自动审核优化（`store-picker.js`、`settings-view.js`、`upload.js`、`workbench.html/js`、`modals.css`）**：顶栏以自定义磨砂圆角店铺菜单替代原生 OS `<select>`；Ozon 审核排队改柔和等待态与一句话摘要、货号明细收进折叠区、底栏不再重复刷屏，且默认自动开启 `chrome.alarms` 30 秒后台复查（支持暂停）；新增可选「无异常自动跳过审核表直接上架」开关（`canAutoAcceptReview` 严格兜底，默认关闭）。
- **生图再提速（`image-mode.js`、`images.js`）**：AI 套图默认共享详情图由 7 张调为 4 张（4/5/7 仍可选），并发池升至 4 路；记录 `ss-erp:jingpu:host-verified:v1`（24 小时内转存成功后开局直发并发免首张单跑等待，转存失败立刻撤销标记恢复首张探路）。

## 删除旧代码第 2 批（P6b，2026-12-07）

P5-fix 真实验证闭环后（多变体 `8292` 合并实测 `model_id=6966158987 / count=4`，COM 线上 `/api/cdn/*` 跨源头已生效且 24h 旧图与新图扩展内全显，COM 线上 3 个旧 BYOK 开关已关闭），彻底摘除旧版精铺工作台与全部退役 BYOK / 托管 / donor-workbench 执行栈：
- **删除 95 个扩展旧源码文件 + 98 个仅覆盖已删模块的旧测试脚本**：
  - `pages/precision-workbench.*`（3）、`pages/ai-provider-settings.*`（3）、`content/donor-workbench-bridge.*`（2）；
  - `pages/donor/` 下 29 个退役文件（含 3286 行旧面板 `direct-lane-panel.js`，仅保留精铺通道复用的 12 个 `ozon-category-search` / `product-editor` / `sku-upload-selection` 模块）；
  - `shared/hosted/` 目录全部清空删除（3）；`shared/donor-workbench/` 目录全部清空删除（10）；
  - `shared/byok/` 删除 39 个文件（仅保留 `pages/media-editor.html` 使用的 `profile-schema.js` 与 `image-input-inspector.js`）；
  - 其余 6 个退役单点文件（`erp-source-precision-launch.js`、`workbench-listing-publish-coordinator.js`、`source-workbench-publish-controller.js`、`ai-image-workbench-v1.js`、`ai-workbench-launch-context.js`、`donor-1688-capture.js`）。
- **后台大幅瘦身（`background/service-worker.js`）**：同步 `importScripts` 由 P5 的 `123` 压至 **`66`**（P6a+P6b 累计减少 **57** 个同步冷启动脚本，彻底消除 `shared/byok/*`、`shared/hosted/*`、`shared/donor-workbench/*` 后台加载），源码删减 1,162 行；打包后扩展文件数由 `317` 降至 **`203`**、体积由 `~7.8 MB` 降至 **`4.36 MB`**。
- **入口与安全收口**：`manifest.json` 移除 `donor-workbench-bridge` 与 `precision-workbench.html` 暴露组；`lanes/jingpu` 移除 P5 旧版工作台回退入口并支持 `popup.js` 经 `ss-erp:jingpu-open` 直接打开精铺面板；`settings.html` 移除已删 BYOK 设置链接；`runtime-message-policy.js` / `runtime-message-authorization.js` 拒绝已删 `precision-workbench.html` 与 `ai-provider-settings.html`；`verify-extension-package.mjs` 改为拒绝全部已退役旧文件回流；新增 `scripts/jingpu-lane-p6b.test.mjs`。

## 后 P6 第 1 阶段：三块模块统一收拢 + Lotmi（`seller.lotmi.cn`）适配（2026-12-07）

- **统一设计变量（唯一 owner：`shared/ui/tokens.css`）**：`popup.html`、`settings.html/.css`、`config-import.html`、`media-editor.css`、`media-confirm.css`、`ozon-panel.css`、`source-costing-panel.css`、`collect-content-script.js`、`ozon-list-overlay.js` 全部切到淡紫磨砂变量体系（`--ss-brand: #6654f5`），清零旧青绿 `#0f766e` 与旧橙色 `#d85f20`；同步更新 `scripts/extension-unified-ui-theme.test.mjs`。
- **统一悬浮入口与去重叠**：新增纯事件驱动（无定时轮询、无 `.click()`）的 `content/ss-dock.js` / `content/ss-dock.css`，把 Ozon 商品页/列表页原来重叠的「算价球 + ERP 快捷条 + 左侧数据一览」收拢进右侧单一淡紫磨砂 `SS ERP` 胶囊（面板打开互斥、展开时自动隐藏胶囊）；`ozon-injector.js` 排除 `seller.ozon.ru` 与 `seller.lotmi.cn`；1688 页严守 `lanes/jingpu` 边界，精铺主胶囊保持一键直达，货源核价胶囊换淡紫磨砂并错位停靠（`bottom: 84px`）。
- **弹窗与完整设置整合**：`popup.html/js` 新增「精铺直连配置」状态行、修正 PDD/淘宝/天猫非 1688 页主按钮为「货源核价」、识别 `seller.lotmi.cn` 与 `seller.ozon.ru`、移除 `syncCookieBtn.click()`；`settings.html/css/js` 拆分为 3 Tab（精铺上架直连密钥 / Ozon 核价与物流 / ERP 连接与数据），与 `lanes/jingpu` 共用 `ss-erp:jingpu:ozon-stores:v1`、`ss-erp:jingpu:aliyun:v1` 与后台直连凭据，`runtime-message-policy.js` 仅为本扩展顶层 `pages/settings.html` 精准放行 4 条直连配置读写消息。
- **Lotmi（`seller.lotmi.cn`）全链路适配**：补齐 `manifest.json`、`build-extension-package.mjs`、`extension-release-contract.mjs`、`verify-extension-package.mjs`、`seller-origin-access.js`（双站 `SELLER_ORIGINS`）、`runtime-message-policy.js`（`senderKind` 放行 `seller.lotmi.cn`）、`service-worker.js`（**单站点严格隔离 Cookie 同步**，按活跃 Seller 标签页锁定 `lotmi` 或 `ozon` 站点提取，绝不跨站混拼）、`collect-background.js`（`sellerTabFetchJson` 动态使用命中标签页 `location.origin`）及 5 个捕获/物流探测模块（`capture-network-bridge.js`、`capture-page-hook.js`、`captured-har-store.js`、`capture-task-adapter.js`、`binding-probe-collector.js`）；`settings.js`「打开 Seller 物流页」默认打开 `https://seller.lotmi.cn/app/postings/fbs` 并在高级区保留旧站入口。新增 `scripts/extension-lotmi-and-consolidation.test.mjs`。

## 接入前要处理的问题

- 状态记录存在 `chrome.storage.local`。扩展没有申请 `unlimitedStorage`，总配额 10 MB；往记录里放采集数据时要控制体积。

## 验证状态（2026-12-03，P4a 更新）

- `node --test scripts/jingpu-lane-boundary.test.mjs`：边界守卫，含守卫自身能识别每一类违规的用例。
- `node --test scripts/jingpu-lane-workflow.test.mjs`：流程骨架，全部用假实现。覆盖：跑完全部阶段并在三处停下等确认；失败后重开页面
  从失败的那一步续跑、不重跑已完成的阶段；有副作用的阶段每次重试前先查询、查询失败就不重跑；同一商品不能同时跑两次（同一页面、
  另一个标签页、同一时刻开始）；卡住的运行一天后仍持有锁，只能由人放弃，它迟到的结果被丢弃；暂停；各阶段的失败处理；确认内容的校验。
- `node --test scripts/jingpu-lane-messages.test.mjs`：消息分类和重发规则，后台是假实现。
- `node --test scripts/jingpu-lane-collect.test.mjs`（P2a）：adapter 收到 page-bridge 数据时只用本商品的 SKU、类目和视频，页面上
  别的商品的数据不会混进来，不再等页面桥接；读不到价格给 null；SKU 标识重复采集不变；第 1 阶段三处商品号核对；确认 SKU 的勾选、
  补填进价、无货默认不勾、重复或未知标识被拒；真实阶段实现下流程停在确认 SKU，确认后停在类目。
- `node --test scripts/jingpu-lane-message-source.test.mjs`（P2b）：按后台的加载顺序载入两份规则，通道页面能发全部 16 个 `ss-erp:direct-*`
  消息、旧工作台不受影响；顶层打开、没有 frameId 或 documentId、不在标签页、别的扩展或来源、地址带查询串或锚点、通道目录里别的文件都被拒；
  通道页面发不了 direct-* 以外旧工作台专用的消息。P3e：图片翻译的两条消息通道页面能发、旧工作台不能，别的约束相同。
  P4a：转存图片、同步上架结果的两条消息同样只有通道页面能发（先写的用例，改规则前失败）。
- `node --test scripts/jingpu-lane-category.test.mjs`（P2b，P2c 补做改推荐）：14 段文本上排第一的候选与旧面板 `resolveCategoryFromText`
  一致，不一致的 4 段写明新预期和原因；修饰词垫底；读回的类目树里没有的不推荐；旧工作台确认过的类目在前、打分结果在后与去重；
  按名称搜索；俄文树必须有、中文树可缺、读失败下次重读；确认只认候选或类目树里有的；页面的阶段实现下流程停在类目、确认后往下走。
- `node --test scripts/jingpu-lane-dictionary.test.mjs`（P2b，P2c 补做改顺序）：文本对字典值与旧面板 `matchDictionaryValue` 一致，
  旧面板排错的数值尺码（120、125、130、130cm、133）和前两字两处写明新预期；裙子的 4 个颜色和袜子的均码
  对到提交记录里的字典 ID；翻页参数；类目不同字典分开；7 天缓存与读失败时的旧缓存；读失败报错不等待；超过 5 页不存、空字典不存。
- `node --test scripts/jingpu-lane-copy.test.mjs`（P2c）：裙子 16 个 SKU、裙子 1 个 SKU、袜子 3 个款式三种情况下，属性行、标题、描述逐行与
  旧面板 `buildPlan` 一致（旧面板的函数源码原样在 vm 里跑）；裙子的 4 个颜色 ID 和标题、袜子的均码 ID 和标题与提交记录一致；规格名重复的
  SKU 只规划一次；没有尺码的 SKU 不补尺码；不能成组的类目记进 blockers（旧面板报错）；读不到类目属性或字典时立刻失败（旧面板等待）；
  页面的阶段实现下流程越过视觉分析、做完文案和属性，进入 AI 套图。P3d 加了：带视觉报告（扁平、嵌套、只有摘要三种）时属性行、标题、描述
  逐行与旧面板 `buildPlan` 一致（vm 里给它同样的 `lastVisionReport`、`lastVisionText`）；属性观察只补还没值的属性、单值非必填的被剔除、
  视觉总结里的颜色代替默认米色；有阿里云 Key 时 AI 写标题和描述、请求带默认地址和模型、给标题的属性里规则值盖掉视觉值；AI 标题缺类目名词、
  带中文或失败时用规则标题，描述失败用规则描述；拆卡时不调 AI 写标题、描述只写一段各卡共用；没有 Key 时不调 AI。
- `node --test scripts/jingpu-lane-vision.test.mjs`（P3d）：阿里云这一处的校验（Key 必填、留空沿用、地址只收 https、模型名字符）和默认值；
  交给视觉模型的属性必填在前、最多 12 个，SKU 表的颜色和尺码；没有 Key 时第 4 阶段跳过并记下原因、流程照常做完文案；有 Key 时最多 3 张
  https 主图、提示词带标题、SKU 表和属性观察、产出报告和摘要；用设置里的地址和模型；回答不是 JSON 时取第一行当摘要；读不到属性照样看图；
  没有 https 主图、调用失败时失败，超时再试一次。
- `node --test scripts/jingpu-lane-images.test.mjs`（P3）：拆卡与旧面板 `buildSplitPlans` 逐张卡一致；封面、共用图和每个 SKU 的图；生成完一张存一张，
  重试只补失败的；结果不确定时停下。P4a：生成一张转存一张，产出里只有转存后的地址；转存失败时马上停下、后面的不再生成，下次只补转存、
  不重新生成；临时地址过期的那张从进度里去掉、下次重新生成；只回 base64 时当场转存，base64 不进状态记录，转存不成的下次重新生成。
- `node --test scripts/jingpu-lane-image-host.test.mjs`（P4a）：后台转存模块 `shared/ozon/direct-image-host.js`（vm 里跑，下载和 ERP 是假的）：
  base64 原样交给 ERP、https 地址不带 Cookie 限时下载后交给 ERP；ERP 不收、断网、回的不是 https 时说明原因，不回原地址和图片数据；
  下载原图报错时带 HTTP 状态、不发给 ERP；格式不对、没有 https 地址也没有 base64 时什么都不发。
- `node --test scripts/jingpu-lane-review.test.mjs`（P3）：审核草稿、默认价格和包装；已在 Ozon 上和台账里的货号默认不上传；旧面板用别的前缀上架过时拦下；
  图片、价格、必填项的硬校验；确认后按货号逐条给价格；编辑表里价格、包装、标题可改，属性只读；文案用的是 AI 还是规则排在提示最前面（P3d）；
  翻译图排在生成的共用图后面（裙子每个货号正好 15 张）、拆卡时每张卡都带、上传硬校验认它们、说明接在文案说明后面（P3e）。
- `node --test scripts/jingpu-lane-translate.test.mjs`（P3e）：后台翻译客户端（vm 里跑，fetch 是假的）照阿里云文档提交任务、查一次任务，
  发请求前校验输入，阿里云的错误带 HTTP 状态和错误码，提交没有回应时结果不确定；翻译地址由设置里的阿里云地址推出；结果地址改用 https；
  确认 SKU 时列出详情图、最多勾 6 张；第一次运行提交全部勾的图后停下，之后每次对没完成的任务各查一次；任务失败或过期、提交或查询被拒、
  结果地址不能用时只丢那一张；查询断网时任务留到下次；限流时这一轮不再发；提交结果不确定时停下，重试前改回重新提交；没勾图、没有 Key、
  地址推不出时不调用阿里云；流程里这一阶段停到结果都出来，再往下走到审核。P4a：翻译好的在同一次运行里转存，产出和审核拿到的是转存后的
  地址；转存失败时这一轮不再转、下次只补转存，不重新提交也不重新查；结果地址过期的那张改回待提交、重新翻译。
- `node --test scripts/jingpu-lane-upload.test.mjs`（P3）：上传的消息和载荷与旧面板 `runPublish`、`runSplitPublish`（vm 里原样跑）逐条一致；部分导入失败、
  导入回复丢失、Ozon 仍在处理、限流、库存被拒五种中断后只重传没完成的货号；台账只记做完的货号。夹具在 `scripts/jingpu-lane-publish-fixtures.mjs`，
  生图服务、ERP 图床和 Ozon 是假实现。P4a：整个流程做完上传后同步一次到（假的）ERP，第 9 阶段完成。
- `node --test scripts/jingpu-lane-sync.test.mjs`（P4a）：裙子、袜子做完上传后的同步载荷只带 ERP `directListingSyncSchema` 收的字段，
  每个做完的货号带 Ozon 商品号、售价、折扣前价格、币种和转存过的图，商品页地址去掉推广参数，标题用第一个货号的；同步只发一次、存下 ERP 的
  回复；ERP 不收时流程照样做完、上传仍是完成、同步标为跳过并写明原因；超过 100 个货号时只同步前 100 个、其余写进说明；没有做完的货号不同步。
- 服务端（P4a，2026-12-03 定破例跑）：`apps/server` 里 `image-upload-ingest.test.ts`、`extension-device-routes.test.ts`、
  `direct-listing-sync.test.ts` 3 个 vitest 文件 38 项通过；服务端 `tsc --noEmit` 通过。设备采集的提交改成共用 `postExtensionDeviceJson` 后，
  读后台脚本的 `extension-erp-collect-diagnostics`、`extension-source-collect-to-erp` 两个测试 12 项里 11 项通过，失败的那项（商品面板显示
  ERP 账号）在改后台之前就失败，和这次无关。
- `node scripts/jingpu-lane-browser-smoke.mjs`：Chromium 按 manifest 加载扩展，1688 商品页是拦截的夹具页面。
  覆盖：标签出现、皮肤变量来自 tokens.css、模拟点击打不开、真实点击后全屏 iframe 打开通道页面；通道页面经入口认出商品，
  「开始」后经 page-bridge 采集，推荐位里别的商品的 SKU 没有混进来；确认 SKU 时列出页面上的 7 张详情图、默认都不勾，真实点击缩略图
  勾选，勾满 6 张后别的不能再勾、勾掉一张又能勾（P3e）；没读到进价的 SKU 不填不能确认（勾选还在），填上后确认，停在类目，勾的图按页面上的
  顺序进了第 2 阶段的产出（P3e）；
  类目阶段读类目树的消息通过了后台的消息来源校验，到了直连客户端（浏览器里没有凭据，客户端在联网前报「尚未配置 Ozon 直连凭据」），
  页面显示类目搜索；「设置 → 直连密钥」默认收起、标题写着三处没填，真实点击和输入保存阿里云 Key（进本机存储，高级里留空）、
  Ozon 店铺和生图服务（经后台写入、不联网，生图模型留空用默认值），存过的 Key 不回显（P3d）；转存图片和同步上架结果的消息通过了消息来源
  校验、到了后台（转存模块已加载），浏览器里没有配对 ERP 设备，两条都在联网前报「设备未配对」（P4a）；「关闭」收起、原「工作台」入口仍在；
  审核编辑表（单独打开通道页面，用裙子夹具的草稿）16 行、默认价格，
  真实点击和输入改价格、在对话框里改标题、勾掉一行后确认，交出的内容带着这些修改。
  冒烟一开始先把窗口的网页区域调成和模拟的视口（1440×1000）一样大（P3e）：`--headless=new` 的 `--window-size` 含浏览器自己的界面，
  这台 Windows 上网页区域只有 1422×848，跨进程的通道页面在 848 以下收不到鼠标事件；加了详情图后「确认」按钮正好落在那里。
- `node scripts/verify-extension-package.mjs` 通过；cloud（严格模式）与 local 两个构建产物通过包校验。

未验证（P4b 后剩余项）：
- 24 小时后复查 `https://app.ss-erp.com/api/cdn/...` 与 Ozon 商品 `7258760645` 的 8 张图是否仍可正常打开；
- 用阿里云百炼按量计费官方 Key（`dashscope.aliyuncs.com`）实测 `qwen-mt-image` 俄文图片翻译的可读性与有无截断（本次套餐网关 `token-plan` 不支持 `qwen-mt-image`）；
- 云端构建包里点击「保存」触发原生权限弹框由人工点「允许」后的完整交互路径（本次自动化实测用源码包跑完第 4～9 步，云端包已做单测与严格包校验）；
- 第 2 个授权商品 `993256553541` 与多色/拆卡商品的真实上架。

已知的冒烟偶发失败（没有改，原因没查出来）：第 4 步点「开始」后偶尔一直等不到 SKU 表（P3e 时 124 次里 2 次，之前的会话里也出现过 1 次）。
失败时页面上各阶段都还是待开始、提示为空、「开始」可点，看起来是那次点击没被页面收到。在点击前给页面加事件监听后连跑 40 次没再出现。
