// 精铺上架后台异步队列的前台辅助模块与弹窗视图（lanes/jingpu/upload-queue.js）：
//   - 与 background/service-worker.js 的 upload-queue-worker.js 共用存储键与 4 条队列消息；
//   - 在工作台顶栏显示「后台队列」角标与弹窗列表，支持立即复查、暂停/恢复、解锁重试、移除与清理已完成。
import { element } from './dom.js';

export const UPLOAD_QUEUE_KEY = 'ss-erp:jingpu:upload-queue:v1';

export const QUEUE_MESSAGES = Object.freeze({
  ENQUEUE: 'ss-erp:jingpu-upload-enqueue',
  READ: 'ss-erp:jingpu-upload-queue-read',
  TICK: 'ss-erp:jingpu-upload-queue-tick',
  ACTION: 'ss-erp:jingpu-upload-queue-action',
});

const ACTIVE_STATUSES = new Set(['queued', 'polling', 'syncing']);

const STATUS_LABEL = Object.freeze({
  queued: '排队中',
  polling: '查审核中',
  syncing: '同步 ERP',
  done: '已完成',
  paused: '已暂停',
  failed: '待处理',
});

export function activeQueueCount(snapshot) {
  const jobs = Array.isArray(snapshot?.jobs) ? snapshot.jobs : [];
  return jobs.filter((job) => ACTIVE_STATUSES.has(job?.status)).length;
}

export function formatQueueStatus(status) {
  return STATUS_LABEL[status] || String(status || '未知');
}

export function findQueueJob(snapshot, platform, productId) {
  const id = `${platform}:${productId}`;
  return (Array.isArray(snapshot?.jobs) ? snapshot.jobs : []).find((job) => job?.id === id) || null;
}

export function isJobActive(job) {
  return Boolean(job && ACTIVE_STATUSES.has(job.status));
}

/** 绑定工作台顶栏的「后台队列」按钮和模态列表。 */
export function createUploadQueueView({ ui, send, report }) {
  let lastSnapshot = { jobs: [], activeCount: 0, alarmActive: false };

  function render(snapshot) {
    lastSnapshot = snapshot || { jobs: [], activeCount: 0, alarmActive: false };
    const jobs = Array.isArray(lastSnapshot.jobs) ? [...lastSnapshot.jobs].reverse() : [];
    const active = activeQueueCount(lastSnapshot);
    if (ui.badge) {
      ui.badge.hidden = active === 0;
      ui.badge.textContent = active > 0 ? String(active) : '';
    }
    if (ui.summary) {
      const done = jobs.filter((j) => j.status === 'done').length;
      const paused = jobs.filter((j) => j.status === 'paused' || j.status === 'failed').length;
      ui.summary.textContent = jobs.length
        ? `共 ${jobs.length} 个商品：进行中 ${active} · 已完成 ${done}${paused ? ` · 暂停/待处理 ${paused}` : ''}（关闭 1688 标签页后后台仍自动每 30 秒复查）。`
        : '暂无后台上架任务。确认上架到 Ozon 后会自动移交到这里排队复查。';
    }
    if (ui.clearDone) {
      ui.clearDone.disabled = !jobs.some((j) => j.status === 'done');
    }
    if (ui.tickNow) {
      ui.tickNow.disabled = active === 0;
    }
    if (!ui.list) return;
    if (!jobs.length) {
      ui.list.replaceChildren(element('li', { className: 'jingpu-queue-empty', textContent: '队列为空' }));
      return;
    }
    ui.list.replaceChildren(...jobs.map((job) => {
      const actions = [];
      if (ACTIVE_STATUSES.has(job.status)) {
        actions.push(element('button', { type: 'button', className: 'jingpu-ghost', 'data-q-action': 'pause', 'data-q-id': job.id, textContent: '暂停' }));
      } else if (job.status === 'paused' || job.status === 'failed') {
        actions.push(element('button', { type: 'button', className: 'jingpu-ghost', 'data-q-action': 'resume', 'data-q-id': job.id, textContent: '继续' }));
        actions.push(element('button', { type: 'button', className: 'jingpu-ghost', 'data-q-action': 'unlockAndRetry', 'data-q-id': job.id, textContent: '解锁重试' }));
      }
      actions.push(element('button', { type: 'button', className: 'jingpu-ghost', 'data-q-action': 'remove', 'data-q-id': job.id, textContent: '移除' }));

      return element('li', { className: `jingpu-queue-item is-${job.status}` }, [
        element('div', { className: 'jingpu-queue-top' }, [
          element('strong', { textContent: job.title || `#${job.productId}` }),
          element('span', { className: 'jingpu-queue-pill', textContent: formatQueueStatus(job.status) }),
        ]),
        element('div', { className: 'jingpu-queue-meta' }, [
          element('span', { textContent: `${job.platform} #${job.productId}` }),
          element('span', { textContent: `店铺：${job.storeLabel || job.clientId}` }),
          element('span', { textContent: `货号：${job.offersDone || 0}/${job.offersTotal || 0}` }),
        ]),
        element('p', { className: 'jingpu-queue-msg', textContent: job.lastMessage || '' }),
        element('div', { className: 'jingpu-queue-ops' }, actions),
      ]);
    }));
  }

  async function refresh() {
    try {
      const snapshot = await send(QUEUE_MESSAGES.READ, {});
      render(snapshot);
      return snapshot;
    } catch (error) {
      report(String(error?.message || error).slice(0, 200));
      return lastSnapshot;
    }
  }

  if (ui.btn && ui.dialog) {
    ui.btn.addEventListener('click', () => {
      ui.dialog.showModal();
      refresh();
    });
  }
  if (ui.close && ui.dialog) {
    ui.close.addEventListener('click', () => ui.dialog.close());
  }
  if (ui.tickNow) {
    ui.tickNow.addEventListener('click', async () => {
      ui.tickNow.disabled = true;
      try {
        const snapshot = await send(QUEUE_MESSAGES.TICK, { reason: 'manual' });
        render(snapshot);
        report('已完成一轮后台审核复查。');
      } catch (error) {
        report(String(error?.message || error).slice(0, 200));
      } finally {
        ui.tickNow.disabled = activeQueueCount(lastSnapshot) === 0;
      }
    });
  }
  if (ui.clearDone) {
    ui.clearDone.addEventListener('click', async () => {
      try {
        render(await send(QUEUE_MESSAGES.ACTION, { action: 'clearDone' }));
      } catch (error) {
        report(String(error?.message || error).slice(0, 200));
      }
    });
  }
  if (ui.list) {
    ui.list.addEventListener('click', async (event) => {
      const button = event.target?.closest?.('button[data-q-action]');
      if (!button) return;
      const action = button.getAttribute('data-q-action');
      const id = button.getAttribute('data-q-id');
      try {
        render(await send(QUEUE_MESSAGES.ACTION, { action, id }));
      } catch (error) {
        report(String(error?.message || error).slice(0, 200));
      }
    });
  }

  return Object.freeze({
    render,
    refresh,
    getSnapshot: () => lastSnapshot,
  });
}
