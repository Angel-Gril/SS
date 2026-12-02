// 精铺上架页面（lanes/jingpu/workbench.html），嵌在 1688 商品页的 iframe 里。
// 界面只显示状态、接收人工操作，不驱动流程（见 workflow.js）：开始、继续、确认都是调用 workflow.start()。
// 状态记录在 chrome.storage.local，互斥用 navigator.locks；记录变了（包括别的标签页里的运行）就重画。
// 发给后台的 ss-erp:direct-* 消息经 messages.js；第 2 阶段的 SKU 表和要翻译的详情图在本文件，
// 第 3 阶段的选择区在 category-view.js，第 7 阶段的编辑表在 review-view.js，
// 「设置 → 直连密钥」在 settings-view.js（后台只收嵌在商品页里的本页发的消息，所以单独打开本页时设置不显示）。
// 「关闭」只通知嵌入本页的 1688 商品页；不是嵌在那里时（例如单独打开本页）什么都不做，只提示。
import { isDraftUploadEnabled, setDraftUploadEnabled } from '../../pages/donor/ui/modules/sku-upload-selection.js';
import { createCategoryView } from './category-view.js';
import { CAPTURE_MESSAGE, PAGE_INFO_MESSAGE, offerIdOf } from './collect.js';
import { element } from './dom.js';
import { createHandlers } from './handlers.js';
import { createMessenger } from './messages.js';
import { createReviewView } from './review-view.js';
import { createRunStore, runKey } from './run-store.js';
import { createSettingsView } from './settings-view.js';
import { priceOf } from './sku.js';
import { STAGES, STAGE_STATUS } from './stages.js';
import { MAX_TRANSLATE } from './translate.js';
import { createWorkflow } from './workflow.js';

const PARENT_ORIGIN = 'https://detail.1688.com';
const PLATFORM = '1688';
const STATUS_TEXT = Object.freeze({
  [STAGE_STATUS.PENDING]: '待开始', [STAGE_STATUS.RUNNING]: '进行中', [STAGE_STATUS.WAITING]: '等你确认',
  [STAGE_STATUS.DONE]: '完成', [STAGE_STATUS.FAILED]: '失败', [STAGE_STATUS.SKIPPED]: '跳过',
});

const $ = (id) => document.getElementById(id);
const ui = {
  close: $('jingpu-close'), product: $('jingpu-product'), notice: $('jingpu-notice'), stages: $('jingpu-stages'),
  start: $('jingpu-start'), abandon: $('jingpu-abandon'), sku: $('jingpu-sku'), skuAll: $('jingpu-sku-all'),
  skuRows: $('jingpu-sku-rows'), skuConfirm: $('jingpu-sku-confirm'),
  picks: $('jingpu-sku-translate'), pickImages: $('jingpu-sku-translate-images'), pickCount: $('jingpu-sku-translate-count'),
  category: {
    section: $('jingpu-category'), empty: $('jingpu-category-empty'), candidates: $('jingpu-category-candidates'),
    form: $('jingpu-category-search'), query: $('jingpu-category-query'), found: $('jingpu-category-found'),
    confirm: $('jingpu-category-confirm'),
  },
  review: {
    section: $('jingpu-review'), summary: $('jingpu-review-summary'), issues: $('jingpu-review-issues'), editor: $('jingpu-review-editor'),
    stock: $('jingpu-review-stock'), warehouse: $('jingpu-review-warehouse'), dialog: $('jingpu-review-text'),
    dialogTitle: $('jingpu-review-text-title'), dialogValue: $('jingpu-review-text-value'), dialogSave: $('jingpu-review-text-save'),
    confirm: $('jingpu-review-confirm'),
  },
  settings: {
    section: $('jingpu-settings'), ozon: $('jingpu-settings-ozon'), aliyun: $('jingpu-settings-aliyun'), image: $('jingpu-settings-image'),
  },
};

const setNotice = (text) => { ui.notice.textContent = text; };
const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 300);

// 向所在标签页的顶层页面（入口 entry.js）发消息；入口只回应本页发来的消息
async function askPage(type) {
  const tab = await chrome.tabs.getCurrent();
  if (!tab) throw new Error('找不到本页所在的标签页');
  const response = await chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 });
  if (!response || response.ok !== true) throw new Error(String(response?.error || '商品页没有回应').slice(0, 300));
  return response;
}

// 状态记录、旧工作台的类目缓存和字典缓存都在 chrome.storage.local
const localArea = Object.freeze({
  get: async (key) => (await chrome.storage.local.get(key))[key],
  set: (key, value) => chrome.storage.local.set({ [key]: value }),
});

function createStore() {
  return createRunStore({ storage: localArea, exclusive: (name, task) => navigator.locks.request(name, task) });
}

function describeResult(result) {
  switch (result?.state) {
    case 'done': return '全部完成。';
    case 'waiting': return result.error ? `停在「${titleOf(result.stageId)}」：${result.error.message}` : `「${titleOf(result.stageId)}」等你确认。`;
    case 'paused': return '已暂停。';
    case 'failed': return `「${titleOf(result.stageId)}」失败：${result.error?.message || ''}`;
    case 'abandoned': return '这次运行已被放弃，结果没有写入。';
    case 'locked': return '这个商品正在另一处运行，等它停下或放弃它后再开始。';
    default: return '';
  }
}
const titleOf = (stageId) => STAGES.find(({ id }) => id === stageId)?.title || stageId;

function renderStages(record) {
  ui.stages.replaceChildren(...STAGES.map((stage) => {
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

// SKU 草稿：每次等确认时从记录里的 prepared 复制一份，人改的是这份；记录重画时不覆盖人已经改过的内容。
// images 是可以勾来翻译的详情图，picked 是勾上的（默认都不勾）
const sku = { source: '', drafts: [], images: [], picked: new Set() };

function syncSkuDrafts(record) {
  const entry = record?.stages.sku;
  const prepared = entry?.status === STAGE_STATUS.WAITING ? entry.prepared : null;
  const source = prepared ? `${entry.attempts}:${JSON.stringify(prepared)}` : '';
  if (source === sku.source) return false;
  sku.source = source;
  sku.drafts = (prepared?.drafts || []).map((draft) => ({ ...draft }));
  sku.images = Array.isArray(prepared?.detailImages) ? [...prepared.detailImages] : [];
  sku.picked = new Set();
  return true;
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

function renderSkuCount() {
  const selected = sku.drafts.filter(isDraftUploadEnabled).length;
  ui.skuConfirm.textContent = `确认这 ${selected} 个 SKU`;
  ui.skuAll.checked = selected > 0 && selected === sku.drafts.length;
  ui.skuAll.indeterminate = selected > 0 && selected < sku.drafts.length;
}

function pickItem(url, index) {
  const box = element('input', { type: 'checkbox', checked: sku.picked.has(url) });
  box.dataset.index = String(index);
  const image = element('img', { src: url, alt: `详情图 ${index + 1}`, loading: 'lazy', referrerPolicy: 'no-referrer' });
  return element('li', {}, [element('label', { className: 'jingpu-pick', title: `详情图 ${index + 1}` }, [box, image])]);
}

// 勾满 6 张后，没勾的不能再勾
function renderPickCount() {
  const full = sku.picked.size >= MAX_TRANSLATE;
  ui.pickCount.textContent = `已勾 ${sku.picked.size} 张，最多 ${MAX_TRANSLATE} 张`;
  for (const box of ui.pickImages.querySelectorAll('input[type="checkbox"]')) box.disabled = full && !box.checked;
}

function renderSku(record, rebuilt) {
  ui.sku.hidden = !sku.drafts.length;
  ui.picks.hidden = !sku.images.length;
  if (rebuilt) {
    ui.skuRows.replaceChildren(...sku.drafts.map(skuRow));
    ui.pickImages.replaceChildren(...sku.images.map(pickItem));
  }
  ui.skuConfirm.disabled = Boolean(record?.lock);
  renderSkuCount();
  renderPickCount();
}

function bindSkuTable() {
  const draftOf = (key) => sku.drafts.find((draft) => draft.key === key);
  ui.skuRows.addEventListener('change', (event) => {
    const draft = draftOf(event.target.dataset.key);
    if (!draft || event.target.type !== 'checkbox') return;
    setDraftUploadEnabled(draft, event.target.checked);
    renderSkuCount();
  });
  ui.skuRows.addEventListener('input', (event) => {
    const draft = draftOf(event.target.dataset.key);
    if (draft && event.target.type === 'number') draft.priceCny = priceOf(event.target.value);
  });
  ui.skuAll.addEventListener('change', () => {
    for (const draft of sku.drafts) setDraftUploadEnabled(draft, ui.skuAll.checked);
    for (const box of ui.skuRows.querySelectorAll('input[type="checkbox"]')) box.checked = ui.skuAll.checked;
    renderSkuCount();
  });
  ui.pickImages.addEventListener('change', (event) => {
    const url = sku.images[Number(event.target.dataset.index)];
    if (!url || event.target.type !== 'checkbox') return;
    if (event.target.checked) sku.picked.add(url);
    else sku.picked.delete(url);
    renderPickCount();
  });
}

function render(record) {
  renderStages(record);
  const locked = Boolean(record?.lock);
  const started = STAGES.some(({ id }) => (record?.stages[id].status || STAGE_STATUS.PENDING) !== STAGE_STATUS.PENDING);
  ui.start.disabled = locked;
  ui.start.textContent = locked ? '运行中…' : started ? '继续' : '开始';
  ui.abandon.hidden = !locked;
  renderSku(record, syncSkuDrafts(record));
}

async function main() {
  const embedded = window.parent !== window && location.ancestorOrigins?.[0] === PARENT_ORIGIN;
  if (!embedded) {
    ui.close.hidden = true;
    ui.settings.section.hidden = true;
    setNotice('请在 1688 商品页上点「精铺上架」打开本页。');
    return;
  }
  ui.close.addEventListener('click', () => { window.parent.postMessage({ type: 'ss-erp:jingpu-close' }, PARENT_ORIGIN); });

  const productId = offerIdOf((await askPage(PAGE_INFO_MESSAGE)).pageUrl);
  if (!productId) throw new Error('这个页面不是 1688 商品页');
  const product = { platform: PLATFORM, productId };
  ui.product.textContent = `1688 商品 ${productId}`;
  const store = createStore();
  const { send } = createMessenger({ sendMessage: (message) => chrome.runtime.sendMessage(message) });
  createSettingsView({ ui: ui.settings, send, storage: localArea }).load().catch((error) => setNotice(errorText(error)));
  const handlers = createHandlers({
    requestCapture: async () => (await askPage(CAPTURE_MESSAGE)).capture, send, storage: localArea,
  });
  const workflow = createWorkflow({ store, handlers });
  const categoryView = createCategoryView({
    ui: ui.category,
    search: handlers.category.search,
    confirm: (value) => act(() => workflow.start({ ...product, confirm: { stageId: 'category', value } })),
    report: setNotice,
  });
  const reviewView = createReviewView({
    ui: ui.review,
    confirm: (value) => act(() => workflow.start({ ...product, confirm: { stageId: 'review', value } })),
    report: setNotice,
  });
  const refresh = async () => {
    const record = await store.read(PLATFORM, productId);
    render(record);
    categoryView.render(record);
    reviewView.render(record);
  };
  // 界面上的操作：等它结束后显示结果。运行中的状态由记录里的运行锁显示，不在这里另记
  const act = async (task) => {
    try {
      const result = await task();
      if (result) setNotice(describeResult(result));
    } catch (error) {
      setNotice(errorText(error));
    }
    await refresh();
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[runKey(PLATFORM, productId)]) refresh().catch((error) => setNotice(errorText(error)));
  });
  bindSkuTable();
  ui.start.addEventListener('click', () => {
    setNotice('');
    act(() => workflow.start(product));
  });
  ui.abandon.addEventListener('click', () => act(async () => {
    const record = await store.read(PLATFORM, productId);
    if (!record?.lock) return null;
    if (await workflow.abandon({ ...product, runId: record.lock.runId })) setNotice('已放弃本次运行，可以重新开始。');
    return null;
  }));
  ui.skuConfirm.addEventListener('click', () => {
    const drafts = sku.drafts.map(({ key, uploadEnabled, priceCny }) => ({ key, uploadEnabled: uploadEnabled !== false, priceCny }));
    const translate = sku.images.filter((url) => sku.picked.has(url));
    act(() => workflow.start({ ...product, confirm: { stageId: 'sku', value: { drafts, translate } } }));
  });

  await refresh();
  setNotice('');
}

main().catch((error) => { setNotice(errorText(error)); });
