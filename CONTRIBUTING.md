# 贡献指南 (Contributing Guide)

感谢参与 **松鼠跨境 ERP (SS ERP)** 的开发与维护。为保证每一次变更都**可追溯、可验证、可安全回滚**，请遵循以下规范。

---

## 1. 开发环境准备

- **Node.js**：`>= 22.23.4`
- **包管理器**：`pnpm@11.1.3`（仓库根目录 `packageManager` 已锁定）
- **基础服务**：PostgreSQL 16 + Redis 7（可运行 `pnpm db:up` 启动）

```bash
pnpm install
cp .env.example .env
pnpm db:up
pnpm db:migrate
pnpm dev
```

---

## 2. 标准协作流程（Issue → Branch → PR → Tag）

1. **先建单或关联 Issue**
   - 缺陷报告使用 `.github/ISSUE_TEMPLATE/bug_report.yml`（建议附带 `/ready` 中的线上 `gitCommit` 或扩展版本号）；
   - 功能建议或迭代任务使用 `.github/ISSUE_TEMPLATE/feature_request.yml`。
2. **基于主线分支开发**
   - 日常迭代主线：`feat/jingpu-lane`；短期专项改动也可从 `main` 或 `feat/jingpu-lane` 切出 `feat/<topic>` / `fix/<topic>`。
   - **禁止**直接向 `main` 推送未审核代码，**禁止**对公开分支执行 `git push --force`。
3. **修复 Bug 遵循 RED → GREEN**
   - 先编写能稳定复现问题的自动化测试（RED），定位根因后再实现修复并跑通（GREEN）。
4. **提交 Pull Request**
   - 按 `.github/PULL_REQUEST_TEMPLATE.md` 写明变更摘要、关联 `#Issue`、本地已验证项目及**明确的回滚方案**；
   - 必须等待 GitHub Actions CI 全部必过项（`typecheck`、`test`、`build` 及 `postgres-integration`、`security`）变绿后再合入 `main`。
5. **发版与打标**
   - 双站（CN / COM）正式发布切流后，为线上提交打带注释 Tag（如 `v1.0.530`），更新 `CHANGELOG.md` 并发布 GitHub Release。

---

## 3. 提交信息规范（Conventional Commits）

推荐格式：`<type>(<scope>): <简明摘要> (#Issue号)`

| Type | 用途 |
|---|---|
| `feat` | 新功能或业务能力增强 |
| `fix` | 缺陷修复 |
| `perf` | 性能或体积优化 |
| `refactor` | 不改变外部行为的代码重构 |
| `test` | 补充或修复自动化测试 |
| `docs` | 文档、注释或发布日志变更 |
| `ci` | GitHub Actions 或门禁脚本调整 |
| `chore` | 依赖维护、版本对齐等工程杂项 |

示例：

```text
fix(extension): prevent recursive stack overflow on 1688 image query URLs (#42)
perf(release): enable esbuild minification and deterministic DEFLATE ZIP (#45)
```

---

## 4. 关键工程边界与红线

- **精铺通道目录约束（`extensions/ss-erp/lanes/jingpu/`）**
  - 新功能统一写在 `lanes/jingpu/` 或复用的 `shared/ozon/`；
  - 单文件行数 ≤ 600 行（`workflow.js` ≤ 400 行），目录总行数 ≤ 8,000 行（由 `scripts/jingpu-lane-boundary.test.mjs` 强制门禁）；
  - 禁止程序模拟 `.click()`、禁止 `globalThis` 调试变量、禁止固定时长死等与超时强制解锁。
- **敏感信息零入库**
  - 严禁提交 `.env`、`*.pem` 私钥、API Key、Ozon/卖家后台 Cookie 或包含真实凭证的夹具；
  - 不得在未授权的情况下于自动化测试中调用外部付费生图接口或写入真实线上 Ozon 店铺。

---

## 5. 提交 PR 前本地检查清单

```bash
# 1. 格式与类型检查
pnpm --filter server exec prisma format --check
pnpm --filter server typecheck
pnpm --filter web typecheck

# 2. 受影响模块的单元测试
pnpm --filter server test
pnpm --filter web test

# 3. 扩展改动必跑边界与包校验
node --test scripts/jingpu-lane-boundary.test.mjs
node scripts/verify-extension-package.mjs extensions/ss-erp

# 4. 检查无多余空格或冲突标记
git diff --check
```

---

## 6. 线上回滚指引

出现线上回归时，禁止直接在生产服务器手改代码。请严格按照 [`docs/git-workflow.md`](docs/git-workflow.md) 第 3 节执行以下对应方案：

- **代码层回滚**：`git revert <bad_sha>` 后重新走标准发版；
- **VPS 应用秒级回退**：切换 `/opt/ss-erp/current` 软链至上一稳定 Release 目录并重启 systemd 服务；
- **官网扩展下载回退**：使用 `scripts/activate-extension-website-publication.mjs` 按已签名审批 SHA-256 原子切回上一版本；
- **数据库恢复**：按 `docs/RUNBOOK.md` 使用发版前经恢复演练认证的备份包还原。
