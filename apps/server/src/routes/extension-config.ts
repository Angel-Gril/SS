import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getRuntimeConfig, getRuntimeConfigForStorage } from '../adapters/runtime-config.js';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import {
  createPrismaProductSelectionRuleRepository,
  productSelectionRuleSchema,
  toggleProductSelectionRuleSchema,
} from '../services/product-selection-rule.js';

export const EXTENSION_HOT_CONFIG_KEY = 'extension_hot_config_json';

export const DEFAULT_EXTENSION_HOT_CONFIG = {
  schemaVersion: 3,
  configVersion: '2026.12.15.1',
  ttlSeconds: 600,
  updatedAt: '2026-12-15T00:00:00.000Z',
  pricing: {
    thresholdRatio: 1.06,
    lowFactor: 0.525,
    highMultiplier: 2.25,
    singlePriceFactor: 0.95,
    defaultVatPct: 5,
    defaultListPriceMultiplier: 1.5,
  },
  networkAndCsp: {
    localizedCspEnabled: true,
    localizedCspUrlRegex: '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/',
    supportedSellerDomains: [
      'seller.ozon.ru',
      'seller.ozonru.cn',
      'seller.lotmi.cn',
      'seller.lotmi-market.com',
    ],
    tempUserAgents: [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
    ],
    secChUaPlatform: '"Windows"',
  },
  riskControl: {
    ozon: {
      detectRegex: 'fab_nmk_|请关闭VPN|Доступ ограничен|Access restricted|antibot',
      triggerThreshold: 2,
      cooldownSeconds: 180,
    },
    '1688': {
      detectRegex: '_____tmd_____|baxia|punish|滑块验证',
      triggerThreshold: 1,
      cooldownSeconds: 300,
    },
    pdd: {
      detectRegex: 'anti_content|verify_auth_token|滑动验证',
      triggerThreshold: 1,
      cooldownSeconds: 240,
    },
    taobao: {
      detectRegex: 'punish|rgv587_flag|安全验证',
      triggerThreshold: 1,
      cooldownSeconds: 300,
    },
  },
  collectPacing: {
    ozon: { minDelayMs: 600, maxDelayMs: 1400, maxBatchSize: 30, concurrency: 2 },
    '1688': { minDelayMs: 2500, maxDelayMs: 5500, maxBatchSize: 20, concurrency: 1 },
    pdd: { minDelayMs: 1800, maxDelayMs: 3600, maxBatchSize: 20, concurrency: 1 },
    taobao: { minDelayMs: 2500, maxDelayMs: 5000, maxBatchSize: 15, concurrency: 1 },
  },
  selectors: {
    ozon: {
      priceWidgetPrefixes: ['webPrice-', 'webSale-'],
      followSellerWidgets: ['webBestSeller-', 'webOtherOffers-'],
    },
    '1688': {
      initDataKeys: ['__INIT_DATA', '__DETAIL_DATA__'],
      titleSelectors: ['h1.title-text', '.title-first-column h1'],
    },
    pdd: {
      rawDataKeys: ['rawData', '__INITIAL_STATE__'],
      orderListPath: '/proxy/api/api/aristotle/order_list_v4',
    },
    taobao: {
      initDataKeys: ['g_config', '__ICE_APP_CONTEXT__'],
      titleSelectors: ['h1[class*="mainTitle"]', '.tb-main-title'],
    },
  },
  features: {
    ozonCollectEnabled: true,
    '1688CollectEnabled': true,
    pddBackfillEnabled: true,
    taobaoCollectEnabled: true,
    telemetryEnabled: true,
    degradeNotice: '',
  },
  // Ozon 中国→俄罗斯跨境主流公开参考运费表（免手抓 HAR 开箱即算，支持云端秒级校准）
  logisticsTariffs: {
    version: '2026.12.18.1',
    sourceLabel: 'ERP 云端 Ozon 跨境标准运费表',
    updatedAt: '2026-12-18T00:00:00.000Z',
    services: [
      {
        id: 'ozon-std-extra-small',
        displayName: 'Ozon Partner · Extra Small（轻小件 1-500g）',
        carrierName: 'Ozon Partner 跨境',
        deliveryPromise: '14-22 天',
        weightRangeG: [1, 500],
        priceRangeCNY: [0, 135],
        maxDimsCm: [60, 40, 30],
        longestSideCm: 60,
        battery: 'disallowed',
        chargeMode: 'actual',
        pricing: { type: 'linear', baseFee: 5.5, stepSize: 50, stepFee: 1.65, minBillableUnits: 50 },
      },
      {
        id: 'ozon-std-budget',
        displayName: 'Ozon Partner · Budget（经济小包 1-2000g）',
        carrierName: 'Ozon Partner 跨境',
        deliveryPromise: '16-26 天',
        weightRangeG: [1, 2000],
        priceRangeCNY: [0, 450],
        maxDimsCm: [60, 45, 45],
        longestSideCm: 60,
        battery: 'any',
        chargeMode: 'actual',
        pricing: { type: 'linear', baseFee: 8.5, stepSize: 100, stepFee: 3.1, minBillableUnits: 100 },
      },
      {
        id: 'ozon-std-small',
        displayName: 'Ozon Partner · Standard Small（标准小件 1-2000g）',
        carrierName: 'Ozon Partner 跨境',
        deliveryPromise: '10-18 天',
        weightRangeG: [1, 2000],
        priceRangeCNY: [0, 1500],
        maxDimsCm: [60, 50, 50],
        longestSideCm: 60,
        battery: 'any',
        chargeMode: 'actual',
        pricing: { type: 'linear', baseFee: 12.0, stepSize: 100, stepFee: 3.9, minBillableUnits: 100 },
      },
      {
        id: 'ozon-std-big',
        displayName: 'Ozon Partner · Standard Big（标准大件 501-25000g）',
        carrierName: 'Ozon Partner 跨境',
        deliveryPromise: '12-22 天',
        weightRangeG: [501, 25000],
        priceRangeCNY: [0, 20000],
        maxDimsCm: [150, 80, 80],
        longestSideCm: 150,
        battery: 'any',
        chargeMode: 'max_actual_volume',
        volumetricDivisor: 12000,
        pricing: { type: 'linear', baseFee: 22.0, stepSize: 100, stepFee: 3.6, minBillableUnits: 500 },
      },
      {
        id: 'ozon-std-premium-small',
        displayName: 'Ozon Partner · Express Small（快件小包 1-2000g）',
        carrierName: 'Ozon Partner 跨境',
        deliveryPromise: '7-13 天',
        weightRangeG: [1, 2000],
        priceRangeCNY: [0, 5000],
        maxDimsCm: [60, 50, 50],
        longestSideCm: 60,
        battery: 'any',
        chargeMode: 'actual',
        pricing: { type: 'linear', baseFee: 18.0, stepSize: 100, stepFee: 5.2, minBillableUnits: 100 },
      },
      {
        id: 'ozon-std-premium-big',
        displayName: 'Ozon Partner · Express Big（快件大件 501-25000g）',
        carrierName: 'Ozon Partner 跨境',
        deliveryPromise: '8-15 天',
        weightRangeG: [501, 25000],
        priceRangeCNY: [0, 20000],
        maxDimsCm: [150, 80, 80],
        longestSideCm: 150,
        battery: 'any',
        chargeMode: 'max_actual_volume',
        volumetricDivisor: 12000,
        pricing: { type: 'linear', baseFee: 32.0, stepSize: 100, stepFee: 4.8, minBillableUnits: 500 },
      },
    ],
  },
  // Backward-compatible aliases for existing M3/M7a extension consumers
  ozonPriceFormula: {
    thresholdRatio: 1.06,
    lowFactor: 0.525,
    highMultiplier: 2.25,
    singlePriceFactor: 0.95,
  },
  vatDefaults: { vatPct: 5 },
  ozonLocalizedCsp: {
    enabled: true,
    urlRegex: '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/',
  },
  supportedSellerDomains: [
    'seller.ozon.ru',
    'seller.ozonru.cn',
    'seller.lotmi.cn',
    'seller.lotmi-market.com',
  ],
};

function isValidRegexString(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

const regexStringSchema = z.string().min(1).max(300).refine(isValidRegexString, {
  message: '包含无效的正则表达式语法',
});

const platformRiskSchema = z.object({
  detectRegex: regexStringSchema,
  triggerThreshold: z.coerce.number().int().min(1).max(20),
  cooldownSeconds: z.coerce.number().int().min(10).max(3600),
});

const platformPacingSchema = z.object({
  minDelayMs: z.coerce.number().int().min(100).max(60000),
  maxDelayMs: z.coerce.number().int().min(100).max(120000),
  maxBatchSize: z.coerce.number().int().min(1).max(200),
  concurrency: z.coerce.number().int().min(1).max(5),
});

export const extensionHotConfigSchema = z.object({
  schemaVersion: z.coerce.number().int().min(1).max(99).default(3),
  configVersion: z.string().trim().min(1).max(40).default(DEFAULT_EXTENSION_HOT_CONFIG.configVersion),
  ttlSeconds: z.coerce.number().int().min(60).max(86400).default(600),
  updatedAt: z.string().optional(),
  pricing: z.object({
    thresholdRatio: z.coerce.number().min(1).max(2),
    lowFactor: z.coerce.number().min(0).max(2),
    highMultiplier: z.coerce.number().min(0).max(10),
    singlePriceFactor: z.coerce.number().min(0.5).max(1.2),
    defaultVatPct: z.coerce.number().min(0).max(30),
    defaultListPriceMultiplier: z.coerce.number().min(1).max(5),
  }),
  networkAndCsp: z.object({
    localizedCspEnabled: z.boolean(),
    localizedCspUrlRegex: regexStringSchema,
    supportedSellerDomains: z.array(z.string().trim().min(3).max(120)).min(1).max(20),
    tempUserAgents: z.array(z.string().trim().min(10).max(400)).min(1).max(20),
    secChUaPlatform: z.string().trim().min(1).max(60),
  }),
  riskControl: z.object({
    ozon: platformRiskSchema,
    '1688': platformRiskSchema,
    pdd: platformRiskSchema,
    taobao: platformRiskSchema,
  }),
  collectPacing: z.object({
    ozon: platformPacingSchema,
    '1688': platformPacingSchema,
    pdd: platformPacingSchema,
    taobao: platformPacingSchema,
  }),
  selectors: z.object({
    ozon: z.object({
      priceWidgetPrefixes: z.array(z.string().min(1).max(80)).min(1).max(20),
      followSellerWidgets: z.array(z.string().min(1).max(80)).min(1).max(20),
    }),
    '1688': z.object({
      initDataKeys: z.array(z.string().min(1).max(80)).min(1).max(20),
      titleSelectors: z.array(z.string().min(1).max(120)).min(1).max(20),
    }),
    pdd: z.object({
      rawDataKeys: z.array(z.string().min(1).max(80)).min(1).max(20),
      orderListPath: z.string().min(1).max(200),
    }),
    taobao: z.object({
      initDataKeys: z.array(z.string().min(1).max(80)).min(1).max(20),
      titleSelectors: z.array(z.string().min(1).max(120)).min(1).max(20),
    }),
  }),
  features: z.object({
    ozonCollectEnabled: z.boolean(),
    '1688CollectEnabled': z.boolean(),
    pddBackfillEnabled: z.boolean(),
    taobaoCollectEnabled: z.boolean(),
    telemetryEnabled: z.boolean(),
    degradeNotice: z.string().max(300).default(''),
  }),
  logisticsTariffs: z.object({
    version: z.string().max(40).default(DEFAULT_EXTENSION_HOT_CONFIG.logisticsTariffs.version),
    sourceLabel: z.string().max(80).default(DEFAULT_EXTENSION_HOT_CONFIG.logisticsTariffs.sourceLabel),
    updatedAt: z.string().max(60).optional(),
    services: z.array(z.record(z.any())).max(100),
  }).optional(),
});

export function mergeExtensionHotConfig(raw: unknown) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const merged = {
    ...DEFAULT_EXTENSION_HOT_CONFIG,
    ...obj,
    pricing: { ...DEFAULT_EXTENSION_HOT_CONFIG.pricing, ...(obj.pricing || {}), ...(obj.ozonPriceFormula || {}) },
    networkAndCsp: { ...DEFAULT_EXTENSION_HOT_CONFIG.networkAndCsp, ...(obj.networkAndCsp || {}) },
    riskControl: {
      ozon: { ...DEFAULT_EXTENSION_HOT_CONFIG.riskControl.ozon, ...(obj.riskControl?.ozon || {}) },
      '1688': { ...DEFAULT_EXTENSION_HOT_CONFIG.riskControl['1688'], ...(obj.riskControl?.['1688'] || {}) },
      pdd: { ...DEFAULT_EXTENSION_HOT_CONFIG.riskControl.pdd, ...(obj.riskControl?.pdd || {}) },
      taobao: { ...DEFAULT_EXTENSION_HOT_CONFIG.riskControl.taobao, ...(obj.riskControl?.taobao || {}) },
    },
    collectPacing: {
      ozon: { ...DEFAULT_EXTENSION_HOT_CONFIG.collectPacing.ozon, ...(obj.collectPacing?.ozon || {}) },
      '1688': { ...DEFAULT_EXTENSION_HOT_CONFIG.collectPacing['1688'], ...(obj.collectPacing?.['1688'] || {}) },
      pdd: { ...DEFAULT_EXTENSION_HOT_CONFIG.collectPacing.pdd, ...(obj.collectPacing?.pdd || {}) },
      taobao: { ...DEFAULT_EXTENSION_HOT_CONFIG.collectPacing.taobao, ...(obj.collectPacing?.taobao || {}) },
    },
    selectors: {
      ozon: { ...DEFAULT_EXTENSION_HOT_CONFIG.selectors.ozon, ...(obj.selectors?.ozon || {}) },
      '1688': { ...DEFAULT_EXTENSION_HOT_CONFIG.selectors['1688'], ...(obj.selectors?.['1688'] || {}) },
      pdd: { ...DEFAULT_EXTENSION_HOT_CONFIG.selectors.pdd, ...(obj.selectors?.pdd || {}) },
      taobao: { ...DEFAULT_EXTENSION_HOT_CONFIG.selectors.taobao, ...(obj.selectors?.taobao || {}) },
    },
    features: { ...DEFAULT_EXTENSION_HOT_CONFIG.features, ...(obj.features || {}) },
    logisticsTariffs: obj.logisticsTariffs && Array.isArray(obj.logisticsTariffs.services) && obj.logisticsTariffs.services.length
      ? { ...DEFAULT_EXTENSION_HOT_CONFIG.logisticsTariffs, ...obj.logisticsTariffs }
      : DEFAULT_EXTENSION_HOT_CONFIG.logisticsTariffs,
  };
  return {
    ...merged,
    ozonPriceFormula: {
      thresholdRatio: merged.pricing.thresholdRatio,
      lowFactor: merged.pricing.lowFactor,
      highMultiplier: merged.pricing.highMultiplier,
      singlePriceFactor: merged.pricing.singlePriceFactor,
    },
    vatDefaults: { vatPct: merged.pricing.defaultVatPct },
    ozonLocalizedCsp: {
      enabled: merged.networkAndCsp.localizedCspEnabled,
      urlRegex: merged.networkAndCsp.localizedCspUrlRegex,
    },
    supportedSellerDomains: merged.networkAndCsp.supportedSellerDomains,
  };
}

export function validateExtensionHotConfig(input: unknown): { ok: true; data: ReturnType<typeof mergeExtensionHotConfig> } | { ok: false; error: string } {
  const candidate = mergeExtensionHotConfig(input);
  const parsed = extensionHotConfigSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || '热配置字段校验失败' };
  }
  return { ok: true, data: mergeExtensionHotConfig(parsed.data) };
}

export async function readStoredExtensionHotConfig() {
  try {
    const stored = await prisma.systemConfig.findUnique({ where: { key: EXTENSION_HOT_CONFIG_KEY } });
    if (stored?.value) {
      const checked = validateExtensionHotConfig(JSON.parse(stored.value));
      if (checked.ok) return checked.data;
    }
  } catch {
    /* fallback to defaults */
  }
  return DEFAULT_EXTENSION_HOT_CONFIG;
}

const syncCookieSchema = z.object({
  shopId: z.string().min(1),
  cookie: z.string().min(1),
  companyId: z.union([z.string(), z.number()]).optional(),
  sellerSite: z.enum(['ozon', 'lotmi']).optional(),
});

const productSelectionPoolItemSchema = z.object({
  platform: z.string().trim().max(40).optional(),
  sku: z.union([z.string(), z.number()]),
  productId: z.union([z.string(), z.number()]).optional(),
  product_id: z.union([z.string(), z.number()]).optional(),
  title: z.string().trim().max(500).optional(),
  url: z.string().trim().max(1000).optional(),
  image: z.string().trim().max(1000).optional(),
  priceRub: z.union([z.string(), z.number()]).optional(),
  price_rub: z.union([z.string(), z.number()]).optional(),
  currency: z.string().trim().max(12).optional(),
  source: z.string().trim().max(80).optional(),
  ruleIds: z.array(z.union([z.string(), z.number()])).optional(),
  rule_ids: z.array(z.union([z.string(), z.number()])).optional(),
  tags: z.array(z.string()).optional(),
  metrics: z.record(z.any()).optional(),
  note: z.string().trim().max(1000).optional(),
}).passthrough();

const productSelectionPoolStatusSchema = z.object({
  platform: z.string().trim().max(40).optional(),
  skus: z.array(z.union([z.string(), z.number()])).max(500),
});

const productSelectionPoolListQuerySchema = z.object({
  platform: z.string().trim().max(40).optional(),
  q: z.string().trim().max(120).optional(),
  tag: z.string().trim().max(80).optional(),
  ruleId: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  source: z.string().trim().max(80).optional(),
  page: z.union([z.string(), z.number()]).optional(),
  pageSize: z.union([z.string(), z.number()]).optional(),
}).passthrough();

function jsonb(value: unknown) {
  return Prisma.sql`CAST(${JSON.stringify(value ?? {})} AS jsonb)`;
}

function jsonbArray(value: unknown) {
  return Prisma.sql`CAST(${JSON.stringify(Array.isArray(value) ? value : [])} AS jsonb)`;
}

function normalizeProductSelectionPoolText(value: unknown, maxLength: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function normalizeProductSelectionPoolPlatform(value: unknown): string {
  return normalizeProductSelectionPoolText(value || 'ozon', 40).toLowerCase() || 'ozon';
}

function normalizeProductSelectionPoolSku(value: unknown): string {
  return normalizeProductSelectionPoolText(value, 80);
}

function normalizeProductSelectionPoolNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'string' ? Number(value.replace(/[^\d.,-]/g, '').replace(',', '.')) : Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeProductSelectionPoolStringArray(value: unknown, maxItems = 20): string[] {
  const input = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  return input
    .map((item) => normalizeProductSelectionPoolText(item, 80))
    .filter((item) => {
      if (!item || seen.has(item)) return false;
      seen.add(item);
      return true;
    })
    .slice(0, maxItems);
}

function compactProductSelectionPoolMetric(value: unknown): unknown {
  if (value == null || value === '') return undefined;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return undefined;
    const lower = text.toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    if (/^-?\d+(?:[.,]\d+)?$/.test(text)) return Number(text.replace(',', '.'));
    return text.slice(0, 120);
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeProductSelectionPoolMetrics(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const metrics: Record<string, unknown> = {};
  for (const [key, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const normalizedKey = normalizeProductSelectionPoolText(key, 80);
    const compacted = compactProductSelectionPoolMetric(rawValue);
    if (normalizedKey && compacted !== undefined) metrics[normalizedKey] = compacted;
  }
  return metrics;
}

function normalizeProductSelectionPoolItemInput(input: z.infer<typeof productSelectionPoolItemSchema>) {
  const sku = normalizeProductSelectionPoolSku(input.sku);
  const productId = normalizeProductSelectionPoolText(input.productId ?? input.product_id ?? sku, 80);
  const title = normalizeProductSelectionPoolText(input.title || `Ozon SKU ${sku}`, 500);
  return {
    platform: normalizeProductSelectionPoolPlatform(input.platform),
    sku,
    productId: productId || sku,
    title: title || `Ozon SKU ${sku}`,
    url: normalizeProductSelectionPoolText(input.url, 1000) || null,
    image: normalizeProductSelectionPoolText(input.image, 1000) || null,
    priceRub: normalizeProductSelectionPoolNumber(input.priceRub ?? input.price_rub),
    currency: normalizeProductSelectionPoolText(input.currency || 'RUB', 12).toUpperCase() || 'RUB',
    source: normalizeProductSelectionPoolText(input.source || 'extension', 80) || 'extension',
    ruleIds: normalizeProductSelectionPoolStringArray(input.ruleIds ?? input.rule_ids),
    tags: normalizeProductSelectionPoolStringArray(input.tags),
    metrics: normalizeProductSelectionPoolMetrics(input.metrics),
    note: normalizeProductSelectionPoolText(input.note, 1000) || null,
  };
}

function productSelectionPoolItemDto(row: Record<string, any>) {
  const priceRub = row.price_rub ?? row.priceRub;
  return {
    id: String(row.id || ''),
    platform: String(row.platform || 'ozon'),
    sku: String(row.sku || ''),
    productId: row.product_id || row.productId || null,
    title: String(row.title || ''),
    url: row.url || null,
    image: row.image || null,
    priceRub: priceRub == null ? null : Number(priceRub),
    currency: String(row.currency || 'RUB'),
    source: String(row.source || 'extension'),
    ruleIds: Array.isArray(row.rule_ids) ? row.rule_ids : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    metrics: row.metrics && typeof row.metrics === 'object' && !Array.isArray(row.metrics) ? row.metrics : {},
    note: row.note || null,
    status: String(row.status || 'active'),
    firstMatchedAt: row.first_matched_at || row.firstMatchedAt || null,
    lastMatchedAt: row.last_matched_at || row.lastMatchedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

function normalizeProductSelectionPoolStatus(value: unknown): string {
  const status = normalizeProductSelectionPoolText(value || 'active', 40).toLowerCase();
  if (status === 'all') return 'all';
  if (status === 'removed') return 'removed';
  return 'active';
}

function normalizeProductSelectionPoolPage(value: unknown, fallback: number, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

function normalizeProductSelectionPoolListQuery(input: z.infer<typeof productSelectionPoolListQuerySchema>) {
  return {
    platform: normalizeProductSelectionPoolPlatform(input.platform),
    q: normalizeProductSelectionPoolText(input.q, 120),
    tag: normalizeProductSelectionPoolText(input.tag, 80),
    ruleId: normalizeProductSelectionPoolText(input.ruleId, 100),
    status: normalizeProductSelectionPoolStatus(input.status),
    source: normalizeProductSelectionPoolText(input.source, 80),
    page: normalizeProductSelectionPoolPage(input.page, 1, 100000),
    pageSize: normalizeProductSelectionPoolPage(input.pageSize, 20, 200),
  };
}

function buildProductSelectionPoolWhere(userId: string, query: ReturnType<typeof normalizeProductSelectionPoolListQuery>) {
  const filters: Prisma.Sql[] = [
    Prisma.sql`"user_id" = ${userId}`,
    Prisma.sql`"platform" = ${query.platform}`,
  ];
  if (query.status !== 'all') filters.push(Prisma.sql`"status" = ${query.status}`);
  if (query.q) {
    const q = `%${query.q}%`;
    filters.push(Prisma.sql`("sku" ILIKE ${q} OR "title" ILIKE ${q} OR COALESCE("product_id", '') ILIKE ${q})`);
  }
  if (query.tag) {
    const tag = query.tag;
    filters.push(Prisma.sql`"tags" ? ${tag}`);
  }
  if (query.ruleId) {
    const ruleId = query.ruleId;
    filters.push(Prisma.sql`"rule_ids" ? ${ruleId}`);
  }
  if (query.source) filters.push(Prisma.sql`"source" = ${query.source}`);
  return Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`;
}

function productSelectionPoolSummaryDto(row: Record<string, any>, tagRows: Array<Record<string, any>>) {
  return {
    allCount: Number(row.allCount ?? row.all_count ?? 0),
    activeCount: Number(row.activeCount ?? row.active_count ?? 0),
    removedCount: Number(row.removedCount ?? row.removed_count ?? 0),
    matched24hCount: Number(row.matched24hCount ?? row.matched_24h_count ?? 0),
    tags: tagRows.map((item) => ({
      tag: String(item.tag || ''),
      count: Number(item.count || 0),
    })).filter((item) => item.tag),
  };
}

function escapeProductSelectionPoolExcelCell(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function productSelectionPoolMetricSummary(metrics: unknown): string {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return '';
  const input = metrics as Record<string, unknown>;
  const entries = [
    ['月销量', input.soldCount],
    ['月销售额', input.soldSum],
    ['跟卖数', input.sellerCount],
    ['跟卖最低', input.minFollowPriceRub],
    ['广告费占比', input.adExpenseShare],
    ['退货取消率', input.returnCancelRate],
    ['利润率', input.profitMarginPct],
    ['重量g', input.weightGrams],
    ['品牌', input.brand],
    ['发货模式', input.salesSchema],
  ].filter(([, value]) => value != null && value !== '');
  return entries.map(([label, value]) => `${label}: ${value}`).join('；');
}

function productSelectionPoolExcelTable(items: Array<Record<string, any>>): string {
  const header = ['SKU', '商品', '价格', '币种', '标签', '命中规则', '指标', '来源', '状态', 'Ozon链接', '入池时间'];
  const rows = items.map((raw) => {
    const item = productSelectionPoolItemDto(raw);
    return [
      item.sku,
      item.title,
      item.priceRub ?? '',
      item.currency,
      item.tags.join(' / '),
      item.ruleIds.join(' / '),
      productSelectionPoolMetricSummary(item.metrics),
      item.source,
      item.status,
      item.url || '',
      item.lastMatchedAt || item.createdAt || '',
    ];
  });
  const tr = [header, ...rows]
    .map((cells) => `<tr>${cells.map((cell) => `<td>${escapeProductSelectionPoolExcelCell(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><table>${tr}</table></body></html>`;
}

export async function extensionConfigRoutes(app: FastifyInstance) {
  const productSelectionRules = createPrismaProductSelectionRuleRepository(prisma);
  // 扩展启动时调用，获取当前运行模式和能力
  app.get('/runtime', { preHandler: [authenticate] }, async (_request, reply) => {
    const config = await getRuntimeConfigForStorage();
    return reply.send({
      code: 1,
      data: {
        mode: config.mode,
        source: config.source,
        capabilities: {
          imageUpload: config.imageStorage,
          sync: config.extensionSync,
          ozonCdnDirect: config.mode === 'local',
          serverSideUpload: config.mode === 'cloud',
          queuedTasks: config.extensionSync === 'queue',
        },
      },
    });
  });

  app.get('/product-selection/rules', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    return reply.send({ code: 1, data: { rules: await productSelectionRules.listRules(userId) } });
  });

  app.post('/product-selection/rules', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = productSelectionRuleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    return reply.send({ code: 1, data: { rule: await productSelectionRules.saveRule(userId, parsed.data) } });
  });

  app.post('/product-selection/rules/:id/toggle', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const id = String((request.params as any).id || '').trim();
    if (!id) return reply.status(400).send({ code: 0, msg: '缺少规则 ID' });
    const parsed = toggleProductSelectionRuleSchema.safeParse(request.body || {});
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    const result = await productSelectionRules.toggleRule(userId, id, parsed.data.enabled);
    if (!result) return reply.status(404).send({ code: 0, msg: '规则不存在' });
    return reply.send({ code: 1, data: result });
  });

  app.delete('/product-selection/rules/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const id = String((request.params as any).id || '').trim();
    if (!id) return reply.status(400).send({ code: 0, msg: '缺少规则 ID' });
    await productSelectionRules.deleteRule(userId, id);
    return reply.send({ code: 1, data: { id } });
  });

  app.get('/product-selection/pool/items', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = productSelectionPoolListQuerySchema.safeParse(request.query || {});
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const query = normalizeProductSelectionPoolListQuery(parsed.data);
    const where = buildProductSelectionPoolWhere(userId, query);
    const offset = (query.page - 1) * query.pageSize;

    const [rows, countRows, summaryRows, tagRows] = await Promise.all([
      prisma.$queryRaw<Array<Record<string, any>>>`
        SELECT "id", "platform", "sku", "product_id", "title", "url", "image", "price_rub",
          "currency", "source", "rule_ids", "tags", "metrics", "note", "status",
          "first_matched_at", "last_matched_at", "created_at", "updated_at"
        FROM "product_selection_pool_items"
        ${where}
        ORDER BY "last_matched_at" DESC, "updated_at" DESC
        LIMIT ${query.pageSize} OFFSET ${offset}
      `,
      prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(*)::int AS "total"
        FROM "product_selection_pool_items"
        ${where}
      `,
      prisma.$queryRaw<Array<Record<string, any>>>`
        SELECT
          COUNT(*)::int AS "allCount",
          COUNT(*) FILTER (WHERE "status" = 'active')::int AS "activeCount",
          COUNT(*) FILTER (WHERE "status" = 'removed')::int AS "removedCount",
          COUNT(*) FILTER (WHERE "status" = 'active' AND "last_matched_at" >= NOW() - INTERVAL '24 hours')::int AS "matched24hCount"
        FROM "product_selection_pool_items"
        WHERE "user_id" = ${userId} AND "platform" = ${query.platform}
      `,
      prisma.$queryRaw<Array<Record<string, any>>>`
        SELECT tag, COUNT(*)::int AS "count"
        FROM "product_selection_pool_items",
          jsonb_array_elements_text(COALESCE("tags", '[]'::jsonb)) AS tag
        WHERE "user_id" = ${userId} AND "platform" = ${query.platform} AND "status" = 'active'
        GROUP BY tag
        ORDER BY "count" DESC, tag ASC
        LIMIT 30
      `,
    ]);

    return reply.send({
      code: 1,
      data: {
        items: rows.map(productSelectionPoolItemDto),
        total: Number(countRows[0]?.total || 0),
        page: query.page,
        pageSize: query.pageSize,
        summary: productSelectionPoolSummaryDto(summaryRows[0] || {}, tagRows),
      },
    });
  });

  app.get('/product-selection/pool/items/export', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = productSelectionPoolListQuerySchema.safeParse(request.query || {});
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const query = normalizeProductSelectionPoolListQuery({ ...parsed.data, page: 1, pageSize: 5000 });
    const where = buildProductSelectionPoolWhere(userId, query);
    const rows = await prisma.$queryRaw<Array<Record<string, any>>>`
      SELECT "id", "platform", "sku", "product_id", "title", "url", "image", "price_rub",
        "currency", "source", "rule_ids", "tags", "metrics", "note", "status",
        "first_matched_at", "last_matched_at", "created_at", "updated_at"
      FROM "product_selection_pool_items"
      ${where}
      ORDER BY "last_matched_at" DESC, "updated_at" DESC
      LIMIT 5000
    `;
    const filename = `selection_pool_${new Date().toISOString().slice(0, 10)}.xls`;
    reply.header('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    return reply.send(productSelectionPoolExcelTable(rows));
  });

  app.post('/product-selection/pool/items', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = productSelectionPoolItemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    const item = normalizeProductSelectionPoolItemInput(parsed.data);
    if (!item.sku) return reply.status(400).send({ code: 0, msg: '缺少 SKU' });
    const id = randomUUID();
    const rows = await prisma.$queryRaw<Array<Record<string, any>>>`
      INSERT INTO "product_selection_pool_items" (
        "id", "user_id", "platform", "sku", "product_id", "title", "url", "image",
        "price_rub", "currency", "source", "rule_ids", "tags", "metrics", "note",
        "status", "first_matched_at", "last_matched_at", "created_at", "updated_at"
      ) VALUES (
        ${id}, ${userId}, ${item.platform}, ${item.sku}, ${item.productId}, ${item.title}, ${item.url}, ${item.image},
        ${item.priceRub}, ${item.currency}, ${item.source}, ${jsonbArray(item.ruleIds)}, ${jsonbArray(item.tags)}, ${jsonb(item.metrics)}, ${item.note},
        'active', NOW(), NOW(), NOW(), NOW()
      )
      ON CONFLICT ("user_id", "platform", "sku") DO UPDATE
      SET "product_id" = EXCLUDED."product_id",
          "title" = EXCLUDED."title",
          "url" = COALESCE(EXCLUDED."url", "product_selection_pool_items"."url"),
          "image" = COALESCE(EXCLUDED."image", "product_selection_pool_items"."image"),
          "price_rub" = COALESCE(EXCLUDED."price_rub", "product_selection_pool_items"."price_rub"),
          "currency" = EXCLUDED."currency",
          "source" = EXCLUDED."source",
          "rule_ids" = EXCLUDED."rule_ids",
          "tags" = EXCLUDED."tags",
          "metrics" = EXCLUDED."metrics",
          "note" = COALESCE(EXCLUDED."note", "product_selection_pool_items"."note"),
          "status" = 'active',
          "last_matched_at" = NOW(),
          "updated_at" = NOW()
      RETURNING "id", "platform", "sku", "product_id", "title", "url", "image", "price_rub",
        "currency", "source", "rule_ids", "tags", "metrics", "note", "status",
        "first_matched_at", "last_matched_at", "created_at", "updated_at"
    `;
    return reply.send({ code: 1, data: { item: productSelectionPoolItemDto(rows[0] || {}) } });
  });

  app.post('/product-selection/pool/status', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = productSelectionPoolStatusSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const platform = normalizeProductSelectionPoolPlatform(parsed.data.platform);
    const seen = new Set<string>();
    const skus = parsed.data.skus
      .map((sku) => normalizeProductSelectionPoolSku(sku))
      .filter((sku) => {
        if (!sku || seen.has(sku)) return false;
        seen.add(sku);
        return true;
      });
    if (!skus.length) return reply.send({ code: 1, data: { skus: [], items: [], itemsBySku: {} } });

    const rows = await prisma.$queryRaw<Array<Record<string, any>>>`
      SELECT "id", "platform", "sku", "product_id", "title", "url", "image", "price_rub",
        "currency", "source", "rule_ids", "tags", "metrics", "note", "status",
        "first_matched_at", "last_matched_at", "created_at", "updated_at"
      FROM "product_selection_pool_items"
      WHERE "user_id" = ${userId}
        AND "platform" = ${platform}
        AND "status" = 'active'
        AND "sku" IN (${Prisma.join(skus)})
    `;
    const items = rows.map(productSelectionPoolItemDto);
    const itemsBySku = Object.fromEntries(items.map((item) => [item.sku, item]));
    return reply.send({ code: 1, data: { skus: items.map((item) => item.sku), items, itemsBySku } });
  });

  app.delete('/product-selection/pool/items/:sku', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const sku = normalizeProductSelectionPoolSku((request.params as any).sku);
    const platform = normalizeProductSelectionPoolPlatform((request.query as any).platform);
    if (!sku) return reply.status(400).send({ code: 0, msg: '缺少 SKU' });
    await prisma.$executeRaw`
      UPDATE "product_selection_pool_items"
      SET "status" = 'removed', "updated_at" = NOW()
      WHERE "user_id" = ${userId} AND "platform" = ${platform} AND "sku" = ${sku}
    `;
    return reply.send({ code: 1, data: { sku, platform, status: 'removed' } });
  });

  // 扩展上报本地 cookie（仅 local 模式接受）
  app.post('/sync-cookie', { preHandler: [authenticate] }, async (request, reply) => {
    const config = getRuntimeConfig();
    if (config.mode === 'cloud') {
      return reply.status(400).send({
        code: 0,
        msg: '云端模式不接受本地 cookie 同步，请使用 API token',
      });
    }

    const parsed = syncCookieSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    const { shopId, cookie, companyId, sellerSite } = parsed.data;
    const { userId } = (request as any).user;

    // 本地模式：只允许同步当前账号名下店铺，存到现有 OZON CDN 配置字段。
    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId }, select: { config: true } });
    if (!shop) {
      return reply.status(404).send({ code: 0, msg: '店铺不存在' });
    }
    const existingConfig = (shop?.config as Record<string, unknown>) || {};
    const updatedAt = new Date().toISOString();
    const newConfig = {
      ...existingConfig,
      ozonCdnCookie: cookie,
      ...(companyId != null ? { ozonCompanyId: String(companyId) } : {}),
      ...(sellerSite ? { ozonSellerSite: sellerSite } : {}),
      ozonCdnUpdatedAt: updatedAt,
    };
    await prisma.shop.update({
      where: { id: shopId },
      data: { config: newConfig },
    });

    return reply.send({
      code: 1,
      msg: 'cookie 已同步',
      data: {
        hasCookie: true,
        companyId: newConfig.ozonCompanyId || null,
        updatedAt,
      },
    });
  });

  // 安全纯 JSON 6 大域版本化云端热配置（零远程 JS 执行，带 Zod 正则校验与本地默认兜底）
  app.get('/hot-config', async (_request, reply) => {
    const merged = await readStoredExtensionHotConfig();
    return reply.send({ code: 1, msg: 'ok', data: merged });
  });

  app.put('/hot-config', { preHandler: [authenticate] }, async (request, reply) => {
    const user = (request as any).user;
    if (!user || user.role !== 'ADMIN' || user.isSuperAdmin !== true) {
      return reply.status(403).send({ code: 0, msg: '仅超级管理员可修改云端热配置' });
    }
    const body = (request.body && typeof request.body === 'object') ? (request.body as Record<string, unknown>) : {};
    if (body.resetToDefault === true) {
      await prisma.systemConfig.deleteMany({ where: { key: EXTENSION_HOT_CONFIG_KEY } });
      return reply.send({ code: 1, msg: '已恢复默认 6 大域热配置', data: DEFAULT_EXTENSION_HOT_CONFIG });
    }
    const checked = validateExtensionHotConfig({ ...body, updatedAt: new Date().toISOString() });
    if (!checked.ok) {
      return reply.status(400).send({ code: 0, msg: checked.error });
    }
    await prisma.systemConfig.upsert({
      where: { key: EXTENSION_HOT_CONFIG_KEY },
      create: { key: EXTENSION_HOT_CONFIG_KEY, value: JSON.stringify(checked.data) },
      update: { value: JSON.stringify(checked.data) },
    });
    return reply.send({ code: 1, msg: '云端热配置已更新', data: checked.data });
  });
}
