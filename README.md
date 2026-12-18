# 松鼠跨境 ERP (SS ERP)

面向 **OZON 跨境多店卖家**的一体化运营 ERP 与 Chrome 浏览器扩展套件，覆盖 **1688 / 淘宝 / 天猫 / 拼多多 / Ozon 货源精铺直连、AI 改图与防雷同水印、免抓包物流核价、多店订单合并打单、跨币种真实利润精算、促销自动防守、广告 ROI 归因及 MCP AI Agent 开放能力**。

- 国际主站（COM）：`https://ss-erp.com`（工作台 `/dashboard`，官网 `/`）
- 国内主站（CN）：`https://ss-erp.cn`（工作台 `/dashboard`，官网 `/`）

---

## 核心文档导航

- [文档总索引](docs/README.md) · [项目总览](docs/PROJECT-OVERVIEW.md) · [模块速查图](dev-docs/MODULE-MAP.md)
- [版本变更与回滚记录 (CHANGELOG)](CHANGELOG.md)
- [Git 工作流、Issue 追溯与线上回滚 SOP](docs/git-workflow.md)
- [本地开发指南](docs/local-development.md) · [VPS 双站部署](docs/vps-deployment.md) · [运维手册 (RUNBOOK)](docs/RUNBOOK.md)
- [精铺上架通道设计文档](dev-docs/jingpu-lane.md)

---

## 核心能力

1. **四平台精铺直连与防雷同上架**（`extensions/ss-erp/lanes/jingpu/`）
   - 支持 1688、淘宝、天猫、拼多多及 Ozon 竞品多变体采集、类目 7 天本地缓存推荐、自动匹配 `8292`/`9048` 合卡属性与尺码/包装规则；
   - 支持 AI 套图 / AI 主图 + 翻译 / 仅翻译三模式、Canvas 店铺防雷同指纹与角落水印、Service Worker 后台异步多店上架队列。
2. **免手抓 HAR 核价与国内物流点**
   - 扩展内置「店铺实时表 → ERP 云端 6 档标准运费表 → 扩展内置参考表」三级自动核价，并支持从已登录 4 域卖家后台（`seller.ozon.ru` / `seller.ozonru.cn` / `seller.lotmi.cn` / `seller.lotmi-market.com`）一键直拉实时运费；
   - 集成 Ozon 详情页嵌入式选品条、黑/绿标双价反推、VAT 税后反算、1688 市场容量雷达与竞品差评痛点背书。
3. **多店运营、履约与经营大脑**（`apps/web/` + `apps/server/`）
   - 多店订单实时增量同步、Webhook 秒级直拉、跨店合并 PDF 面单、拼多多/1688 采购单静默回填与国内物流轨迹；
   - 跨币种（RUB / CNY）月度与单品真实毛利核算、Ozon Performance 广告计划与 SKU 维度 ROI 归因、定时促销亏本自动防守、智能经营诊断与 SEO 真词一键优化；
   - 标准 Streamable HTTP 远端 MCP Server（`POST /api/mcp`），支持 Claude Code / Cursor / Codex 等 AI Agent 安全协作。
4. **零信任签名扩展分发与轻量压缩**
   - Ed25519 外部离线签名 + REL-04 暗金丝雀 + 原子 CAS 官网切流；
   - 基于快照可定位 `esbuild` 压缩与确定性 DEFLATE ZIP，官方扩展安装包体积约 **1.10 MB**。

---

## 技术栈

- **前端**：Next.js 15 App Router、React、TypeScript、Tailwind CSS
- **后端**：Fastify、TypeScript、Prisma ORM、BullMQ 独立 Worker
- **数据与存储**：PostgreSQL 16、Redis 7、Cloudflare R2 / 阿里云 OSS
- **浏览器扩展**：Chrome Manifest V3（`extensions/ss-erp/`）

---

## 快速开始

```bash
pnpm install
cp .env.example .env

pnpm db:up
pnpm db:migrate
pnpm db:seed

pnpm dev
```

本地默认访问地址：
- Web：`http://localhost:3000`（官网 `/`、登录 `/login`、工作台 `/dashboard`）
- API：`http://localhost:3001`（健康探针 `/ready`）
- Prisma Studio：`pnpm db:studio`

---

## 常用验证命令

```bash
# 类型检查与测试
pnpm --filter server typecheck
pnpm --filter server test
pnpm --filter web typecheck
pnpm --filter web build

# 扩展边界守卫与包校验
node --test scripts/jingpu-lane-boundary.test.mjs
node scripts/verify-extension-package.mjs extensions/ss-erp

# 正式发版前全量 8 项离线总门禁
pnpm release:jingpu:gate
```

---

## 项目结构

```text
apps/web/           Next.js 前端（官网、互动流墨认证页、多店运营与管理工作台）
apps/server/        Fastify API、Prisma Schema/迁移、BullMQ 后台同步与告警 Worker
packages/shared/    前后端共享 Zod Schema、错误提示与类型定义
extensions/ss-erp/  Chrome MV3 扩展（lanes/jingpu 精铺通道、核价、采集与后台队列）
print-agent/        面单打印代理
scripts/            打包、Ed25519 签名、REL-04 金丝雀、部署备份与回归测试脚本
deploy/             systemd 生产服务单元模板
docker/             Docker 与 Nginx 部署配置
.github/            GitHub Actions CI、Issue 模板与 PR 审核/回滚模板
docs/ & dev-docs/   用户/运维手册、架构文档、模块索引与历史归档
```

---

## 问题反馈与版本回滚

- 提交缺陷或需求请使用 GitHub Issues 模板（[`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE/)），提交代码与 PR 请关联 `#Issue` 编号；
- 线上版本与对应 Git Tag / Commit 见 [`CHANGELOG.md`](CHANGELOG.md)，紧急回滚操作见 [`docs/git-workflow.md`](docs/git-workflow.md)。
