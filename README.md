<div align="center">
  <img src="apps/web/public/brand-mark.svg" width="76" height="76" alt="SS ERP Logo" />
  <h1>松鼠跨境 ERP (SS ERP)</h1>
  <p>
    <strong>面向 Ozon 跨境多店卖家的一体化运营 ERP 与 Chrome MV3 浏览器扩展套件</strong>
  </p>
  <p>
    <a href="https://github.com/Angel-Gril/SS/actions/workflows/ci.yml">
      <img src="https://github.com/Angel-Gril/SS/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI Status" />
    </a>
    <a href="https://github.com/Angel-Gril/SS/releases/latest">
      <img src="https://img.shields.io/github/v/release/Angel-Gril/SS?label=Release&color=2563EB" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Node-%3E%3D22.23.4-339933?logo=node.js&logoColor=white" alt="Node >=22.23.4" />
    <img src="https://img.shields.io/badge/pnpm-11.1.3-F69220?logo=pnpm&logoColor=white" alt="pnpm 11.1.3" />
    <img src="https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white" alt="Next.js 15" />
    <img src="https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white" alt="Fastify 5" />
    <img src="https://img.shields.io/badge/Chrome-MV3%20(~1.10MB)-4285F4?logo=googlechrome&logoColor=white" alt="Chrome MV3" />
  </p>
  <p>
    <a href="https://ss-erp.com">国际主站 (COM)</a> ·
    <a href="https://ss-erp.cn">国内主站 (CN)</a> ·
    <a href="https://ss-erp.com/download">扩展下载</a> ·
    <a href="CHANGELOG.md">更新日志</a> ·
    <a href="CONTRIBUTING.md">贡献与回滚规范</a> ·
    <a href="docs/README.md">完整文档</a>
  </p>
</div>

---

## 界面实景预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/preview-landing.png" alt="SS ERP 官网首页与工作台预览" />
      <br />
      <sub><strong>官网首页与核心驾驶舱</strong>（统一主域 <code>ss-erp.com</code> / <code>ss-erp.cn</code>）</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/preview-capabilities.png" alt="Ozon 卖家全生命周期 6 大核心能力" />
      <br />
      <sub><strong>全生命周期 6 大核心能力</strong>（采品 · 改图 · 打单 · 利润 · 体检）</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/preview-login.png" alt="互动流墨毛玻璃认证页" />
      <br />
      <sub><strong>互动流墨毛玻璃认证页</strong>（Canvas 2D 零依赖动态背景 + 人机校验）</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/preview-download.png" alt="Chrome MV3 旗舰扩展下载页" />
      <br />
      <sub><strong>Chrome MV3 旗舰扩展分发页</strong>（Ed25519 签名 · 1.10 MB 轻量包）</sub>
    </td>
  </tr>
</table>

---

## 系统整体架构

```mermaid
flowchart TB
  subgraph Sources["货源与平台页面"]
    S1["1688 / 淘宝 / 天猫 / 拼多多"]
    S2["Ozon 前台 & 4 域卖家后台<br/>(ozon.ru / ozonru.cn / lotmi.cn / lotmi-market.com)"]
  end

  subgraph Extension["Chrome MV3 扩展 (extensions/ss-erp/)"]
    E1["精铺直连通道 (lanes/jingpu/)<br/>采集 · 类目 · AI 文案/改图 · 审核"]
    E2["核价与选品雷达<br/>免抓 HAR 三级运费 · 同款雷达 · 采购回填"]
    E3["Service Worker 后台引擎<br/>多店隔离异步队列 · 局部去 CSP · 风控熔断"]
    E1 --> E3
    E2 --> E3
  end

  subgraph Platform["SS ERP 云端 / 本地离线服务"]
    W["Next.js 15 前端 (apps/web/)<br/>官网 / · 认证 /login · 工作台 /dashboard"]
    A["Fastify 5 API 网关 (apps/server/)<br/>REST API · 设备认证 · Streamable HTTP MCP"]
    B["BullMQ 独立 Worker<br/>订单/商品冷热同步 · 广告归因 · 促销防守 · 催单 · 备份告警"]
    PG[("PostgreSQL 16<br/>Prisma ORM")]
    RD[("Redis 7<br/>队列 · 缓存 · 会话")]
    OS[("Cloudflare R2 / 阿里云 OSS<br/>图床托管 · 备份归档")]
    W <--> A
    A <--> PG
    A <--> RD
    A <--> OS
    B <--> PG
    B <--> RD
  end

  subgraph External["外部服务与 AI 生态"]
    OZ["Ozon Seller & Performance OpenAPI"]
    AI["多模态 AI 模型<br/>Qwen 视觉/文案/翻译 · GPT Image / Wanx 套图"]
    MCP["AI Agent 客户端<br/>Claude Code / Cursor / Codex"]
  end

  S1 --> E1
  S2 --> E2
  E3 <-->|设备令牌 / 托管图床 / 结果同步| A
  E3 -->|直连发品 / 库存 / 价格| OZ
  E3 -->|视觉 / 文案 / 改图| AI
  A <--> OZ
  B <--> OZ
  MCP <-->|POST /api/mcp| A
```

---

## 精铺直连上架核心流程

```mermaid
flowchart LR
  P1["1. 货源抓取<br/>1688/淘宝/拼多多"] --> P2["2. SKU 与进价确认<br/>单 SKU 自动跳过"]
  P2 --> P3["3. 智能类目匹配<br/>7 天本地缓存推荐"]
  P3 --> P4["4. 视觉分析 & 7 天真词<br/>20 个 #Хештеги + 富内容"]
  P4 --> P5["5. 图片引擎<br/>AI 套图 / 翻译 / 防雷同水印"]
  P5 --> P6["6. 图床托管<br/>实时转存 R2 / OSS"]
  P6 --> P7["7. 左表右图审核<br/>合卡 8292 · 尺码/包装校验"]
  P7 --> P8["8. SW 异步多店队列<br/>chrome.alarms 防串店推进"]
  P8 --> P9["9. 自动回写 ERP<br/>商品与上架日志闭环"]
```

---

## 功能全景矩阵

| 业务域 | 核心功能模块 | 关键亮点 |
|---|---|---|
| **精铺直连上架** | `lanes/jingpu/` 9 阶段工作台 · 多店铺货 · 审核画廊 | 支持 1688 / 淘宝 / 天猫 / 拼多多 / Ozon 竞品采集；自动合卡 `8292`/`9048`；服饰 3:4 自动比例适配；Service Worker 后台多店隔离异步队列 |
| **选品与免抓包核价** | 嵌入式选品条 · 三级运费核价 · 1688 Ozon 市场雷达 | 「店铺实时表 → 云端 6 档标准表 → 扩展内置参考表」开箱即算；支持 4 域卖家后台一键直拉运费；以图搜同款 + 均价带 + 竞品差评痛点背书 |
| **多店订单与履约** | 订单中心 · 跨店合并打单 · 国内发运点 · 采购回填 | Webhook 实时直拉 + 定时冷热分层同步；批量合并 PDF 面单；拼多多 / 1688 采购单静默回填；国内物流点 60s 内存分组加速 |
| **财务利润与广告归因** | 跨币种毛利核算 · 盈亏排行榜 · Ozon Performance 广告 | RUB/CNY 实时汇率折算、批量导入采购成本、赚钱王/亏钱王 TOP20；支持 >10 计划分批聚合的广告计划 & SKU 双维 ROI 归因 |
| **风控防守与经营增长** | 促销自动防守 · SEO 真词体检 · 客服自动催单 · 跟卖/竞品监控 | 亏本促销定时退出与底价保护；本店出词反哺 + 一键 SEO 回写；催护照/催取件/邀好评幂等防重发；12h 滚动风控熔断与局部去 CSP |
| **安全分发与 AI 开放** | Ed25519 零信任签名发布 · 运维告警 · 远端 MCP Server | 本机离线签名 + REL-04 暗金丝雀 + 原子 CAS 切流；`esbuild` + 确定性 DEFLATE 压缩至 **~1.10 MB**；标准 Streamable HTTP MCP 供 AI Agent 协作 |

---

## 仓库目录结构

```text
SS ERP/
├── apps/
│   ├── web/                    # Next.js 15 App Router 前端（官网 /、互动流墨认证 /login、工作台 /dashboard）
│   └── server/                 # Fastify 5 API、Prisma Schema/迁移、BullMQ 后台同步与告警 Worker
├── packages/
│   └── shared/                 # 前后端共享 Zod Schema、Ozon 错误码中文提示与公共类型
├── extensions/
│   └── ss-erp/                 # Chrome MV3 扩展源码
│       ├── lanes/jingpu/       # 精铺直连通道（受边界守卫约束：单文件 <= 600 行、总计 <= 8000 行）
│       ├── background/         # Service Worker 调度、DNR 风控规则与异步上架队列
│       ├── content/            # 1688/Ozon/PDD 悬浮胶囊、嵌入式选品条、核价面板与采集桥
│       ├── pages/              # Popup 面板、3-Tab 设置页与图编审核页
│       └── shared/             # Ozon 类目/字典/真词/防雷同水印/核价与安全消息策略
├── print-agent/                # 本地高速面单打印代理
├── scripts/                    # 扩展构建/压缩/验包、Ed25519 签名、REL-04 金丝雀、部署备份与回归测试
├── docker/ & deploy/           # Docker 封存镜像构建定义、Nginx 模板与 systemd 生产服务单元
├── .github/                    # 6 项 GitHub Actions CI、Issue/PR 审核与回滚模板、release.yml 分类配置
└── docs/ & dev-docs/           # 界面资源、运维手册 (RUNBOOK)、Git 回滚规范、模块速查图与架构文档
```

---

## 快速开始

### 环境要求
- **Node.js** `>= 22.23.4`
- **pnpm** `11.1.3`（支持 `corepack enable`）
- **PostgreSQL 16** 与 **Redis 7**（可通过根目录 `docker compose` 一键拉起）

### 本地启动
```bash
# 1. 安装依赖并准备本地环境变量
pnpm install
cp .env.example .env

# 2. 启动本地 PostgreSQL 与 Redis，执行迁移与初始化数据
pnpm db:up
pnpm db:migrate
pnpm db:seed

# 3. 并行启动 Web 与 Server 开发服务
pnpm dev
```

启动后默认入口：
- **Web**：`http://localhost:3000`（官网 `/` · 登录 `/login` · 工作台 `/dashboard`）
- **Server API**：`http://localhost:3001`（健康就绪探针 `/ready`）
- **数据库可视化**：`pnpm db:studio`

---

## 质量门禁与验证命令

```bash
# 1. Prisma 格式与全仓类型检查
pnpm --filter server exec prisma format --check
pnpm --filter server typecheck
pnpm --filter web typecheck

# 2. 服务端与前端单元测试 + 生产构建
pnpm --filter server test
pnpm --filter web test
pnpm --filter server build
pnpm --filter web build

# 3. 精铺扩展边界守卫与包校验
node --test scripts/jingpu-lane-boundary.test.mjs
node scripts/verify-extension-package.mjs extensions/ss-erp

# 4. 正式发版前全量 8 项离线总门禁
pnpm release:jingpu:gate
```

---

## 文档与治理索引

| 文档 | 说明 |
|---|---|
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | 贡献流程、分支规范、提交约定与本地验证清单 |
| [`SECURITY.md`](SECURITY.md) | 安全基线、漏洞私密上报方式与受支持版本策略 |
| [`CHANGELOG.md`](CHANGELOG.md) | 线上已发布版本、对应 Commit/Tag 与变更历史 |
| [`docs/git-workflow.md`](docs/git-workflow.md) | Issue → Commit → PR → Tag 追溯规范与 4 场景线上紧急回滚 SOP |
| [`docs/README.md`](docs/README.md) | 项目文档总目录与 `scripts/` 分类速查 |
| [`docs/local-development.md`](docs/local-development.md) | 详细本地开发与调试指南 |
| [`docs/vps-deployment.md`](docs/vps-deployment.md) | CN / COM 双站 VPS 部署与切流说明 |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | 生产运维、数据库恢复与故障排查手册 |
| [`dev-docs/MODULE-MAP.md`](dev-docs/MODULE-MAP.md) | 核心模块结构速查图 |
| [`dev-docs/jingpu-lane.md`](dev-docs/jingpu-lane.md) | 精铺上架通道架构与边界设计 |
