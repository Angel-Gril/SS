<div align="center">
  <img src="apps/web/public/brand-mark.svg" width="72" height="72" alt="SS ERP Logo" />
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
    <img src="https://img.shields.io/badge/Chrome-MV3%20Extension-4285F4?logo=googlechrome&logoColor=white" alt="Chrome MV3" />
  </p>
  <p>
    <a href="https://ss-erp.com">国际主站 (COM)</a> ·
    <a href="https://ss-erp.cn">国内主站 (CN)</a> ·
    <a href="CHANGELOG.md">更新日志</a> ·
    <a href="CONTRIBUTING.md">贡献与回滚规范</a> ·
    <a href="docs/README.md">完整文档</a>
  </p>
</div>

---

## 项目简介

**SS ERP** 是一套围绕 **Ozon 跨境电商多店经营**打造的全栈生产系统，由 **Next.js 15 前端工作台 + Fastify/Prisma/BullMQ 后端服务 + Chrome MV3 浏览器扩展** 协同组成。系统打通「货源采集 → AI 改图与多语言文案 → 多店精铺直连上架 → 订单履约打单 → 跨币种利润与广告归因 → MCP AI Agent 协作」全链路。

- **国际站（COM）**：[`https://ss-erp.com`](https://ss-erp.com)（官网 `/` · 工作台 `/dashboard`）
- **国内站（CN）**：[`https://ss-erp.cn`](https://ss-erp.cn)（官网 `/` · 工作台 `/dashboard`）

---

## 核心能力

### 1. 四平台精铺直连与防雷同上架
- 覆盖 **1688、淘宝、天猫、拼多多及 Ozon 竞品**多变体采集，内置 7 天本地类目缓存、自动合卡属性匹配（`8292`/`9048`）与按品类/性别感知的尺码及包装规则。
- 提供 **AI 套图 / AI 主图 + 翻译 / 仅翻译** 三模式、Canvas 分店防雷同指纹与角落水印，以及基于 `chrome.alarms` 的 **Service Worker 后台异步多店上架队列**。

### 2. 免抓包核价、选品雷达与国内物流点
- 内置「**已同步店铺实时表 → ERP 云端 6 档标准运费表 → 扩展内置参考表**」三级开箱核价体系，支持从 4 个卖家域名（`seller.ozon.ru` / `seller.ozonru.cn` / `seller.lotmi.cn` / `seller.lotmi-market.com`）一键直拉实时运费模板。
- 提供 Ozon 详情页嵌入式选品条、黑/绿标双价与 VAT 税后反算、1688 一键 Ozon 市场容量雷达及竞品中差评痛点背书。

### 3. 多店履约、真实利润归因与经营大脑
- 支持多店订单定时冷热分层同步、Webhook 实时推送、跨店合并 PDF 面单打印、拼多多/1688 采购单静默回填与全链路物流追踪。
- 支持 RUB/CNY 跨币种真实毛利与单品排行、Ozon Performance 广告计划/SKU 双维度 ROI 归因、亏本促销定时自动防守、SEO 真词一键体检优化，以及标准 **Streamable HTTP 远端 MCP Server**（`POST /api/mcp`）。

### 4. 零信任签名发布与轻量扩展打包
- 官网扩展采用 **Ed25519 外部离线签名 + REL-04 暗金丝雀 + 原子 CAS 切流**发布流程，确保任何线上版本均可验证与秒级回滚。
- 扩展包内置 `esbuild` 压缩与确定性 DEFLATE ZIP 归档，正式安装包体积控制在 **~1.10 MB**。

---

## 仓库架构

| 目录 | 角色 | 核心技术栈 |
|---|---|---|
| `apps/web/` | 官网、互动流墨认证页、多店运营与管理工作台 | Next.js 15 App Router · React · TypeScript · Tailwind CSS |
| `apps/server/` | API 网关、业务服务、Prisma 迁移与 BullMQ 独立 Worker | Fastify 5 · TypeScript · Prisma 6 · PostgreSQL 16 · Redis 7 |
| `packages/shared/` | 前后端共享 Zod Schema、错误码中文提示与公共类型 | TypeScript · Zod |
| `extensions/ss-erp/` | Chrome MV3 扩展（`lanes/jingpu/` 精铺通道、核价、采集与队列） | Manifest V3 · Vanilla ESM · Service Worker |
| `print-agent/` | 本地高速面单打印代理 | Node.js |
| `scripts/` | 扩展构建/压缩/验包、Ed25519 签名、REL-04 金丝雀、备份恢复与回归测试 | Node.js · Bash |
| `docker/` & `deploy/` | 容器构建定义、Nginx 配置与 systemd 服务单元模板 | Docker · Nginx · systemd |
| `.github/` | GitHub Actions 全量 6 项 CI、Issue/PR 模板与 Release 分类配置 | GitHub Actions |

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
| [`SECURITY.md`](SECURITY.md) | 安全基线、漏洞上报方式与受支持版本策略 |
| [`CHANGELOG.md`](CHANGELOG.md) | 线上已发布版本、对应 Commit/Tag 与变更历史 |
| [`docs/git-workflow.md`](docs/git-workflow.md) | Issue → Commit → PR → Tag 追溯规范与 4 场景线上紧急回滚 SOP |
| [`docs/README.md`](docs/README.md) | 项目文档总目录与 `scripts/` 分类速查 |
| [`docs/local-development.md`](docs/local-development.md) | 详细本地开发与调试指南 |
| [`docs/vps-deployment.md`](docs/vps-deployment.md) | CN / COM 双站 VPS 部署与切流说明 |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | 生产运维、数据库恢复与故障排查手册 |
| [`dev-docs/MODULE-MAP.md`](dev-docs/MODULE-MAP.md) | 核心模块结构速查图 |
| [`dev-docs/jingpu-lane.md`](dev-docs/jingpu-lane.md) | 精铺上架通道架构与边界设计 |
