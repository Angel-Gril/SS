# 本机平台只读同步

本分支提供一个 ERP 主账号对应一个受限读取配置。该功能只用于本机对账和确认接口结果，不会写回平台或 ERP 库存。请先取得指定店铺读取权限，在隔离本机环境完成预检。不要使用生产数据库验收。

## 启用范围

- API 和所用 Worker 必须是 RUNTIME_MODE=local、REDIS_DISABLED=0，指向同一个 Redis。
- API 读取 MARKET_READ_SYNC_ENABLED=1 及 MARKET_READ_SYNC_FILE。文件放在仓库外、服务账号可读且 Web 不能访问的位置。使用本机绝对路径，不使用 UNC 路径。文件最长 32 KiB。
- 核对 ownerUserId 是 ERP 已启用主账号的 User.id。不是登录手机号、昵称或平台的卖家号。浏览器不会提交凭据、平台环境、查询条件或仓库值。
- MARKET_READ_SYNC_AUTOMATIC 默认 0。只有在认可定时读取并启动相应 Worker 后设为 1。API-only 进程不能自行启用后台任务。启动后首次检查约 10 秒，之后每分钟检查是否满足配置间隔。两次读之间至少间隔 15 分钟。
- 修改配置范围或轮换凭据后，从新的当前配置生成快照。旧结果不继续显示，历史会到期清理。Redis 可访问性和持久性由本机部署控制。

## 配置示例
工作区入口为 /noon/sync。需要已有 NOON_API_MODE=live-readonly，且 NOON_OWNER_USER_ID 与 ownerUserId 一致。服务账号路径按 [Noon 官方配置](noon-market-api-research.md)设置。只支持指定的 1–20 个 SKU，没有默认全量。价格按市场使用 AED、SAR、EGP。选单仓库存时把 source 改成 {"action":"warehouseStock","warehouse":"YOUR-WAREHOUSE","skus":["YOUR-SKU"]}。

```json
{"ownerUserId":"YOUR_ERP_OWNER_ID","platform":"noon","intervalMinutes":60,"source":{"action":"prices","market":"ae","skus":["YOUR-SKU"]}}
```
## 验收与保留规则

打开本分支的同步工作区。查看快照只读 ERP Redis，不发平台请求。点「立即读取」后，服务端校验主账号和本机权限，人工与后台读取共享同一平台及账号的限频租约。服务端在保存前重新核对配置、凭据和状态。当前配置或账号变化时丢弃在途结果。

最多保存最近 10 次尝试、最近一次结果和最近一次完整快照，数据保留 7 天。失败不覆盖快照。部分读取单独显示，漏报显示未知，明示 0 单独保留。完成只代表本次配置的范围，无全店覆盖承诺。快照只保存商品、报价或仓库的展示字段，无凭据、客户资料或分页令牌。

测试使用本地 PostgreSQL 和 Redis、合成主账号与模拟平台响应。从空快照到完整读取、部分结果、限流、冷却、账号切换、凭据轮换、自动关闭和定时重试均有独立验收。尚无真实店铺联调证据。
