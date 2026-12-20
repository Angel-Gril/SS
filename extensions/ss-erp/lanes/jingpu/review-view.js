// 通道页面上第 7 阶段「审核」（方案 1 左表右图同屏分栏）：
//   - 左半屏：编辑表（product-editor.js），改价格、折扣前价格、毛重、包装长宽高、标题，勾选要上传的货号，设库存和仓库；
//   - 右半屏：可视化图片画廊（ui.gallery 可选），按货号切换预览大图，支持单张删除、前移/后移调序（首图即主图），
//     并同步回左侧缩略图和确认上传的图片数组（经 review.js 的 acceptReview 硬校验）。
import { renderProductEditor } from '../../pages/donor/ui/modules/product-editor.js';
import { isDraftUploadEnabled, setDraftUploadEnabled } from '../../pages/donor/ui/modules/sku-upload-selection.js';
import { buildReviewCsv, triggerCsvDownload } from '../../shared/ozon/excel-export.js';
import { createReviewGallery } from '../../shared/ozon/review-gallery.js';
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

/** 编辑表的行 + 库存和仓库 + 可选图片修改 + 可选换新货号后缀 → 交给 review.js 的 acceptReview 的内容。 */
export function confirmationOf(drafts, { stock, warehouseId, imagesByOffer = null, mergeMode = 'auto', mergeModelName = '', offerSuffix = '' }) {
  return {
    items: drafts.map((draft) => ({
      offerId: draft.offerId,
      upload: isDraftUploadEnabled(draft),
      ...Object.fromEntries(Object.entries(REVIEW_FIELDS).map(([key, label]) => [key, draft.fields[label]])),
      ...(imagesByOffer && imagesByOffer.has(draft.offerId) ? { images: [...imagesByOffer.get(draft.offerId)] } : {}),
    })),
    stock: Number(stock),
    warehouseId: Number(warehouseId) || null,
    mergeMode: String(mergeMode || 'auto'),
    mergeModelName: String(mergeModelName || '').trim(),
    ...(String(offerSuffix || '').trim() ? { offerSuffix: String(offerSuffix).trim() } : {}),
  };
}

/**
 * ui：section、summary、issues、editor、stock、warehouse、dialog、dialogTitle、dialogValue、dialogSave、confirm；
 * 可选 issuesBox、issuesTitle、gallery（右侧可视化图片画廊）。
 */
export function createReviewView({ ui, confirm, report, onRegenerateImage = null }) {
  let source = '';
  let prepared = null;
  let drafts = [];
  let templateMeta = null;
  let editing = null;
  let imagesByOffer = new Map();
  let activeOfferSuffix = '';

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

  const gallery = createReviewGallery({ container: ui.gallery, onMainImageChange: syncRowMainImage, onRegenerateImage });
  const renderGallery = () => gallery.render({ prepared, imagesByOffer });

  function onFieldChange(change) {
    const target = drafts.find((draft) => draft.rowIndex === Number(change?.rowIndex));
    if (target && gallery.selectOffer(target.offerId)) renderGallery();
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

  const currentConfirmPayload = () => confirmationOf(drafts, {
    stock: ui.stock.value,
    warehouseId: ui.warehouse.value,
    imagesByOffer,
    mergeMode: ui.mergeMode?.value || 'auto',
    mergeModelName: ui.mergeName?.value || '',
    offerSuffix: activeOfferSuffix,
  });
  ui.confirm.addEventListener('click', () => { confirm(currentConfirmPayload()); });
  ui.reprefixBtn?.addEventListener('click', () => {
    if (!prepared) return;
    const nextNum = activeOfferSuffix ? (Number(activeOfferSuffix.replace(/^v/i, '')) || 2) + 1 : 2;
    activeOfferSuffix = `v${nextNum}`;
    for (const draft of drafts) {
      draft.skuCode = `${draft.offerId}-${activeOfferSuffix}`;
      draft.skuPrefix = `${prepared.offerBase}-${activeOfferSuffix}`;
      setDraftUploadEnabled(draft, true);
    }
    ui.reprefixBtn.textContent = `已切新货号（-${activeOfferSuffix}，点此再换 +v${nextNum + 1}）`;
    draw();
    report(`已切换为新货号后缀 -${activeOfferSuffix}（不会覆盖 Ozon 已有/归档商品），可点「确认上架到 Ozon」作为新卡片上传。`);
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
    getDraftPayload: () => (prepared ? currentConfirmPayload() : null),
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
      activeOfferSuffix = '';
      const hasExisting = prepared.cards.some((card) => card.items.some((item) => item.state !== 'new'));
      if (ui.reprefixBtn) {
        ui.reprefixBtn.hidden = !hasExisting;
        ui.reprefixBtn.textContent = '换新货号重传（+v2）';
      }
      imagesByOffer = new Map(prepared.cards.flatMap((card) => card.items.map((item) => [item.offerId, [...(item.images || [])]])));
      gallery.reset(drafts[0]?.offerId || '');
      templateMeta = templateMetaOf(prepared);
      renderSummary();
      draw();
      renderGallery();
    },
  });
}
