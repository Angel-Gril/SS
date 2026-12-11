// 通道页面上第 7 阶段「审核」（方案 1 左表右图同屏分栏）：
//   - 左半屏：编辑表（product-editor.js），改价格、折扣前价格、毛重、包装长宽高、标题，勾选要上传的货号，设库存和仓库；
//   - 右半屏：可视化图片画廊（ui.gallery 可选），按货号切换预览大图，支持单张删除、前移/后移调序（首图即主图），
//     并同步回左侧缩略图和确认上传的图片数组（经 review.js 的 acceptReview 硬校验）。
import { renderProductEditor } from '../../pages/donor/ui/modules/product-editor.js';
import { isDraftUploadEnabled, setDraftUploadEnabled } from '../../pages/donor/ui/modules/sku-upload-selection.js';
import { buildReviewCsv, triggerCsvDownload } from '../../shared/ozon/excel-export.js';
import { element } from './dom.js';
import { STAGE_STATUS } from './stages.js';

export const REVIEW_FIELDS = Object.freeze({
  price: '价格，CNY', oldPrice: '折扣前价格，CNY', weight: '毛重，克', width: '包装宽度，毫米', height: '包装高度，毫米',
  depth: '包装长度，毫米', name: '标题',
});
const NUMERIC = [['price', 'price', true], ['oldPrice', 'old_price', false], ['weight', 'weight_g', true],
  ['width', 'width_mm', true], ['height', 'height_mm', true], ['depth', 'depth_mm', true]];
const EDITABLE = new Set(Object.values(REVIEW_FIELDS));
const STATE_TEXT = Object.freeze({ exists: '已在 Ozon 上', done: '已上架过' });
const MAX_TEXT = 6000;

const attributeKey = (attributeId) => `attr-${attributeId}`;
const valueText = (attribute) => (attribute.values || []).map((one) => one.value || one.dictionary_value_id).join(', ');

/** 编辑表的列：先是可以改的价格、包装、标题，再是只显示的属性。 */
export function templateMetaOf(prepared) {
  const fieldMeta = {};
  for (const [key, type, required] of NUMERIC) {
    fieldMeta[REVIEW_FIELDS[key]] = { editorLabel: REVIEW_FIELDS[key], valueKind: 'numeric', required, editable: true, _systemFieldType: type };
  }
  fieldMeta[REVIEW_FIELDS.name] = { editorLabel: REVIEW_FIELDS.name, valueKind: 'text', required: true, editable: true };
  for (const field of prepared.fields) {
    fieldMeta[attributeKey(field.attributeId)] = {
      attributeId: field.attributeId, editorLabel: field.name || String(field.attributeId), required: Boolean(field.required),
      valueKind: 'text', editable: false, displayReadOnly: true,
    };
  }
  return { editorOrder: Object.keys(fieldMeta), fieldMeta };
}

/** 审核草稿 → 编辑表的行。已经在 Ozon 上或上架过的货号默认不勾。 */
export function draftsOf(prepared) {
  const rows = prepared.cards.flatMap((card) => card.items.map((item) => ({ card, item })));
  return rows.map(({ card, item }, index) => setDraftUploadEnabled({
    rowIndex: index + 1, offerId: item.offerId, skuCode: item.offerId, skuPrefix: card.cardBase,
    sourceSpec: [card.segment && card.segment !== item.label ? card.segment : '', item.label, STATE_TEXT[item.state] || ''].filter(Boolean).join(' · '),
    media: { mainImage: item.images[0] || '' }, sourceImageUrl: item.images[0] || '',
    fields: {
      [REVIEW_FIELDS.price]: item.price ?? '', [REVIEW_FIELDS.oldPrice]: item.oldPrice ?? '', [REVIEW_FIELDS.weight]: item.weight ?? '',
      [REVIEW_FIELDS.width]: item.width ?? '', [REVIEW_FIELDS.height]: item.height ?? '', [REVIEW_FIELDS.depth]: item.depth ?? '',
      [REVIEW_FIELDS.name]: item.name,
      ...Object.fromEntries(item.attributes.map((attribute) => [attributeKey(attribute.id), valueText(attribute)])),
    },
  }, item.upload));
}

/**
 * 编辑表的一次修改（product-editor 的 onFieldChange）落到行上，原地改 drafts。
 * 返回 { rerender, message }：rerender 为真时要重画表格；message 是给人的提示。
 */
export function applyChange(drafts, change) {
  const target = drafts.find((draft) => draft.rowIndex === Number(change?.rowIndex));
  switch (change?.scope) {
    case 'sku':
      if (!target || !EDITABLE.has(change.fieldKey)) return { rerender: false, message: '' };
      target.fields[change.fieldKey] = String(change.value ?? '').slice(0, MAX_TEXT);
      return { rerender: false, message: '' };
    case 'allRows':
      if (!EDITABLE.has(change.fieldKey)) return { rerender: false, message: '' };
      for (const draft of drafts) draft.fields[change.fieldKey] = String(change.value ?? '').slice(0, MAX_TEXT);
      return { rerender: true, message: '' };
    case 'skuUpload':
      if (target) setDraftUploadEnabled(target, change.value === true);
      return { rerender: true, message: '' };
    case 'allSkuUpload':
      for (const draft of drafts) setDraftUploadEnabled(draft, change.value === true);
      return { rerender: true, message: '' };
    case 'skuPrefix':
      return { rerender: !change.live, message: change.live ? '' : '货号由通道按货源商品号定，这里改不了' };
    case 'duplicateSku':
      return { rerender: false, message: '通道里不复制 SKU：要多上一个规格，请回到「确认 SKU」那一步' };
    default:
      return { rerender: false, message: '' };
  }
}

/** 编辑表的行 + 库存和仓库 + 可选图片修改 → 交给 review.js 的 acceptReview 的内容。 */
export function confirmationOf(drafts, { stock, warehouseId, imagesByOffer = null }) {
  return {
    items: drafts.map((draft) => ({
      offerId: draft.offerId,
      upload: isDraftUploadEnabled(draft),
      ...Object.fromEntries(Object.entries(REVIEW_FIELDS).map(([key, label]) => [key, draft.fields[label]])),
      ...(imagesByOffer && imagesByOffer.has(draft.offerId) ? { images: [...imagesByOffer.get(draft.offerId)] } : {}),
    })),
    stock: Number(stock),
    warehouseId: Number(warehouseId) || null,
  };
}

/**
 * ui：section、summary、issues、editor、stock、warehouse、dialog、dialogTitle、dialogValue、dialogSave、confirm；
 * 可选 issuesBox、issuesTitle、gallery（右侧可视化图片画廊）。
 */
export function createReviewView({ ui, confirm, report }) {
  let source = '';
  let prepared = null;
  let drafts = [];
  let templateMeta = null;
  let editing = null;
  let imagesByOffer = new Map();
  let activeOfferId = '';
  let selectedIndex = 0;

  const draw = () => renderProductEditor({
    container: ui.editor, drafts, templateMeta, onFieldChange, onOpenLongText,
  });

  function syncRowMainImage(offerId) {
    const draft = drafts.find((one) => one.offerId === offerId);
    const first = (imagesByOffer.get(offerId) || [])[0] || '';
    if (draft && draft.sourceImageUrl !== first) {
      draft.sourceImageUrl = first;
      draft.media = { mainImage: first };
      draw();
    }
  }

  function renderGallery() {
    if (!ui.gallery) return;
    const allItems = prepared ? prepared.cards.flatMap((card) => card.items) : [];
    if (!allItems.length) {
      ui.gallery.replaceChildren();
      return;
    }
    if (!imagesByOffer.has(activeOfferId)) activeOfferId = allItems[0].offerId;
    const list = imagesByOffer.get(activeOfferId) || [];
    if (selectedIndex >= list.length) selectedIndex = Math.max(0, list.length - 1);
    const activeUrl = list[selectedIndex] || '';

    const head = element('div', { className: 'jingpu-gallery-head' }, [
      element('h3', { textContent: `图片预览与排序（${list.length} / 15 张）` }),
      element('span', { className: 'jingpu-hint', textContent: '第 1 张为主图，点缩略图放大核对' }),
    ]);

    const nodes = [head];
    if (allItems.length > 1) {
      const offerBar = element('div', { className: 'jingpu-gallery-offers' }, allItems.map((item) => {
        const btn = element('button', {
          type: 'button',
          className: `jingpu-gallery-offer${item.offerId === activeOfferId ? ' is-active' : ''}`,
          textContent: item.label || item.offerId,
        });
        btn.addEventListener('click', () => {
          activeOfferId = item.offerId;
          selectedIndex = 0;
          renderGallery();
        });
        return btn;
      }));
      nodes.push(offerBar);
    }

    const stage = element('div', { className: 'jingpu-gallery-stage' }, activeUrl
      ? [element('img', { src: activeUrl, alt: `预览图 ${selectedIndex + 1}`, referrerPolicy: 'no-referrer' })]
      : [element('p', { className: 'jingpu-hint', textContent: '当前货号没有图片，无法上传' })]);
    nodes.push(stage);

    const grid = element('ul', { className: 'jingpu-gallery-grid' }, list.map((url, index) => {
      const thumbBtn = element('button', { type: 'button', className: 'jingpu-gallery-thumb' }, [
        element('img', { src: url, alt: `第 ${index + 1} 张`, loading: 'lazy', referrerPolicy: 'no-referrer' }),
        element('span', { className: 'jingpu-gallery-tag', textContent: index === 0 ? '主图' : `#${index + 1}` }),
      ]);
      thumbBtn.addEventListener('click', () => {
        selectedIndex = index;
        renderGallery();
      });
      const leftBtn = element('button', { type: 'button', textContent: '←', title: '前移', disabled: index === 0 });
      leftBtn.addEventListener('click', () => {
        const next = [...list];
        [next[index - 1], next[index]] = [next[index], next[index - 1]];
        imagesByOffer.set(activeOfferId, next);
        selectedIndex = index - 1;
        syncRowMainImage(activeOfferId);
        renderGallery();
      });
      const rightBtn = element('button', { type: 'button', textContent: '→', title: '后移', disabled: index === list.length - 1 });
      rightBtn.addEventListener('click', () => {
        const next = [...list];
        [next[index + 1], next[index]] = [next[index], next[index + 1]];
        imagesByOffer.set(activeOfferId, next);
        selectedIndex = index + 1;
        syncRowMainImage(activeOfferId);
        renderGallery();
      });
      const delBtn = element('button', {
        type: 'button', className: 'is-danger', textContent: '删', title: '从当前货号移除此图', disabled: list.length <= 1,
      });
      delBtn.addEventListener('click', () => {
        const next = list.filter((_, i) => i !== index);
        imagesByOffer.set(activeOfferId, next);
        syncRowMainImage(activeOfferId);
        renderGallery();
      });
      return element('li', { className: `jingpu-gallery-card${index === selectedIndex ? ' is-selected' : ''}` }, [
        thumbBtn,
        element('div', { className: 'jingpu-gallery-ops' }, [leftBtn, rightBtn, delBtn]),
      ]);
    }));
    nodes.push(grid);

    if (allItems.length > 1 && activeUrl) {
      const removeFromAll = element('button', { type: 'button', textContent: '从全部货号移除当前选中图' });
      removeFromAll.addEventListener('click', () => {
        for (const [offerId, urls] of imagesByOffer.entries()) {
          if (urls.length <= 1) continue;
          const filtered = urls.filter((u) => u !== activeUrl);
          if (filtered.length) {
            imagesByOffer.set(offerId, filtered);
            syncRowMainImage(offerId);
          }
        }
        renderGallery();
      });
      nodes.push(removeFromAll);
    }

    ui.gallery.replaceChildren(...nodes);
  }

  function onFieldChange(change) {
    const target = drafts.find((draft) => draft.rowIndex === Number(change?.rowIndex));
    if (target && target.offerId !== activeOfferId) {
      activeOfferId = target.offerId;
      selectedIndex = 0;
      renderGallery();
    }
    const { rerender, message } = applyChange(drafts, change);
    if (message) report(message);
    if (rerender) draw();
  }

  function onOpenLongText(change) {
    editing = EDITABLE.has(change.fieldKey) ? change : null;
    ui.dialogTitle.textContent = String(change.label || change.fieldKey).replace(/^\*/u, '');
    ui.dialogValue.value = String(change.value ?? '');
    ui.dialogValue.readOnly = !editing;
    ui.dialogSave.hidden = !editing;
    ui.dialog.showModal();
  }

  ui.dialog.addEventListener('close', () => {
    if (ui.dialog.returnValue === 'save' && editing) {
      applyChange(drafts, { ...editing, value: ui.dialogValue.value });
      draw();
    }
    editing = null;
  });

  ui.confirm.addEventListener('click', () => {
    confirm(confirmationOf(drafts, { stock: ui.stock.value, warehouseId: ui.warehouse.value, imagesByOffer }));
  });
  ui.exportBtn?.addEventListener('click', () => {
    if (!prepared) return;
    triggerCsvDownload(buildReviewCsv(prepared), `jingpu-${prepared.offerBase || 'review'}.csv`);
    report('已导出审核表（UTF-8 BOM CSV，可直接用 Excel 打开）。');
  });

  function renderSummary() {
    const items = prepared.cards.flatMap((card) => card.items);
    const lines = [
      `${prepared.split.enabled ? `按款式拆成 ${prepared.cards.length} 张卡` : '一张卡'}，${items.length} 个货号`
        + `，默认上传 ${items.filter((item) => item.upload).length} 个`,
      prepared.split.reason,
    ];
    ui.summary.textContent = lines.filter(Boolean).join('。');
    const issueLines = [prepared.conflict, ...prepared.notes].filter(Boolean);
    ui.issues.replaceChildren(...issueLines
      .map((line) => element('li', { className: line === prepared.conflict ? 'is-blocking' : '', textContent: line })));
    if (ui.issuesBox) {
      ui.issuesBox.hidden = !issueLines.length;
      ui.issuesBox.open = Boolean(prepared.conflict);
      if (ui.issuesTitle) ui.issuesTitle.textContent = `提示与检查项（${issueLines.length} 条）`;
    }
    ui.warehouse.replaceChildren(...prepared.warehouses.map((one) => element('option', {
      value: String(one.id), textContent: `${one.name || one.id}（${one.id}）`, selected: one.id === prepared.warehouseId,
    })));
    ui.stock.value = String(prepared.stock);
  }

  return Object.freeze({
    getDraftPayload: () => (prepared
      ? confirmationOf(drafts, { stock: ui.stock.value, warehouseId: ui.warehouse.value, imagesByOffer })
      : null),
    render(record) {
      const entry = record?.stages.review;
      const waiting = entry?.status === STAGE_STATUS.WAITING && Boolean(entry.prepared?.cards);
      ui.section.hidden = !waiting;
      ui.confirm.disabled = Boolean(record?.lock);
      const next = waiting ? `${entry.attempts}:${JSON.stringify(entry.prepared)}` : '';
      if (next === source) return;
      source = next;
      prepared = waiting ? entry.prepared : null;
      if (!prepared) {
        ui.editor.replaceChildren();
        ui.gallery?.replaceChildren();
        imagesByOffer = new Map();
        return;
      }
      drafts = draftsOf(prepared);
      imagesByOffer = new Map(prepared.cards.flatMap((card) => card.items.map((item) => [item.offerId, [...(item.images || [])]])));
      activeOfferId = drafts[0]?.offerId || '';
      selectedIndex = 0;
      templateMeta = templateMetaOf(prepared);
      renderSummary();
      draw();
      renderGallery();
    },
  });
}
