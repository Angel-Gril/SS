// 通道页面上第 7 阶段「审核」的编辑表：用旧工作台从精铺移植过来的编辑表 pages/donor/ui/modules/product-editor.js，
// 每个货号一行。价格、折扣前价格、毛重、包装长宽高、标题可以改，属性只显示；勾掉的货号不上传。
// 只显示和收集修改，校验在 review.js 的 acceptReview 里。
//   - 货号前缀列和「复制」按钮是编辑表自带的：货号由通道按货源商品号定，复制 SKU 也不做，点了只提示、不改草稿；
//   - 表格只在草稿变了（重新进入审核）时重建，记录别的变化不打断人正在改的内容。
import { renderProductEditor } from '../../pages/donor/ui/modules/product-editor.js';
import { isDraftUploadEnabled, setDraftUploadEnabled } from '../../pages/donor/ui/modules/sku-upload-selection.js';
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

/** 编辑表的行 + 库存和仓库 → 交给 review.js 的 acceptReview 的内容。 */
export function confirmationOf(drafts, { stock, warehouseId }) {
  return {
    items: drafts.map((draft) => ({
      offerId: draft.offerId, upload: isDraftUploadEnabled(draft),
      ...Object.fromEntries(Object.entries(REVIEW_FIELDS).map(([key, label]) => [key, draft.fields[label]])),
    })),
    stock: Number(stock),
    warehouseId: Number(warehouseId) || null,
  };
}

/**
 * ui：section、summary、issues、editor、stock、warehouse、dialog、dialogTitle、dialogValue、dialogSave、confirm 几个节点
 * （见 workbench.html）。confirm(value) 提交审核；report(text) 显示提示。
 */
export function createReviewView({ ui, confirm, report }) {
  let source = '';
  let prepared = null;
  let drafts = [];
  let templateMeta = null;
  let editing = null;

  const draw = () => renderProductEditor({
    container: ui.editor, drafts, templateMeta, onFieldChange, onOpenLongText,
  });
  function onFieldChange(change) {
    const { rerender, message } = applyChange(drafts, change);
    if (message) report(message);
    if (rerender) draw();
  }
  // 长文本（标题、长属性值）在对话框里看和改；属性只能看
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
    confirm(confirmationOf(drafts, { stock: ui.stock.value, warehouseId: ui.warehouse.value }));
  });

  function renderSummary() {
    const items = prepared.cards.flatMap((card) => card.items);
    const lines = [
      `${prepared.split.enabled ? `按款式拆成 ${prepared.cards.length} 张卡` : '一张卡'}，${items.length} 个货号`
        + `，默认上传 ${items.filter((item) => item.upload).length} 个`,
      prepared.split.reason,
    ];
    ui.summary.textContent = lines.filter(Boolean).join('。');
    ui.issues.replaceChildren(...[prepared.conflict, ...prepared.notes].filter(Boolean)
      .map((line) => element('li', { className: line === prepared.conflict ? 'is-blocking' : '', textContent: line })));
    ui.warehouse.replaceChildren(...prepared.warehouses.map((one) => element('option', {
      value: String(one.id), textContent: `${one.name || one.id}（${one.id}）`, selected: one.id === prepared.warehouseId,
    })));
    ui.stock.value = String(prepared.stock);
  }

  return Object.freeze({
    /** 记录变了就调用；只在等人确认时显示，草稿变了才重建表格。 */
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
        return;
      }
      drafts = draftsOf(prepared);
      templateMeta = templateMetaOf(prepared);
      renderSummary();
      draw();
    },
  });
}
