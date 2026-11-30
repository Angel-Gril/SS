# 精铺上架通道（`lanes/jingpu`）

> 2026-12-01 建立，分支 `feat/jingpu-lane`（基于 `feat/local-category-ux-slim`）。本文件是精铺上架通道目录、边界与入口的唯一 owner。
> 分阶段计划（P0～P6）与产品决定见维护者本地的 `D:\AI Agent\4\JINGPU-PLAN.md`，不在仓库里。

## 目标

在同一个扩展里按精铺上架工具（`jp20260803`）的流程结构重建上架流程。新代码只放在 `extensions/ss-erp/lanes/jingpu/`。
旧的上架工作台与上架面板冻结，作为备用：新流程在真实店铺验证通过之前，两套入口并存，旧入口不变。

## 边界（由 `scripts/jingpu-lane-boundary.test.mjs` 强制检查）

- 通道内的文件只能引用：`lanes/jingpu/**`、`shared/ozon/**`、`shared/publish/direct-lane.js`、
  `pages/donor/ui/modules/product-editor*.js`、`content/donor/adapter-1688.js`、`shared/ui/tokens.css`。
  检查覆盖 import、export from、动态 import、HTML 的 src/href、CSS 的 `@import` 与 `chrome.runtime.getURL`；
  动态 import 与 getURL 只能写字面量路径。
- 不出现 `SS_ERP_BYOK_`、`SS_ERP_HOSTED_`、`globalThis.__SSERP_`；不用程序点击按钮（`.click()`）。
- 计时器（`setTimeout`、`setInterval`）只允许在 `lanes/jingpu/retry.js`。
- 单个文件不超过 600 行，`workflow.js` 不超过 400 行，整个目录不超过 8000 行。
- 旧面板 `pages/donor/direct-lane-panel.js` 只许减少：上限是建立通道时的 3286 行。
- manifest 里只有一个内容脚本加载通道文件，它只加载通道文件和 `shared/ui/tokens.css`，只在 `https://detail.1688.com/*` 上运行。

一个扩展只有一个后台脚本，所以后台仍照常加载旧模块；隔离只在页面这一侧。通道的网络请求将复用后台已有的
`ss-erp:direct-*` 消息，P0 还不发任何消息。

## 入口

| 事项 | 文件 |
| --- | --- |
| 1688 商品页上的悬浮标签「精铺上架」与同页全屏 iframe | `extensions/ss-erp/lanes/jingpu/entry.js`、`entry.css` |
| 通道页面（P0 为空页面，只有「关闭」） | `extensions/ss-erp/lanes/jingpu/workbench.html`、`workbench.js`、`workbench.css` |
| 设计变量 | `extensions/ss-erp/shared/ui/tokens.css`（取自 `feat/extension-direct-unified`） |

- 只在 1688 商品详情页（`/offer/<id>.html`）显示标签。iframe 在第一次点开时才创建，页面加载时不载入通道页面。
- 标签只响应真实点击：宿主页脚本模拟的点击打不开。
- 「关闭」由通道页面发消息 `ss-erp:jingpu-close` 给嵌入它的 1688 页面；入口只认本页 iframe、扩展自身来源发来的这条消息。
- 通道页面只对 `https://detail.1688.com/*` 开放（web_accessible_resources）。打包时保持不变，不像其它资源组那样加上
  ERP 与各平台地址：`scripts/extension-release-contract.mjs` 的 `EXTENSION_JINGPU_LANE_WEB_RESOURCE_MATCHES`，
  `scripts/build-extension-package.mjs` 按它写入，`scripts/verify-extension-package.mjs` 校验它是精确集合。
- 标签暂时是一个独立的悬浮按钮。`feat/local-category-ux-slim` 没有统一悬浮入口（`content/ss-dock.js` 只在
  `feat/extension-direct-unified` 上）。是否把入口迁到统一悬浮入口，在后续阶段另行决定。

## 验证状态（2026-12-01）

- `node --test scripts/jingpu-lane-boundary.test.mjs`：边界守卫，含守卫自身能识别每一类违规的用例。
- `node scripts/jingpu-lane-browser-smoke.mjs`：Chromium 按 manifest 加载扩展，1688 商品页是拦截的夹具页面。
  覆盖：标签出现、皮肤变量来自 tokens.css、模拟点击打不开、真实点击后全屏 iframe 打开通道页面、「关闭」收起、原「工作台」入口仍在。
- `node scripts/verify-extension-package.mjs` 通过；cloud（严格模式）与 local 两个构建产物通过包校验。

未验证：真实的 1688 页面（宿主页样式对标签的影响、与页面上其它悬浮按钮是否重叠）。
