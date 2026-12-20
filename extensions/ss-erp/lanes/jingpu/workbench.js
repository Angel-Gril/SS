// 精铺上架页面（lanes/jingpu/workbench.html，方案 1 宽屏磨砂分栏工作台）：
//   - 固定顶栏：店铺下拉切换 + 4 步聚焦进度条 + 查看过程/设置弹窗 + 收起；
//   - 中间主工作区：按当前步骤动态聚焦（准备与图片模式 → 选 SKU / 选类目 → 实时文案与出图缩略图 → 审核左表右图同屏 → 上架完成）；
//   - 固定底栏：一句话状态 + 唯一主按钮（开始 / 继续）与放弃本次运行；
//   - 界面只负责显示状态和接收人工确认，流程仍由 workflow.js 驱动，状态存在 chrome.storage.local。
import { createCategoryView } from './category-view.js';
import { CAPTURE_MESSAGE, PAGE_INFO_MESSAGE, isAllowedSourceOrigin, parseSourcePage } from './collect.js';
import { createHandlers } from './handlers.js';
import { DEFAULT_SHARED_COUNT, IMAGE_MODES, readImagePreferences, writeImagePreferences } from './image-mode.js';
import { createMessenger } from './messages.js';
import { canRetryVision, createFleetDialog } from '../../shared/ozon/fleet-ui.js';
import { enhanceCustomSelects } from '../../shared/ozon/custom-select.js';
import {
  createSkuTable, defaultReviewPayload, describeResult,
  renderDoneCard, renderImageMode, renderProgressCard, renderStages, renderStepper,
} from '../../shared/ozon/workbench-render.js';
import { allowedImagesOf, canAutoAcceptReview } from './review.js';
import { createReviewView } from './review-view.js';
import { createRunStore, runKey } from './run-store.js';
import { createSettingsView } from './settings-view.js';
import { STAGES, STAGE_STATUS } from './stages.js';
import { activeStoreOf, readStoreState } from './stores.js';
import { canAutoContinueUpload } from './upload.js';
import { QUEUE_MESSAGES, UPLOAD_QUEUE_KEY, createUploadQueueView, findQueueJob, isJobActive } from './upload-queue.js';
import { createWorkflow } from './workflow.js';

const AUTO_PUBLISH_KEY = 'ss-erp:jingpu:auto-publish:v1';
const $ = (id) => document.getElementById(id);

const ui = {
  close: $('jingpu-close'), product: $('jingpu-product'), notice: $('jingpu-notice'), stages: $('jingpu-stages'),
  stepper: $('jingpu-stepper'), start: $('jingpu-start'), abandon: $('jingpu-abandon'), autoPoll: $('jingpu-auto-poll'),
  intro: $('jingpu-intro'), imageMode: $('jingpu-image-mode'), autoPublish: $('jingpu-auto-publish'),
  sharedCountWrap: $('jingpu-shared-count-wrap'), sharedCount: $('jingpu-shared-count'),
  imageTemplateWrap: $('jingpu-template-wrap'), imageTemplate: $('jingpu-image-template'), customPrompt: $('jingpu-custom-prompt'),
  sku: $('jingpu-sku'), skuAll: $('jingpu-sku-all'), skuRows: $('jingpu-sku-rows'), skuConfirm: $('jingpu-sku-confirm'),
  skuBulkWrap: $('jingpu-sku-bulk-wrap'), skuBulkPrice: $('jingpu-sku-bulk-price'), skuBulkApply: $('jingpu-sku-bulk-apply'),
  progress: $('jingpu-progress'), progressTitle: $('jingpu-progress-title'), progressDetail: $('jingpu-progress-detail'),
  progressMore: $('jingpu-progress-more'), progressMoreText: $('jingpu-progress-more-text'),
  progressThumbs: $('jingpu-progress-thumbs'),
  done: $('jingpu-done'), doneSummary: $('jingpu-done-summary'), doneList: $('jingpu-done-list'),
  processBtn: $('jingpu-process-btn'), processDialog: $('jingpu-process-dialog'), processClose: $('jingpu-process-close'),
  retryVision: $('jingpu-retry-vision'),
  fleet: { openBtn: $('jingpu-review-fleet'), dialog: $('jingpu-fleet-dialog'), closeBtn: $('jingpu-fleet-close'), submitBtn: $('jingpu-fleet-submit'), statusEl: $('jingpu-fleet-status'), body: $('jingpu-fleet-body') },
  settingsBtn: $('jingpu-settings-btn'), settingsDialog: $('jingpu-settings-dialog'), settingsClose: $('jingpu-settings-close'),
  queue: {
    btn: $('jingpu-queue-btn'), badge: $('jingpu-queue-badge'), dialog: $('jingpu-queue-dialog'),
    summary: $('jingpu-queue-summary'), tickNow: $('jingpu-queue-tick'), clearDone: $('jingpu-queue-clear-done'),
    close: $('jingpu-queue-close'), list: $('jingpu-queue-list'),
  },
  category: {
    section: $('jingpu-category'), empty: $('jingpu-category-empty'), candidates: $('jingpu-category-candidates'),
    form: $('jingpu-category-search'), query: $('jingpu-category-query'), found: $('jingpu-category-found'),
    refresh: $('jingpu-category-refresh'), confirm: $('jingpu-category-confirm'),
  },
  review: {
    section: $('jingpu-review'), summary: $('jingpu-review-summary'), issues: $('jingpu-review-issues'),
    issuesBox: $('jingpu-review-issues-box'), issuesTitle: $('jingpu-review-issues-title'),
    editor: $('jingpu-review-editor'), gallery: $('jingpu-review-gallery'),
    stock: $('jingpu-review-stock'), warehouse: $('jingpu-review-warehouse'),
    mergeMode: $('jingpu-review-merge-mode'), mergeName: $('jingpu-review-merge-name'), dialog: $('jingpu-review-text'),
    dialogTitle: $('jingpu-review-text-title'), dialogValue: $('jingpu-review-text-value'), dialogSave: $('jingpu-review-text-save'),
    confirm: $('jingpu-review-confirm'), exportBtn: $('jingpu-review-export'), reprefixBtn: $('jingpu-review-reprefix'),
  },
  settings: {
    section: $('jingpu-settings'), erp: $('jingpu-settings-erp'), erpLink: $('jingpu-erp-connect-link'),
    erpRefresh: $('jingpu-erp-refresh'), ozon: $('jingpu-settings-ozon'), aliyun: $('jingpu-settings-aliyun'),
    image: $('jingpu-settings-image'), pricing: $('jingpu-settings-pricing'), badge: $('jingpu-settings-badge'),
    storePicker: $('jingpu-store-picker'), storeList: $('jingpu-store-list'),
    configExport: $('jingpu-config-export'), configRestore: $('jingpu-config-restore'),
  },
};

const setNotice = (text) => { ui.notice.textContent = text; };
const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 300);

async function askPage(type) {
  const tab = await chrome.tabs.getCurrent();
  if (!tab) throw new Error('找不到本页所在的标签页');
  const response = await chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 });
  if (!response || response.ok !== true) throw new Error(String(response?.error || '商品页没有回应').slice(0, 300));
  return response;
}

const localArea = Object.freeze({
  get: async (key) => (await chrome.storage.local.get(key))[key],
  set: (key, value) => chrome.storage.local.set({ [key]: value }),
  getAll: () => chrome.storage.local.get(null),
  remove: (keys) => chrome.storage.local.remove(keys),
});

const skuTable = createSkuTable({ ui, setNotice });
let currentImageMode = IMAGE_MODES.AI_SUITE;
let currentSharedCount = DEFAULT_SHARED_COUNT;
let currentProductQueued = false;
let autoPublishEnabled = false;
let autoSubmittedReviewAttempt = 0;

function render(record) {
  renderStages(ui.stages, record);
  renderStepper(ui.stepper, record);
  const locked = Boolean(record?.lock);
  const started = STAGES.some(({ id }) => (record?.stages[id].status || STAGE_STATUS.PENDING) !== STAGE_STATUS.PENDING);
  ui.intro.hidden = started;
  renderImageMode(ui, currentImageMode, currentSharedCount, locked);
  const syncSkipped = !locked && record?.stages?.upload?.status === STAGE_STATUS.DONE
    && record?.stages?.sync?.status === STAGE_STATUS.SKIPPED;
  ui.start.disabled = locked;
  ui.start.textContent = locked ? '运行中…' : syncSkipped ? '重试同步 ERP' : started ? '继续' : '开始';
  ui.abandon.hidden = !locked;
  if (ui.retryVision) ui.retryVision.hidden = !canRetryVision(record);
  const pollable = canAutoContinueUpload(record);
  ui.autoPoll.hidden = !pollable && !currentProductQueued;
  ui.autoPoll.textContent = currentProductQueued ? '立即复查后台队列' : '移交后台自动复查';
  skuTable.render(record);
  renderProgressCard(ui, record, currentProductQueued);
  renderDoneCard(ui, record);
}

async function main() {
  let settingsView = null;
  ui.processBtn.addEventListener('click', () => ui.processDialog.showModal());
  ui.processClose.addEventListener('click', () => ui.processDialog.close());
  ui.settingsBtn.addEventListener('click', () => { settingsView?.refreshErp?.(); ui.settingsDialog.showModal(); });
  ui.settingsClose.addEventListener('click', () => ui.settingsDialog.close());

  const parentOrigin = location.ancestorOrigins?.[0] || '';
  const embedded = window.parent !== window && isAllowedSourceOrigin(parentOrigin);
  if (!embedded) {
    ui.close.hidden = true;
    ui.settingsBtn.hidden = true;
    if (ui.settings.storePicker) ui.settings.storePicker.hidden = true;
    ui.intro.hidden = true;
    setNotice('请在 1688 商品页上（或淘宝/天猫/拼多多商品页）点「精铺上架」打开本页。');
    return;
  }
  ui.close.addEventListener('click', () => { window.parent.postMessage({ type: 'ss-erp:jingpu-close' }, parentOrigin); });

  const sourceInfo = parseSourcePage((await askPage(PAGE_INFO_MESSAGE)).pageUrl);
  if (!sourceInfo) throw new Error('这个页面不是支持的货源商品页');
  const { platform: PLATFORM, productId } = sourceInfo;
  const product = { platform: PLATFORM, productId };
  ui.product.textContent = `${sourceInfo.label} #${productId}`;

  const prefs = await readImagePreferences(localArea);
  currentImageMode = prefs.mode;
  currentSharedCount = prefs.sharedCount;
  if (ui.imageTemplate) {
    ui.imageTemplate.value = prefs.imageTemplate || 'auto';
    ui.imageTemplate.addEventListener('change', () => {
      writeImagePreferences(localArea, { imageTemplate: ui.imageTemplate.value }).catch((error) => setNotice(errorText(error)));
    });
  }
  if (ui.customPrompt) {
    ui.customPrompt.value = prefs.customPrompt || '';
    ui.customPrompt.addEventListener('change', () => {
      writeImagePreferences(localArea, { customPrompt: ui.customPrompt.value }).catch((error) => setNotice(errorText(error)));
    });
  }
  if (ui.autoPublish) {
    autoPublishEnabled = Boolean(await localArea.get(AUTO_PUBLISH_KEY));
    ui.autoPublish.checked = autoPublishEnabled;
    ui.autoPublish.addEventListener('change', () => {
      autoPublishEnabled = Boolean(ui.autoPublish.checked);
      localArea.set(AUTO_PUBLISH_KEY, autoPublishEnabled).catch((error) => setNotice(errorText(error)));
    });
  }
  ui.imageMode.addEventListener('change', (event) => {
    if (event.target?.name !== 'jingpu-image-mode') return;
    writeImagePreferences(localArea, { mode: event.target.value }).then((next) => {
      currentImageMode = next.mode;
      currentSharedCount = next.sharedCount;
      renderImageMode(ui, currentImageMode, currentSharedCount, false);
    }).catch((error) => setNotice(errorText(error)));
  });
  ui.sharedCount.addEventListener('change', (event) => {
    if (event.target?.name !== 'jingpu-shared-count') return;
    writeImagePreferences(localArea, { sharedCount: Number(event.target.value) }).then((next) => {
      currentSharedCount = next.sharedCount;
    }).catch((error) => setNotice(errorText(error)));
  });

  const store = createRunStore({ storage: localArea, exclusive: (name, task) => navigator.locks.request(name, task) });
  const { send } = createMessenger({ sendMessage: (message) => chrome.runtime.sendMessage(message) });
  settingsView = createSettingsView({
    ui: ui.settings,
    send,
    storage: localArea,
    onStoreChange: (active) => setNotice(`已切换到店铺：${active.label}（${active.clientId}）`),
    onOpenSettings: () => { settingsView?.refreshErp?.(); ui.settingsDialog.showModal(); },
  });
  settingsView.load().catch((error) => setNotice(errorText(error)));

  const handlers = createHandlers({
    requestCapture: async () => (await askPage(CAPTURE_MESSAGE)).capture, send, storage: localArea, fastHandoff: true,
  });
  const workflow = createWorkflow({ store, handlers });
  const queueView = createUploadQueueView({ ui: ui.queue, send, report: setNotice });
  const categoryView = createCategoryView({
    ui: ui.category,
    search: handlers.category.search,
    refresh: handlers.category.refresh,
    confirm: (value) => act(() => workflow.start({ ...product, confirm: { stageId: 'category', value } })),
    report: setNotice,
  });
  const reviewView = createReviewView({
    ui: ui.review,
    confirm: (value) => act(() => workflow.start({ ...product, confirm: { stageId: 'review', value } })),
    report: setNotice,
    onRegenerateImage: async ({ offerId, index, url }) => {
      setNotice(`正在重绘 ${offerId} 第 ${index + 1} 张图…`);
      try {
        const gen = await send('ss-erp:direct-image-generate', {
          prompt: 'Clean high-resolution 3:4 studio e-commerce product photography for Ozon marketplace, keep exact product silhouette, color, fabric and details from reference image, soft natural studio lighting, clean minimalist background, zero text or watermark.',
          inputImageUrls: [url],
          timeoutMs: 240000,
        });
        const hosted = await send('ss-erp:direct-image-host', {
          url: gen?.url || '',
          b64: gen?.b64 || '',
          jobId: `regen-${offerId}-${index + 1}`,
        });
        const finalUrl = String(hosted?.url || gen?.url || '').trim();
        if (!/^https:\/\//i.test(finalUrl)) throw new Error('重绘完成但未返回可用 https 图片地址');
        setNotice(`已重绘并替换 ${offerId} 第 ${index + 1} 张图。`);
        return finalUrl;
      } catch (error) {
        setNotice(`重绘失败：${errorText(error)}`);
        return '';
      }
    },
  });
  createFleetDialog({
    ...ui.fleet, storage: localArea, send, report: setNotice, readStores: () => readStoreState(localArea),
    getReviewContext: async () => {
      const record = await store.read(PLATFORM, productId);
      const outputs = Object.fromEntries(STAGES.map(({ id }) => [id, record?.stages?.[id]?.output]));
      return { platform: PLATFORM, productId, record, prepared: record?.stages?.review?.prepared || null, confirmation: reviewView.getDraftPayload(), allowedImages: allowedImagesOf(outputs) };
    },
    onEnqueued: (snapshot) => { if (snapshot) queueView.render(snapshot); },
  });
  ui.retryVision?.addEventListener('click', () => {
    ui.processDialog.close();
    setNotice('正在单步重跑第 4 步视觉分析并刷新文案/审核（不重跑生图）…');
    act(() => workflow.retryStage({ ...product, stageId: 'vision', cascade: ['copy', 'review'] }));
  });

  const enqueueCurrentProduct = async (record) => {
    const storeState = await readStoreState(localArea);
    let active = activeStoreOf(storeState);
    if (!active) {
      const creds = await send('ss-erp:direct-ozon-credentials-read', {}).catch(() => null);
      if (creds?.clientId) active = { clientId: creds.clientId, erpShopId: '', label: creds.label || '' };
    }
    if (!active?.clientId) throw new Error('未识别当前 Ozon 店铺，无法移交后台队列');
    const title = record?.stages?.review?.output?.cards?.[0]?.items?.[0]?.name
      || record?.stages?.collect?.output?.product?.global_data?.product_name
      || `1688 #${productId}`;
    const snapshot = await send(QUEUE_MESSAGES.ENQUEUE, {
      platform: PLATFORM, productId, title, clientId: active.clientId,
      erpShopId: active.erpShopId || '', storeLabel: active.label || '',
    });
    queueView.render(snapshot);
    currentProductQueued = isJobActive(findQueueJob(snapshot, PLATFORM, productId));
  };

  const refresh = async () => {
    const [record, snapshot] = await Promise.all([store.read(PLATFORM, productId), queueView.refresh()]);
    currentProductQueued = isJobActive(findQueueJob(snapshot, PLATFORM, productId));
    render(record);
    categoryView.render(record);
    reviewView.render(record);
    const rev = record?.stages?.review;
    if (autoPublishEnabled && !record?.lock && rev?.status === STAGE_STATUS.WAITING
      && rev.attempts !== autoSubmittedReviewAttempt && canAutoAcceptReview(rev.prepared)) {
      autoSubmittedReviewAttempt = rev.attempts;
      setNotice('所有校验项通过，正在自动提交上架到 Ozon…');
      act(() => workflow.start({ ...product, confirm: { stageId: 'review', value: defaultReviewPayload(rev.prepared) } }));
    }
  };
  const act = async (task) => {
    try {
      const result = await task();
      const latest = await store.read(PLATFORM, productId).catch(() => null);
      if (result?.state === 'failed' && result.stageId === 'upload' && canAutoContinueUpload(latest)) {
        try {
          await enqueueCurrentProduct(latest);
        } catch (queueError) {
          setNotice(`已提交到 Ozon，但移交后台队列失败：${errorText(queueError)}`);
          await refresh();
          return;
        }
      }
      if (result) setNotice(describeResult(result, latest));
    } catch (error) {
      setNotice(errorText(error));
    }
    await refresh();
  };

  ui.autoPoll.addEventListener('click', async () => {
    const record = await store.read(PLATFORM, productId).catch(() => null);
    if (!currentProductQueued && canAutoContinueUpload(record)) {
      try {
        await enqueueCurrentProduct(record);
        setNotice('已移交后台队列，每 30 秒自动查 Ozon 审核并补设价格库存。');
      } catch (error) {
        setNotice(errorText(error));
      }
      await refresh();
      return;
    }
    ui.autoPoll.disabled = true;
    try {
      const snapshot = await send(QUEUE_MESSAGES.TICK, { reason: 'manual' });
      queueView.render(snapshot);
      setNotice('已完成一轮后台审核复查。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      ui.autoPoll.disabled = false;
      await refresh();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[runKey(PLATFORM, productId)] || changes[UPLOAD_QUEUE_KEY])) {
      refresh().catch((error) => setNotice(errorText(error)));
    }
  });
  skuTable.bind();
  enhanceCustomSelects(document);
  ui.start.addEventListener('click', () => {
    setNotice('');
    act(async () => {
      const rec = await store.read(PLATFORM, productId).catch(() => null);
      if (rec?.stages?.upload?.status === STAGE_STATUS.DONE && rec?.stages?.sync?.status === STAGE_STATUS.SKIPPED) {
        return workflow.retryStage({ ...product, stageId: 'sync' });
      }
      return workflow.start(product);
    });
  });
  ui.abandon.addEventListener('click', () => act(async () => {
    const record = await store.read(PLATFORM, productId);
    if (!record?.lock) return null;
    if (await workflow.abandon({ ...product, runId: record.lock.runId })) setNotice('已放弃本次运行，可以重新开始。');
    return null;
  }));
  ui.skuConfirm.addEventListener('click', () => {
    act(() => workflow.start({ ...product, confirm: { stageId: 'sku', value: { drafts: skuTable.confirmationDrafts(), translate: [] } } }));
  });

  await refresh();
  setNotice('');
}

main().catch((error) => { setNotice(errorText(error)); });
