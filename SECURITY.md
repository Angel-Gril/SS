# 安全策略 (Security Policy)

## 受支持版本

以下分支与版本持续接收安全补丁与依赖漏洞修复：

| 分支 / 版本 | 安全维护状态 | 说明 |
|---|---|---|
| `main` | 支持 | 正式稳定主干，启用全量 6 项 CI 与生产依赖漏洞阻断 |
| `v1.0.530`（最新正式版） | 支持 | CN（`ss-erp.cn`）与 COM（`ss-erp.com`）现役线上版本 |
| 历史旧版本（`< v1.0.530`） | 不再单独回溯 | 请直接升级至最新稳定版本或按回滚 SOP 切换 |

---

## 报告安全漏洞

如发现潜在安全隐患（认证绕过、越权访问、密钥泄露、供应链风险、扩展消息权限逃逸等）：

1. **请勿直接提交公开 Issue**，避免漏洞细节在修复前暴露；
2. 请优先通过本仓库 GitHub **Security → Advisories → Report a vulnerability** 提交私密安全报告，或联系仓库维护者；
3. 报告时请尽量包含复现步骤、影响范围（Web / Server / Extension / 部署脚本）以及复现所用的版本或 `gitCommit`。

---

## 仓库安全基线

本项目在代码、CI 与生产发布链路中强制执行以下安全控制：

- **依赖漏洞门禁**：GitHub Actions `security` 任务对生产依赖运行阻断式 `pnpm audit --audit-level=high --prod`。
- **供应链锁定**：`.github/workflows/ci.yml` 中所有第三方 GitHub Action 均锁定至不可变 40 位 Commit SHA，且默认仅授予最小权限 `contents: read`。
- **零信任扩展分发**：Chrome 扩展正式安装包在离线环境使用本机 Ed25519 私钥签发，经 REL-04 暗金丝雀校验与原子 CAS 指针切流；ZIP 解压与验包端均强制执行 `maxOutputLength` 与 CRC-32 校验防范归档炸弹。
- **凭证隔离**：私钥、`.env`、Ozon API Key、设备令牌与告警 Webhook URL 均禁止进入代码仓库；服务端敏感配置统一加密存储。
