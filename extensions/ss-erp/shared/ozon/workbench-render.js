// 精铺上架工作台纯界面渲染器与 SKU 确认表控制器（抽至 shared/ozon/ 为 lanes/jingpu/ 保持充裕体积缓冲）。
import { isDraftUploadEnabled, setDraftUploadEnabled } from '../../pages/donor/ui/modules/sku-upload-selection.js';
import { element } from '../../lanes/jingpu/dom.js';
import { IMAGE_MODES, IMAGE_MODE_OPTIONS, SHARED_COUNT_OPTIONS } from '../../lanes/jingpu/image-mode.js';
import { priceOf } from '../../lanes/jingpu/sku.js';
import { STAGES, STAGE_STATUS } from '../../lanes/jingpu/stages.js';
import { canAutoContinueUpload, moderationWaitSummary } from '../../lanes/jingpu/upload.js';

export const STATUS_TEXT = Object.freeze({
  [STAGE_STATUS.PENDING]: '待开始',
  [STAGE_STATUS.RUNNING]: '进行中',
  [STAGE_STATUS.WAITING]: '等你确认',
  [STAGE_STATUS.DONE]: '完成',
  [STAGE_STATUS.FAILED]: '失败',
  [STAGE_STATUS.SKIPPED]: '跳过',
});

export const STEP_GROUPS = Object.freeze([
  ['collect', 'sku', 'category'],
  ['vision', 'copy', 'images', 'translate'],
  ['review'],
  ['upload', 'sync'],
]);

const titleOf = (stageId) => STAGES.find(({ id }) => id === stageId)?.title || stageId;

export function describeResult(result, record = null) {
  switch (result?.state) {
    case 'done': return '全部完成。';
    case 'waiting':
      return result.error ? `停在「${titleOf(result.stageId)}」：${result.error.message}` : `「${titleOf(result.stageId)}」等你确认。`;
    case 'paused': return '已暂停。';
    case 'failed':
      if (result.stageId === 'upload' && canAutoContinueUpload(record)) {
        return '已提交 Ozon 并移交后台队列，现在可以直接切到下一个 1688 商品或关闭本页。';
      }
      return `「${titleOf(result.stageId)}」失败：${String(result.error?.message || '').slice(0, 120)}`;
    case 'abandoned': return '这次运行已被放弃，结果没有写入。';
    case 'locked': return '这个商品正在另一处运行，等它停下或放弃它后再开始。';
    default: return '';
  }
}

export function defaultReviewPayload(prepared) {
  return {
    items: (prepared?.cards || []).flatMap((card) => (card.items || []).map((i) => ({
      offerId: i.offerId, upload: Boolean(i.upload), price: i.price, oldPrice: i.oldPrice,
      weight: i.weight, width: i.width, height: i.height, depth: i.depth, name: i.name, images: i.images,
    }))),
    stock: prepared.stock,
    warehouseId: prepared.warehouseId,
  };
}

export function renderStages(container, record) {
  container.replaceChildren(...STAGES.map((stage) => {
    const entry = record?.stages[stage.id];
    const status = entry?.status || STAGE_STATUS.PENDING;
    const item = element('li', { className: `jingpu-stage is-${status}` }, [
      element('span', { className: 'jingpu-step', textContent: stage.step }),
      element('span', { className: 'jingpu-stage-title', textContent: stage.title }),
      element('span', { className: 'jingpu-status', textContent: STATUS_TEXT[status] || status }),
    ]);
    if (entry?.error?.message) item.append(element('p', { className: 'jingpu-error', textContent: entry.error.message }));
    return item;
  }));
}

export function renderStepper(stepper, record) {
  const items = [...stepper.querySelectorAll('li[data-step]')];
  const statusOf = (id) => record?.stages[id]?.status || STAGE_STATUS.PENDING;
  const doneOrSkipped = (status) => status === STAGE_STATUS.DONE || status === STAGE_STATUS.SKIPPED;
  const waitingOzon = canAutoContinueUpload(record);
  let activeAssigned = false;
  items.forEach((node, index) => {
    const ids = STEP_GROUPS[index] || [];
    const statuses = ids.map(statusOf);
    const softWait = waitingOzon && ids.includes('upload');
    const failed = !softWait && statuses.includes(STAGE_STATUS.FAILED);
    const allDone = statuses.every(doneOrSkipped);
    const runningOrWaiting = softWait || statuses.some((s) => s === STAGE_STATUS.RUNNING || s === STAGE_STATUS.WAITING);
    const active = !failed && !allDone && (runningOrWaiting || !activeAssigned);
    if (active || failed) activeAssigned = true;
    node.classList.toggle('is-done', allDone);
    node.classList.toggle('is-failed', failed);
    node.classList.toggle('is-active', active);
  });
}

export function renderImageMode(ui, selectedMode, sharedCount, disabled) {
  ui.imageMode.replaceChildren(...IMAGE_MODE_OPTIONS.map((opt) => {
    const radio = element('input', {
      type: 'radio', name: 'jingpu-image-mode', value: opt.value, checked: opt.value === selectedMode, disabled,
    });
    return element('label', { className: 'jingpu-mode-card' }, [
      element('span', { className: 'jingpu-mode-title' }, [radio, opt.label]),
      element('span', { className: 'jingpu-mode-hint', textContent: opt.hint }),
    ]);
  }));
  ui.sharedCountWrap.hidden = selectedMode !== IMAGE_MODES.AI_SUITE;
  ui.sharedCount.replaceChildren(...SHARED_COUNT_OPTIONS.map((count) => {
    const radio = element('input', {
      type: 'radio', name: 'jingpu-shared-count', value: String(count), checked: count === sharedCount, disabled,
    });
    const suffix = count === 3 ? ' 张（极速）' : count === 7 ? ' 张（全套）' : ' 张';
    return element('label', { className: 'jingpu-pill-opt' }, [radio, `${count}${suffix}`]);
  }));
}

function hostedPreviewList(record) {
  const out = [];
  const imgHosted = record?.stages.images?.progress?.hosted || {};
  for (const [id, url] of Object.entries(imgHosted)) {
    if (typeof url === 'string' && url.startsWith('https://')) out.push({ label: id, url });
  }
  const imgSlots = record?.stages.images?.output?.slots || [];
  if (!out.length) {
    for (const slot of imgSlots) {
      if (slot?.url) out.push({ label: slot.id || '生成图', url: slot.url });
    }
  }
  const transItems = record?.stages.translate?.progress?.items || [];
  for (const [index, item] of transItems.entries()) {
    if (item?.hosted) out.push({ label: `翻译 ${index + 1}`, url: item.hosted });
  }
  return out;
}

export function renderProgressCard(ui, record, currentProductQueued) {
  const statusOf = (id) => record?.stages[id]?.status || STAGE_STATUS.PENDING;
  const activeStage = STAGES.find(({ id }) => [STAGE_STATUS.RUNNING, STAGE_STATUS.FAILED].includes(statusOf(id)));
  const waitingStage = STAGES.find(({ id }) => statusOf(id) === STAGE_STATUS.WAITING);
  const finished = statusOf('upload') === STAGE_STATUS.DONE;
  const show = Boolean(activeStage) && !waitingStage && !finished;
  ui.progress.hidden = !show;
  if (!show) return;
  const entry = record.stages[activeStage.id];
  const waitingOzon = activeStage.id === 'upload' && canAutoContinueUpload(record);
  const failed = entry.status === STAGE_STATUS.FAILED && !waitingOzon;
  ui.progress.classList.toggle('is-waiting-ozon', waitingOzon);
  ui.progressTitle.textContent = waitingOzon
    ? (currentProductQueued ? '已移交后台队列 · Ozon 审核中' : 'Ozon 正在审核新商品')
    : failed ? `「${activeStage.title}」暂停（可点继续）` : `正在执行：${activeStage.title}`;
  ui.progressDetail.textContent = waitingOzon
    ? moderationWaitSummary(record, currentProductQueued)
    : failed
      ? String(entry.error?.message || '请检查后点右下角「继续」续跑').slice(0, 140)
      : '已完成的图片和进度会自动保存在本机，中断可断点续跑。';
  const rawErr = String(entry.error?.message || '').trim();
  const showMore = Boolean(rawErr) && (waitingOzon || rawErr.length > 140);
  if (ui.progressMore && ui.progressMoreText) {
    ui.progressMore.hidden = !showMore;
    ui.progressMoreText.textContent = showMore ? rawErr : '';
  }
  ui.progressThumbs.replaceChildren(...hostedPreviewList(record).map(({ label, url }) => element('div', { className: 'jingpu-live-tile' }, [
    element('img', { src: url, alt: label, loading: 'lazy', referrerPolicy: 'no-referrer' }),
    element('span', { textContent: label }),
  ])));
}

export function renderDoneCard(ui, record) {
  const done = record?.stages.upload?.status === STAGE_STATUS.DONE;
  ui.done.hidden = !done;
  if (!done) return;
  const offers = record.stages.upload?.output?.offers || [];
  const sync = record.stages.sync;
  const syncText = sync?.status === STAGE_STATUS.DONE
    ? `ERP 同步成功（货源记录 ${sync.output?.supplyGoodsId || '已写入'}）`
    : sync?.status === STAGE_STATUS.SKIPPED
      ? `ERP 同步已跳过（${sync.error?.message || '不影响上架'}）`
      : 'ERP 同步处理中';
  ui.doneSummary.textContent = `已上架 ${offers.length} 个货号到 Ozon · ${syncText}`;
  ui.doneList.replaceChildren(...offers.map((offer) => element('li', {}, [
    element('strong', { textContent: offer.offerId }),
    element('span', { textContent: `Ozon 商品号：${offer.productId || '—'}` }),
  ])));
}

function stockText(stock) {
  if (stock === 0) return '无货';
  return stock === null ? '未知' : String(stock);
}

function skuRow(draft) {
  const box = element('input', { type: 'checkbox', checked: isDraftUploadEnabled(draft) });
  box.dataset.key = draft.key;
  box.setAttribute('aria-label', `上架 ${[draft.colour, draft.size].filter(Boolean).join(' / ')}`);
  const image = draft.image ? element('img', { src: draft.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : '';
  let price;
  if (draft.sourcePriceCny === null) {
    price = element('input', { type: 'number', min: '0.01', step: '0.01', inputMode: 'decimal', placeholder: '填进价', className: 'jingpu-price' });
    price.dataset.key = draft.key;
    price.setAttribute('aria-label', '进价（元）');
    if (draft.priceCny !== null) price.value = String(draft.priceCny);
  } else {
    price = draft.sourcePriceCny.toFixed(2);
  }
  return element('tr', { className: draft.stock === 0 ? 'is-sold-out' : '' }, [
    element('td', {}, [box]), element('td', {}, [image]), element('td', { textContent: draft.colour || '默认' }),
    element('td', { textContent: draft.size || '—' }), element('td', {}, [price]), element('td', { textContent: stockText(draft.stock) }),
  ]);
}

export function createSkuTable({ ui, setNotice }) {
  const state = { source: '', drafts: [] };
  const draftOf = (key) => state.drafts.find((draft) => draft.key === key);

  function renderCount() {
    const selected = state.drafts.filter(isDraftUploadEnabled).length;
    ui.skuConfirm.textContent = `确认这 ${selected} 个 SKU`;
    ui.skuAll.checked = selected > 0 && selected === state.drafts.length;
    ui.skuAll.indeterminate = selected > 0 && selected < state.drafts.length;
  }

  function sync(record) {
    const entry = record?.stages.sku;
    const prepared = entry?.status === STAGE_STATUS.WAITING ? entry.prepared : null;
    const source = prepared ? `${entry.attempts}:${JSON.stringify(prepared)}` : '';
    if (source === state.source) return false;
    state.source = source;
    state.drafts = (prepared?.drafts || []).map((draft) => ({ ...draft }));
    return true;
  }

  function render(record) {
    const rebuilt = sync(record);
    ui.sku.hidden = !state.drafts.length;
    if (rebuilt) ui.skuRows.replaceChildren(...state.drafts.map(skuRow));
    ui.skuConfirm.disabled = Boolean(record?.lock);
    if (ui.skuBulkWrap) ui.skuBulkWrap.hidden = !state.drafts.some((draft) => draft.sourcePriceCny === null);
    renderCount();
  }

  function bind() {
    ui.skuRows.addEventListener('change', (event) => {
      const draft = draftOf(event.target.dataset.key);
      if (!draft || event.target.type !== 'checkbox') return;
      setDraftUploadEnabled(draft, event.target.checked);
      renderCount();
    });
    ui.skuRows.addEventListener('input', (event) => {
      const draft = draftOf(event.target.dataset.key);
      if (draft && event.target.type === 'number') draft.priceCny = priceOf(event.target.value);
    });
    ui.skuBulkApply?.addEventListener('click', () => {
      const value = priceOf(ui.skuBulkPrice?.value);
      if (value === null) { setNotice('请先填一个大于 0 的统一进价（元）。'); return; }
      let count = 0;
      for (const draft of state.drafts) {
        if (draft.sourcePriceCny !== null) continue;
        draft.priceCny = value;
        count += 1;
      }
      for (const input of ui.skuRows.querySelectorAll('input.jingpu-price')) input.value = String(value);
      setNotice(count ? `已为 ${count} 个缺进价 SKU 统一填入 ¥${value.toFixed(2)}。` : '当前所有 SKU 均已读到进价。');
    });
    ui.skuAll.addEventListener('change', () => {
      for (const draft of state.drafts) setDraftUploadEnabled(draft, ui.skuAll.checked);
      for (const box of ui.skuRows.querySelectorAll('input[type="checkbox"]')) box.checked = ui.skuAll.checked;
      renderCount();
    });
  }

  function confirmationDrafts() {
    return state.drafts.map(({ key, uploadEnabled, priceCny }) => ({ key, uploadEnabled: uploadEnabled !== false, priceCny }));
  }

  return { bind, render, confirmationDrafts };
}
