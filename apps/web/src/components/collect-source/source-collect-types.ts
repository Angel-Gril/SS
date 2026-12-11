import { normalizeSourceStandardAttributes } from 'shared/source-standard-attributes';
import type { OzonListingDraftView as OzonListingDraft } from 'shared';

export type PlatformFilter = 'all' | '1688' | 'pdd' | 'taobao' | 'tmall' | 'xianyu';
export type DetailSection = 'overview' | 'sku' | 'attributes' | 'images' | 'translation' | 'listing';
export type BadgeTone = 'ok' | 'warn' | 'muted' | 'info';

export interface ReadinessBadge {
  label: string;
  tone: BadgeTone;
  title?: string;
}

export interface SourceCollectItem {
  id: string;
  title: string;
  sourceUrl: string | null;
  sourcePlatform: string | null;
  sourceProductId: string | null;
  sku: string | null;
  images: string[] | null;
  purchasePrice: string | null;
  currency: string | null;
  status: string;
  createdAt: string;
  updatedAt?: string;
  variants?: unknown[] | null;
  metadata?: Record<string, unknown> | null;
}

export type SourceStandardModel = ReturnType<typeof normalizeSourceStandardAttributes>;

export interface OzonShopOption {
  id: string;
  name: string;
  platform: string;
}

export interface AiContentStructuredDraft {
  title?: string;
  description?: string;
  bulletPoints?: string[];
  searchTags?: string[];
  warnings?: string[];
  confidence?: number;
}

export interface AiContentDraft {
  text: string;
  structured?: AiContentStructuredDraft;
  source: 'cache' | 'provider';
  provider: string;
  model: string;
  generatedAt: string;
  usage?: Record<string, unknown> | null;
}

export interface SourceOzonCategoryCandidate {
  categoryId: number;
  typeId: number;
  categoryName: string;
  typeName: string;
  categoryNameZh?: string;
  typeNameZh?: string;
  displayPathZh?: string;
  displayPathRu?: string;
  translationStatus?: 'complete' | 'partial' | 'missing' | string;
  untranslatedTerms?: string[];
  score: number;
  label: 'recommended' | 'optional' | 'risky';
  selected: boolean;
  source: string;
  confirmationCount: number;
  transitionVersion: number;
  reasons: string[];
  attributePlan: {
    candidates: Array<{ standardKey: string; attributeName: string; values: string[]; needsDictionaryResolution: boolean }>;
    missingRequired: Array<{ attributeId: number; attributeName: string; standardKey: string; reason: string }>;
  };
}

export interface SourceOzonCategoryCandidateResponse {
  signature: string;
  catalogRevision: string;
  sourceSnapshotId: string | null;
  sourceProfileHash: string | null;
  historyMode: 'v2' | 'legacy_tenant';
  candidates: SourceOzonCategoryCandidate[];
}

export interface SourceOzonCategoryConfirmationResponse {
  transitionVersion: number;
  metadataPatch: Record<string, unknown>;
}

export interface PackageFormState {
  weightG: string;
  lengthMm: string;
  widthMm: string;
  heightMm: string;
}

export interface ListingWorkflowIdentityTarget {
  identityKey: string;
  itemId: string;
  shopId: string;
  selectedSkuKeys: string[];
  skuIdentity: string;
}

export interface ListingWorkflowContextSnapshot {
  categoryContextKey: string;
  identityKey: string;
  workflow: OzonListingDraft;
}

export interface SourcePublishContextSnapshot {
  categoryContextKey: string;
  identityKey: string;
  workflowId: string | null;
}

export const platformTabs: Array<{ key: PlatformFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: '1688', label: '1688' },
  { key: 'pdd', label: 'PDD' },
  { key: 'taobao', label: '淘宝' },
  { key: 'tmall', label: '天猫' },
  { key: 'xianyu', label: '闲鱼' },
];

export const detailSections: Array<{ key: DetailSection; label: string }> = [
  { key: 'overview', label: '概览' },
  { key: 'sku', label: 'SKU' },
  { key: 'attributes', label: '属性' },
  { key: 'images', label: '图片' },
  { key: 'translation', label: '翻译' },
  { key: 'listing', label: '上架检查' },
];

export const sourceListingStatusLegend = '可上架 / 待复核 / 阻断 / 真实商品标题 / 俄文标题/描述 / Ozon 类目/type / Ozon 必填属性/字典值 / 颜色尺码变体 / 重量 / 包装尺寸 / 销售受限/出口限制';
export const SOURCE_CYRILLIC_TEXT_RE = /[А-Яа-яЁё]/;
export const SOURCE_CJK_TEXT_RE = /[㐀-鿿]/;
export const SOURCE_PUBLISH_SHOP_STORAGE_KEY = 'ss-erp:source-publish:last-ozon-shop-id';
export const SOURCE_LISTING_HANDOFF_KEYS = [
  'supplyGoodsId',
  'snapshotId',
  'snapshotVersion',
  'sourceProductId',
  'platform',
  'section',
  'workflowId',
  'attemptId',
] as const;
