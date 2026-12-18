# Git 工作流、Issue 追溯与线上回滚规范

本文档定义 SS ERP 仓库的分支模型、提交规范、版本 Tag 体系以及线上故障时的标准回滚流程，确保**每一次变更都有 Issue / Commit / Tag 记录，任何版本都可安全追溯与回滚**。

---

## 1. 分支体系

| 分支 | 定位 | 约束 |
|---|---|---|
| `main` | 唯一正式主干与稳定基线 | 必须保持可构建、全量测试与 CI 通过；禁止 force push，禁止直接提交未验证代码 |
| `feat/jingpu-lane` | 日常迭代与精铺通道开发主线 | 按阶段提交、推送并触发 GitHub Actions CI；经双站实测验证后按需快进对齐 `main` |
| `release/main-candidate` | 生产发版预备分支 | 与双站（CN / COM）已验证上线的正式提交保持 `--ff-only` 同步 |
| `release/local-offline` | Windows 本地离线便携包分支 | 随正式版本同步，保证无 Redis 本地离线模式兼容 |
| `feat/*`、`fix/*` | 短期功能 / 热修分支（按需） | 关联对应 GitHub Issue，合入主线并打标后及时删除 |

> 历史参考分支如 `feat/extension-direct-unified`、`feat/local-category-ux-slim` 已归档为只读 Tag（`archive/*`），不再提交新代码。

---

## 2. Issue → Commit → PR → Tag 全链路追溯

### 2.1 先建 Issue（或关联已有 Issue）
- 发现故障或规划新需求时，使用 `.github/ISSUE_TEMPLATE/` 下的 **缺陷报告 (Bug Report)** 或 **需求建议 (Feature Request)** 模板建单；
- 故障单务必记下发现时的线上版本与 `gitCommit`（可访问 `https://ss-erp.com/ready` 或扩展 Popup 底部查看）。

### 2.2 提交信息规范（Conventional Commits + Issue 关联）
所有提交遵循 `<type>(<scope>): <中文或英文简明摘要> (#Issue号)`，例如：

```text
fix(extension): 防止 1688 图片 URL 查询参数触发递归爆栈 (#42)
feat(web): 统一主域路由并升级登录页互动流墨布局 (#38)
perf(release): 扩展打包启用 esbuild 压缩与确定性 DEFLATE ZIP (#45)
docs(repo): 补齐 Issue/PR 模板、回滚 SOP 与版本记录
```

常用 `type`：`feat`、`fix`、`perf`、`refactor`、`test`、`docs`、`ci`、`chore`。

**强制约束**：
- **修 Bug 必须先写能复现问题的测试（RED），再修复至通过（GREEN）**；
- 禁止 `git push --force` 改写公开历史；
- 严禁提交 `.env`、私钥（`*.pem`）、API Key、Cookie、本地临时日志与大体积产物。

### 2.3 PR 模板与合并记录
- 使用 `.github/PULL_REQUEST_TEMPLATE.md` 填写关联 Issue（`Fixes #xx` / `Closes #xx`）、影响范围、已跑测试以及**明确的回滚方案**；
- 保留完整线性提交历史（优先 fast-forward 或 merge commit，不做破坏性历史重写）。

### 2.4 发版必打带注释版本 Tag
每次双站（CN / COM）正式切流后，为该线上提交打带注释 Tag 并推送：

```bash
git tag -a v1.0.530 78c3ad1f -m "Release v1.0.530: 扩展打包压缩至 1.10 MB (DEFLATE + esbuild)"
git push origin v1.0.530
```

同步在 `CHANGELOG.md` 追加该版本号、日期、对应 Commit 与变更摘要。

---

## 3. 线上紧急回滚标准流程（SOP）

当线上出现 P0/P1 回归问题时，禁止直接在 VPS 上手改线上代码；按以下三种场景标准回滚：

### 场景 A：代码层无损撤销（推荐，保留完整历史审计）
1. 在 GitHub Issue 或 `CHANGELOG.md` 中定位引入问题的 Commit `<bad_sha>` 或上一稳定 Tag（如 `v1.0.529`）：
   ```bash
   git log --oneline -n 20
   git tag -l 'v1.0.*' --sort=-v:refname | head -n 10
   ```
2. 使用 `git revert` 生成一条新的回滚提交（严禁 `reset --hard` + `force push`）：
   ```bash
   git revert <bad_sha>
   # 若需整体回到上一稳定 Tag（保留历史）：
   # git revert --no-commit v1.0.529..HEAD && git commit -m "revert: rollback to v1.0.529 due to #<issue>"
   git push origin feat/jingpu-lane
   ```
3. 跑完门禁后走标准 `scripts/deploy.sh` 重新发布至 CN / COM。

### 场景 B：VPS 应用紧急秒级切回上一稳定 Release
两台生产服务器 `/opt/ss-erp/releases/` 保留最近 5 个已验证构建版本，若不涉及破坏性数据库迁移，可快速切回上一版本目录并重启服务：
```bash
# 查看当前与历史版本目录
readlink -f /opt/ss-erp/current
ls -lt /opt/ss-erp/releases

# 原子切换软链并重启服务（将 <PREV_COMMIT> 替换为上一稳定 commit）
ln -sfn /opt/ss-erp/releases/<PREV_COMMIT> /opt/ss-erp/current
systemctl restart ss-erp-api ss-erp-web ss-erp-worker
curl -fsS https://ss-erp.com/ready
```

### 场景 C：官网扩展下载指针回滚
官网公开下载由 `/var/lib/ss-erp-extension-publications/` 下的 Ed25519 签名审批指针原子控制，历史版本包与审批文件保留在 `/var/lib/ss-erp-extension-releases/` 与 `/var/lib/ss-erp-vps-evidence/`，可通过 `scripts/activate-extension-website-publication.mjs` 按目标审批 SHA-256 原子切回上一已签发版本。

### 场景 D：数据库备份恢复
每次 `scripts/deploy.sh` 上线前均在 `/var/backups/ss-erp/` 生成目标提交绑定的 `.sql.gz` 备份并通过 147/148 表无损恢复演练认证；如需回滚数据库，遵循 `docs/RUNBOOK.md` 数据库恢复章节操作。

---

## 4. 合并与推送前最低验证清单

```bash
# 后端类型检查与核心测试
pnpm --filter server typecheck
pnpm --filter server test

# 前端类型检查与生产构建
pnpm --filter web typecheck
pnpm --filter web build

# 扩展边界守卫与包校验
node --test scripts/jingpu-lane-boundary.test.mjs
node scripts/verify-extension-package.mjs extensions/ss-erp

# 正式双站发版前运行全量 8 项离线总门禁
pnpm release:jingpu:gate
```
