import { buildSourceRichContentPlan } from 'shared/source-rich-content-plan';
import { normalizeSourceStandardAttributes } from 'shared/source-standard-attributes';
import { inferOzonSourceSellerOrigin } from 'shared/ozon-seller-origin';
import {
  cleanPublishName,
  containsCjkText,
  containsRussianText,
} from '../../services/collect-title-normalizer.js';
import { transferSourceProductImages } from '../../services/source-image-transfer.js';
import { buildSourceProductProfile } from '../../services/source-product-profile.js';
import { metadataRecord } from './category-helpers.js';
import { normalizePublishImageList } from './publish-media-helpers.js';
import {
  DESCRIPTION_MAX_LENGTH,
  sanitizePublishDescription,
} from './variant-sanitize.js';

function draftRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}

function russianDraftText(value: unknown, maxLength: number): string {
  const text = maxLength === 200 ? cleanPublishName(value).slice(0, maxLength) : sanitizePublishDescription(value, maxLength);
  return text && containsRussianText(text) ? text : '';
}

function collectAiDraftSearchTags(drafts: Record<string, unknown>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const draft of [draftRecord(drafts.title), draftRecord(drafts.description)]) {
    const structured = draftRecord(draft.structured);
    const tags = Array.isArray(structured.searchTags) ? structured.searchTags : [];
    for (const raw of tags) {
      const tag = cleanPublishName(raw).slice(0, 80);
      if (!tag || !containsRussianText(tag) || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
      if (out.length >= 12) return out;
    }
  }
  return out;
}

function collectAiRichContentTextBlocks(descriptionDraft: Record<string, any>): string[] {
  const structured = draftRecord(descriptionDraft.structured);
  const rawBlocks = Array.isArray(structured.richContentBlocks)
    ? structured.richContentBlocks
    : Array.isArray(structured.bulletPoints)
      ? structured.bulletPoints
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawBlocks) {
    const text = sanitizePublishDescription(raw, 600);
    if (!text || !containsRussianText(text) || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= 8) break;
  }
  if (!out.length) {
    const fallback = russianDraftText(descriptionDraft.text, 900);
    if (fallback) out.push(fallback);
  }
  return out;
}

function buildAiRichContentDraft(meta: Record<string, unknown>, descriptionDraft: Record<string, any>): Record<string, unknown> | null {
  const textBlocks = collectAiRichContentTextBlocks(descriptionDraft);
  if (!textBlocks.length) return null;
  const blocks: Array<Record<string, string>> = textBlocks.map((text) => ({ type: 'text', text }));
  for (const url of normalizePublishImageList(meta.sourceDetailImages).slice(0, 12)) {
    blocks.push({ type: 'image', url });
  }
  return {
    status: 'ai_generated_reviewable',
    source: 'ai_product_content',
    locale: 'ru',
    plan: buildSourceRichContentPlan({ title: meta.sourceTitleRaw || meta.publishTitleRu || meta.title, metadata: meta, variants: meta.skuItems }),
    blocks,
  };
}

export function isPublishableSourceRichContentDraft(value: unknown): boolean {
  const draft = metadataRecord(value);
  if (!draft || !Object.keys(draft).length) return false;
  const status = String(draft.status || '').trim();
  const source = String(draft.source || '').trim();
  const locale = String(draft.locale || '').trim().toLowerCase();
  const blocks = Array.isArray(draft.blocks) ? draft.blocks : [];
  if (status !== 'ai_generated_reviewable' && source !== 'ai_product_content' && locale !== 'ru') return false;
  return blocks.some((block) => {
    const row = metadataRecord(block);
    return String(row.type || '') === 'text' && containsRussianText(row.text);
  });
}

export function publishableSourceRichContentPayload(value: unknown): string {
  const draft = metadataRecord(value);
  if (!isPublishableSourceRichContentDraft(draft)) return '';
  const blocks = Array.isArray(draft.blocks) ? [...draft.blocks] : [];
  const sizeChartBlock = buildPublishableSizeChartBlock(draft.plan);
  if (sizeChartBlock) {
    const firstImageIndex = blocks.findIndex((block) => metadataRecord(block).type === 'image');
    if (firstImageIndex >= 0) blocks.splice(firstImageIndex, 0, sizeChartBlock);
    else blocks.push(sizeChartBlock);
  }
  return JSON.stringify({ blocks });
}

function publishableSizeChartTitle(plan: Record<string, unknown>, sizeChart: Record<string, unknown>): string {
  const tableTitle = cleanPublishName(sizeChart.tableTitle).slice(0, 120);
  if (tableTitle) return tableTitle;
  const templateKey = String(plan.templateKey || '').toLowerCase();
  const templateLabel = String(plan.templateLabel || '').toLowerCase();
  const profile = String(sizeChart.mappingProfile || '').toLowerCase();
  const context = `${templateKey} ${templateLabel} ${profile}`;
  if (/men_apparel|apparel_mens|муж|男装|男士/.test(context)) return 'Таблица размеров мужской одежды';
  if (/children_apparel|apparel_children|童装|детск/.test(context)) return 'Таблица размеров детской одежды';
  if (/women_shoes|shoes_women|女鞋/.test(context)) return 'Таблица размеров женской обуви';
  if (/men_shoes|shoes_men|男鞋/.test(context)) return 'Таблица размеров мужской обуви';
  if (/bra|文胸|胸罩/.test(context)) return 'Таблица размеров бюстгальтеров';
  if (/underwear|apparel_underwear|内衣|内裤|трус/.test(context)) return 'Таблица размеров нижнего белья';
  if (/women_apparel|apparel_sleepwear|女装|睡衣|睡裙/.test(context)) return 'Таблица размеров женской одежды';
  return 'Таблица размеров';
}

function buildPublishableSizeChartBlock(planInput: unknown): Record<string, unknown> | null {
  const plan = metadataRecord(planInput);
  const sizeChart = metadataRecord(plan.sizeChart);
  const tableRows = Array.isArray(sizeChart.tableRows)
    ? sizeChart.tableRows
      .map((row) => metadataRecord(row))
      .filter((row) => Object.values(row).some((value) => String(value || '').trim()))
      .slice(0, 12)
    : [];
  if (!tableRows.length) return null;
  const columns = Array.isArray(sizeChart.tableColumns)
    ? sizeChart.tableColumns.map((value) => cleanPublishName(value).slice(0, 60)).filter(Boolean).slice(0, 6)
    : [];
  return {
    type: 'size_chart',
    title: publishableSizeChartTitle(plan, sizeChart),
    columns: columns.length ? columns : ['尺码', '俄罗斯尺码'],
    rows: tableRows,
  };
}

export function applyAiContentDraftsToPublishMetadata(input: unknown): { metadata: Record<string, unknown>; applied: string[] } {
  const metadata = metadataRecord(input);
  const drafts = metadataRecord(metadata.aiContentDrafts);
  const titleDraft = draftRecord(drafts.title);
  const descriptionDraft = draftRecord(drafts.description);
  const applied: string[] = [];
  const appliedFlags = metadataRecord(metadata.aiContentPublishApplied);

  if (!String(metadata.publishTitleRu || '').trim()) {
    const title = russianDraftText(titleDraft.text, 200);
    if (title) {
      metadata.publishTitleRu = title;
      delete metadata.titleNeedsReview;
      applied.push('publishTitleRu');
      appliedFlags.title = true;
    }
  }

  if (!String(metadata.publishDescriptionRu || '').trim()) {
    const description = russianDraftText(descriptionDraft.text, DESCRIPTION_MAX_LENGTH);
    if (description) {
      metadata.publishDescriptionRu = description;
      applied.push('publishDescriptionRu');
      appliedFlags.description = true;
    }
  }

  if (!Array.isArray(metadata.sourceSearchTagsRu) || !metadata.sourceSearchTagsRu.length) {
    const tags = collectAiDraftSearchTags(drafts);
    if (tags.length) {
      metadata.sourceSearchTagsRu = tags;
      applied.push('sourceSearchTagsRu');
      appliedFlags.searchTags = true;
    }
  }

  if (!String(metadata.sourceRichDescriptionJson || '').trim() && !isPublishableSourceRichContentDraft(metadata.sourceRichContentDraft)) {
    const richContentDraft = buildAiRichContentDraft(metadata, descriptionDraft);
    if (richContentDraft) {
      metadata.sourceRichContentDraft = richContentDraft;
      applied.push('sourceRichContentDraft');
      appliedFlags.richContent = true;
    }
  }

  if (Object.keys(appliedFlags).length) metadata.aiContentPublishApplied = appliedFlags;
  return { metadata, applied };
}

export function normalizeCollectedSourceVideos(value: unknown): { url: string; coverUrl?: string; title?: string }[] {
  if (!Array.isArray(value)) return [];
  const out: { url: string; coverUrl?: string; title?: string }[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const url = String(row.url || row.videoUrl || row.src || row.link || '').trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const coverUrl = String(row.coverUrl || row.cover || row.poster || row.preview || row.thumbnail || '').trim();
    const title = cleanPublishName(row.title || row.name || row.caption || '').slice(0, 200);
    const next: { url: string; coverUrl?: string; title?: string } = { url };
    if (/^https?:\/\//i.test(coverUrl)) next.coverUrl = coverUrl;
    if (title) next.title = title;
    out.push(next);
    if (out.length >= 10) break;
  }
  return out;
}

export function finiteMetadataNumber(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function cleanMetadataText(value: unknown, maxLength = 500): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, maxLength) : '';
}

function cleanRawSourceText(value: unknown, maxLength = DESCRIPTION_MAX_LENGTH): string {
  const text = String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? text.slice(0, maxLength).trim() : '';
}

function normalizeCollectedCategoryPath(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => cleanMetadataText(
        item && typeof item === 'object'
          ? (item as Record<string, unknown>).name
            ?? (item as Record<string, unknown>).title
            ?? (item as Record<string, unknown>).text
            ?? (item as Record<string, unknown>).value
          : item,
        120,
      ))
      .filter(Boolean)
      .slice(0, 8);
  }
  if (typeof value === 'string') {
    return value.split(/>|\/|»|›|,/)
      .map((part) => cleanMetadataText(part, 120))
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

function normalizeCollectedSourceAttributes(value: unknown): { id?: number; name: string; value: string }[] {
  if (!Array.isArray(value)) return [];
  const out: { id?: number; name: string; value: string }[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const name = cleanMetadataText(row.name ?? row.key ?? row.attrName ?? row.title, 160);
    const attrValue = cleanMetadataText(row.value ?? row.attrValue ?? row.text ?? row.content, 500);
    if (!name || !attrValue) continue;
    const key = `${name}\u0000${attrValue}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const next: { id?: number; name: string; value: string } = { name, value: attrValue };
    const id = finiteMetadataNumber(row.id);
    if (id != null) next.id = id;
    out.push(next);
    if (out.length >= 100) break;
  }
  return out;
}

function normalizeCollectedSourceImageList(value: unknown, maxLength = 100): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const text = String(item || '').trim();
    if (!/^https?:\/\//i.test(text) || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= maxLength) break;
  }
  return out;
}

function normalizeCollectedPackagingRows(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  const rows: unknown[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    const color = cleanMetadataText(row.color ?? row.colour ?? row['颜色'], 120);
    const size = cleanMetadataText(row.size ?? row.spec ?? row.specText ?? row['尺码'] ?? row['规格'], 120);
    if (color) next.color = color;
    if (size) next.size = size;
    for (const key of ['lengthMm', 'widthMm', 'heightMm', 'volumeCm3', 'weightG'] as const) {
      const number = finiteMetadataNumber(row[key]);
      if (number != null && number > 0) next[key] = number;
    }
    const encoded = JSON.stringify(next);
    if (encoded === '{}' || seen.has(encoded)) continue;
    seen.add(encoded);
    rows.push(next);
    if (rows.length >= 200) break;
  }
  return rows;
}

export function cloneMetadataJson(value: unknown, maxArrayLength = 100): unknown {
  if (Array.isArray(value)) {
    return value.slice(0, maxArrayLength).map((item) => cloneMetadataJson(item, maxArrayLength));
  }
  if (!value || typeof value !== 'object') return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}

export function buildCollectedGoodsMetadata(input: {
  title?: unknown;
  publishTitle?: unknown;
  sourceTitleRaw?: unknown;
  sourceLocale?: unknown;
  description?: unknown;
  richDescriptionJson?: unknown;
  sourceVideos?: unknown;
  descriptionFetchDiagnostics?: unknown;
  descriptionFetchTrace?: unknown;
  [key: string]: unknown;
}): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  const publishTitle = String(input.publishTitle || '').trim();
  const titleNeedsReview = containsCjkText(input.title) || containsCjkText(input.sourceTitleRaw) || containsCjkText(publishTitle);
  if (publishTitle && !containsCjkText(publishTitle)) metadata.publishTitleRu = publishTitle;
  const publishOfferId = cleanMetadataText(input.publishOfferId, 120);
  if (publishOfferId) metadata.publishOfferId = publishOfferId;
  const offerIdRule = cleanMetadataText(input.offerIdRule, 120);
  if (offerIdRule) metadata.offerIdRule = offerIdRule;
  if (Array.isArray(input.sourceSearchTagsRu)) {
    const cleanTags = input.sourceSearchTagsRu
      .map((t) => cleanMetadataText(t, 40))
      .filter(Boolean)
      .slice(0, 25);
    if (cleanTags.length) metadata.sourceSearchTagsRu = cleanTags;
  }
  if (input.sourceTitleRaw) metadata.sourceTitleRaw = String(input.sourceTitleRaw);
  if (input.sourceLocale) metadata.sourceLocale = String(input.sourceLocale);
  if (input.sourcePlatform) metadata.sourcePlatform = String(input.sourcePlatform);
  if (input.extensionVersion) metadata.extensionVersion = String(input.extensionVersion).slice(0, 40);
  const sourceDescription = sanitizePublishDescription(input.description);
  const sourceDescriptionRaw = cleanRawSourceText(input.description);
  if (sourceDescriptionRaw) metadata.sourceDescriptionRaw = sourceDescriptionRaw;
  if (sourceDescription && containsRussianText(sourceDescription)) metadata.sourceDescriptionRu = sourceDescription;
  if (input.richDescriptionJson) metadata.sourceRichDescriptionJson = String(input.richDescriptionJson);
  const sourceMainImages = normalizeCollectedSourceImageList(input.sourceMainImages);
  if (sourceMainImages.length) metadata.sourceMainImages = sourceMainImages;
  const sourceDetailImages = normalizeCollectedSourceImageList(input.sourceDetailImages);
  if (sourceDetailImages.length) metadata.sourceDetailImages = sourceDetailImages;
  const sourcePackagingRows = normalizeCollectedPackagingRows(input.sourcePackagingRows);
  if (sourcePackagingRows.length) metadata.sourcePackagingRows = sourcePackagingRows;
  const sourceRichContentDraft = cloneMetadataJson(input.sourceRichContentDraft);
  if (sourceRichContentDraft && typeof sourceRichContentDraft === 'object') metadata.sourceRichContentDraft = sourceRichContentDraft;
  const sourceVideos = normalizeCollectedSourceVideos(input.sourceVideos);
  if (sourceVideos.length) metadata.sourceVideos = sourceVideos;
  const categoryPath = normalizeCollectedCategoryPath(input.categoryPath);
  if (categoryPath.length) metadata.categoryPath = categoryPath;
  const categoryName = cleanMetadataText(input.categoryName || categoryPath[categoryPath.length - 1], 160);
  if (categoryName) metadata.categoryName = categoryName;
  const sourceAttributes = normalizeCollectedSourceAttributes(input.attributes);
  if (sourceAttributes.length) metadata.sourceAttributes = sourceAttributes;
  const sourceStandardVariants = [
    input.selectedSku,
    ...(Array.isArray(input.skuItems) ? input.skuItems : []),
    ...(Array.isArray(input.variants) ? input.variants : []),
  ].filter((entry) => !!entry && typeof entry === 'object' && !Array.isArray(entry));
  const sourceStandardAttributes = normalizeSourceStandardAttributes({
    title: input.sourceTitleRaw ?? input.title,
    variants: sourceStandardVariants,
    metadata: {
      sourceAttributes,
      sourcePackagingRows,
      categoryPath,
      categoryName,
      weightG: finiteMetadataNumber(input.weightG),
      lengthMm: finiteMetadataNumber(input.lengthMm),
      widthMm: finiteMetadataNumber(input.widthMm),
      heightMm: finiteMetadataNumber(input.heightMm),
    },
  });
  metadata.sourceStandardAttributes = cloneMetadataJson(sourceStandardAttributes);
  const priceText = cleanMetadataText(input.priceText, 200);
  if (priceText) metadata.priceText = priceText;
  const unitPriceText = cleanMetadataText(input.unitPriceText, 200);
  if (unitPriceText) metadata.unitPriceText = unitPriceText;
  const displayPrice = cleanMetadataText(input.displayPrice, 200);
  if (displayPrice) metadata.displayPrice = displayPrice;
  const ladderPrices = cloneMetadataJson(input.ladderPrices);
  if (Array.isArray(ladderPrices) && ladderPrices.length) metadata.ladderPrices = ladderPrices;
  const priceSourceType = cleanMetadataText(input.priceSourceType, 120);
  if (priceSourceType) metadata.priceSourceType = priceSourceType;
  const priceConfidence = cleanMetadataText(input.priceConfidence, 80);
  if (priceConfidence) metadata.priceConfidence = priceConfidence;
  for (const key of ['weightG', 'lengthMm', 'widthMm', 'heightMm', 'shippingCny', 'totalCostCny'] as const) {
    const number = finiteMetadataNumber(input[key]);
    if (number != null) metadata[key] = number;
  }
  const selectedSku = cloneMetadataJson(input.selectedSku);
  if (selectedSku && typeof selectedSku === 'object') metadata.selectedSku = selectedSku;
  const skuItems = cloneMetadataJson(input.skuItems);
  if (Array.isArray(skuItems) && skuItems.length) metadata.skuItems = skuItems;
  if (input.ozonInsights) metadata.ozonInsights = cloneMetadataJson(input.ozonInsights);
  const deliveryText = cleanMetadataText(input.deliveryText, 200);
  if (deliveryText) metadata.deliveryText = deliveryText;
  const inferredSellerOrigin = inferOzonSourceSellerOrigin({
    sourcePlatform: metadata.sourcePlatform ?? input.sourcePlatform,
    salesSchema: input.salesSchema,
    isCrossborder: input.isCrossborder,
    sourceSellerOrigin: input.sourceSellerOrigin,
    deliveryText,
    metadata,
  });
  if (inferredSellerOrigin !== 'unknown') {
    metadata.sourceSellerOrigin = inferredSellerOrigin;
  }
  const rawSourceProduct = cloneMetadataJson(input.rawSourceProduct);
  if (rawSourceProduct && typeof rawSourceProduct === 'object') metadata.rawSourceProduct = rawSourceProduct;
  const rejectedAssets = cloneMetadataJson(input.rejectedAssets);
  if (Array.isArray(rejectedAssets) && rejectedAssets.length) metadata.rejectedAssets = rejectedAssets;
  const extractionDiagnostics = cloneMetadataJson(input.extractionDiagnostics);
  if (extractionDiagnostics && typeof extractionDiagnostics === 'object') metadata.extractionDiagnostics = extractionDiagnostics;
  if (input.descriptionFetchDiagnostics && typeof input.descriptionFetchDiagnostics === 'object') {
    metadata.descriptionFetchDiagnostics = input.descriptionFetchDiagnostics;
  }
  if (input.descriptionFetchTrace && typeof input.descriptionFetchTrace === 'object') {
    metadata.descriptionFetchTrace = input.descriptionFetchTrace;
  }
  if (isDomesticCollectedSource(metadata.sourcePlatform ?? input.sourcePlatform)) {
    const sourceProductProfile = buildSourceProductProfile({
      title: String(input.sourceTitleRaw ?? input.title ?? ''),
      sourcePlatform: String(metadata.sourcePlatform ?? input.sourcePlatform ?? ''),
      sourceProductId: String(input.sourceProductId ?? ''),
      metadata,
      variants: sourceStandardVariants,
    });
    metadata.sourceProductProfile = cloneMetadataJson(sourceProductProfile, 200);
  }
  if (titleNeedsReview) metadata.titleNeedsReview = true;
  return metadata;
}

function rewriteSourceRichContentDraftImages(value: unknown, replacements: Map<string, string>): unknown {
  if (!replacements.size) return value;
  if (typeof value === 'string') return replacements.get(value) || value;
  if (Array.isArray(value)) return value.map((item) => rewriteSourceRichContentDraftImages(item, replacements));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = rewriteSourceRichContentDraftImages(entry, replacements);
  }
  return out;
}

export function isDomesticCollectedSource(value: unknown): boolean {
  return ['1688', 'pdd', 'pinduoduo', 'taobao', 'tmall', 'xianyu', 'goofish'].includes(String(value || '').trim().toLowerCase());
}

function parsePositiveSourceMoney(value: unknown): number | null {
  if (value == null || value === '') return null;
  const raw = String(value).replace(/,/g, '').match(/([0-9]+(?:\.[0-9]+)?)/)?.[1];
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function isGenericDomesticSourceTitle(value: unknown, platform: unknown): boolean {
  const title = String(value || '').trim();
  const source = String(platform || '').trim().toLowerCase();
  if (!title) return true;
  if (source === 'pdd' || source === 'pinduoduo') {
    return /拼多多批发\s*-\s*拼多多官方采购批发平台|拼多多官方采购批发平台|多多批发首页|^PDD\s*商品$/i.test(title);
  }
  if (source === 'taobao') return /淘宝网首页|网页无障碍|^淘宝商品$/i.test(title);
  if (source === 'tmall') return /天猫tmall|天猫首页|^天猫商品$/i.test(title);
  if (source === 'xianyu' || source === 'goofish') return /闲鱼首页|^闲鱼商品$/i.test(title);
  return false;
}

export function validateDomesticCollectPayload(input: Record<string, unknown>): string | null {
  if (!isDomesticCollectedSource(input.sourcePlatform)) return null;
  const platform = input.sourcePlatform;
  const title = input.sourceTitleRaw || input.title;
  if (isGenericDomesticSourceTitle(title, platform)) {
    return '采集结果不完整：当前只读到了平台页标题，没有读到商品标题。请等页面商品信息加载完成后重新采集。';
  }

  const images = [
    ...(Array.isArray(input.images) ? input.images : []),
    ...(Array.isArray(input.sourceMainImages) ? input.sourceMainImages : []),
  ].filter(Boolean);
  const skuCount = [
    ...(Array.isArray(input.skuItems) ? input.skuItems : []),
    ...(Array.isArray(input.variants) ? input.variants : []),
  ].filter(Boolean).length;
  const attributes = Array.isArray(input.attributes) ? input.attributes.filter(Boolean).length : 0;
  const positivePrice = parsePositiveSourceMoney(input.priceText)
    ?? parsePositiveSourceMoney(input.price)
    ?? parsePositiveSourceMoney(input.totalCostCny);
  const description = String(input.description || '').trim();

  if (!images.length && !skuCount && !positivePrice && !attributes && description.length < 20) {
    return '采集结果不完整：标题、价格、SKU、图片和详情都没有形成有效命中，已阻止保存空壳商品。';
  }
  return null;
}

export async function prepareCollectedSourceImageMetadata(input: {
  images?: unknown;
  sourceMainImages?: unknown;
  sourceDetailImages?: unknown;
  sourceVideos?: unknown;
  sourcePlatform?: unknown;
  sourceRichContentDraft?: unknown;
}, userId: string): Promise<{
  images: string[];
  metadataPatch: Record<string, unknown>;
}> {
  const isSource = isDomesticCollectedSource(input.sourcePlatform);
  const sourceMainFromImages = normalizeCollectedSourceImageList(input.images);
  const sourceMainFromField = normalizeCollectedSourceImageList(input.sourceMainImages);
  const mainRaw = isSource
    ? (sourceMainFromImages.length ? sourceMainFromImages : sourceMainFromField)
    : (Array.isArray(input.images) ? input.images : []);
  const detailRaw = isSource ? normalizeCollectedSourceImageList(input.sourceDetailImages) : [];

  const mainTransfer = await transferSourceProductImages({ images: mainRaw, sourcePlatform: input.sourcePlatform, userId });
  const metadataPatch: Record<string, unknown> = {};
  if (isSource && mainTransfer.images.length) metadataPatch.sourceMainImages = mainTransfer.images;
  if (mainTransfer.diagnostic) metadataPatch.sourceImageTransfer = mainTransfer.diagnostic;

  let detailImages: string[] = [];
  if (detailRaw.length) {
    const detailTransfer = await transferSourceProductImages({ images: detailRaw, sourcePlatform: input.sourcePlatform, userId });
    detailImages = detailTransfer.images;
    if (isSource && detailImages.length) metadataPatch.sourceDetailImages = detailImages;
    if (detailTransfer.diagnostic) metadataPatch.sourceDetailImageTransfer = detailTransfer.diagnostic;
  }

  if (input.sourceRichContentDraft && detailRaw.length && detailImages.length) {
    const replacements = new Map<string, string>();
    detailRaw.forEach((url, index) => {
      if (detailImages[index]) replacements.set(url, detailImages[index]!);
    });
    metadataPatch.sourceRichContentDraft = rewriteSourceRichContentDraftImages(input.sourceRichContentDraft, replacements);
  }

  if (isSource) {
    const sourceVideos = normalizeCollectedSourceVideos(input.sourceVideos);
    if (sourceVideos.length) metadataPatch.sourceVideos = sourceVideos;
  }

  return { images: mainTransfer.images, metadataPatch };
}
