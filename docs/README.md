# SS ERP 文档索引

优先阅读：

1. [项目总览](PROJECT-OVERVIEW.md)
2. [代码模块速查图 (MODULE-MAP)](../dev-docs/MODULE-MAP.md)
3. [版本变更与回滚记录 (CHANGELOG)](../CHANGELOG.md)
4. [Git 工作流、Issue 追溯与线上回滚 SOP](git-workflow.md)
5. [本地开发](local-development.md)
6. [运维手册 (RUNBOOK)](RUNBOOK.md)
7. [VPS 双站部署](vps-deployment.md)

常用脚本分类（`scripts/`）：

- **离线验收与包校验**：`jingpu-release-acceptance.mjs`（8 项总门禁）、`verify-extension-package.mjs`、`verify-extension-archive.mjs`
- **扩展打包与签名**：`build-extension-package.mjs`、`package-extension-package.mjs`、`package-extension-release.mjs`、`sign-extension-release.mjs`、`sign-extension-website-publication.mjs`
- **部署与双站运维**：`deploy.sh`、`backup-db.sh`、`verify-backup-restore.sh`、`verify-vps-deploy.sh`、`rel04-dark-canary.mjs`、`activate-extension-website-publication.mjs`
- **精铺通道与功能回归**：`jingpu-lane-boundary.test.mjs`、`jingpu-lane-browser-smoke.mjs`、`m1-*.test.mjs` ～ `m24-*.test.mjs`

专题文档：

- [本地离线 ERP](local-offline-erp.md)
- [PostgreSQL 慢查询](postgresql-slow-query.md)
- [Service 层指南](service-layer-guide.md)
- [前端通用组件](common-components-guide.md)
- [TanStack Query 指南](tanstack-query-guide.md)
- [扩展开发与整合计划](extension-development.md)
- [扩展 AI 图片工作台操作指南](extension-ai-image-workbench.md)
- [Git 工作流](git-workflow.md)
- [充值与支付](payment-recharge.md)
- [上线优化计划](LAUNCH-OPTIMIZATION-PLAN.md)
- [上线检查清单](launch-checklist.md)

运维验收手册：

- [AI 图片 Provider 单次付费 Sandbox 验收](runbooks/ai-image-provider-sandbox.md)
- [QA-02 单次付费请求审批记录](runbooks/ai-image-provider-sandbox-approval.md)
- [Ozon 来源商品 Sandbox 探针](runbooks/ozon-source-listing-sandbox.md)

归档文档：

- [历史文档归档](archive/)

归档目录用于保存阶段性分析、旧部署说明和问题修复记录。新开发文档优先补到专题文档或项目总览，不再放到项目根目录。
