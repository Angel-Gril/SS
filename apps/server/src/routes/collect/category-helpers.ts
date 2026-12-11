import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma.js';
import { getConfig } from '../../config/system-config-schema.js';
import { generateAiText } from '../../services/ai-text.js';
import { createPrismaAiTranslationCacheStore, getCachedAiTranslation } from '../../services/ai-translation-cache.js';
import {
  createPrismaAiUsageStore,
  isUnknownAiOutcome,
  recordAiUsageEvent,
  reserveAiDailyLimit,
} from '../../services/ai-usage.js';
import {
  applyOzonCategoryCatalogLocalTranslations,
  buildOzonCategoryCatalog,
  enrichMissingOzonCategoryCatalogTranslations,
  translateOzonCategoryText as translateOzonCategoryCatalogText,
  type OzonCategoryCatalogEntry,
  type OzonCategoryCatalogStore,
  type OzonCategoryTranslationStatus,
} from '../../services/ozon-category-catalog.js';
import { buildSourceProductProfile, type SourceProductProfile } from '../../services/source-product-profile.js';
import { categoryTextScore, sourceCategorySearchTerms } from '../../services/source-ozon-category-recommendation.js';
import { containsCjkText, containsCyrillicText } from '../../services/collect-title-normalizer.js';

export type SourceOzonConfirmedMapping = {
  signature: string;
  categoryId: number;
  typeId: number;
  categoryName?: string | null;
  typeName?: string | null;
  confirmations?: number;
  mappingId?: string | null;
  transitionVersion?: number;
};

export type SourceOzonCategoryTreeNode = {
  description_category_id?: number;
  category_name?: string;
  type_id?: number;
  type_name?: string;
  children?: SourceOzonCategoryTreeNode[];
};

export type SourceOzonCategoryCandidate = {
  categoryId: number;
  typeId: number;
  categoryName: string;
  typeName: string;
  categoryNameZh: string;
  typeNameZh: string;
  displayPathZh: string;
  displayPathRu: string;
  translationStatus: OzonCategoryTranslationStatus;
  untranslatedTerms: string[];
  score: number;
  label: 'recommended' | 'optional' | 'risky';
  selected: boolean;
  source: 'shared_history' | 'tree_match';
  confirmationCount: number;
  mappingId: string | null;
  transitionVersion: number;
  reasons: string[];
  attributePlan: any;
};

export function metadataRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}

function normalizeSourceCategoryToken(value: unknown): string {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function sourceCategorySignature(item: { sourcePlatform?: unknown; metadata?: unknown }): string {
  const meta = metadataRecord(item.metadata);
  const platform = normalizeSourceCategoryToken(item.sourcePlatform || meta.sourcePlatform || 'source');
  const path = Array.isArray(meta.categoryPath) ? meta.categoryPath : [];
  const parts = path.map(normalizeSourceCategoryToken).filter(Boolean);
  const categoryName = normalizeSourceCategoryToken(meta.categoryName);
  if (categoryName && !parts.includes(categoryName)) parts.push(categoryName);
  return platform + '|' + parts.join('>');
}

export function sourceOzonLegacyConfirmedMappingWhere(userId: string, signature: string) {
  return {
    userId: String(userId || '').trim(),
    metadata: {
      path: ['sourceOzonCategoryConfirmed', 'signature'],
      equals: String(signature || '').trim(),
    },
  };
}

function translateOzonCategoryText(value: unknown): string {
  const translated = translateOzonCategoryCatalogText(value);
  return containsCjkText(translated) && !containsCyrillicText(translated) ? translated : '';
}

export function sourceOzonCategoryKey(categoryId: number, typeId: number): string {
  return String(categoryId) + ':' + String(typeId);
}

function uniqueCleanStrings(values: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function fallbackOzonCategoryTranslationAudit(parts: Array<{ raw: string; zh: string }>): {
  translationStatus: OzonCategoryTranslationStatus;
  untranslatedTerms: string[];
} {
  const meaningful = parts.filter((part) => String(part.raw || '').trim());
  const untranslatedTerms = uniqueCleanStrings(meaningful
    .filter((part) => !part.zh && !containsCjkText(part.raw))
    .map((part) => part.raw));
  if (untranslatedTerms.length === 0) return { translationStatus: 'complete', untranslatedTerms };
  const translatedCount = meaningful.filter((part) => !!part.zh).length;
  return {
    translationStatus: translatedCount > 0 ? 'partial' : 'missing',
    untranslatedTerms,
  };
}

function flattenOzonCategoryTree(nodes: SourceOzonCategoryTreeNode[] | null | undefined): Array<{ categoryId: number; typeId: number; categoryName: string; typeName: string }> {
  const out: Array<{ categoryId: number; typeId: number; categoryName: string; typeName: string }> = [];
  const walk = (rows: SourceOzonCategoryTreeNode[], parentCategory?: { id: number; name: string }) => {
    for (const row of rows) {
      const categoryId = Number(row.description_category_id);
      const typeId = Number(row.type_id);
      const currentCategory = Number.isFinite(categoryId) && categoryId > 0
        ? { id: categoryId, name: String(row.category_name || parentCategory?.name || '') }
        : parentCategory;
      if (currentCategory && Number.isFinite(typeId) && typeId > 0) {
        out.push({
          categoryId: currentCategory.id,
          typeId,
          categoryName: currentCategory.name,
          typeName: String(row.type_name || ''),
        });
      }
      if (Array.isArray(row.children)) walk(row.children, currentCategory);
    }
  };
  walk(Array.isArray(nodes) ? nodes : []);
  return out;
}

function isAdultSourceCategoryTerms(sourceTerms: string[]): boolean {
  const text = sourceTerms.join(' ');
  return /成人用品|情趣| секс|adult|интим|эротич|анальн|вагинальн|эрекц/i.test(text);
}

function isAdultOzonCategoryCandidate(candidate: { categoryName?: string | null; typeName?: string | null }): boolean {
  const text = normalizeSourceCategoryToken(String(candidate.categoryName || '') + ' ' + String(candidate.typeName || ''));
  return /товары для взрослых|секс|интим|эротич|анальн|вагинальн|эрекц|adult|成人用品|情趣/.test(text);
}

function isGenericSourceCategorySignature(signature: string): boolean {
  const rawParts = String(signature || '').split('|')[1] || '';
  const parts = rawParts.split('>').map(normalizeSourceCategoryToken).filter(Boolean);
  if (parts.length === 0) return true;
  const unique = Array.from(new Set(parts));
  return unique.every((part) => /^(服装|服饰|服饰内衣|衣服|clothing|одежда)$/.test(part));
}

export function buildSourceOzonCategoryCandidatesCore(
  input: {
    item: { sourcePlatform?: unknown; metadata?: unknown; title?: unknown; variants?: unknown };
    sourceSignature?: string;
    sourceProfile?: SourceProductProfile;
    categoryTree?: SourceOzonCategoryTreeNode[] | null;
    categoryCatalog?: OzonCategoryCatalogEntry[] | null;
    attributesByCategory?: Record<string, any[]>;
    confirmedMappings?: SourceOzonConfirmedMapping[];
  },
  deps: {
    getCollectedSourceStandardAttributes: (item: any) => any;
    buildSourceStandardOzonAttributePlan: (standard: any, attrs: any[], existing: any[]) => any;
  },
): SourceOzonCategoryCandidate[] {
  const signature = String(input.sourceSignature || '').trim() || sourceCategorySignature(input.item);
  const meta = metadataRecord(input.item.metadata);
  const standard = deps.getCollectedSourceStandardAttributes(input.item) || metadataRecord(meta.sourceStandardAttributes);
  const sourceProfile = input.sourceProfile || buildSourceProductProfile({
    title: input.item.title == null ? null : String(input.item.title),
    sourcePlatform: input.item.sourcePlatform == null ? null : String(input.item.sourcePlatform),
    metadata: input.item.metadata,
  });
  const sourceTerms = [
    ...(Array.isArray(meta.categoryPath) ? meta.categoryPath : []),
    meta.categoryName,
    input.item.title,
    sourceProfile.sourceTitle,
    sourceProfile.categoryName,
    ...sourceProfile.categoryPath,
    ...sourceProfile.categoryHints,
    ...sourceProfile.productIntentTerms,
    ...sourceProfile.productTypeHints,
    ...sourceProfile.genderSeasonHints,
  ].flatMap(sourceCategorySearchTerms).filter(Boolean);
  const byKey = new Map<string, SourceOzonCategoryCandidate>();
  const allCatalogRows = Array.isArray(input.categoryCatalog) ? input.categoryCatalog : [];
  const disabledCatalogKeys = new Set(allCatalogRows
    .filter((entry) => entry.disabled === true || entry.selectable === false)
    .map((entry) => sourceOzonCategoryKey(entry.descriptionCategoryId, entry.typeId)));
  const catalogRows = allCatalogRows.filter((entry) => (
    entry.disabled !== true && entry.selectable !== false
  ));
  const catalogByKey = new Map(catalogRows.map((entry) => [sourceOzonCategoryKey(entry.descriptionCategoryId, entry.typeId), entry]));
  const treeRowsByKey = new Map<string, { categoryId: number; typeId: number; categoryName: string; typeName: string }>();
  for (const row of flattenOzonCategoryTree(input.categoryTree)) {
    const key = sourceOzonCategoryKey(row.categoryId, row.typeId);
    if (!disabledCatalogKeys.has(key)) treeRowsByKey.set(key, row);
  }
  for (const entry of catalogRows) {
    const key = sourceOzonCategoryKey(entry.descriptionCategoryId, entry.typeId);
    if (!treeRowsByKey.has(key)) {
      treeRowsByKey.set(key, {
        categoryId: entry.descriptionCategoryId,
        typeId: entry.typeId,
        categoryName: entry.categoryNameRu,
        typeName: entry.typeNameRu,
      });
    }
  }
  const treeRows = Array.from(treeRowsByKey.values());
  const treeByKey = new Map(treeRows.map((row) => [String(row.categoryId) + ':' + String(row.typeId), row]));
  const addCandidate = (row: { categoryId: number; typeId: number; categoryName?: string | null; typeName?: string | null }, baseScore: number, source: 'shared_history' | 'tree_match', reasons: string[], confirmationCount = 0) => {
    const key = sourceOzonCategoryKey(row.categoryId, row.typeId);
    if (disabledCatalogKeys.has(key)) return;
    const tree = treeByKey.get(key);
    const catalog = catalogByKey.get(key);
    const attrs = input.attributesByCategory?.[key] || [];
    const attributePlan = deps.buildSourceStandardOzonAttributePlan(standard, attrs, []);
    const coverageScore = attributePlan.candidates.length * 6 - attributePlan.missingRequired.length * 10;
    const existing = byKey.get(key);
    const score = baseScore + coverageScore;
    const categoryName = String(row.categoryName || catalog?.categoryNameRu || tree?.categoryName || '');
    const typeName = String(row.typeName || catalog?.typeNameRu || tree?.typeName || '');
    const categoryNameZh = catalog ? catalog.categoryNameZh : translateOzonCategoryText(categoryName);
    const typeNameZh = catalog ? catalog.typeNameZh : translateOzonCategoryText(typeName);
    const fallbackAudit = fallbackOzonCategoryTranslationAudit([
      { raw: categoryName, zh: categoryNameZh },
      { raw: typeName, zh: typeNameZh },
    ]);
    const candidate: SourceOzonCategoryCandidate = {
      categoryId: row.categoryId,
      typeId: row.typeId,
      categoryName,
      typeName,
      categoryNameZh,
      typeNameZh,
      displayPathZh: catalog?.displayPathZh || '',
      displayPathRu: catalog?.displayPathRu || '',
      translationStatus: catalog?.translationStatus || fallbackAudit.translationStatus,
      untranslatedTerms: catalog?.untranslatedTerms || fallbackAudit.untranslatedTerms,
      score,
      label: 'risky',
      selected: false,
      source: existing?.source === 'shared_history' ? 'shared_history' : source,
      confirmationCount: Math.max(existing?.confirmationCount || 0, confirmationCount),
      mappingId: existing?.mappingId || null,
      transitionVersion: existing?.transitionVersion || 0,
      reasons: Array.from(new Set([...(existing?.reasons || []), ...reasons])),
      attributePlan,
    };
    if (!existing || candidate.score > existing.score) byKey.set(key, candidate);
  };

  const genericSignature = isGenericSourceCategorySignature(signature);
  for (const mapping of input.confirmedMappings || []) {
    if (mapping.signature !== signature) continue;
    const confirmations = Math.max(1, Number(mapping.confirmations) || 1);
    const tree = treeRowsByKey.get(sourceOzonCategoryKey(mapping.categoryId, mapping.typeId));
    const catalog = catalogByKey.get(sourceOzonCategoryKey(mapping.categoryId, mapping.typeId));
    const historyTextScore = categoryTextScore(sourceTerms, {
      categoryName: String(mapping.categoryName || catalog?.categoryNameRu || tree?.categoryName || ''),
      typeName: String(mapping.typeName || catalog?.typeNameRu || tree?.typeName || ''),
      typeNameZh: catalog?.typeNameZh,
    }, catalog ? [catalog.displayPathZh, catalog.searchText, ...catalog.keywords].join(' ') : '');
    if (genericSignature && historyTextScore <= 0) continue;
    const baseScore = genericSignature
      ? 45 + historyTextScore + confirmations * 4
      : 80 + confirmations * 8;
    addCandidate(mapping, baseScore, 'shared_history', ['全局历史确认', '确认 ' + confirmations + ' 次'], confirmations);
    const candidate = byKey.get(sourceOzonCategoryKey(mapping.categoryId, mapping.typeId));
    if (candidate) {
      candidate.mappingId = mapping.mappingId || null;
      candidate.transitionVersion = Math.max(0, Number(mapping.transitionVersion) || 0);
    }
  }

  const sourceIsAdult = isAdultSourceCategoryTerms(sourceTerms);
  for (const row of treeRows) {
    const catalog = catalogByKey.get(sourceOzonCategoryKey(row.categoryId, row.typeId));
    const textScore = categoryTextScore(sourceTerms, { ...row, typeNameZh: catalog?.typeNameZh }, catalog ? [catalog.displayPathZh, catalog.searchText, ...catalog.keywords].join(' ') : '');
    if (!sourceIsAdult && isAdultOzonCategoryCandidate(row)) continue;
    if (textScore <= 0) continue;
    addCandidate(row, 30 + textScore, 'tree_match', ['类目名称相似', '源商品画像'], 0);
  }

  const sorted = Array.from(byKey.values())
    .filter((candidate) => (
      candidate.source === 'shared_history'
      || candidate.reasons.some((reason) => reason === '类目名称相似')
    ))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  sorted.forEach((candidate, index) => {
    candidate.selected = index === 0;
    candidate.label = candidate.score >= 80 ? 'recommended' : candidate.score >= 45 ? 'optional' : 'risky';
    candidate.displayPathRu = candidate.displayPathRu || [candidate.categoryName, candidate.typeName].filter(Boolean).join(' / ');
    candidate.displayPathZh = candidate.displayPathZh || [
      candidate.categoryNameZh || '待翻译类目',
      candidate.typeNameZh || '待翻译类型',
    ].filter(Boolean).join(' / ');
  });
  return sorted;
}

function categoryCatalogTranslationFingerprint(catalog: OzonCategoryCatalogEntry[]): string {
  return catalog.map((entry) => [
    entry.descriptionCategoryId,
    entry.typeId,
    entry.displayPathZh,
    entry.translationStatus,
    entry.untranslatedTerms.join('|'),
  ].join(':')).join('\n');
}

function hasOzonCategoryCatalogTranslationGaps(catalog: OzonCategoryCatalogEntry[]): boolean {
  return catalog.some((entry) => entry.translationStatus !== 'complete' || entry.untranslatedTerms.length > 0);
}

export async function loadSourceOzonCategoryCatalogForCandidates(input: {
  shopId: string;
  language?: string;
  store: OzonCategoryCatalogStore;
  fetchTree(): Promise<SourceOzonCategoryTreeNode[]>;
  enrichMissingTranslations?(entries: OzonCategoryCatalogEntry[]): Promise<OzonCategoryCatalogEntry[]>;
  allowAiEnrichment?: boolean;
  forceRefresh?: boolean;
  now?: () => Date;
}): Promise<{
  categoryTree: SourceOzonCategoryTreeNode[];
  categoryCatalog: OzonCategoryCatalogEntry[];
  refreshed: boolean;
  persisted: boolean;
}> {
  const language = String(input.language || 'DEFAULT').trim() || 'DEFAULT';
  let categoryTree: SourceOzonCategoryTreeNode[] = [];
  let categoryCatalog = input.forceRefresh ? [] : await input.store.list(input.shopId, language);
  let refreshed = false;

  if (input.forceRefresh || categoryCatalog.length === 0) {
    categoryTree = await input.fetchTree();
    categoryCatalog = buildOzonCategoryCatalog(categoryTree);
    refreshed = true;
  }

  let before = categoryCatalogTranslationFingerprint(categoryCatalog);
  categoryCatalog = applyOzonCategoryCatalogLocalTranslations(categoryCatalog);
  let changed = categoryCatalogTranslationFingerprint(categoryCatalog) !== before;

  if (input.allowAiEnrichment && input.enrichMissingTranslations && hasOzonCategoryCatalogTranslationGaps(categoryCatalog)) {
    before = categoryCatalogTranslationFingerprint(categoryCatalog);
    categoryCatalog = await input.enrichMissingTranslations(categoryCatalog);
    changed = changed || categoryCatalogTranslationFingerprint(categoryCatalog) !== before;
  }

  const persisted = refreshed || changed;
  if (persisted) {
    await input.store.replace(input.shopId, language, categoryCatalog, input.now?.() || new Date());
  }

  return { categoryTree, categoryCatalog, refreshed, persisted };
}

const MAX_CATEGORY_TRANSLATION_TERMS_PER_REQUEST = 20;

export async function createAiOzonCategoryTranslationEnricher(
  actorUserId: string,
): Promise<undefined | ((entries: OzonCategoryCatalogEntry[]) => Promise<OzonCategoryCatalogEntry[]>)> {
  const enabled = await getConfig('ai_category_translation_enabled');
  if (!enabled) return undefined;

  const provider = await getConfig('ai_provider');
  const baseUrl = String(await getConfig('ai_base_url') || '').trim();
  const apiKey = String(await getConfig('ai_api_key') || '').trim();
  const model = String(await getConfig('ai_model') || '').trim();
  const providerLabel = String(await getConfig('ai_provider_label') || '').trim();
  const timeoutMs = Number(await getConfig('ai_timeout_ms')) || 30000;
  const prompt = String(await getConfig('ai_category_translation_prompt') || '').trim();
  const dailyLimit = Number(await getConfig('ai_user_daily_category_translation_limit')) || 0;
  if (provider !== 'custom' || !baseUrl || !apiKey || !model || !prompt) return undefined;

  const cacheStore = createPrismaAiTranslationCacheStore(prisma);
  const usageStore = createPrismaAiUsageStore(prisma);
  const promptHash = createHash('sha256').update(prompt).digest('hex');

  return (entries: OzonCategoryCatalogEntry[]) => enrichMissingOzonCategoryCatalogTranslations(entries, {
    maxTerms: MAX_CATEGORY_TRANSLATION_TERMS_PER_REQUEST,
    translateTerm: async (term) => {
      const result = await getCachedAiTranslation({
        namespace: 'category_term',
        sourceLang: 'ru',
        targetLang: 'zh-CN',
        inputText: term,
        promptHash,
        provider,
        model,
        store: cacheStore,
        translate: async () => {
          const reservation = await reserveAiDailyLimit({
            store: usageStore,
            namespace: 'category_term',
            actorUserId,
            limit: dailyLimit,
          });
          if (!reservation.allowed) throw new Error('AI category translation daily limit reached');
          let reservationOpen = true;
          const releaseReservation = async () => {
            if (!reservationOpen || !usageStore.releaseDailyReservation) return;
            await usageStore.releaseDailyReservation({ namespace: 'category_term', actorUserId });
            reservationOpen = false;
          };
          try {
            const ai = await generateAiText({
              config: { provider, baseUrl, apiKey, model, providerLabel, timeoutMs },
              messages: [
                { role: 'system', content: prompt },
                { role: 'user', content: term },
              ],
              temperature: 0,
              maxTokens: 80,
            });
            if (!ai.ok) {
              if (isUnknownAiOutcome(ai)) reservationOpen = false;
              throw new Error(ai.error);
            }
            await recordAiUsageEvent(usageStore, {
              namespace: 'category_term',
              provider: ai.provider,
              model: ai.model,
              actorUserId,
              kind: 'request',
              reserved: true,
              usage: ai.usage ? { ...ai.usage } : null,
            });
            reservationOpen = false;
            return {
              outputText: ai.text,
              usage: ai.usage ? { ...ai.usage } : null,
              provider: ai.provider,
              model: ai.model,
            };
          } catch (error) {
            await releaseReservation();
            throw error;
          }
        },
      });
      return { outputText: result.outputText, source: result.source };
    },
  });
}
