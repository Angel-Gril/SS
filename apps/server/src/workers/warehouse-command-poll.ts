import { prisma } from '../lib/prisma.js';
import { registerTimer } from '../lib/worker-registry.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient, OzonApiError } from '../services/ozon-client.js';
import { createNotification } from '../routes/notification.js';

const POLL_INTERVAL_MS = 10_000;
export const WAREHOUSE_COMMAND_POLL_TIMEOUT_MS = 24 * 3600 * 1000;
export const WAREHOUSE_COMMAND_ACCEPTED_TIMEOUT_MS = 15 * 60 * 1000;

let timer: NodeJS.Timeout | null = null;

export function startWarehouseCommandPollWorker() {
  if (timer) return;
  const tick = async () => {
    try {
      await pollOnce();
    } catch (err) {
      console.error('[WarehouseCommandPoll] tick failed:', err);
    } finally {
      timer = setTimeout(tick, POLL_INTERVAL_MS);
    }
  };
  timer = setTimeout(tick, POLL_INTERVAL_MS);
  registerTimer(stopWarehouseCommandPollWorker);
  console.log(`[WarehouseCommandPoll] started, interval ${POLL_INTERVAL_MS}ms`);
}

export function stopWarehouseCommandPollWorker() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

export async function pollOnce() {
  const active = await prisma.warehouseUpdateCommand.findMany({
    where: { status: { in: ['running', 'accepted'] } },
    include: { template: true },
  });

  const nowMs = Date.now();
  for (const cmd of active) {
    try {
      const startedAtMs = (cmd.acceptedAt ?? cmd.createdAt)?.getTime?.() ?? nowMs;
      const opId = String(cmd.operationId ?? '').trim();

      // 恢复因进程崩溃滞留在 accepted、或异常进入 running 但缺少 operationId 的指令（绝不盲目重发外部写操作）
      if (cmd.status === 'accepted' || !opId) {
        const threshold = cmd.status === 'accepted' ? WAREHOUSE_COMMAND_ACCEPTED_TIMEOUT_MS : WAREHOUSE_COMMAND_POLL_TIMEOUT_MS;
        if (nowMs - startedAtMs >= threshold) {
          await prisma.warehouseUpdateCommand.updateMany({
            where: { id: cmd.id, status: cmd.status },
            data: {
              status: 'failed',
              errorMessage: '指令提交状态异常或缺少 OZON operationId，已中止自动等待，请前往 OZON 后台核对仓库状态',
              finishedAt: new Date(),
            },
          });
        }
        continue;
      }

      const shop = await prisma.shop.findUnique({
        where: { id: cmd.shopId },
        include: { user: true },
      });
      if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
        await prisma.warehouseUpdateCommand.updateMany({
          where: { id: cmd.id, status: 'running', operationId: opId },
          data: {
            status: 'failed',
            errorMessage: '关联店铺不存在或已清除 OZON 凭证，停止轮询',
            finishedAt: new Date(),
          },
        });
        continue;
      }

      if (nowMs - startedAtMs >= WAREHOUSE_COMMAND_POLL_TIMEOUT_MS) {
        const timeoutMsg = '轮询超时（超过 24 小时未收到 OZON 终态回执），请前往 OZON 后台核对仓库状态';
        const timedOut = await prisma.warehouseUpdateCommand.updateMany({
          where: { id: cmd.id, status: 'running', operationId: opId },
          data: {
            status: 'failed',
            errorMessage: timeoutMsg,
            finishedAt: new Date(),
          },
        });
        if (timedOut.count === 1) {
          await createNotification(shop.userId, {
            type: 'warehouse_update',
            title: '仓库更新轮询超时',
            content: `店铺「${shop.name}」的仓库更新指令超时未返回终态，请登录 OZON 核对`,
            link: `/warehouse-commands/${cmd.id}`,
          }).catch(() => {});
        }
        continue;
      }

      let apiKey: string;
      try {
        apiKey = decrypt(shop.apiKeyEncrypted);
      } catch (decErr: any) {
        await prisma.warehouseUpdateCommand.updateMany({
          where: { id: cmd.id, status: 'running', operationId: opId },
          data: {
            status: 'failed',
            errorMessage: `店铺 OZON 凭证解密失败，已中止轮询：${decErr?.message || 'decrypt error'}`,
            finishedAt: new Date(),
          },
        });
        continue;
      }

      const client = new OzonClient({
        clientId: shop.clientId,
        apiKey,
      });

      const status = await client.getOperationStatus(opId);
      const normalized = (status.status || '').toLowerCase();

      if (normalized === 'success' || normalized === 'completed') {
        const won = await prisma.warehouseUpdateCommand.updateMany({
          where: { id: cmd.id, status: 'running', operationId: opId },
          data: { status: 'success', result: status as any, finishedAt: new Date() },
        });
        if (won.count === 1) {
          await createNotification(shop.userId, {
            type: 'warehouse_update',
            title: '仓库更新成功',
            content: `店铺「${shop.name}」已切换为「${cmd.template.name}」`,
            link: `/warehouse-commands/${cmd.id}`,
          }).catch(() => {});
        }
      } else if (normalized === 'failed' || normalized === 'error') {
        const errMsg = status.error || (status.errors?.[0]?.description ?? 'OZON 操作失败');
        const won = await prisma.warehouseUpdateCommand.updateMany({
          where: { id: cmd.id, status: 'running', operationId: opId },
          data: {
            status: 'failed',
            errorMessage: errMsg,
            result: status as any,
            finishedAt: new Date(),
          },
        });
        if (won.count === 1) {
          await createNotification(shop.userId, {
            type: 'warehouse_update',
            title: '仓库更新失败',
            content: `店铺「${shop.name}」切换失败：${errMsg}`,
            link: `/warehouse-commands/${cmd.id}`,
          }).catch(() => {});
        }
      }
    } catch (err) {
      const msg = err instanceof OzonApiError ? err.message : err instanceof Error ? err.message : '轮询错误';
      console.error(`[WarehouseCommandPoll] cmd ${cmd.id} poll error:`, msg);
    }
  }
}
