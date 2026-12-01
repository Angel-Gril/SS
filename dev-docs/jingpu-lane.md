# 精铺上架通道（`lanes/jingpu`）

> 2026-12-01 建立，分支 `feat/jingpu-lane`（基于 `feat/local-category-ux-slim`）。本文件是精铺上架通道目录、边界、入口与流程骨架的唯一 owner。
> 分阶段计划（P0～P6）与产品决定见维护者本地的 `D:\AI Agent\4\JINGPU-PLAN.md`，不在仓库里。

## 目标

在同一个扩展里按精铺上架工具（`jp20260803`）的流程结构重建上架流程。新代码只放在 `extensions/ss-erp/lanes/jingpu/`。
旧的上架工作台与上架面板冻结，作为备用：新流程在真实店铺验证通过之前，两套入口并存，旧入口不变。

## 边界（由 `scripts/jingpu-lane-boundary.test.mjs` 强制检查）

- 通道内的文件只能引用：`lanes/jingpu/**`、`shared/ozon/**`、`shared/publish/direct-lane.js`、
  `pages/donor/ui/modules/product-editor*.js`、`content/donor/adapter-1688.js`、`content/page-bridge.js`（P2a 加入）、
  `pages/donor/ui/modules/sku-upload-selection.js`（P2a 加入）、`shared/ui/tokens.css`。
  检查覆盖 import、export from、动态 import、HTML 的 src/href、CSS 的 `@import` 与 `chrome.runtime.getURL`；
  动态 import 与 getURL 只能写字面量路径。
- 不出现 `SS_ERP_BYOK_`、`SS_ERP_HOSTED_`、`globalThis.__SSERP_`；不用程序点击按钮（`.click()`）。
- 计时器（`setTimeout`、`setInterval`）只允许在 `lanes/jingpu/retry.js`。
- 单个文件不超过 600 行，`workflow.js` 不超过 400 行，整个目录不超过 8000 行。
- 旧面板 `pages/donor/direct-lane-panel.js` 只许减少：上限是建立通道时的 3286 行。
- manifest 里只有一个内容脚本加载通道文件，它只加载通道文件、`shared/ui/tokens.css` 和采集器 `content/donor/adapter-1688.js`
  （P2a 加入，排在 `entry.js` 前面），只在 `https://detail.1688.com/*` 上运行。旧「工作台」的内容脚本组也加载同一个 adapter，
  两份在同一个隔离环境里，后载入的那份覆盖 `SS_ERP_DONOR_STRATEGIES.adapter1688`，代码相同。

一个扩展只有一个后台脚本，所以后台仍照常加载旧模块；隔离只在页面这一侧。通道的网络请求将复用后台已有的
`ss-erp:direct-*` 消息；目前还不发任何消息，接入前要先解决「接入前要处理的问题」里的第一条。

## 入口

| 事项 | 文件 |
| --- | --- |
| 1688 商品页上的悬浮标签「精铺上架」与同页全屏 iframe | `extensions/ss-erp/lanes/jingpu/entry.js`、`entry.css` |
| 通道页面（P2a 起：阶段状态、开始/继续、放弃本次运行、确认 SKU） | `extensions/ss-erp/lanes/jingpu/workbench.html`、`workbench.js`、`workbench.css` |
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
| 6b | `translate` | 图片翻译 | | 是 | 记下错误，标为跳过，接着往下走（单张失败由阶段实现自己丢掉那张） |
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
  `direct-ozon-post` 的四个读接口（不含设库存的 `/v2/products/stocks`），`direct-publish-step` 的 `poll`、`products`、`verify`。
  只读消息遇到传输断开（port closed、后台还没在听）时按 250、500、1000、2000 毫秒退避重发。其余消息（图片导入、商品导入、
  设价格、设库存、生图、AI 文本、写配置，以及以后新加的消息）只发一次，传输断开时报 `UNKNOWN_OUTCOME`，交给所在阶段重试前的
  `check`。后台回 `ok: false` 时原样报错，不重发。

## 采集和确认 SKU（P2a）

页面接上了流程：`workbench.js` 用 `chrome.storage.local` 存状态记录、`navigator.locks.request` 做互斥，`handlers.js` 交出各阶段实现。
已接上第 1、2 阶段；其余阶段执行到就报「还没接上」停下（类目阶段照样停下等人，确认也报同样的错）。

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
- 夹具 `scripts/fixtures/jingpu/1688-real-cases.json`：984846846501（裙子，4 色 × 4 码）与 1087518215857（袜子，55 个款式 × 均码）
  的颜色、规格数量、价格分组取自提交记录 d0b4d414、6495bd2a、66fa770a、74ba9c4e、e26912ab；尺码名、款式名、裙子进价、skuId
  没有记录，是占位值，文件里逐项写明。不登录打开公开商品页被跳到登录页，没有取到真实的页面数据。

## 接入前要处理的问题（P2 起）

- 通道页面现在发不出 `ss-erp:direct-*` 消息：后台的消息来源校验（`shared/message-security/runtime-message-authorization.js` 和
  `runtime-message-policy.js`）只放行嵌在商品页里的 `pages/precision-workbench.html`。要复用这些消息，就得在这两个文件里放行
  `lanes/jingpu/workbench.html`；它们由后台加载，和方案「第 1～3 阶段不改后台脚本」冲突，需要先定下来。
- 状态记录存在 `chrome.storage.local`。扩展没有申请 `unlimitedStorage`，总配额 10 MB；往记录里放采集数据时要控制体积。

## 验证状态（2026-12-01，P2a 更新）

- `node --test scripts/jingpu-lane-boundary.test.mjs`：边界守卫，含守卫自身能识别每一类违规的用例。
- `node --test scripts/jingpu-lane-workflow.test.mjs`：流程骨架，全部用假实现。覆盖：跑完全部阶段并在三处停下等确认；失败后重开页面
  从失败的那一步续跑、不重跑已完成的阶段；有副作用的阶段每次重试前先查询、查询失败就不重跑；同一商品不能同时跑两次（同一页面、
  另一个标签页、同一时刻开始）；卡住的运行一天后仍持有锁，只能由人放弃，它迟到的结果被丢弃；暂停；各阶段的失败处理；确认内容的校验。
- `node --test scripts/jingpu-lane-messages.test.mjs`：消息分类和重发规则，后台是假实现。
- `node --test scripts/jingpu-lane-collect.test.mjs`（P2a）：adapter 收到 page-bridge 数据时只用本商品的 SKU、类目和视频，页面上
  别的商品的数据不会混进来，不再等页面桥接；读不到价格给 null；SKU 标识重复采集不变；第 1 阶段三处商品号核对；确认 SKU 的勾选、
  补填进价、无货默认不勾、重复或未知标识被拒；真实阶段实现下流程停在确认 SKU，确认后停在类目。
- `node scripts/jingpu-lane-browser-smoke.mjs`：Chromium 按 manifest 加载扩展，1688 商品页是拦截的夹具页面。
  覆盖：标签出现、皮肤变量来自 tokens.css、模拟点击打不开、真实点击后全屏 iframe 打开通道页面；通道页面经入口认出商品，
  「开始」后经 page-bridge 采集，推荐位里别的商品的 SKU 没有混进来；没读到进价的 SKU 不填不能确认，填上后确认，停在类目；
  「关闭」收起、原「工作台」入口仍在。
- `node scripts/verify-extension-package.mjs` 通过；cloud（严格模式）与 local 两个构建产物通过包校验。

未验证：真实的 1688 页面（宿主页样式对标签的影响、与页面上其它悬浮按钮是否重叠；page-bridge 在真实页面上能否取到 SKU 模型）。
