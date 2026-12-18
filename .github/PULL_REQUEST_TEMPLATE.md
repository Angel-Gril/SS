## 关联 Issue

- Closes #（填写对应的 GitHub Issue 编号，例如 `Closes #12`；如无单独 Issue 请说明背景）

## 变更类型

- [ ] `feat`: 新功能
- [ ] `fix`: 缺陷修复（已按 RED -> GREEN 补充复现测试）
- [ ] `perf`: 性能或包体积优化
- [ ] `refactor`: 代码重构（不改变对外行为）
- [ ] `docs` / `chore` / `ci`: 文档、配置或工程化改进

## 变更摘要与影响范围

- 涉及模块：
- 是否包含 Prisma 数据库迁移（是 / 否）：
- 是否需要同步调整生产 `.env.staging` 或发版扩展（是 / 否）：

## 实际运行的验证

- [ ] `pnpm --filter server typecheck` / `vitest`
- [ ] `pnpm --filter web typecheck` / `build`
- [ ] `node --test scripts/jingpu-lane-boundary.test.mjs`
- [ ] `pnpm verify:extension`
- [ ] 若改动 UI：已实景截图核对桌面端（1440px）与窄屏无溢出

## 回滚方案（必填）

- 如上线后出现异常，如何快速恢复：
  - 代码回滚：`git revert <merge_or_commit_sha>` 并重新部署
  - 线上紧急切回上一稳定版本 Tag：`v1.0.xxx`（参考 `docs/git-workflow.md` 紧急回滚章节）
  - 数据库兼容说明（无迁移 / 仅向后兼容变更）：
