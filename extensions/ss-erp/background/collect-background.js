const STORAGE_KEYS = {
  config: "spb_self_hosted_config",
  lastCollected: "spb_self_hosted_last_collected"
};

var SS_ERP_COLLECT_LEGACY_OZON_COMPANY_ID_STORAGE_KEY = "ss_erp_ozon_company_id";
var SS_ERP_COLLECT_LEGACY_OZON_COMPANY_ID_CAPTURED_AT_STORAGE_KEY = "ss_erp_ozon_company_id_captured_at";
var SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_KEY = "ss_erp_ozon_company_id_session";
var SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_CAPTURED_AT_KEY = "ss_erp_ozon_company_id_session_captured_at";
var SS_ERP_COLLECT_OZON_INVALID_COMPANY_ID_STORAGE_KEY = "ss_erp_ozon_company_id_invalid";
var SS_ERP_COLLECT_RECENT_COMPANY_ID_MS = 10 * 60 * 1000;
var SS_ERP_COLLECT_OZON_DROPOFF_PROVIDER_CONCURRENCY = 6;
var SS_ERP_OZON_COMMISSION_SNAPSHOT_KEY = "ozon-calculator:commission-snapshot";
var OZON_WORKBENCH_INSIGHT_TTL_MS = 5 * 60 * 1000;
var OZON_WORKBENCH_INSIGHT_MAX_ENTRIES = 300;
var OZON_LIST_INSIGHT_REQUEST_CONCURRENCY = 3;
var OZON_LIST_INSIGHT_REQUEST_MAX_PENDING = 60;
var OZON_LIST_INSIGHT_REQUEST_DEADLINE_MS = 18 * 1000;
var ozonWorkbenchInsightCache = new Map();
var ozonWorkbenchInsightInFlight = new Map();
var ozonWorkbenchInsightContextEpoch = 0;
var ozonListInsightRequestQueue = [];
var ozonListInsightActiveRequests = 0;
var ozonListInsightRequestSequence = 0;

const DEFAULT_CONFIG = {
  erpBaseUrl: "",
  erpPushPath: "/api/extensions/products/import",
  erpToken: "",
  requestMethod: "POST",
  includeRawPayload: false,
  timeoutMs: 20000,
  extraHeadersJson: "{}",
  debugMode: true
};

const OZON_ENDPOINTS = {
  analytics: "https://seller.ozon.ru/api/site/seller-analytics/what_to_sell/data/v3",
  bundleByVariantId: "https://seller.ozon.ru/api/site/seller-prototype/create-bundle-by-variant-id",
  search: "https://seller.ozon.ru/api/v1/search",
  chartsGraph: "https://seller.ozon.ru/api/site/seller-analytics/charts/graph",
  chartsTable: "https://seller.ozon.ru/api/site/seller-analytics/charts/table",
  // V3 API (richer data, period comparison)
  chartsV3: "https://seller.ozon.ru/api/site/seller-analytics/charts/v3",
  chartsV3TableBySku: "https://seller.ozon.ru/api/site/seller-analytics/charts/v3/table/by_sku",
  chartsV3TableTotals: "https://seller.ozon.ru/api/site/seller-analytics/charts/v3/table/totals",
  chartsV3Recommendation: "https://seller.ozon.ru/api/site/seller-analytics/charts/v3/recommendation",
  salesFunnelRevenue: "https://seller.ozon.ru/api/site/seller-analytics/sales-funnel/v2/get_chart_revenue",
  sellerCategoryTree: "https://seller.ozon.ru/api/site/seller-analytics/charts/seller-category-tree",
  sellerWarehouseList: "https://seller.ozon.ru/api/site/logistic-service/v2/warehouse/list",
  sellerDeliveryMethodList: "https://seller.ozon.ru/api/posting-service/seller-ui/delivery-method/list",
  sellerProviderTemplateByLocation: "https://seller.ozon.ru/api/delivery-method-service/v2/provider/template/by-location/list",
  sellerDropoffByProvider: "https://seller.ozon.ru/api/delivery-method-service/v1/drop-off/list/by-provider",
  // Market data (may require Premium)
  whatToSellAllQueries: "https://seller.ozon.ru/api/site/seller-analytics/what_to_sell/all_queries/v2",
  whatToSellTrends: "https://seller.ozon.ru/api/site/seller-analytics/what_to_sell/trends/v2",
  whatToSellBestsellers: "https://seller.ozon.ru/api/site/seller-analytics/what_to_sell/ozon_bestsellers/v2",
  whatToSellCompetitivePosition: "https://seller.ozon.ru/api/site/seller-analytics/what_to_sell/competitive_position/v2",
  productsList: "https://seller.ozon.ru/api/v1/products/list-by-filter"
};

const SELLER_OZON_ORIGIN = "https://seller.ozon.ru/*";
const SELLER_OZON_CN_ORIGIN = "https://seller.ozonru.cn/*";
const SELLER_LOTMI_ORIGIN = "https://seller.lotmi.cn/*";
const SELLER_LOTMI_MARKET_ORIGIN = "https://seller.lotmi-market.com/*";
const SELLER_ORIGINS = [SELLER_OZON_ORIGIN, SELLER_OZON_CN_ORIGIN, SELLER_LOTMI_ORIGIN, SELLER_LOTMI_MARKET_ORIGIN];
const SELLER_OZON_PERMISSION_ERROR = "扩展未获得 seller.lotmi.cn / seller.ozon.ru 站点访问权限。请点击同步按钮时允许授权，或在 Chrome 扩展详情页把“网站访问权限”设为允许 seller.lotmi.cn 或 seller.ozon.ru，然后刷新 seller 页面重试。";
const SELLER_OZON_PERMISSION_CHECK_ERROR = "无法确认 seller.lotmi.cn / seller.ozon.ru 站点权限，请重新加载扩展后重试。";
const SELLER_OZON_PAGE_SCRIPT_ERROR = "seller.lotmi.cn / seller.ozon.ru 页面当前正在跳转或扩展页面上下文已失效。请等待页面加载完成或刷新 seller 页面后重试。";
const OZON_COLLECT_ENRICHMENT_QUEUE_KEY = "ss_erp_ozon_collect_enrichment_queue";
const OZON_WORKBENCH_PUBLISH_PAYLOAD_QUEUE_KEY = "ss_erp_ozon_workbench_publish_payload_queue";
const OZON_WORKBENCH_PUBLISH_INTENT_KEY = "ss_erp_ozon_workbench_publish_intent";
const OZON_WORKBENCH_PUBLISH_INTENT_MAX_ENTRIES = 32;
const OZON_WORKBENCH_PUBLISH_INTENT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const OZON_WORKBENCH_PUBLISH_PAYLOAD_ALARM_NAME = "ss-erp:ozon-workbench-publish-payload";
const OZON_WORKBENCH_PUBLISH_PAYLOAD_ALARM_MINUTES = 1;
const OZON_WORKBENCH_PUBLISH_PAYLOAD_RETRY_BASE_MS = 60 * 1000;
const OZON_WORKBENCH_PUBLISH_PAYLOAD_RETRY_MAX_MS = 15 * 60 * 1000;
const OZON_WORKBENCH_REVIEW_JOB_ID_MAX_LENGTH = 200;
const OZON_WORKBENCH_PUBLISH_PAYLOAD_TERMINAL_ERROR_CODES = new Set([
  "device_authorization_required",
  "device_publish_scope_required",
  "device_unpaired",
  "device_repair_required",
  "device_authority_changed",
  "review_handoff_failed",
  "browser_payload_revision_required",
]);
let ozonCollectEnrichmentRunQueue = Promise.resolve();
let ozonWorkbenchPublishPayloadRunQueue = Promise.resolve();
let ozonWorkbenchPublishPayloadQueueWriteQueue = Promise.resolve();

function normalizeErrorMessage(error) {
  return error && error.message ? error.message : String(error || "");
}

function normalizeErrorCode(error) {
  if (!error || typeof error !== "object") return "";
  return String(error.errorCode || error.code || "").trim().slice(0, 120);
}

function isOzonWorkbenchPublishPayloadTerminalError(error) {
  const errorCode = normalizeErrorCode(error);
  if (errorCode === "browser_payload_conflict") return false;
  return Boolean(error && (error.terminal === true || error.automaticRetryAllowed === false))
    || errorCode === "SS_ERP_SOURCE_WORKFLOW_REQUEST_OUTCOME_UNKNOWN"
    || /source workbench command is too large/i.test(normalizeErrorMessage(error))
    || OZON_WORKBENCH_PUBLISH_PAYLOAD_TERMINAL_ERROR_CODES.has(errorCode)
    || /^(?:SOURCE_CAPTURE_|SOURCE_LISTING_|BROWSER_ONE_CLICK_)/.test(errorCode);
}

function drainOzonListInsightRequestQueue() {
  while (ozonListInsightActiveRequests < OZON_LIST_INSIGHT_REQUEST_CONCURRENCY
    && ozonListInsightRequestQueue.length) {
    const next = ozonListInsightRequestQueue.shift();
    if (next.deadlineAt <= Date.now()) {
      next.reject(new Error("Ozon list insight request expired before dispatch"));
      continue;
    }
    ozonListInsightActiveRequests += 1;
    Promise.resolve()
      .then(next.task)
      .then(next.resolve, next.reject)
      .finally(() => {
        ozonListInsightActiveRequests -= 1;
        drainOzonListInsightRequestQueue();
      });
  }
}

function enqueueOzonListInsightRequest(task, options = {}) {
  if (ozonListInsightRequestQueue.length >= OZON_LIST_INSIGHT_REQUEST_MAX_PENDING) {
    return Promise.reject(new Error("Ozon list insight request queue is full"));
  }
  const priority = options.priority === "list" ? 1 : 0;
  const timeoutMs = Math.min(
    OZON_LIST_INSIGHT_REQUEST_DEADLINE_MS,
    Math.max(1000, Number(options.timeoutMs) || OZON_LIST_INSIGHT_REQUEST_DEADLINE_MS),
  );
  return new Promise((resolve, reject) => {
    ozonListInsightRequestQueue.push({
      task,
      resolve,
      reject,
      priority,
      deadlineAt: Date.now() + timeoutMs,
      sequence: ozonListInsightRequestSequence++,
    });
    ozonListInsightRequestQueue.sort((left, right) => (
      left.priority - right.priority || left.sequence - right.sequence
    ));
    drainOzonListInsightRequestQueue();
  });
}

function containsCjkText(value) {
  return /[\u3400-\u9fff]/.test(String(value || ""));
}

function normalizeCollectedTitleText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function pickOzonRussianTitleFromInsights(insights) {
  const candidates = [];
  const item = insights && insights.item || {};
  const detail = insights && insights.detail || {};
  const analytics = insights && insights.analytics || {};
  candidates.push(item.name, item.title, item.productName);
  candidates.push(detail.name, detail.title, detail.productName);
  if (Array.isArray(analytics.items)) {
    for (const row of analytics.items) {
      candidates.push(row && row.name, row && row.title, row && row.productName);
    }
  }

  for (const candidate of candidates) {
    const title = normalizeCollectedTitleText(candidate);
    if (title && !containsCjkText(title)) return title;
  }
  return "";
}

function repairOzonCollectedTitleFromInsights(product, insights) {
  if (!product || typeof product !== "object") return product;
  const nextTitle = pickOzonRussianTitleFromInsights(insights);
  if (!nextTitle) return product;

  const currentTitle = normalizeCollectedTitleText(product.title);
  const currentPublishTitle = normalizeCollectedTitleText(product.publishTitle);
  const currentSourceTitle = normalizeCollectedTitleText(product.sourceTitleRaw);
  const needsRepair = !currentTitle
    || containsCjkText(currentTitle)
    || containsCjkText(currentPublishTitle)
    || containsCjkText(currentSourceTitle);
  if (!needsRepair) return product;

  const translated = [currentTitle, currentPublishTitle, currentSourceTitle]
    .find((value) => value && containsCjkText(value));
  if (translated && translated !== nextTitle && !product.sourceTitleTranslated) {
    product.sourceTitleTranslated = translated;
  }
  product.title = nextTitle;
  product.publishTitle = nextTitle;
  product.sourceTitleRaw = nextTitle;
  product.sourceLocale = "ru";
  return product;
}

function enqueueOzonCollectEnrichment(task) {
  const run = ozonCollectEnrichmentRunQueue.then(() => task());
  ozonCollectEnrichmentRunQueue = run.catch(() => {});
  return run;
}

async function readOzonCollectEnrichmentQueue() {
  const queue = await storageGet(OZON_COLLECT_ENRICHMENT_QUEUE_KEY);
  return Array.isArray(queue) ? queue : [];
}

async function writeOzonCollectEnrichmentQueue(queue) {
  await storageSet({ [OZON_COLLECT_ENRICHMENT_QUEUE_KEY]: Array.isArray(queue) ? queue : [] });
}

async function enqueueOzonCollectEnrichmentJob(job) {
  const queue = await readOzonCollectEnrichmentQueue();
  queue.push({
    productIds: Array.isArray(job && job.productIds) ? job.productIds.map((id) => String(id || "").trim()).filter(Boolean) : [],
    productUrls: Array.isArray(job && job.productUrls) ? job.productUrls.map((url) => String(url || "").trim()) : [],
    fetchVariantDescriptionDetails: job && job.fetchVariantDescriptionDetails === true,
    queuedAt: new Date().toISOString(),
  });
  await writeOzonCollectEnrichmentQueue(queue);
}

async function runOzonCollectEnrichmentJob(job, erpConn) {
  const inputs = normalizeOzonCollectionInputs(job && job.productIds, job && job.productUrls);
  if (!inputs.length) return { ok: true, skipped: true };

  const sellerCompanyId = await getSellerCompanyId().catch(() => null);
  const collectPolicy = resolveOzonCollectionPolicy({ mode: "complete" });
  const collectionRunOptions = {
    ...collectPolicy,
    fetchVariantDescriptionDetails: job && job.fetchVariantDescriptionDetails === true,
  };
  const collected = [];
  const errors = [];

  for (let i = 0; i < inputs.length; i++) {
    const pid = inputs[i].productId;
    const sourceUrl = inputs[i].sourceUrl;
    const r = await fetchOzonProductViaTab(pid, sourceUrl, collectionRunOptions);
    if (!r.ok) {
      errors.push({ productId: pid, error: r.error || "OZON 公开数据获取失败" });
      continue;
    }

    const productData = r.data;
    await completeOzonProductVariantsForCollection(productData, pid, collectionRunOptions);

    if (sellerCompanyId && collectPolicy.fetchRootSellerInsights) {
      try {
        const insights = await getOzonInsights(pid);
        productData.ozonInsights = normalizeOzonCollectionInsights(insights);
        repairOzonCollectedTitleFromInsights(productData, insights);
        if (insights.detail && Array.isArray(insights.detail.attributes)) {
          productData.ozonAttributes = insights.detail.attributes;
        }
        if (insights.detail) {
          productData.weight = insights.detail.weight || (insights.specs && insights.specs.weightGrams) || null;
          productData.length = insights.detail.depth || (insights.specs && insights.specs.lengthMm) || null;
          productData.width = insights.detail.width || (insights.specs && insights.specs.widthMm) || null;
          productData.height = insights.detail.height || (insights.specs && insights.specs.heightMm) || null;
          if (insights.detail.manufacturer) productData.manufacturerName = insights.detail.manufacturer;
          if (insights.detail.brand) productData.brandName = insights.detail.brand;
        } else if (insights.specs) {
          productData.weight = insights.specs.weightGrams;
          productData.length = insights.specs.lengthMm;
          productData.width = insights.specs.widthMm;
          productData.height = insights.specs.heightMm;
        }

        try {
          const treeRes = await sellerTabFetchJson(
            "https://seller.ozon.ru/api/v1/seller-tree/resolve/by-sku",
            { skus: [String(pid)] },
            sellerCompanyId
          );
          const resolved = treeRes && treeRes.resolved_categories_by_sku && treeRes.resolved_categories_by_sku[String(pid)];
          if (resolved) {
            productData.descriptionCategoryId = resolved.description_category_id_level_3 || null;
            productData.typeId = resolved.description_type_id || null;
          }
        } catch (e) {}

        if (Array.isArray(productData.variants) && productData.variants.length > 0) {
          const subPids = productData.variants
            .map((v) => v && v.sku ? String(v.sku) : null)
            .filter((s) => s && s !== String(pid));
          if (subPids.length) {
            const subMap = await fetchVariantInsightsConcurrent(subPids, 2, 200);
            productData.variants.forEach((v) => {
              if (!v || !v.sku) return;
              const sku = String(v.sku);
              if (sku === String(pid)) {
                v.ozonAttributes = productData.ozonAttributes || null;
                v.weight = productData.weight || null;
                v.depth = productData.length || null;
                v.width = productData.width || null;
                v.height = productData.height || null;
              } else if (subMap[sku] && subMap[sku].attributes) {
                v.ozonAttributes = subMap[sku].attributes;
                v.weight = subMap[sku].weight;
                v.depth = subMap[sku].depth;
                v.width = subMap[sku].width;
                v.height = subMap[sku].height;
                if (subMap[sku].manufacturer) v.manufacturerName = subMap[sku].manufacturer;
                if (subMap[sku].brand) v.brandName = subMap[sku].brand;
              } else {
                v._attrMissing = (subMap[sku] && subMap[sku].error) || "no insights";
              }
            });
          }
        }
      } catch (e) {}
    }

    if (Array.isArray(productData.variants) && productData.variants.length > 0) {
      productData.variants = sanitizeCollectedOzonVariantAttrs(productData.variants);
    }
    collected.push(productData);
  }

  if (!collected.length) {
    return { ok: false, error: errors[0] && errors[0].error ? errors[0].error : "完整补全失败", errors };
  }

  return pushOzonCollectedProductsToErp(erpConn.baseUrl, erpConn.token, collected, errors, {
    phase: "enrichment",
  });
}

async function flushOzonCollectEnrichmentQueue() {
  return enqueueOzonCollectEnrichment(async () => {
    const erpConn = await getStoredErpConnection();
    const deviceCollect = globalThis.SS_ERP_EXTENSION_DEVICE_COLLECT;
    const deviceStatus = deviceCollect && typeof deviceCollect.status === "function"
      ? await deviceCollect.status()
      : { ok: false, state: "unpaired", legacyFallbackAllowed: true };
    if (!erpConn.baseUrl || (deviceStatus.ok !== true && !erpConn.token)) return;
    if (deviceStatus.ok !== true && deviceStatus.legacyFallbackAllowed !== true) return;

    const queue = await readOzonCollectEnrichmentQueue();
    if (!queue.length) return;

    const remaining = [];
    for (let index = 0; index < queue.length; index += 1) {
      const job = queue[index];
      try {
        const result = await runOzonCollectEnrichmentJob(job, erpConn);
        if (!result || result.ok !== true) remaining.push(job);
      } catch (error) {
        remaining.push(job);
      }
    }
    await writeOzonCollectEnrichmentQueue(remaining);
  });
}

function enqueueOzonWorkbenchPublishPayloadRun(task) {
  const run = ozonWorkbenchPublishPayloadRunQueue.then(() => task());
  ozonWorkbenchPublishPayloadRunQueue = run.catch(() => {});
  return run;
}

function enqueueOzonWorkbenchPublishPayloadQueueWrite(task) {
  const run = ozonWorkbenchPublishPayloadQueueWriteQueue.then(() => task());
  ozonWorkbenchPublishPayloadQueueWriteQueue = run.catch(() => {});
  return run;
}

function cloneOzonWorkbenchPublishPayloadOptions(options) {
  try {
    return JSON.parse(JSON.stringify(options || {}));
  } catch (_error) {
    const clone = {};
    const allowedKeys = [
      "productUrls",
      "rows",
      "prices",
      "costs",
      "fxRate",
      "commissionRate",
      "logisticsFeeCny",
      "shopId",
      "entry",
      "publishMode",
      "followBrand",
      "markupPct",
      "categoryId",
      "typeId",
      "randomOfferId",
      "watermark",
      "fetchVariantDescriptionDetails",
      "productTimeoutMs",
      "variantTimeoutMs",
      "companyId",
    ];
    if (options && typeof options === "object") {
      for (const key of allowedKeys) {
        if (options[key] !== undefined) clone[key] = options[key];
      }
    }
    return clone;
  }
}

function normalizeOzonWorkbenchReviewJobId(value) {
  const normalized = String(value == null ? "" : value).normalize("NFKC").trim();
  return normalized === String(value == null ? "" : value)
    && normalized.length > 0
    && normalized.length <= OZON_WORKBENCH_REVIEW_JOB_ID_MAX_LENGTH
    && /^[A-Za-z0-9_-]+$/.test(normalized)
    ? normalized
    : "";
}

function normalizeOzonWorkbenchClientRequestId(value) {
  const normalized = String(value == null ? "" : value).normalize("NFKC").trim();
  return normalized === String(value == null ? "" : value)
    && normalized.length >= 16
    && normalized.length <= OZON_WORKBENCH_REVIEW_JOB_ID_MAX_LENGTH
    && /^[A-Za-z0-9_-]+$/.test(normalized)
    ? normalized
    : "";
}

async function ozonWorkbenchPublishIntentFingerprint(productIds, options = {}) {
  const intentInput = {
    initialPayload: buildOzonWorkbenchInitialPublishPayload(productIds, options),
    completionOptions: cloneOzonWorkbenchPublishPayloadOptions(options),
  };
  const canonicalJson = (value) => {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  };
  if (!globalThis.crypto || !globalThis.crypto.subtle || typeof TextEncoder !== "function") {
    throw new Error("当前浏览器无法生成任务幂等指纹，请升级浏览器后重试");
  }
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalJson(intentInput)),
  ));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newOzonWorkbenchClientRequestId() {
  try {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return `ow-${globalThis.crypto.randomUUID()}`;
    }
  } catch (_error) {}
  return `ow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 18)}`;
}

async function loadOrCreateOzonWorkbenchPublishIntent(productIds, options = {}) {
  const fingerprint = await ozonWorkbenchPublishIntentFingerprint(productIds, options);
  return enqueueOzonWorkbenchPublishPayloadQueueWrite(async () => {
    const stored = await storageGet(OZON_WORKBENCH_PUBLISH_INTENT_KEY);
    const rawIntents = Array.isArray(stored)
      ? stored
      : (stored && Array.isArray(stored.intents)
        ? stored.intents
        : (stored && typeof stored === "object" ? [stored] : []));
    const storedEnvelope = Boolean(stored && !Array.isArray(stored) && Array.isArray(stored.intents));
    const cutoff = Date.now() - OZON_WORKBENCH_PUBLISH_INTENT_MAX_AGE_MS;
    const intents = rawIntents.filter((entry) => {
      const createdAt = Date.parse(entry && entry.createdAt || "");
      return entry && /^[a-f0-9]{64}$/.test(String(entry.fingerprint || ""))
        && normalizeOzonWorkbenchClientRequestId(entry.clientRequestId)
        && Number.isFinite(createdAt)
        && createdAt >= cutoff;
    });
    const existing = intents.find((entry) => entry.fingerprint === fingerprint);
    if (existing) {
      if (!storedEnvelope || rawIntents.length !== intents.length) {
        await storageSet({
          [OZON_WORKBENCH_PUBLISH_INTENT_KEY]: { version: 1, intents },
        });
      }
      return existing;
    }
    if (intents.length >= OZON_WORKBENCH_PUBLISH_INTENT_MAX_ENTRIES) {
      throw Object.assign(new Error("待对账的一键上架请求过多，请先在 ERP 上架日志确认结果"), {
        code: "ozon_workbench_publish_intent_capacity_exceeded",
        errorCode: "ozon_workbench_publish_intent_capacity_exceeded",
        automaticRetryAllowed: false,
      });
    }
    const intent = {
      fingerprint,
      clientRequestId: newOzonWorkbenchClientRequestId(),
      createdAt: new Date().toISOString(),
    };
    await storageSet({
      [OZON_WORKBENCH_PUBLISH_INTENT_KEY]: {
        version: 1,
        intents: [...intents, intent],
      },
    });
    return intent;
  });
}

async function clearOzonWorkbenchPublishIntent(intent) {
  if (!intent || !intent.clientRequestId) return;
  await enqueueOzonWorkbenchPublishPayloadQueueWrite(async () => {
    const stored = await storageGet(OZON_WORKBENCH_PUBLISH_INTENT_KEY);
    const intents = Array.isArray(stored)
      ? stored
      : (stored && Array.isArray(stored.intents)
        ? stored.intents
        : (stored && typeof stored === "object" ? [stored] : []));
    const remaining = intents.filter((entry) => entry && entry.clientRequestId !== intent.clientRequestId);
    if (remaining.length === intents.length) return;
    if (!remaining.length) {
      await storageRemove(OZON_WORKBENCH_PUBLISH_INTENT_KEY);
      return;
    }
    await storageSet({
      [OZON_WORKBENCH_PUBLISH_INTENT_KEY]: { version: 1, intents: remaining },
    });
  });
}

function retainOzonWorkbenchPublishIntentAfterCreateFailure(failure) {
  return Boolean(failure && (
    failure.outcome === "UNKNOWN_OUTCOME"
    || (failure.requestDispatched === true && failure.automaticRetryAllowed === false)
  ));
}

function normalizeOzonWorkbenchPublishPayloadJob(job) {
  const jobId = normalizeOzonWorkbenchReviewJobId(job && job.jobId);
  const productIds = Array.isArray(job && job.productIds)
    ? job.productIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];
  const attempts = Math.max(0, Number(job && job.attempts) || 0);
  return {
    jobId,
    productIds,
    options: cloneOzonWorkbenchPublishPayloadOptions(job && job.options),
    queuedAt: String(job && job.queuedAt || "").trim() || new Date().toISOString(),
    attempts,
    lastAttemptAt: String(job && job.lastAttemptAt || "").trim(),
    nextRunAt: String(job && job.nextRunAt || "").trim(),
    lastError: String(job && job.lastError || "").slice(0, 260),
    lastErrorCode: normalizeErrorCode({ errorCode: job && job.lastErrorCode }),
    terminal: job && job.terminal === true,
    terminalAt: String(job && job.terminalAt || "").trim(),
  };
}

async function readOzonWorkbenchPublishPayloadQueue() {
  const queue = await storageGet(OZON_WORKBENCH_PUBLISH_PAYLOAD_QUEUE_KEY);
  return Array.isArray(queue)
    ? queue.map(normalizeOzonWorkbenchPublishPayloadJob).filter((job) => job.jobId)
    : [];
}

async function writeOzonWorkbenchPublishPayloadQueue(queue) {
  const normalized = Array.isArray(queue)
    ? queue.map(normalizeOzonWorkbenchPublishPayloadJob).filter((job) => job.jobId)
    : [];
  await storageSet({ [OZON_WORKBENCH_PUBLISH_PAYLOAD_QUEUE_KEY]: normalized });
}

async function upsertOzonWorkbenchPublishPayloadJob(job) {
  const normalized = normalizeOzonWorkbenchPublishPayloadJob(job);
  if (!normalized.jobId) return;
  await enqueueOzonWorkbenchPublishPayloadQueueWrite(async () => {
    const queue = await readOzonWorkbenchPublishPayloadQueue();
    const existing = queue.find((item) => item.jobId === normalized.jobId) || {};
    const nextJob = {
      ...existing,
      ...normalized,
      queuedAt: existing.queuedAt || normalized.queuedAt,
      attempts: Number(existing.attempts) || 0,
      nextRunAt: "",
      lastError: "",
      lastErrorCode: "",
      terminal: false,
      terminalAt: "",
    };
    await writeOzonWorkbenchPublishPayloadQueue([
      ...queue.filter((item) => item.jobId !== normalized.jobId),
      nextJob,
    ]);
  });
  ensureOzonWorkbenchPublishPayloadAlarm();
}

async function removeOzonWorkbenchPublishPayloadJob(jobId) {
  const normalizedJobId = String(jobId || "").trim();
  if (!normalizedJobId) return;
  await enqueueOzonWorkbenchPublishPayloadQueueWrite(async () => {
    const queue = await readOzonWorkbenchPublishPayloadQueue();
    await writeOzonWorkbenchPublishPayloadQueue(queue.filter((job) => job.jobId !== normalizedJobId));
  });
}

function nextOzonWorkbenchPublishPayloadRetryAt(attempts) {
  const step = Math.max(1, Math.min(8, Number(attempts) || 1));
  const delayMs = Math.min(
    OZON_WORKBENCH_PUBLISH_PAYLOAD_RETRY_MAX_MS,
    OZON_WORKBENCH_PUBLISH_PAYLOAD_RETRY_BASE_MS * Math.pow(2, step - 1)
  );
  return new Date(Date.now() + delayMs).toISOString();
}

async function recordOzonWorkbenchPublishPayloadRetry(job, error) {
  const normalized = normalizeOzonWorkbenchPublishPayloadJob(job);
  if (!normalized.jobId) return;
  const errorCode = normalizeErrorCode(error);
  const lastError = normalizeErrorMessage(error).slice(0, 260);
  if (isOzonWorkbenchPublishPayloadTerminalError(error)) {
    await finalizeOzonWorkbenchPublishPayloadJob(normalized.jobId);
    return { terminal: true, errorCode, lastError };
  }
  await enqueueOzonWorkbenchPublishPayloadQueueWrite(async () => {
    const queue = await readOzonWorkbenchPublishPayloadQueue();
    const current = queue.find((item) => item.jobId === normalized.jobId) || normalized;
    const attempts = (Number(current.attempts) || 0) + 1;
    const nextJob = {
      ...current,
      attempts,
      lastAttemptAt: new Date().toISOString(),
      nextRunAt: nextOzonWorkbenchPublishPayloadRetryAt(attempts),
      lastError,
      lastErrorCode: errorCode,
      terminal: false,
      terminalAt: "",
    };
    await writeOzonWorkbenchPublishPayloadQueue([
      ...queue.filter((item) => item.jobId !== normalized.jobId),
      nextJob,
    ]);
  });
}

function isOzonWorkbenchPublishPayloadDue(job, nowMs) {
  const nextRunAt = Date.parse(job && job.nextRunAt || "");
  return !Number.isFinite(nextRunAt) || nextRunAt <= nowMs;
}

function ensureOzonWorkbenchPublishPayloadAlarm() {
  try {
    if (!chrome.alarms || typeof chrome.alarms.create !== "function") return;
    chrome.alarms.create(OZON_WORKBENCH_PUBLISH_PAYLOAD_ALARM_NAME, {
      periodInMinutes: OZON_WORKBENCH_PUBLISH_PAYLOAD_ALARM_MINUTES,
      delayInMinutes: OZON_WORKBENCH_PUBLISH_PAYLOAD_ALARM_MINUTES,
    });
  } catch (error) {
    console.warn("[SS ERP] create Ozon one-click publish payload alarm failed:", normalizeErrorMessage(error));
  }
}

async function flushOzonWorkbenchPublishPayloadQueue() {
  return enqueueOzonWorkbenchPublishPayloadRun(async () => {
    const queue = await readOzonWorkbenchPublishPayloadQueue();
    if (!queue.length) return;

    const nowMs = Date.now();
    for (const job of queue) {
      if (!job.jobId || !isOzonWorkbenchPublishPayloadDue(job, nowMs)) continue;
      if (job.terminal === true) {
        await finalizeOzonWorkbenchPublishPayloadJob(job.jobId);
        continue;
      }
      try {
        const result = await completeOzonWorkbenchPublishJobPayload(null, job.jobId, job.productIds, job.options, { keepQueued: true });
        if (result && result.ok === true) {
          await finalizeOzonWorkbenchPublishPayloadJob(job.jobId);
        } else {
          const retryError = Object.assign(
            new Error(result && result.error ? result.error : "浏览器补全商品数据失败"),
            {
              errorCode: result && result.errorCode,
              terminal: result && result.terminal === true,
            },
          );
          await recordOzonWorkbenchPublishPayloadRetry(job, retryError);
        }
      } catch (error) {
        await recordOzonWorkbenchPublishPayloadRetry(job, error);
      }
    }
  });
}

function inferOzonWorkbenchReviewWebBaseUrl(value) {
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  const candidates = defaults.target === "cloud"
    ? [defaults.erpBaseUrl, value]
    : [value, defaults.erpBaseUrl, "http://localhost:3000"];
  for (const candidate of candidates) {
    try {
      const url = new URL(String(candidate || "").trim().replace(/\/+$/, ""));
      const local = /^(localhost|127\.0\.0\.1)$/i.test(url.hostname);
      if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) continue;
      url.pathname = url.pathname.replace(/\/api\/.*$/, "").replace(/\/+$/, "");
      url.search = "";
      url.hash = "";
      if (local && url.port === "3001") url.port = "3000";
      return url.href.replace(/\/+$/, "");
    } catch (_error) {}
  }
  return "http://localhost:3000";
}

async function openOzonWorkbenchReviewTab(jobId) {
  const normalizedJobId = normalizeOzonWorkbenchReviewJobId(jobId);
  if (!normalizedJobId || !chrome.tabs || typeof chrome.tabs.create !== "function") return false;
  let configuredBaseUrl = "";
  try {
    const connection = await getStoredErpConnection();
    configuredBaseUrl = connection && connection.baseUrl;
  } catch (_error) {}
  const baseUrl = inferOzonWorkbenchReviewWebBaseUrl(configuredBaseUrl);
  const url = baseUrl + "/listing-logs?jobId=" + encodeURIComponent(normalizedJobId);
  try {
    await chrome.tabs.create({ url, active: true });
    return true;
  } catch (_error) {
    // Completion was durably removed before this best-effort navigation.
    return false;
  }
}

async function finalizeOzonWorkbenchPublishPayloadJob(jobId) {
  const normalizedJobId = normalizeOzonWorkbenchReviewJobId(jobId);
  if (!normalizedJobId) return false;
  await removeOzonWorkbenchPublishPayloadJob(normalizedJobId);
  return openOzonWorkbenchReviewTab(normalizedJobId);
}

function isOzonWorkbenchReviewHandoff(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || value.contractVersion !== "browser-one-click-v2-handoff/v1"
    || value.state !== "REVIEW_REQUIRED"
    || !Array.isArray(value.drafts)
    || value.drafts.length === 0
    || value.drafts.length > 100
    || !Array.isArray(value.failures)
    || value.failures.length > 100
    || value.drafts.length + value.failures.length > 100) return false;
  const supplyGoodsIds = new Set();
  const draftIds = new Set();
  const exactId = (candidate) => {
    const normalized = String(candidate == null ? "" : candidate).normalize("NFKC").trim();
    if (!normalized || normalized.length > 200 || normalized !== candidate) return "";
    for (let index = 0; index < normalized.length; index += 1) {
      const code = normalized.charCodeAt(index);
      if (code <= 31 || code === 127) return "";
    }
    return normalized;
  };
  for (const draft of value.drafts) {
    if (!draft || typeof draft !== "object" || Array.isArray(draft)) return false;
    const supplyGoodsId = exactId(draft.supplyGoodsId);
    const snapshotId = exactId(draft.snapshotId);
    const draftId = exactId(draft.draftId);
    const skuKey = exactId(draft.skuKey);
    const sourceSku = exactId(draft.sourceSku);
    if (!supplyGoodsId || !snapshotId || !draftId || !skuKey || !sourceSku
      || !Number.isSafeInteger(draft.draftVersion) || draft.draftVersion < 0
      || !Number.isSafeInteger(draft.revision) || draft.revision < 0
      || supplyGoodsIds.has(supplyGoodsId) || draftIds.has(draftId)) return false;
    supplyGoodsIds.add(supplyGoodsId);
    draftIds.add(draftId);
  }
  return value.failures.every((failure) => failure
    && typeof failure === "object"
    && !Array.isArray(failure)
    && exactId(failure.errorCode)
    && (failure.supplyGoodsId == null || exactId(failure.supplyGoodsId)));
}
function normalizeRichDescriptionText(value) {
  return String(value || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function visitRichDescriptionValue(value, parts, seen, depth) {
  if (value == null || depth > 8) return;
  if (typeof value === "string") {
    const text = normalizeRichDescriptionText(value);
    if (text) parts.push(text);
    return;
  }
  if (typeof value !== "object") return;
  if (seen.indexOf(value) >= 0) return;
  seen.push(value);
  if (Array.isArray(value)) {
    for (const item of value) visitRichDescriptionValue(item, parts, seen, depth + 1);
    return;
  }
  const preferredKeys = ["content", "text", "value", "title", "description", "children", "items", "blocks", "nodes"];
  for (const key of preferredKeys) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      visitRichDescriptionValue(value[key], parts, seen, depth + 1);
    }
  }
}

function isStructuredRichValue(value, depth = 0) {
  if (value == null || depth > 5) return false;
  if (Array.isArray(value)) {
    return value.some((item) => isStructuredRichValue(item, depth + 1));
  }
  if (typeof value !== "object") return false;
  for (const [key, child] of Object.entries(value)) {
    if (/^(?:richannotationjson|richannotation|content|blocks|children|items|nodes|widgets|gallery|img|image|picture|text|description|title)$/i.test(key)) {
      return true;
    }
    if (isStructuredRichValue(child, depth + 1)) return true;
  }
  return false;
}

function pickRichDescriptionJsonCandidate(state) {
  if (!state || typeof state !== "object") return null;
  const objectCandidates = [
    { key: "richAnnotationJson", value: state.richAnnotationJson },
    { key: "richAnnotation", value: state.richAnnotation },
    { key: "content", value: state.content },
    { key: "description", value: state.description },
    { key: "blocks", value: state.blocks },
    { key: "items", value: state.items },
    { key: "children", value: state.children },
    { key: "nodes", value: state.nodes },
    { key: "widgets", value: state.widgets },
  ];
  for (const entry of objectCandidates) {
    const candidate = entry.value;
    if ((candidate && typeof candidate === "object") || Array.isArray(candidate)) {
      if (!isStructuredRichValue(candidate, 0)) continue;
      if (entry.key === "richAnnotationJson" || entry.key === "richAnnotation") return candidate;
      if (Array.isArray(candidate)) return { [entry.key]: candidate };
      return candidate;
    }
  }
  return null;
}

function extractRichDescriptionPayload(state) {
  if (!state || typeof state !== "object") return { text: "", richJson: null };
  const richJson = pickRichDescriptionJsonCandidate(state);
  const candidates = [state.richAnnotation, state.description, state.text, state.content, state.blocks, richJson];
  let text = "";
  for (const candidate of candidates) {
    const parts = [];
    visitRichDescriptionValue(candidate, parts, [], 0);
    const next = normalizeRichDescriptionText(parts.join("\n")).slice(0, 5000);
    if (next && next.length > text.length) text = next;
  }
  return { text, richJson };
}

function resolveOzonCollectionPolicy(options) {
  if (globalThis.SS_ERP_OZON_COLLECTION_POLICY && typeof globalThis.SS_ERP_OZON_COLLECTION_POLICY.resolveOzonCollectionPolicy === "function") {
    return globalThis.SS_ERP_OZON_COLLECTION_POLICY.resolveOzonCollectionPolicy(options);
  }
  const mode = options && (options.mode === "complete" || options.collectMode === "complete") ? "complete"
    : (options && (options.mode === "balanced" || options.collectMode === "balanced") ? "balanced" : "quick");
  const complete = mode === "complete";
  return {
    mode,
    discoverVariants: complete,
    fetchRootSellerInsights: mode !== "balanced",
    fetchVariantSellerInsights: complete,
    fetchDescriptionDetails: mode !== "balanced",
    rootProductDelayMs: complete ? 200 : 0,
    recursive: {
      maxPages: complete ? 120 : 0,
      maxDepth: complete ? 3 : 0,
      delayMs: 0,
    },
  };
}

function isHostAccessError(error) {
  return /Cannot access contents|manifest must request permission|respective host|host permission|Missing host permission/i.test(normalizeErrorMessage(error));
}

function isExtensionContextError(error) {
  return /Extension context invalidated|context invalidated|Receiving end does not exist/i.test(normalizeErrorMessage(error));
}

function isOzonCompanyPermissionError(message) {
  return /PermissionDenied|no access to this company|user has no roles/i.test(normalizeErrorMessage(message));
}

function formatOzonCompanyPermissionError(companyId, rawError) {
  const suffix = companyId ? "当前 company_id=" + companyId + "。" : "";
  const raw = normalizeErrorMessage(rawError);
  const rawSuffix = raw ? "原始错误: " + raw.slice(0, 120) : "";
  return "OZON 拒绝访问该店铺 Seller 接口：" + suffix + "请在 seller.lotmi.cn 或 seller.ozon.ru 确认已登录有权限的卖家账号，切换到对应店铺后刷新 seller 页面，并在扩展里重新同步 Cookie/company_id。" + rawSuffix;
}

function sellerOzonAccessError(errorCode, message) {
  return Object.assign(new Error(message), { errorCode });
}

function chromePermissionsInspect(permissions) {
  return new Promise((resolve) => {
    if (!chrome.permissions || typeof chrome.permissions.contains !== "function") {
      resolve({ ok: false, granted: false, error: "chrome.permissions.contains unavailable" });
      return;
    }

    try {
      chrome.permissions.contains(permissions, (granted) => {
        const runtimeError = chrome.runtime.lastError;
        if (runtimeError) {
          resolve({
            ok: false,
            granted: false,
            error: runtimeError.message || String(runtimeError),
          });
          return;
        }
        resolve({ ok: true, granted: Boolean(granted), error: "" });
      });
    } catch (error) {
      resolve({ ok: false, granted: false, error: normalizeErrorMessage(error) });
    }
  });
}

async function inspectAnySellerOriginAccess() {
  const origins = [SELLER_OZON_ORIGIN, "https://seller.lotmi.cn/*"];
  for (let i = 0; i < origins.length; i += 1) {
    const access = await chromePermissionsInspect({ origins: [origins[i]] });
    if (!access.ok) return access;
    if (access.granted) return access;
  }
  return { ok: true, granted: false, error: "" };
}

async function ensureSellerOzonHostAccess() {
  const access = await inspectAnySellerOriginAccess();
  if (!access.ok) {
    const detail = access.error ? ` 原始错误: ${access.error.slice(0, 240)}` : "";
    throw sellerOzonAccessError(
      "seller_site_access_check_failed",
      SELLER_OZON_PERMISSION_CHECK_ERROR + detail,
    );
  }
  if (!access.granted) {
    throw sellerOzonAccessError("seller_site_access_denied", SELLER_OZON_PERMISSION_ERROR);
  }
}

function isSellerOzonTabUrl(value) {
  return /^https:\/\/seller\.(?:ozon\.ru|lotmi\.cn)(?:\/|$)/i.test(String(value || ""));
}

async function ensureExpectedScriptOrigin(options, expectedOrigin) {
  if (expectedOrigin !== SELLER_OZON_ORIGIN) return null;
  const targetTabId = options && options.target && options.target.tabId;
  if (
    !Number.isInteger(targetTabId)
    || !chrome.tabs
    || typeof chrome.tabs.get !== "function"
  ) {
    throw sellerOzonAccessError("seller_page_script_unavailable", SELLER_OZON_PAGE_SCRIPT_ERROR);
  }
  let targetTab;
  try {
    targetTab = await chrome.tabs.get(targetTabId);
  } catch (_error) {
    throw sellerOzonAccessError("seller_page_script_unavailable", SELLER_OZON_PAGE_SCRIPT_ERROR);
  }
  if (!isSellerOzonTabUrl(targetTab && targetTab.url)) {
    throw sellerOzonAccessError("seller_page_script_unavailable", SELLER_OZON_PAGE_SCRIPT_ERROR);
  }
  return targetTab;
}

async function executeScriptWithHostAccess(options, permissionErrorMessage, expectedOrigin) {
  const expectedTab = await ensureExpectedScriptOrigin(options, expectedOrigin);
  if (expectedTab && expectedTab.status === "loading") {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await ensureExpectedScriptOrigin(options, expectedOrigin);
  }
  try {
    return await chrome.scripting.executeScript(options);
  } catch (error) {
    if (isHostAccessError(error)) {
      const targetTabId = options && options.target && options.target.tabId;
      let targetTab = null;
      if (Number.isInteger(targetTabId) && chrome.tabs && typeof chrome.tabs.get === "function") {
        try {
          targetTab = await chrome.tabs.get(targetTabId);
        } catch (_tabError) {}
      }
      const targetUrl = String(targetTab && targetTab.url || "");
      const expectsSellerOrigin = expectedOrigin === SELLER_OZON_ORIGIN
        || isSellerOzonTabUrl(targetUrl);
      if (expectsSellerOrigin) {
        const access = await inspectAnySellerOriginAccess();
        if (!access.ok) {
          const detail = access.error ? ` 原始错误: ${access.error.slice(0, 240)}` : "";
          throw sellerOzonAccessError(
            "seller_site_access_check_failed",
            SELLER_OZON_PERMISSION_CHECK_ERROR + detail,
          );
        }
        if (!access.granted) {
          throw sellerOzonAccessError(
            "seller_site_access_denied",
            permissionErrorMessage || SELLER_OZON_PERMISSION_ERROR,
          );
        }
        const detail = normalizeErrorMessage(error).slice(0, 240);
        throw sellerOzonAccessError(
          "seller_page_script_unavailable",
          SELLER_OZON_PAGE_SCRIPT_ERROR + (detail ? ` 原始错误: ${detail}` : ""),
        );
      }
    }
    throw error;
  }
}

function parseCookieValueFromString(cookieString, name) {
  const targetName = String(name || "").trim();
  if (!targetName) return "";
  for (const rawPart of String(cookieString || "").split(";")) {
    const part = rawPart.trim();
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() !== targetName) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch (_error) {
      return part.slice(eq + 1).trim();
    }
  }
  return "";
}

async function readOzonSellerCookieValueFromOpenTab(name) {
  await ensureSellerOzonHostAccess();
  const tabs = await chrome.tabs.query({ url: SELLER_ORIGINS });
  const candidates = [
    ...tabs.filter((tab) => tab.active),
    ...tabs.filter((tab) => (tab.url || "").includes("seller.lotmi.cn") && (tab.url || "").includes("/app/")),
    ...tabs.filter((tab) => (tab.url || "").includes("/app/")),
    ...tabs,
  ];
  const seen = new Set();
  for (const tab of candidates) {
    if (!tab || !tab.id || seen.has(tab.id)) continue;
    seen.add(tab.id);
    try {
      const results = await executeScriptWithHostAccess({
        target: { tabId: tab.id },
        world: "MAIN",
        func: () => (location.origin === "https://seller.ozon.ru" || location.origin === "https://seller.lotmi.cn")
          ? document.cookie || ""
          : "",
      }, undefined, SELLER_OZON_ORIGIN);
      const cookieString = results && results[0] ? results[0].result : "";
      const value = parseCookieValueFromString(cookieString, name);
      if (value) return value;
    } catch (_error) {}
  }
  return "";
}

function storageGet(key) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get([key], (result) => {
      const runtimeError = chrome.runtime && chrome.runtime.lastError;
      if (runtimeError) {
        reject(new Error(runtimeError.message || "读取扩展存储失败"));
        return;
      }
      resolve(result && result[key]);
    });
  });
}

function storageSet(patch) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(patch, () => {
      const runtimeError = chrome.runtime && chrome.runtime.lastError;
      if (runtimeError) {
        reject(new Error(runtimeError.message || "写入扩展存储失败"));
        return;
      }
      resolve();
    });
  });
}

function storageRemove(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.remove(keys, () => {
      const runtimeError = chrome.runtime && chrome.runtime.lastError;
      if (runtimeError) {
        reject(new Error(runtimeError.message || "删除扩展存储失败"));
        return;
      }
      resolve();
    });
  });
}

function storageSessionGet(keys) {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve({});
      return;
    }
    chrome.storage.session.get(keys, (result) => resolve(result || {}));
  });
}

function storageSessionSet(patch) {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve();
      return;
    }
    chrome.storage.session.set(patch, resolve);
  });
}

function storageSessionRemove(keys) {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve();
      return;
    }
    chrome.storage.session.remove(keys, resolve);
  });
}

function normalizeOzonCompanyId(value) {
  return value == null ? "" : String(value).trim();
}

function getOzonSkuWorkbenchHelper() {
  return globalThis.SS_ERP_OZON_SKU_WORKBENCH || {};
}

function normalizeOzonAnalyticsRow(row, fallbackSku) {
  const helper = getOzonSkuWorkbenchHelper();
  if (helper && typeof helper.normalizeOzonAnalyticsRow === "function") {
    const normalized = helper.normalizeOzonAnalyticsRow(row || {});
    if (!normalized.sku && fallbackSku) normalized.sku = String(fallbackSku);
    return normalized;
  }
  return {
    ...(row || {}),
    sku: row && row.sku != null ? String(row.sku) : (fallbackSku ? String(fallbackSku) : ""),
  };
}

function normalizeOzonCollectionInsights(insights) {
  const item = insights && insights.item ? insights.item : {};
  const specs = insights && insights.specs ? insights.specs : {};
  const offers = insights && insights.offers ? insights.offers : {};
  const productId = insights && insights.productId ? String(insights.productId) : "";
  return {
    source: insights && insights.source || "",
    productId,
    capturedAt: new Date().toISOString(),
    metrics: normalizeOzonAnalyticsRow({ ...item, sku: item.sku || productId }, productId),
    specs: {
      weightGrams: specs.weightGrams != null ? specs.weightGrams : null,
      productWeightGrams: specs.productWeightGrams != null ? specs.productWeightGrams : null,
      lengthMm: specs.lengthMm != null ? specs.lengthMm : null,
      widthMm: specs.widthMm != null ? specs.widthMm : null,
      heightMm: specs.heightMm != null ? specs.heightMm : null,
      volumeMm3: specs.volumeMm3 != null ? specs.volumeMm3 : null,
    },
    offers: {
      sellerCount: offers.sellerCount != null ? Number(offers.sellerCount) : null,
      minPrice: offers.minPrice != null ? Number(offers.minPrice) : null,
      minFollowPriceRub: offers.minPrice != null ? Number(offers.minPrice) : null,
      minPriceText: offers.minPriceText || "",
      maxPrice: offers.maxPrice != null ? Number(offers.maxPrice) : null,
      maxFollowPriceRub: offers.maxPrice != null ? Number(offers.maxPrice) : null,
      maxPriceText: offers.maxPriceText || "",
      sellerNames: Array.isArray(offers.sellerNames) ? offers.sellerNames.slice(0, 20) : [],
      sellerListText: offers.sellerListText || (Array.isArray(offers.sellerNames) && offers.sellerNames.length
        ? offers.sellerNames[0] + (offers.sellerNames.length > 1 ? " 等" + (offers.sellerCount || offers.sellerNames.length) + "个卖家" : "")
        : ""),
    },
    variantId: item.variantId != null ? String(item.variantId) : "",
  };
}

function formatOfferIdByRule(pattern, context) {
  var tpl = String(pattern || "").trim();
  if (!tpl) return "";
  var ctx = context && typeof context === "object" ? context : {};
  var prefix = String(ctx.prefix || "SS").trim() || "SS";
  var sku = String(ctx.sku || "").trim();
  var varTag = ctx.variantIndex != null ? ("V" + (Number(ctx.variantIndex) + 1)) : "V1";
  var varSku = String(ctx.variantSku || sku || "").trim();
  var rendered = tpl
    .replace(/\{PREFIX\}/g, prefix)
    .replace(/\{SKU\}/g, sku)
    .replace(/\{VAR\}/g, varTag)
    .replace(/\{VAR_SKU\}/g, varSku)
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
  return rendered.slice(0, 100);
}

function applyOfferIdRuleToCollectedProduct(productData, offerIdRule) {
  var rule = String(offerIdRule || "").trim();
  if (!rule || !productData || typeof productData !== "object") return productData;
  var rootSku = String(productData.productId || productData.sku || "").trim();
  if (!rootSku) return productData;
  var rootOfferId = formatOfferIdByRule(rule, { sku: rootSku, variantIndex: 0, variantSku: rootSku });
  if (rootOfferId) productData.publishOfferId = rootOfferId;
  if (Array.isArray(productData.variants) && productData.variants.length > 0) {
    productData.variants = productData.variants.map(function (v, idx) {
      if (!v || typeof v !== "object") return v;
      var vSku = String(v.sku || rootSku).trim();
      var vOfferId = formatOfferIdByRule(rule, { sku: rootSku, variantIndex: idx, variantSku: vSku });
      return vOfferId ? Object.assign({}, v, { publishOfferId: vOfferId }) : v;
    });
  }
  return productData;
}

function buildOzonCollectBatchPayload(collected, options = {}) {
  const offerIdRule = String(options && options.offerIdRule || "").trim() || null;
  return {
    collectPhase: options.phase || "collect",
    ephemeralListing: options.ephemeralListing === true,
    ephemeralListingSource: options.ephemeralListingSource || undefined,
    items: collected.map((p) => ({
      title: p.title,
      publishTitle: p.publishTitle || p.title,
      publishOfferId: p.publishOfferId || null,
      offerIdRule: offerIdRule,
      sourceTitleRaw: p.sourceTitleRaw || p.title,
      sourceLocale: p.sourceLocale || "ru",
      sourceUrl: p.url,
      sourcePlatform: "ozon",
      images: p.images,
      price: p.price || "",
      priceText: p.priceText || p.price || "",
      currency: p.currency || "RUB",
      description: p.description || "",
      richDescriptionJson: p.richDescriptionJson || null,
      sourceVideos: p.sourceVideos || null,
      descriptionFetchDiagnostics: p.descriptionFetchDiagnostics || (p.widgetStatesDump && p.widgetStatesDump.descriptionFetchDiagnostics) || null,
      descriptionFetchTrace: p.descriptionFetchTrace || (p.widgetStatesDump && p.widgetStatesDump.descriptionFetchTrace) || null,
      sku: String(p.productId),
      sourceProductId: String(p.productId),
      attributes: p.attributes,
      ozonAttributes: p.ozonAttributes || null,
      descriptionCategoryId: p.descriptionCategoryId || null,
      typeId: p.typeId || null,
      weightG: p.weight || null,
      lengthMm: p.length || null,
      widthMm: p.width || null,
      heightMm: p.height || null,
      manufacturerName: p.manufacturerName || null,
      brandName: p.brandName || null,
      ozonInsights: p.ozonInsights || null,
      variants: Array.isArray(p.variants) && p.variants.length ? p.variants : null,
      modelId: p.modelId ? String(p.modelId) : null,
      widgetStatesDump: p.widgetStatesDump || null,
      ephemeralListing: options.ephemeralListing === true,
      ephemeralListingSource: options.ephemeralListingSource || undefined,
    })),
  };
}

async function notifyErpCollectCompleted(collectedCount, errorCount, options = {}) {
  try {
    var bridgeMatches = ["http://localhost/*", "https://localhost/*", "http://127.0.0.1/*", "https://127.0.0.1/*"];
    try {
      var mf = chrome.runtime.getManifest();
      var bridge = (mf.content_scripts || []).find(function (cs) {
        return Array.isArray(cs.js) && cs.js.indexOf("content/erp-collect-bridge.js") >= 0;
      });
      if (bridge && Array.isArray(bridge.matches) && bridge.matches.length) {
        bridgeMatches = bridge.matches.filter(function (m) { return /^https?:/.test(m); });
      }
    } catch (e) {}
    var erpTabs = await chrome.tabs.query({ url: bridgeMatches });
    for (var nti = 0; nti < erpTabs.length; nti++) {
      try {
        chrome.tabs.sendMessage(erpTabs[nti].id, {
          type: "ss-erp:collect-completed",
          collected: Number(collectedCount) || 0,
          errorCount: Number(errorCount) || 0,
          phase: options.phase || "collect",
          connection: options.connection || null,
        });
      } catch (e) {}
    }
  } catch (e) {}
}

async function fetchErpIdentityForDiagnostics(erpBase, erpToken) {
  try {
    const response = await fetch(erpBase + "/api/user/me", {
      method: "GET",
      headers: { "Authorization": "Bearer " + erpToken },
    });
    if (!response.ok) return null;
    const parsed = await response.json().catch(() => null);
    const user = parsed && parsed.code === 1 && parsed.data && typeof parsed.data === "object"
      ? parsed.data
      : null;
    if (!user) return null;
    return {
      id: user.id ? String(user.id) : "",
      phone: user.phone ? String(user.phone) : "",
      nickname: user.nickname ? String(user.nickname) : "",
      accountCode: user.accountCode ? String(user.accountCode) : "",
      role: user.role ? String(user.role) : "",
    };
  } catch (e) {
    return null;
  }
}

async function pushOzonCollectedProductsToErp(erpBase, erpToken, collected, errors, options = {}) {
  const batchPayload = buildOzonCollectBatchPayload(collected, options);
  const deviceCollect = globalThis.SS_ERP_EXTENSION_DEVICE_COLLECT;
  let pushParsed = {};
  let authMode = "legacy";
  if (deviceCollect && typeof deviceCollect.status === "function") {
    const deviceStatus = await deviceCollect.status();
    if (deviceStatus && deviceStatus.ok === true) {
      const deviceResult = await deviceCollect.submit(batchPayload);
      if (!deviceResult || deviceResult.ok !== true) {
        return {
          ok: false,
          error: deviceResult && deviceResult.error || "设备采集失败",
          errorCode: deviceResult && deviceResult.errorCode,
          collected: collected.length,
          errors,
        };
      }
      pushParsed = deviceResult.body || {};
      authMode = "device";
    } else if (!deviceStatus || deviceStatus.legacyFallbackAllowed !== true) {
      return {
        ok: false,
        error: deviceStatus && deviceStatus.error || "设备采集授权不可用",
        errorCode: deviceStatus.errorCode,
        collected: collected.length,
        errors,
      };
    }
  }
  if (authMode === "legacy") {
    if (!erpBase || !erpToken) {
      return { ok: false, error: "请先配置 ERP 连接", errorCode: "erp_legacy_token_required", collected: collected.length, errors };
    }
    const pushResp = await fetch(erpBase + "/api/collect/batch", {
      method: "POST",
      headers: {
        "Content-Type": "application/json;charset=utf-8",
        "Authorization": "Bearer " + erpToken,
      },
      body: JSON.stringify(batchPayload),
    });
    const pushText = await pushResp.text();
    if (!pushResp.ok) {
      return { ok: false, error: "ERP 推送失败: HTTP " + pushResp.status + " " + pushText.slice(0, 200), collected: collected.length, errors };
    }
    try { pushParsed = JSON.parse(pushText); } catch (e) {}
  }
  const backendErrors = pushParsed && pushParsed.data && Array.isArray(pushParsed.data.errors)
    ? pushParsed.data.errors
    : [];
  const allErrors = (Array.isArray(errors) ? errors : []).concat(backendErrors);
  if (pushParsed && pushParsed.code === 0) {
    return {
      ok: false,
      error: pushParsed.msg || "ERP 采集失败",
      data: { collected: 0, pushed: pushParsed, errors: allErrors },
    };
  }

  const shouldBroadcast = options.broadcast !== false;
  const identity = authMode === "legacy"
    ? await fetchErpIdentityForDiagnostics(erpBase, erpToken)
    : null;
  const connection = { baseUrl: erpBase, user: identity, authMode };

  if (shouldBroadcast) {
    await notifyErpCollectCompleted(collected.length, allErrors.length, {
      phase: options.phase || "collect",
      connection: connection,
    });
  }

  return {
    ok: true,
    data: {
      collected: collected.length,
      pushed: pushParsed,
      errors: allErrors,
      connection,
      authMode,
    },
  };
}

function isRecentOzonCompanyIdCapture(value) {
  const capturedAt = Number(value) || 0;
  return capturedAt > 0 && Date.now() - capturedAt <= SS_ERP_COLLECT_RECENT_COMPANY_ID_MS;
}

function rememberRuntimeOzonCompanyId(value, capturedAt) {
  const companyId = normalizeOzonCompanyId(value);
  if (!companyId) return "";
  const nextCapturedAt = Number(capturedAt) || Date.now();
  globalThis.SS_ERP_OZON_COMPANY_ID_CAPTURE = {
    companyId,
    capturedAt: nextCapturedAt
  };
  storageSessionSet({
    [SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_KEY]: companyId,
    [SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_CAPTURED_AT_KEY]: nextCapturedAt
  }).catch(() => {});
  return companyId;
}

function getRuntimeOzonCompanyId() {
  const capture = globalThis.SS_ERP_OZON_COMPANY_ID_CAPTURE || {};
  if (!isRecentOzonCompanyIdCapture(capture.capturedAt)) return "";
  return normalizeOzonCompanyId(capture.companyId);
}

async function getCapturedOzonCompanyId() {
  const runtimeCompanyId = getRuntimeOzonCompanyId();
  if (runtimeCompanyId) return runtimeCompanyId;

  const session = await storageSessionGet([
    SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_KEY,
    SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_CAPTURED_AT_KEY
  ]);
  if (!isRecentOzonCompanyIdCapture(session[SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_CAPTURED_AT_KEY])) {
    return "";
  }
  const companyId = normalizeOzonCompanyId(session[SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_KEY]);
  if (companyId) rememberRuntimeOzonCompanyId(companyId, session[SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_CAPTURED_AT_KEY]);
  return companyId;
}

globalThis.SS_ERP_REMEMBER_OZON_COMPANY_ID = rememberRuntimeOzonCompanyId;

async function getInvalidSellerCompanyId() {
  const value = await storageGet(SS_ERP_COLLECT_OZON_INVALID_COMPANY_ID_STORAGE_KEY);
  if (!value || typeof value !== "object") return "";
  const companyId = normalizeOzonCompanyId(value.companyId);
  const invalidatedAt = Number(value.invalidatedAt) || 0;
  if (!companyId || Date.now() - invalidatedAt > 10 * 60 * 1000) return "";
  return companyId;
}

async function markSellerCompanyIdInvalid(companyId) {
  const normalized = normalizeOzonCompanyId(companyId);
  if (!normalized) return;
  if (getRuntimeOzonCompanyId() === normalized) {
    globalThis.SS_ERP_OZON_COMPANY_ID_CAPTURE = null;
  }
  await storageSessionRemove([
    SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_KEY,
    SS_ERP_COLLECT_SESSION_OZON_COMPANY_ID_CAPTURED_AT_KEY
  ]);
  await storageRemove([
    SS_ERP_COLLECT_LEGACY_OZON_COMPANY_ID_STORAGE_KEY,
    SS_ERP_COLLECT_LEGACY_OZON_COMPANY_ID_CAPTURED_AT_STORAGE_KEY
  ]);
  await storageSet({
    [SS_ERP_COLLECT_OZON_INVALID_COMPANY_ID_STORAGE_KEY]: {
      companyId: normalized,
      invalidatedAt: Date.now()
    }
  });
}

async function getConfig() {
  const saved = await storageGet(STORAGE_KEYS.config);
  const next = { ...DEFAULT_CONFIG, ...(saved || {}) };
  try {
    const conn = await getStoredErpConnection();
    if (!next.erpBaseUrl && conn && conn.baseUrl) next.erpBaseUrl = conn.baseUrl;
  } catch (error) {}
  return next;
}

async function saveConfig(config) {
  const next = { ...DEFAULT_CONFIG, ...(config || {}) };
  await storageSet({ [STORAGE_KEYS.config]: next });
  return next;
}

async function getLastCollected() {
  return (await storageGet(STORAGE_KEYS.lastCollected)) || null;
}

async function setLastCollected(payload) {
  await storageSet({ [STORAGE_KEYS.lastCollected]: payload });
  return payload;
}

function parseExtraHeaders(rawJson) {
  if (!rawJson || !rawJson.trim()) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed;
  } catch (error) {
    throw new Error(`额外请求头 JSON 解析失败: ${error.message}`);
  }
}

function withTimeout(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`请求超时: ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function enrichCollectedOzonVariants(variants) {
  const specHelper = globalThis.SS_ERP_OZON_VARIANT_SPEC;
  if (specHelper && typeof specHelper.enrichOzonVariants === "function") {
    return specHelper.enrichOzonVariants(variants);
  }
  return variants;
}

function sanitizeCollectedOzonVariantAttrs(variants) {
  const specHelper = globalThis.SS_ERP_OZON_VARIANT_SPEC;
  if (specHelper && typeof specHelper.sanitizeOzonVariantsAttrs === "function") {
    return specHelper.sanitizeOzonVariantsAttrs(variants);
  }
  return variants;
}

function collectedOzonVariantsNeedSellerRepair(variants) {
  const specHelper = globalThis.SS_ERP_OZON_VARIANT_SPEC;
  const containsCjk = specHelper && typeof specHelper.containsCjkText === "function"
    ? specHelper.containsCjkText
    : containsCjkText;
  if (!Array.isArray(variants)) return false;
  return variants.some((variant) => {
    const attrs = variant && variant.attrs && typeof variant.attrs === "object" && !Array.isArray(variant.attrs)
      ? variant.attrs
      : null;
    if (!attrs) return false;
    return Object.entries(attrs).some(([key, value]) => containsCjk(key) || containsCjk(value));
  });
}

function mergeCollectedOzonVariantLists(baseVariants, incomingVariants) {
  const specHelper = globalThis.SS_ERP_OZON_VARIANT_SPEC;
  if (specHelper && typeof specHelper.mergeOzonVariantLists === "function") {
    return specHelper.mergeOzonVariantLists(baseVariants, incomingVariants);
  }
  return {
    variants: Array.isArray(baseVariants) ? baseVariants : [],
    addedCount: 0,
    mergedCount: 0,
  };
}

function collectOzonVariantDiscoveryRefs(variants, options) {
  const specHelper = globalThis.SS_ERP_OZON_VARIANT_SPEC;
  if (specHelper && typeof specHelper.collectOzonVariantDiscoveryRefs === "function") {
    return specHelper.collectOzonVariantDiscoveryRefs(variants, options);
  }
  return [];
}

function attachOzonVariantDiscoveryDiagnostics(productData, diagnostics) {
  if (!productData || !diagnostics) return;
  const currentDump = productData.widgetStatesDump && typeof productData.widgetStatesDump === "object"
    ? productData.widgetStatesDump
    : {};
  productData.widgetStatesDump = {
    ...currentDump,
    recursiveVariantDiscovery: diagnostics,
  };
}

function normalizeOzonDiscoveryId(value) {
  const text = String(value || "").trim();
  return /^\d{5,}$/.test(text) ? text : "";
}

async function getCurrentTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs.length) {
    throw new Error("没有找到当前标签页");
  }
  return tabs[0];
}

async function collectFromCurrentTab(senderTab) {
  const tab = senderTab && Number.isSafeInteger(senderTab.id) && senderTab.id > 0
    ? senderTab
    : await getCurrentTab();
  if (!tab.id) {
    throw new Error("当前标签页没有有效 id");
  }

  const response = await chrome.tabs.sendMessage(tab.id, {
    type: "spb-self-hosted:collect-product"
  });

  if (!response || !response.ok) {
    throw new Error((response && response.error) || "采集失败");
  }

  const payload = {
    ...response.data,
    collectedAt: new Date().toISOString(),
    tabTitle: tab.title || "",
    tabUrl: tab.url || response.data.sourceUrl || ""
  };
  if (Array.isArray(payload.variants)) {
    payload.variants = enrichCollectedOzonVariants(payload.variants);
  }

  const ozonProductId = parseOzonProductId(payload.sourceUrl || payload.tabUrl || "");
  if (isOzonProductUrl(payload.sourceUrl || payload.tabUrl || "") && ozonProductId) {
    try {
      const ozonInsights = await getOzonInsights(ozonProductId);
      mergeOzonInsightsIntoProduct(payload, ozonInsights);
    } catch (error) {
      payload.metadata = {
        ...(payload.metadata || {}),
        ozonInsightsError: normalizeErrorMessage(error)
      };
      console.warn("[SS ERP] Ozon seller insights skipped:", error);
    }
  }

  await setLastCollected(payload);
  return payload;
}

function isOzonProductUrl(url) {
  return /^https:\/\/(?:www\.)?ozon\.(?:ru|kz|by)\/product\//i.test(String(url || ""));
}

function parseOzonProductId(url) {
  const path = String(url || "").split(/[?#]/)[0];
  const match = path.match(/(?:-|\/)([0-9]{6,})\/?$/i);
  return match ? match[1] : "";
}

async function getSellerCompanyId(preferredCompanyId) {
  const preferred = normalizeOzonCompanyId(preferredCompanyId);
  if (preferred) {
    return rememberRuntimeOzonCompanyId(preferred);
  }

  const capturedCompanyId = await getCapturedOzonCompanyId();
  if (capturedCompanyId) {
    return capturedCompanyId;
  }

  try {
    const tabCompanyId = normalizeOzonCompanyId(await readOzonSellerCookieValueFromOpenTab("sc_company_id"));
    if (tabCompanyId) {
      return rememberRuntimeOzonCompanyId(tabCompanyId);
    }
  } catch (error) {
    if (isHostAccessError(error)) throw error;
    console.warn("[SS ERP] read Ozon company cookie from seller tab failed:", error);
  }

  const cookieQueries = [
    { url: "https://seller.lotmi.cn/", name: "sc_company_id" },
    { domain: ".lotmi.cn", name: "sc_company_id" },
    { domain: "seller.lotmi.cn", name: "sc_company_id" },
    { url: "https://seller.ozon.ru/", name: "sc_company_id" },
    { domain: ".ozon.ru", name: "sc_company_id" },
    { domain: "seller.ozon.ru", name: "sc_company_id" }
  ];

  for (const query of cookieQueries) {
    try {
      const cookies = await chrome.cookies.getAll(query);
      const companyId = normalizeOzonCompanyId(cookies[0] && cookies[0].value);
      if (companyId) {
        return rememberRuntimeOzonCompanyId(companyId);
      }
    } catch (error) {
      console.warn("[SS ERP] read Ozon company cookie failed:", error);
    }
  }

  throw new Error("未检测到 Ozon Seller Company ID。请在本机打开 seller.lotmi.cn 或 seller.ozon.ru，选择对应店铺并进入商品/数据分析页面，等待扩展自动捕获 x-o3-company-id 后再重试；也可以在扩展的 Cookie 同步区域手动填写 company_id 并同步。");
}

function resolveSellerRequestUrl(rawUrl, tabOrigin) {
  const safeOrigin = tabOrigin === "https://seller.lotmi.cn" || tabOrigin === "https://seller.ozon.ru"
    ? tabOrigin
    : "https://seller.ozon.ru";
  try {
    const parsed = new URL(String(rawUrl || ""), safeOrigin);
    if (parsed.hostname === "seller.ozon.ru" || parsed.hostname === "seller.lotmi.cn") {
      return safeOrigin + parsed.pathname + parsed.search;
    }
    return parsed.href;
  } catch (_error) {
    return String(rawUrl || "");
  }
}

async function getSellerTab() {
  await ensureSellerOzonHostAccess();

  const tabs = await chrome.tabs.query({ url: SELLER_ORIGINS });
  if (!tabs.length) {
    throw new Error("请先打开并登录 seller.lotmi.cn 或 seller.ozon.ru");
  }

  const targetTab = tabs.find((tab) => tab.active)
    || tabs.find((tab) => (tab.url || "").includes("seller.lotmi.cn") && (tab.url || "").includes("/app/"))
    || tabs.find((tab) => (tab.url || "").includes("/app/"))
    || tabs.find((tab) => (tab.url || "").includes("seller.lotmi.cn"))
    || tabs[0];
  return targetTab;
}

async function sellerTabFetchJson(url, body, companyId, requestOptions) {
  const targetTab = await getSellerTab();
  let tabOrigin = "https://seller.ozon.ru";
  try {
    const parsedOrigin = new URL(String(targetTab && targetTab.url || "")).origin;
    if (parsedOrigin === "https://seller.lotmi.cn" || parsedOrigin === "https://seller.ozon.ru") {
      tabOrigin = parsedOrigin;
    }
  } catch (_error) {}
  const resolvedUrl = resolveSellerRequestUrl(url, tabOrigin);

  const results = await executeScriptWithHostAccess({
    target: { tabId: targetTab.id },
    world: "MAIN",
    args: [resolvedUrl, body, companyId, requestOptions || {}, tabOrigin],
    func: async (targetUrl, requestBody, xCompanyId, options, expectedOrigin) => {
      if (location.origin !== expectedOrigin) {
        return { ok: false, error: expectedOrigin.replace(/^https:\/\//, "") + " 页面已跳转，请刷新后重试" };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);

      try {
        const response = await fetch(targetUrl, {
          method: "POST",
          signal: controller.signal,
          credentials: "include",
          headers: {
            accept: "application/json, text/plain, */*",
            "content-type": "application/json",
            origin: expectedOrigin,
            "x-o3-app-name": "seller-ui",
            "x-o3-company-id": xCompanyId,
            "x-o3-language": "ru",
            "x-o3-page-type": options && options.pageType ? options.pageType : "products-other"
          },
          body: JSON.stringify(requestBody)
        });

        clearTimeout(timer);

        if (response.redirected && /\/(signin|login)/i.test(response.url)) {
          return { ok: false, error: expectedOrigin.replace(/^https:\/\//, "") + " 登录态已过期" };
        }

        if (!response.ok) {
          const text = await response.text().catch(() => "");
          return { ok: false, error: `HTTP ${response.status}: ${text.slice(0, 160)}` };
        }

        return { ok: true, data: await response.json() };
      } catch (error) {
        clearTimeout(timer);
        if (error && error.name === "AbortError") {
          return { ok: false, error: expectedOrigin.replace(/^https:\/\//, "") + " 请求超时" };
        }
        return { ok: false, error: error && error.message ? error.message : String(error) };
      }
    }
  }, undefined, SELLER_OZON_ORIGIN);

  const result = results && results[0] ? results[0].result : null;
  if (!result) {
    throw new Error("Seller 后台请求没有返回结果");
  }
  if (!result.ok) {
    if (isOzonCompanyPermissionError(result.error)) {
      throw new Error(formatOzonCompanyPermissionError(companyId, result.error));
    }
    throw new Error(result.error || "Seller 后台请求失败");
  }
  return result.data;
}

function collectOzonDeliveryMethodArrays(value, out) {
  if (Array.isArray(value)) {
    value.forEach(function (item) { collectOzonDeliveryMethodArrays(item, out); });
    return;
  }
  if (!value || typeof value !== "object") return;
  Object.keys(value).forEach(function (key) {
    var child = value[key];
    if ((key === "deliveryMethods" || key === "delivery_methods") && Array.isArray(child)) {
      out.push(child);
      return;
    }
    if (child && (Array.isArray(child) || typeof child === "object")) {
      collectOzonDeliveryMethodArrays(child, out);
    }
  });
}

function toPositiveNumber(value) {
  var number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function toCleanString(value) {
  return String(value == null ? "" : value).trim();
}

function toOzonSellerTemplateCompanyId(companyId) {
  var text = String(companyId == null ? "" : companyId).trim();
  var number = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(number) && number > 0 ? number : text;
}

function uniqueSortedNumbers(values) {
  return Array.from(new Set((Array.isArray(values) ? values : []).filter(function (value) {
    return Number.isFinite(value);
  }))).sort(function (a, b) { return a - b; });
}

function extractOzonSellerDeliveryMethods(payload) {
  var arrays = [];
  var byId = new Map();
  collectOzonDeliveryMethodArrays(payload, arrays);
  arrays.forEach(function (array) {
    array.forEach(function (item) {
      if (!item || typeof item !== "object") return;
      var id = toPositiveNumber(item.id || item.methodId || item.method_id || item.delivery_method_id);
      var providerId = toPositiveNumber(item.providerId || item.provider_id || item.tplProviderId || item.tpl_provider_id);
      if (!id || !providerId) return;
      var tplDropoffPointId = toPositiveNumber(item.tplDropoffPointId || item.tpl_dropoff_point_id || item.dropoffPointId || item.dropoff_point_id);
      byId.set(id, {
        id: id,
        name: toCleanString(item.name || item.delivery_method || item.delivery_method_name) || "物流方式 " + id,
        ...(toCleanString(item.warehouseId || item.warehouse_id) ? { warehouseId: toCleanString(item.warehouseId || item.warehouse_id) } : {}),
        providerId: providerId,
        providerName: toCleanString(item.providerName || item.provider_name || item.tplProvider || item.tpl_provider) || "Provider " + providerId,
        tplDropoffPointId: tplDropoffPointId || null
      });
    });
  });
  return Array.from(byId.values()).sort(function (a, b) { return a.id - b.id; });
}

function extractOzonSellerWarehouseIds(payload) {
  if (!payload || !Array.isArray(payload.result)) throw new Error("warehouse/list 响应缺少 result");
  var rows = payload.result;
  return Array.from(new Set(rows.map(function (row) {
    return toCleanString(row && (row.warehouse_id || row.warehouseId || row.id));
  }).filter(Boolean))).sort(function (a, b) {
    return a.localeCompare(b, "en", { numeric: true });
  });
}

function buildOzonSellerDeliveryMethodListBody(companyId, statuses, cursor, nowInput) {
  var current = nowInput ? new Date(nowInput) : new Date();
  if (!Number.isFinite(current.getTime())) throw new Error("无效的物流方式查询时间");
  var from = new Date(Date.UTC(
    current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate() - 90,
    0, 0, 0, 0
  ));
  var to = new Date(Date.UTC(
    current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate(),
    23, 59, 59, 999
  ));
  var body = {
    company_id: toOzonSellerTemplateCompanyId(companyId),
    processed_at_from: from.toISOString(),
    processed_at_to: to.toISOString(),
    limit: 20,
    status_alias: ["awaiting_packaging"],
    delivery_method_statuses: statuses
  };
  if (cursor) body.cursor = cursor;
  return body;
}

async function fetchOzonSellerConfiguredMethods(companyId) {
  var warehouseIds = [];
  var methodRows = [];
  var errors = [];
  try {
    var warehousePayload = await sellerTabFetchJson(
      OZON_ENDPOINTS.sellerWarehouseList,
      { company_id: toOzonSellerTemplateCompanyId(companyId) },
      companyId
    );
    warehouseIds = extractOzonSellerWarehouseIds(warehousePayload);
  } catch (error) {
    errors.push({ source: "warehouse", message: error && error.message ? error.message : String(error) });
  }

  try {
    var statusGroups = [["active"], ["disabled", "new"]];
    var pageCount = 0;
    for (var statusIndex = 0; statusIndex < statusGroups.length; statusIndex += 1) {
      var cursor = "";
      var seenCursors = new Set();
      while (true) {
        pageCount += 1;
        if (pageCount > 100) throw new Error("物流方式分页超过安全上限");
        var payload = await sellerTabFetchJson(
          OZON_ENDPOINTS.sellerDeliveryMethodList,
          buildOzonSellerDeliveryMethodListBody(companyId, statusGroups[statusIndex], cursor),
          companyId,
          { pageType: "CbPostingsFbs" }
        );
        if (!payload || !Array.isArray(payload.delivery_methods)) {
          throw new Error("物流方式响应缺少 delivery_methods");
        }
        methodRows = methodRows.concat(payload.delivery_methods);
        var nextCursor = toCleanString(payload.cursor);
        if (!nextCursor) break;
        if (nextCursor.length > 2000 || seenCursors.has(nextCursor)) {
          throw new Error("物流方式分页 cursor 无效");
        }
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      }
    }
  } catch (error) {
    errors.push({ source: "method", message: error && error.message ? error.message : String(error) });
  }

  var methods = extractOzonSellerDeliveryMethods({ delivery_methods: methodRows });
  var providersById = new Map();
  methods.forEach(function (method) {
    if (!providersById.has(method.providerId)) providersById.set(method.providerId, method.providerName);
  });
  return {
    methods: methods,
    providers: Array.from(providersById.entries()).map(function (entry) {
      return { providerId: entry[0], providerName: entry[1] };
    }).sort(function (a, b) { return a.providerId - b.providerId; }),
    warehouseIds: warehouseIds,
    errors: errors,
    complete: errors.length === 0
  };
}

function buildOzonSellerProviderStats(input) {
  var catalogComplete = input.templateComplete === true
    && input.attempted === input.discovered
    && input.failed === 0
    && input.empty === 0;
  var methodBindingsComplete = input.methodBindingsComplete === true;
  var methodBindingsRequired = input.methodBindingsRequired === true;
  return {
    discovered: input.discovered,
    attempted: input.attempted,
    succeeded: input.succeeded,
    failed: input.failed,
    empty: input.empty,
    catalogComplete: catalogComplete,
    methodBindingsComplete: methodBindingsComplete,
    methodBindingsRequired: methodBindingsRequired,
    complete: catalogComplete && (!methodBindingsRequired || methodBindingsComplete)
  };
}

function extractOzonSellerProvidersFromTemplates(payload) {
  var templates = payload && Array.isArray(payload.provider_templates)
    ? payload.provider_templates
    : (payload && payload.result && Array.isArray(payload.result.provider_templates)
      ? payload.result.provider_templates
      : null);
  if (!templates) throw new Error("provider/template 响应缺少 provider_templates");
  var byId = new Map();
  templates.forEach(function (item) {
    if (!item || typeof item !== "object") return;
    var providerId = toPositiveNumber(item.provider_id || item.providerId);
    if (!providerId || byId.has(providerId)) return;
    byId.set(providerId, toCleanString(item.provider_name || item.providerName) || "Provider " + providerId);
  });
  return Array.from(byId.entries()).map(function (entry) {
    return { providerId: entry[0], providerName: entry[1] };
  }).sort(function (a, b) { return a.providerId - b.providerId; });
}

function normalizeOzonSellerQueryPoint(value) {
  var latitude = Number(value && value.latitude);
  var longitude = Number(value && value.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
    || latitude < -90 || latitude > 90
    || longitude < -180 || longitude > 180) {
    throw new Error("缺少有效的发运仓库坐标，请先在 ERP 选择仓库");
  }
  return { latitude: latitude, longitude: longitude };
}
async function fetchOzonSellerProviderTemplates(companyId, point) {
  var payload = await sellerTabFetchJson(
    OZON_ENDPOINTS.sellerProviderTemplateByLocation,
    {
      available_integration_type: 1,
      company_id: toOzonSellerTemplateCompanyId(companyId),
      item_info: {},
      point: normalizeOzonSellerQueryPoint(point)
    },
    companyId
  );
  return extractOzonSellerProvidersFromTemplates(payload);
}


function mergeOzonSellerProviderSources(methodProviders, templateProviders) {
  var merged = new Map();
  (Array.isArray(methodProviders) ? methodProviders : []).forEach(function (provider) {
    merged.set(provider.providerId, {
      providerId: provider.providerId,
      providerName: provider.providerName,
      method: true,
      template: false
    });
  });
  (Array.isArray(templateProviders) ? templateProviders : []).forEach(function (provider) {
    var existing = merged.get(provider.providerId);
    if (existing) {
      existing.template = true;
      return;
    }
    merged.set(provider.providerId, {
      providerId: provider.providerId,
      providerName: provider.providerName,
      method: false,
      template: true
    });
  });
  return Array.from(merged.values()).map(function (provider) {
    return {
      providerId: provider.providerId,
      providerName: provider.providerName,
      source: provider.method && provider.template ? "both" : (provider.method ? "method" : "template"),
      status: "pending",
      pointCount: 0
    };
  }).sort(function (a, b) { return a.providerId - b.providerId; });
}

function normalizeOzonPhysicalAddressKey(value) {
  return toCleanString(value).replace(/\s+/g, " ").replace(/[,，;；\s]+$/g, "").trim();
}
function sendExtensionProgress(sender, requestId, progress) {
  if (!requestId || !sender || !sender.tab || !sender.tab.id) return;
  try {
    chrome.tabs.sendMessage(sender.tab.id, {
      type: "ss-erp:extension-progress",
      requestId: requestId,
      progress: progress || {}
    }, function () {
      void chrome.runtime.lastError;
    });
  } catch (error) {}
}

async function fetchOzonSellerDropoffPointsViaTab(companyIdInput, options) {
  var point = normalizeOzonSellerQueryPoint(options && options.point);
  var onProgress = options && typeof options.onProgress === "function" ? options.onProgress : null;
  function reportProgress(progress) {
    if (!onProgress) return;
    try {
      onProgress(Object.assign({ at: new Date().toISOString() }, progress || {}));
    } catch (error) {}
  }

  reportProgress({
    phase: "company",
    label: "确认 Ozon Seller 店铺",
    providerDone: 0,
    providerTotal: 0,
    providerAttempted: 0,
    providerSucceeded: 0,
    providerFailed: 0,
    providerEmpty: 0,
    pointCount: 0,
    errorCount: 0
  });
  var companyId = await getSellerCompanyId(companyIdInput);
  var methodBindingsRequired = options && options.requireMethodBindings === true;
  var methodDiscovery = await fetchOzonSellerConfiguredMethods(companyId);
  var methods = methodDiscovery.methods;
  var methodProviders = methodDiscovery.providers;
  var templateProviders = [];
  var templateComplete = false;
  var providerDiscoveryErrors = methodDiscovery.errors.slice();
  reportProgress({
    phase: "providers",
    label: "读取承运商列表",
    providerDone: 0,
    providerTotal: 0,
    providerAttempted: 0,
    providerSucceeded: 0,
    providerFailed: 0,
    providerEmpty: 0,
    pointCount: 0,
    errorCount: 0
  });
  try {
    templateProviders = await fetchOzonSellerProviderTemplates(companyId, point);
    templateComplete = true;
  } catch (error) {
    providerDiscoveryErrors.push({ source: "template", message: error && error.message ? error.message : String(error) });
    console.warn("[SS ERP] Ozon provider/template discovery failed:", error);
  }

  var providers = mergeOzonSellerProviderSources(methodProviders, templateProviders);
  if (!providers.length && !templateComplete && !methodProviders.length) {
    throw new Error("Ozon Seller 承运商来源读取失败: " + providerDiscoveryErrors.map(function (item) {
      return item.source + " " + item.message;
    }).join("; "));
  }

  var points = new Map();
  var providerErrors = [];
  var providerEntries = providers;
  var providerIndex = 0;
  var providerAttempted = 0;
  var providerSucceeded = 0;
  var providerFailed = 0;
  var providerEmpty = 0;
  reportProgress({
    phase: "dropoffs",
    label: "读取承运商发运点",
    providerDone: 0,
    providerTotal: providerEntries.length,
    providerAttempted: 0,
    providerSucceeded: 0,
    providerFailed: 0,
    providerEmpty: 0,
    pointCount: 0,
    errorCount: providerDiscoveryErrors.length
  });
  async function fetchNextProviderDropoffs() {
    while (providerIndex < providerEntries.length) {
      var providerEntry = providerEntries[providerIndex++];
      var providerId = providerEntry.providerId;
      var providerName = providerEntry.providerName;
      try {
        var payload = await sellerTabFetchJson(
          OZON_ENDPOINTS.sellerDropoffByProvider,
          { company_id: String(companyId), provider_id: providerId },
          companyId
        );
        var rows = payload && Array.isArray(payload.result) ? payload.result : [];
        var providerPointKeys = new Set();
        rows.forEach(function (row) {
          if (!row || typeof row !== "object") return;
          var externalId = toCleanString(row.id);
          if (!externalId) return;
          var boundMethodIds = methods
            .filter(function (method) {
              return method.providerId === providerId && String(method.tplDropoffPointId || "") === externalId;
            })
            .map(function (method) { return method.id; });
          var pointKey = providerId + ":" + externalId;
          providerPointKeys.add(pointKey);
          var existing = points.get(pointKey);
          if (existing) {
            existing.boundMethodIds = uniqueSortedNumbers(existing.boundMethodIds.concat(boundMethodIds));
            return;
          }
          var contact = toCleanString(row.contact || row.contactName || row.contact_name || row.manager || row.receiver);
          var phone = toCleanString(row.phone || row.mobile || row.telephone || row.contactPhone || row.contact_phone);
          var address = toCleanString(row.address);
          points.set(pointKey, {
            externalId: externalId,
            name: toCleanString(row.name) || "发运点 " + externalId,
            address: address,
            ...(contact ? { contact: contact } : {}),
            ...(phone ? { phone: phone } : {}),
            providerId: providerId,
            providerName: providerName,
            boundMethodIds: uniqueSortedNumbers(boundMethodIds),
            physicalAddressKey: normalizeOzonPhysicalAddressKey(address || row.name)
          });
        });
        providerEntry.pointCount = providerPointKeys.size;
        if (providerEntry.pointCount > 0) {
          providerEntry.status = "succeeded";
          providerSucceeded += 1;
        } else {
          providerEntry.status = "empty";
          providerEmpty += 1;
        }
      } catch (error) {
        providerEntry.status = "failed";
        providerFailed += 1;
        providerErrors.push({
          providerId: providerId,
          message: error && error.message ? error.message : String(error)
        });
      } finally {
        providerAttempted += 1;
        reportProgress({
          phase: "dropoffs",
          label: "读取承运商发运点",
          providerDone: providerAttempted,
          providerTotal: providerEntries.length,
          providerAttempted: providerAttempted,
          providerSucceeded: providerSucceeded,
          providerFailed: providerFailed,
          providerEmpty: providerEmpty,
          pointCount: points.size,
          errorCount: providerDiscoveryErrors.length + providerErrors.length,
          providerId: providerId,
          providerName: providerName
        });
      }
    }
  }
  var workerCount = Math.min(SS_ERP_COLLECT_OZON_DROPOFF_PROVIDER_CONCURRENCY, providerEntries.length);
  await Promise.all(Array.from({ length: workerCount }, fetchNextProviderDropoffs));
  var providerStats = buildOzonSellerProviderStats({
    discovered: providerEntries.length,
    attempted: providerAttempted,
    succeeded: providerSucceeded,
    failed: providerFailed,
    empty: providerEmpty,
    templateComplete: templateComplete,
    methodBindingsComplete: methodDiscovery.complete,
    methodBindingsRequired: methodBindingsRequired
  });
  var completeLabel = providerStats.complete
    ? (providerStats.methodBindingsComplete ? "采集完成，准备导入 ERP" : "承运商目录完成，物流方式绑定读取不完整")
    : "采集完成，但存在失败或来源缺失";
  reportProgress({
    phase: "complete",
    label: completeLabel,
    providerDone: providerAttempted,
    providerTotal: providerEntries.length,
    providerAttempted: providerAttempted,
    providerSucceeded: providerSucceeded,
    providerFailed: providerFailed,
    providerEmpty: providerEmpty,
    pointCount: points.size,
    errorCount: providerDiscoveryErrors.length + providerErrors.length,
    complete: providerStats.complete
  });

  return {
    companyId: String(companyId),
    warehouseIds: methodDiscovery.warehouseIds,
    methods: methods,
    methodBindingsComplete: methodDiscovery.complete,
    providers: providers,
    points: Array.from(points.values()).sort(function (a, b) {
      if (a.providerId !== b.providerId) return a.providerId - b.providerId;
      return String(a.externalId).localeCompare(String(b.externalId), "zh-Hans-CN", { numeric: true });
    }),
    providerErrors: providerErrors,
    providerDiscoveryErrors: providerDiscoveryErrors,
    providerStats: providerStats
  };
}
function buildOzonAnalyticsRequestBody(productId) {
  return {
    limit: "50",
    offset: "0",
    filter: {
      stock: "any_stock",
      period: "monthly",
      categories: [],
      sku: String(productId)
    },
    sort: {
      key: "sum_gmv_desc"
    }
  };
}

function extractOzonSpecifications(productItem) {
  const result = {
    weightGrams: null,
    productWeightGrams: null,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
    volumeMm3: null
  };

  const attributes = productItem && Array.isArray(productItem.attributes) ? productItem.attributes : [];
  attributes.forEach((attribute) => {
    const key = String(attribute && attribute.attribute_id != null ? attribute.attribute_id : (attribute.key || ""));
    const rawValue = attribute && Array.isArray(attribute.values) && attribute.values.length
      ? String(attribute.values[0].value || "").trim()
      : (attribute && attribute.value != null ? String(attribute.value).trim() : "");
    if (!rawValue) {
      return;
    }

    const numericValue = Number(rawValue);
    if (!Number.isFinite(numericValue)) {
      return;
    }

    if (key === "4383") result.productWeightGrams = numericValue;
    if (key === "4497") result.weightGrams = numericValue;
    if (key === "9454") result.lengthMm = numericValue;
    if (key === "9455") result.widthMm = numericValue;
    if (key === "9456") result.heightMm = numericValue;
  });

  if (result.lengthMm && result.widthMm && result.heightMm) {
    result.volumeMm3 = result.lengthMm * result.widthMm * result.heightMm;
  }

  return result;
}

function buildOzonSellerSearchBatchRequestBody(companyId, skus) {
  const normalized = Array.from(new Set((Array.isArray(skus) ? skus : [skus]).map((s) => String(s || "").trim()).filter(Boolean)));
  return {
    company_id: String(companyId || ""),
    need_total: true,
    filter: {
      children_nodes: {
        children_nodes: [{
          input_leaf: { sku: { values: normalized } }
        }],
        operator: "AND"
      }
    },
    pagination: { limit: String(Math.max(50, normalized.length)) },
    is_copy_allowed: false
  };
}

function buildOzonSellerSearchRequestBody(companyId, sku) {
  return buildOzonSellerSearchBatchRequestBody(companyId, [sku]);
}

// 微批合并 /api/v1/search 请求：同 companyId 下 120ms 内最多合并 25 个 SKU 一次查询，
// 大幅降低列表页滚动时的 executeScript 与 Seller 后台请求频次。
const OZON_SELLER_SEARCH_BATCH_MAX = 25;
const OZON_SELLER_SEARCH_BATCH_WINDOW_MS = 120;
const ozonSellerSearchBatchState = new Map();

function enqueueBatchedOzonSellerSearch(sku, companyId) {
  const cleanSku = String(sku || "").trim();
  const cleanCompanyId = String(companyId || "").trim();
  if (!cleanSku) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    let bucket = ozonSellerSearchBatchState.get(cleanCompanyId);
    if (!bucket) {
      bucket = { entries: [], timer: null };
      ozonSellerSearchBatchState.set(cleanCompanyId, bucket);
    }
    bucket.entries.push({ sku: cleanSku, resolve, reject });

    const flush = () => {
      const active = ozonSellerSearchBatchState.get(cleanCompanyId);
      if (!active || !active.entries.length) return;
      if (active.timer) {
        clearTimeout(active.timer);
        active.timer = null;
      }
      const batch = active.entries.splice(0, OZON_SELLER_SEARCH_BATCH_MAX);
      if (!active.entries.length) ozonSellerSearchBatchState.delete(cleanCompanyId);
      const uniqueSkus = Array.from(new Set(batch.map((entry) => entry.sku)));
      sellerTabFetchJson(
        OZON_ENDPOINTS.search,
        buildOzonSellerSearchBatchRequestBody(cleanCompanyId, uniqueSkus),
        cleanCompanyId
      ).then((payload) => {
        for (const entry of batch) entry.resolve(payload);
      }).catch((error) => {
        for (const entry of batch) entry.reject(error);
      });
    };

    if (bucket.entries.length >= OZON_SELLER_SEARCH_BATCH_MAX) {
      flush();
    } else if (!bucket.timer) {
      bucket.timer = setTimeout(flush, OZON_SELLER_SEARCH_BATCH_WINDOW_MS);
    }
  });
}

async function fetchOzonSellerSearchBySku(productId, companyId) {
  const effectiveCompanyId = companyId || await getSellerCompanyId();
  return await enqueueBatchedOzonSellerSearch(productId, effectiveCompanyId);
}

function getOzonSearchObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function getOzonSearchValue(record, keys) {
  const object = getOzonSearchObject(record);
  for (const key of keys) {
    const value = object[key];
    if (value != null && value !== "") return value;
  }
  return null;
}

function collectOzonSellerSearchArrays(payload) {
  const root = getOzonSearchObject(payload);
  const data = getOzonSearchObject(root.data);
  const result = getOzonSearchObject(root.result);
  const arrays = [
    root.variants,
    root.items,
    root.products,
    data.variants,
    data.items,
    data.products,
    result.variants,
    result.items,
    result.products
  ];
  return arrays.filter(Array.isArray);
}

function extractOzonSellerSearchImageUrl(image) {
  if (typeof image === "string") return image;
  const object = getOzonSearchObject(image);
  const nested = getOzonSearchObject(object.url);
  return object.url
    || object.src
    || object.originalUrl
    || object.original_url
    || object.file_name
    || nested.original
    || nested.default
    || "";
}

function extractOzonSellerSearchImages(item) {
  const object = getOzonSearchObject(item);
  const imageSources = [
    object.images,
    object.photos,
    object.photo,
    object.media,
    object.image_urls,
    object.imageUrls,
  ];
  const images = [];
  for (const source of imageSources) {
    const list = Array.isArray(source) ? source : (source ? [source] : []);
    for (const entry of list) {
      const url = String(extractOzonSellerSearchImageUrl(entry) || "").trim();
      if (url && images.indexOf(url) < 0) images.push(url);
    }
  }
  return images;
}

function extractOzonSellerSearchCategories(item) {
  const object = getOzonSearchObject(item);
  const categories = Array.isArray(object.categories) ? object.categories : [];
  const names = categories.map((category) => {
    const categoryObject = getOzonSearchObject(category);
    return String(categoryObject.name || categoryObject.title || categoryObject.category_name || "").trim();
  }).filter(Boolean);
  const category1 = getOzonSearchValue(object, ["category1", "category_1", "categoryLevel1"])
    || names[0]
    || "";
  const category3 = getOzonSearchValue(object, ["category3", "category_3", "category", "categoryName"])
    || names[names.length - 1]
    || "";
  return { category1, category3, categoryPath: [category1, category3].filter(Boolean).join(" / ") };
}

function normalizeOzonSellerSearchItem(rawItem, sku) {
  const raw = getOzonSearchObject(rawItem);
  if (!Object.keys(raw).length) return null;

  const helper = getOzonSkuWorkbenchHelper();
  const normalizeRow = helper && typeof helper.normalizeOzonAnalyticsRow === "function"
    ? helper.normalizeOzonAnalyticsRow
    : function () { return {}; };
  const extractPrice = helper && typeof helper.extractOfferPrice === "function"
    ? helper.extractOfferPrice
    : null;

  const itemSku = String(getOzonSearchValue(raw, ["sku", "productId", "product_id", "id"]) || sku || "");
  const normalized = normalizeRow({ ...raw, sku: itemSku });
  const categories = extractOzonSellerSearchCategories(raw);
  const images = extractOzonSellerSearchImages(raw);
  const price = extractPrice ? extractPrice(raw).value : null;

  return {
    ...raw,
    ...normalized,
    sku: itemSku,
    variantId: getOzonSearchValue(raw, ["variantId", "variant_id"]) || normalized.variantId,
    modelId: getOzonSearchValue(raw, ["modelId", "model_id", "modelID"]) || normalized.modelId,
    title: getOzonSearchValue(raw, ["title", "name", "skuName", "productName"]) || normalized.title || "",
    name: getOzonSearchValue(raw, ["name", "title", "skuName", "productName"]) || normalized.name || "",
    brand: getOzonSearchValue(raw, ["brand", "brandName"]) || normalized.brand || "",
    category1: normalized.category1 || categories.category1,
    category3: normalized.category3 || categories.category3,
    categoryPath: normalized.categoryPath || categories.categoryPath,
    category: categories.category3 || normalized.category3 || "",
    images: images.length ? images : (Array.isArray(raw.images) ? raw.images : []),
    price: price || getOzonSearchValue(raw, ["price", "currentPrice", "current_price", "salePrice"]),
    isCopyAllowed: getOzonSearchValue(raw, ["isCopyAllowed", "is_copy_allowed", "copyAllowed"]),
    searchRaw: raw
  };
}

function extractOzonSellerSearchItem(payload, sku) {
  const normalizedSku = String(sku || "");
  const arrays = collectOzonSellerSearchArrays(payload);
  for (const list of arrays) {
    const normalizedItems = list
      .map((item) => normalizeOzonSellerSearchItem(item, normalizedSku))
      .filter(Boolean);
    const exact = normalizedItems.find((item) => String(item.sku || "") === normalizedSku);
    if (exact) return exact;
    if (normalizedItems.length) return normalizedItems[0];
  }
  return null;
}

async function getOzonInsights(productId, options = {}) {
  const includeOffers = options.includeOffers !== false;
  const includeDetail = options.includeDetail !== false;
  const companyId = options.companyId || await getSellerCompanyId();
  const requestQueueOptions = {
    priority: options.requestPriority === "list" ? "list" : "interactive",
    timeoutMs: options.requestTimeoutMs,
  };
  const analyticsPromise = enqueueOzonListInsightRequest(() => sellerTabFetchJson(
      OZON_ENDPOINTS.analytics,
      buildOzonAnalyticsRequestBody(productId),
      companyId
    ), requestQueueOptions).then((data) => ({ data, error: "" }))
    .catch((error) => ({ data: null, error: normalizeErrorMessage(error) }));
  const searchPromise = enqueueOzonListInsightRequest(
    () => fetchOzonSellerSearchBySku(productId, companyId),
    requestQueueOptions,
  )
    .then((data) => ({ data, error: "" }))
    .catch((error) => ({ data: null, error: normalizeErrorMessage(error) }));
  let offersPromise = Promise.resolve(null);
  if (includeOffers) {
    offersPromise = fetchOzonSellerOffers(productId).catch(() => null);
  }
  const [analyticsResult, searchResult, offerResult] = await Promise.all([analyticsPromise, searchPromise, offersPromise]);
  const analytics = analyticsResult.data;
  const analyticsError = analyticsResult.error;
  const search = searchResult.data;
  const searchError = searchResult.error;
  const searchItem = extractOzonSellerSearchItem(search, productId);

  const firstItemRaw = analytics && Array.isArray(analytics.items) && analytics.items.length ? analytics.items[0] : null;
  const mergedItemRaw = firstItemRaw || searchItem
    ? { ...(searchItem || {}), ...(firstItemRaw || {}) }
    : null;
  const firstItem = mergedItemRaw ? {
    ...mergedItemRaw,
    ...normalizeOzonAnalyticsRow({ ...mergedItemRaw, sku: mergedItemRaw.sku || productId }, productId),
  } : null;
  const offers = offerResult && offerResult.ok && offerResult.data ? offerResult.data : null;
  if (!firstItem) {
    return {
      source: "seller.ozon.ru analytics",
      productId: String(productId),
      analytics,
      analyticsError,
      search,
      searchItem,
      searchError,
      item: null,
      detail: null,
      specs: null,
      offers
    };
  }

  let detail = null;
  let detailError = "";
  let specs = null;
  if (includeDetail && firstItem.variantId) {
    try {
      detail = await enqueueOzonListInsightRequest(() => sellerTabFetchJson(
        OZON_ENDPOINTS.bundleByVariantId,
        {
          company_id: String(companyId),
          variant_id: String(firstItem.variantId),
          source: "SOURCE_UI_COPY_MERGED"
        },
        companyId
      ), requestQueueOptions);
    } catch (error) {
      detailError = normalizeErrorMessage(error);
    }
    if (detail && detail.item) {
      specs = extractOzonSpecifications(detail.item);
    }
  }

  return {
    source: "seller.ozon.ru analytics + bundle detail",
    productId: String(productId),
    analytics,
    analyticsError,
    search,
    searchItem,
    searchError,
    item: firstItem,
    detail: detail && detail.item ? detail.item : null,
    detailError,
    specs,
    offers
  };
}

// 并发批量拉取多个变体 SKU 的 OZON 真实属性（颜色/尺码/dict_value_id 等）
// 用于多 SKU 复制/跟卖时，每个变体独立属性，避免共用源 SKU 的 cloned attributes 导致合并冲突
async function fetchVariantInsightsConcurrent(skus, concurrency = 2, intervalMs = 200) {
  const out = {};
  let cursor = 0;
  const workerCount = Math.min(concurrency, skus.length);
  if (workerCount <= 0) return out;
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (cursor < skus.length) {
      const idx = cursor++;
      const sku = String(skus[idx]);
      try {
        const ins = await getOzonInsights(sku);
        if (ins && ins.detail) {
          out[sku] = {
            attributes: Array.isArray(ins.detail.attributes) ? ins.detail.attributes : null,
            weight: ins.detail.weight || null,
            depth: ins.detail.depth || null,
            width: ins.detail.width || null,
            height: ins.detail.height || null,
            manufacturer: ins.detail.manufacturer || null,
            brand: ins.detail.brand || null,
          };
        } else {
          out[sku] = { error: "no detail" };
        }
      } catch (e) {
        out[sku] = { error: (e && e.message) ? e.message.slice(0, 120) : "fetch failed" };
      }
      if (intervalMs) await new Promise((r) => setTimeout(r, intervalMs));
    }
  }));
  return out;
}

function mergeOzonInsightsIntoProduct(product, ozonInsights) {
  if (!product || !ozonInsights) {
    return product;
  }

  const item = ozonInsights.item || {};
  const specs = ozonInsights.specs || {};
  const detail = ozonInsights.detail || {};
  const offers = ozonInsights.offers || {};
  repairOzonCollectedTitleFromInsights(product, ozonInsights);

  if (item.sku) {
    product.productId = String(item.sku);
  }

  if (item.soldCount != null && item.soldCount !== "") {
    const value = Number(item.soldCount);
    if (Number.isFinite(value)) {
      product.monthlySales = value;
    }
  }

  if (specs.weightGrams != null) {
    product.grossWeightGrams = specs.weightGrams;
  }

  // 从 detail 中提取官方图片列表（优先级高于 DOM 采集的图片）
  const detailImages = [];
  if (detail.primaryImage) {
    detailImages.push(detail.primaryImage);
  }
  if (Array.isArray(detail.images)) {
    detail.images.forEach((img) => {
      if (img && typeof img === "string" && !detailImages.includes(img)) {
        detailImages.push(img);
      }
    });
  }
  if (Array.isArray(detail.marketingColor) && detail.marketingColor.length) {
    detail.marketingColor.forEach((mc) => {
      if (mc && mc.url && !detailImages.includes(mc.url)) {
        detailImages.push(mc.url);
      }
    });
  }
  if (detailImages.length > 0) {
    product.images = detailImages;
  }

  const existingSkuItems = Array.isArray(product.skuItems) ? product.skuItems : [];
  const primarySku = {
    skuId: item.sku != null ? String(item.sku) : product.productId || "",
    name: item.name || product.title || "",
    specText: "",
    price: item.avgPrice != null ? Number(item.avgPrice) : null,
    stock: item.stock != null ? Number(item.stock) : null,
    grossWeightGrams: specs.weightGrams != null ? specs.weightGrams : null
  };
  product.skuItems = [primarySku].concat(existingSkuItems.filter((entry) => String(entry.skuId || "") !== primarySku.skuId));
  product.skuCount = product.skuItems.length;

  product.ozonInsights = {
    source: ozonInsights.source,
    sellerId: item.sellerId != null ? String(item.sellerId) : "",
    sellerName: item.sellerName || "",
    brand: item.brand || "",
    category1: item.category1 || "",
    category3: item.category3 || "",
    soldCount30d: item.soldCount != null ? Number(item.soldCount) : null,
    soldSumRub: item.soldSum != null ? Number(item.soldSum) : null,
    salesDynamicsPercent: item.salesDynamics != null ? Number(item.salesDynamics) : null,
    avgPriceRub: item.avgPrice != null ? Number(item.avgPrice) : null,
    minSellerPriceRub: item.minSellerPrice != null ? Number(item.minSellerPrice) : null,
    sellerCount: offers.sellerCount != null ? Number(offers.sellerCount) : null,
    minFollowPriceRub: offers.minPrice != null ? Number(offers.minPrice) : null,
    maxFollowPriceRub: offers.maxPrice != null ? Number(offers.maxPrice) : null,
    sellerListText: offers.sellerListText || (Array.isArray(offers.sellerNames) && offers.sellerNames.length
      ? offers.sellerNames[0] + (offers.sellerNames.length > 1 ? " 等" + (offers.sellerCount || offers.sellerNames.length) + "个卖家" : "")
      : ""),
    addToCartRatePercent: item.convToCartPdp != null ? Number(item.convToCartPdp) : null,
    adExpenseShare: item.adExpenseShare != null ? Number(item.adExpenseShare) : null,
    promoDays: item.promoDays != null ? Number(item.promoDays) : null,
    promoDiscountPercent: item.promoDiscountPercent != null ? Number(item.promoDiscountPercent) : null,
    promoConversionRate: item.promoConversionRate != null ? Number(item.promoConversionRate) : null,
    paidPromotionDays: item.paidPromotionDays != null ? Number(item.paidPromotionDays) : null,
    productCardViews: item.productCardViews != null ? Number(item.productCardViews) : null,
    productCardAddToCartRate: item.productCardAddToCartRate != null ? Number(item.productCardAddToCartRate) : null,
    searchCatalogViews: item.searchCatalogViews != null ? Number(item.searchCatalogViews) : null,
    searchCatalogAddToCartRate: item.searchCatalogAddToCartRate != null ? Number(item.searchCatalogAddToCartRate) : null,
    showConversionRate: item.showConversionRate != null ? Number(item.showConversionRate) : null,
    productClickRate: item.productClickRate != null ? Number(item.productClickRate) : null,
    returnCancelRate: item.returnCancelRate != null ? Number(item.returnCancelRate) : null,
    views: item.views != null ? Number(item.views) : null,
    stock: item.stock != null ? Number(item.stock) : null,
    avgDeliveryDays: item.avgDeliveryDays != null ? Number(item.avgDeliveryDays) : null,
    salesSchema: item.salesSchema || "",
    createDate: item.nullableCreateDate || "",
    dimensionsMm: {
      length: specs.lengthMm != null ? specs.lengthMm : null,
      width: specs.widthMm != null ? specs.widthMm : null,
      height: specs.heightMm != null ? specs.heightMm : null
    }
  };

  product.attributes = mergeAttributes(product.attributes, [
    { name: "brand", value: item.brand || "" },
    { name: "category1", value: item.category1 || "" },
    { name: "category3", value: item.category3 || "" },
    { name: "sellerName", value: item.sellerName || "" },
    { name: "salesSchema", value: item.salesSchema || "" }
  ]);

  product.warnings = (product.warnings || []).filter((warning) => {
    if (product.monthlySales != null && warning.includes("月销量")) return false;
    if (product.grossWeightGrams != null && warning.includes("克重")) return false;
    if (product.skuItems && product.skuItems.length && warning.includes("SKU")) return false;
    return true;
  });

  return product;
}

function mergeAttributes(existing, incoming) {
  const next = Array.isArray(existing) ? existing.slice() : [];
  const seen = new Set(next.map((item) => String(item && item.name ? item.name : "")));

  incoming.forEach((item) => {
    if (!item || !item.name || !item.value) {
      return;
    }
    if (seen.has(item.name)) {
      return;
    }
    seen.add(item.name);
    next.push(item);
  });

  return next;
}

/**
 * 订单物流追踪（纯客户端）
 * 1688 通过 mtop 接口查询，拼多多通过订单页 HTML 解析。
 */
async function trackOrderLogistics(orders, platform) {
  if (!orders || !orders.length) {
    throw new Error("请提供订单列表");
  }

  const results = [];
  const isPdd = platform === "pdd";

  for (const order of orders) {
    const orderId = order.cg_order_no || order.orderId || "";
    if (!orderId) {
      results.push({ ...order, trackingNumber: "", shippingName: "", expressStatus: 2, error: "缺少订单号" });
      continue;
    }

    try {
      const tabResult = await querySingleLogistics(orderId, isPdd);
      results.push({
        parentID: order.parentID || "",
        posting_number: order.posting_number || "",
        cg_order_no: orderId,
        ...tabResult
      });
    } catch (err) {
      results.push({
        parentID: order.parentID || "",
        posting_number: order.posting_number || "",
        cg_order_no: orderId,
        trackingNumber: "",
        shippingName: "",
        expressStatus: 2,
        error: err.message
      });
    }

    // 接口限流
    await new Promise((r) => setTimeout(r, 1000));
  }

  return { results, platform: platform || "1688" };
}

async function querySingleLogistics(orderId, isPdd) {
  if (isPdd) {
    return await queryPddOrderLogistics(orderId);
  }
  return await query1688OrderLogistics(orderId);
}

async function query1688OrderLogistics(orderId) {
  // 找到 1688 已登录的 tab
  const tabs = await chrome.tabs.query({ url: "https://*.1688.com/*" });
  const targetTab = tabs.find((t) => t.active) || tabs[0];
  if (!targetTab) {
    throw new Error("请先打开并登录 1688 订单页面");
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: targetTab.id },
    world: "MAIN",
    args: [orderId],
    func: async (id) => {
      if (!window.lib || !window.lib.mtop) {
        throw new Error("1688 MTOP 不可用，请确认已登录");
      }

      const resp = await window.lib.mtop.request({
        api: "mtop.1688.DeliveryOrderService.queryDeliveryOrderPackList",
        v: "1.0",
        type: "post",
        dataType: "jsonp",
        data: {
          orderId: String(id),
          userType: "buyer",
          needOfferWeight: true
        }
      });

      const ret = (resp.ret || [])[0] || "";
      if (ret.indexOf("SUCCESS") !== 0 || !(resp.data && resp.data.succeed)) {
        throw new Error("1688 物流查询失败: " + ret);
      }

      const model = (resp.data.model || [])[0] || {};
      return {
        trackingNumber: model.mailNo || "",
        shippingName: model.logisticsCompanyName || "",
        expressStatus: model.mailNo ? 1 : 0
      };
    }
  });

  const result = results && results[0] ? results[0].result : null;
  if (!result) throw new Error("1688 物流脚本未返回结果");
  return result;
}

async function queryPddOrderLogistics(orderSn) {
  // 打开 PDD 订单页获取 HTML
  const pddUrl = "https://mobile.pinduoduo.com/order.html" +
    "?order_sn=" + orderSn +
    "&page_from=1&is_tester=1" +
    "&refer_page_name=my_order" +
    "&refer_page_id=10032_" + Date.now() + "_" + Math.random().toString(36).slice(2) +
    "&refer_page_sn=10032";

  // 尝试在已有 PDD tab 上执行
  const tabs = await chrome.tabs.query({ url: "https://mobile.pinduoduo.com/*" });
  const targetTab = tabs[0];
  if (!targetTab) {
    throw new Error("请先打开拼多多订单页面");
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: targetTab.id },
    world: "MAIN",
    args: [pddUrl, orderSn],
    func: async (url, sn) => {
      function parseJsStringLiteral(literal) {
        if (!literal || literal.length < 2) return "";
        const quote = literal[0];
        if (quote === '"') return JSON.parse(literal);
        const inner = literal.slice(1, -1).replace(/\\'/g, "'");
        return JSON.parse('"' + inner.replace(/"/g, '\\"') + '"');
      }

      function extractBalancedLiteral(text, startIndex) {
        const open = text[startIndex];
        const close = open === "{" ? "}" : "]";
        let depth = 0;
        let quote = "";
        let escaped = false;
        for (let i = startIndex; i < text.length; i++) {
          const ch = text[i];
          if (quote) {
            if (escaped) {
              escaped = false;
            } else if (ch === "\\") {
              escaped = true;
            } else if (ch === quote) {
              quote = "";
            }
            continue;
          }
          if (ch === '"' || ch === "'" || ch === "`") {
            quote = ch;
            continue;
          }
          if (ch === open) depth++;
          if (ch === close) {
            depth--;
            if (depth === 0) return text.slice(startIndex, i + 1);
          }
        }
        return "";
      }

      function parseWindowRawDataAssignment(text) {
        const match = /window\.rawData\s*=\s*/.exec(text);
        if (!match) return null;
        let index = match.index + match[0].length;
        while (/\s/.test(text[index] || "")) index++;

        if (text.slice(index, index + 10) === "JSON.parse") {
          const paren = text.indexOf("(", index);
          if (paren < 0) return null;
          let argStart = paren + 1;
          while (/\s/.test(text[argStart] || "")) argStart++;
          const quote = text[argStart];
          if (quote !== '"' && quote !== "'") return null;
          let escaped = false;
          for (let i = argStart + 1; i < text.length; i++) {
            const ch = text[i];
            if (escaped) {
              escaped = false;
            } else if (ch === "\\") {
              escaped = true;
            } else if (ch === quote) {
              return JSON.parse(parseJsStringLiteral(text.slice(argStart, i + 1)));
            }
          }
          return null;
        }

        if (text[index] !== "{" && text[index] !== "[") return null;
        const literal = extractBalancedLiteral(text, index);
        return literal ? JSON.parse(literal) : null;
      }

      const resp = await fetch(url, { credentials: "include" });
      const html = await resp.text();

      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");
      const scripts = doc.querySelectorAll("script");
      let rawData = null;

      for (const script of scripts) {
        const text = script.textContent || "";
        if (/window\.rawData\s*=/.test(text)) {
          try {
            rawData = parseWindowRawDataAssignment(text);
          } catch (e) { /* ignore */ }
          break;
        }
      }

      if (!rawData || !rawData.data) {
        throw new Error("PDD rawData 解析失败");
      }

      const express = rawData.data.expressInfo || {};
      return {
        trackingNumber: express.trackingNumber || "",
        shippingName: express.shippingName || "",
        expressStatus: express.trackingNumber ? 1 : 0
      };
    }
  });

  const result = results && results[0] ? results[0].result : null;
  if (!result) throw new Error("PDD 物流脚本未返回结果");
  return result;
}

/**
 * 检查 seller.ozon.ru 上 Ozon Premium 模拟是否已激活
 *
 * 返回三种状态:
 *   { active: true, activatedAt }  — 已激活，拦截器正在运行
 *   { active: false, reason: "no_tab" }  — 未打开 seller.ozon.ru
 *   { active: false, reason: "not_injected" }  — 页面已打开但脚本未注入
 */
async function checkOzonPremiumActive() {
  try {
    const tabs = await chrome.tabs.query({ url: SELLER_ORIGINS });
    if (!tabs.length) {
      return { active: false, reason: "no_tab" };
    }

    // 优先检查已激活的 tab
    for (const tab of tabs) {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: () => {
            const active = !!(window.__SPB_SELF_HOSTED_OZON_PREMIUM_V1__);
            let activatedAt = null;
            try {
              const ts = sessionStorage.getItem("spb_ozon_premium_activated_at");
              if (ts) activatedAt = ts;
            } catch (_) {}
            return { active, activatedAt };
          }
        });

        const data = results && results[0] ? results[0].result : null;
        if (data && data.active) {
          return { active: true, activatedAt: data.activatedAt };
        }
      } catch (_) {
        // 该 tab 可能正在加载中，继续检查下一个
      }
    }

    return { active: false, reason: "not_injected" };
  } catch (_) {
    return { active: false, reason: "error" };
  }
}

/**
 * 检测各平台登录状态（通过 Cookie 判断）
 */
async function checkPlatformLogins() {
  const checks = [
    { key: "a1688", domain: "1688.com", cookieName: "_m_h5_tk" },
    { key: "taobao", domain: "taobao.com", cookieName: "_m_h5_tk" },
    { key: "tmall", domain: "tmall.com", cookieName: "_m_h5_tk" },
    { key: "pdd", domain: "pinduoduo.com", cookieName: "PDDAccessToken" },
    { key: "ozonSeller", domains: [".lotmi.cn", ".ozon.ru"], cookieName: "sc_company_id" }
  ];

  const result = {};
  for (const item of checks) {
    const domains = Array.isArray(item.domains) ? item.domains : [item.domain];
    let loggedIn = false;
    for (const domain of domains) {
      try {
        const cookies = await chrome.cookies.getAll({ domain, name: item.cookieName });
        if (cookies && cookies.length > 0) {
          loggedIn = true;
          break;
        }
      } catch (_) {}
    }
    result[item.key] = loggedIn;
  }

  return result;
}

async function downloadProductJson(product) {
  const now = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `spb-self-hosted/product-${(product && product.productId) || "unknown"}-${now}.json`;
  const url = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(product, null, 2))}`;

  const downloadId = await chrome.downloads.download({
    url,
    filename,
    saveAs: true
  });

  return { ok: true, downloadId, filename };
}

async function downloadOzonWorkbenchExcel(payload) {
  const requestedFilename = String(payload && payload.filename || "ss-erp-ozon-sku.xls")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  const base64 = String(payload && payload.base64 || "").trim();
  let filename = requestedFilename;
  let url = "";
  if (base64) {
    filename = /\.xlsx$/i.test(filename) ? filename : `${filename.replace(/\.(xls|xlsx)$/i, "") || "ss-erp-ozon-sku"}.xlsx`;
    const mime = String(payload && payload.mime || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    url = `data:${mime};base64,${base64}`;
  } else {
    const html = String(payload && payload.html || "");
    if (!html) {
      return { ok: false, error: "缺少 Excel 导出内容" };
    }
    filename = /\.xls$/i.test(filename) ? filename : `${filename || "ss-erp-ozon-sku"}.xls`;
    url = `data:application/vnd.ms-excel;charset=utf-8,${encodeURIComponent(html)}`;
  }
  const downloadId = await chrome.downloads.download({
    url,
    filename,
    saveAs: false
  });
  return { ok: true, downloadId, filename };
}

/**
 * 测试 OZON 数据 API 可用性
 * 市场数据（搜索词/趋势/爆品/竞争定位）已确认需要 Premium Plus，标记为不可用
 */
async function testMarketDataApis(companyId) {
  const results = {};

  // 已确认需要 Premium Plus 的端点（404 ResourceNotFound）
  results.allQueries = { available: false, error: "需要 Premium Plus 订阅" };
  results.trends = { available: false, error: "需要 Premium Plus 订阅" };
  results.bestsellers = { available: false, error: "需要 Premium Plus 订阅" };
  results.competitivePosition = { available: false, error: "需要 Premium Plus 订阅" };

  // 免费可用的端点 — 实际测试
  // 1. 销售漏斗
  try {
    const funnel = await sellerTabFetchJson(
      OZON_ENDPOINTS.salesFunnelRevenue,
      { compare_type: "PREV_PERIOD", period: "period_7_days", price_range: 0 },
      companyId
    );
    results.salesFunnel = { available: true, data: funnel };
  } catch (e) {
    results.salesFunnel = { available: false, error: e.message };
  }

  // 2. 品类树
  try {
    const tree = await sellerTabFetchJson(
      OZON_ENDPOINTS.sellerCategoryTree,
      {},
      companyId
    );
    results.categoryTree = { available: true, data: tree };
  } catch (e) {
    results.categoryTree = { available: false, error: e.message };
  }

  // 3. V3 图表 API
  try {
    const dateToStr = new Date().toISOString().slice(0, 10);
    const dateFromStr = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const v3 = await sellerTabFetchJson(
      OZON_ENDPOINTS.chartsV3,
      {
        current_period: { date_from: dateFromStr, date_to: dateToStr },
        granularity: "days",
        metrics: ["revenue_graph"],
        filters: { desc_type_ids: [], category_3_ids: [], category_2_ids: [] },
        brand_ids: [], model_ids: [], category_2_ids: [], category_3_ids: [],
        desc_type_ids: [], skus: [], no_totals: false
      },
      companyId
    );
    results.chartsV3 = { available: true, sampleCount: (v3.items || []).length };
  } catch (e) {
    results.chartsV3 = { available: false, error: e.message };
  }

  // 4. Legacy 图表 API
  try {
    const dateToStr = new Date().toISOString().slice(0, 10) + " 23:59:59";
    const dateFromStr = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10) + " 00:00:00";
    const legacy = await sellerTabFetchJson(
      OZON_ENDPOINTS.chartsGraph,
      {
        metrics: ["ordered_units"],
        dimension: "DAY",
        sort: [{ key: "day", order: "ASC" }],
        filters: [],
        date_from: dateFromStr,
        date_to: dateToStr
      },
      companyId
    );
    const legacyItems = legacy && legacy.result && legacy.result.data ? legacy.result.data.length : 0;
    results.chartsLegacy = { available: true, sampleCount: legacyItems };
  } catch (e) {
    results.chartsLegacy = { available: false, error: e.message };
  }

  // 5. What to Sell (自己店铺数据)
  try {
    const wts = await sellerTabFetchJson(
      OZON_ENDPOINTS.analytics,
      { filter: { stock: "any_stock" }, sort: { key: "sum_rating" }, limit: 5, offset: 0 },
      companyId
    );
    results.whatToSellOwn = { available: true, sampleCount: (wts.items || []).length };
  } catch (e) {
    results.whatToSellOwn = { available: false, error: e.message };
  }

  return results;
}

/**
 * Legacy API 同步：旧版 charts/graph + charts/table（保底兜底）
 */
async function syncShopGraphsLegacy(companyId, period) {
  const dateTo = new Date();
  const dateFrom = new Date(Date.now() - period * 24 * 3600 * 1000);
  const dateFromStr = dateFrom.toISOString().slice(0, 10) + " 00:00:00";
  const dateToStr = dateTo.toISOString().slice(0, 10) + " 23:59:59";

  const graphData = await sellerTabFetchJson(
    OZON_ENDPOINTS.chartsGraph,
    {
      metrics: ["ordered_units", "revenue", "session_view", "session_view_pdp", "conv_tocart_pdp", "cancellations", "returns"],
      dimension: "DAY",
      sort: [{ key: "day", order: "ASC" }],
      filters: [],
      date_from: dateFromStr,
      date_to: dateToStr
    },
    companyId
  );

  const tableData = await sellerTabFetchJson(
    OZON_ENDPOINTS.chartsTable,
    {
      group_by: "SKU",
      metrics: ["ordered_units", "session_view", "session_view_pdp", "conv_tocart_pdp", "revenue", "cancellations", "returns", "position_category"],
      date_from: dateFromStr,
      date_to: dateToStr,
      filters: [],
      limit: "50",
      offset: "0",
      sort: [{ key: "ordered_units", order: "DESC" }]
    },
    companyId
  );

  return {
    version: "legacy",
    period: period + "d",
    dateFrom: dateFromStr,
    dateTo: dateToStr,
    graphData,
    tableData
  };
}

/**
 * V3 API 同步：含搜索位/环比/AI推荐。失败时调用方应回退到 syncShopGraphsLegacy。
 */
async function syncShopGraphsV3(companyId, period) {
  const dateTo = new Date();
  const dateFrom = new Date(Date.now() - period * 24 * 3600 * 1000);
  const dateFromStr = dateFrom.toISOString().slice(0, 10);
  const dateToStr = dateTo.toISOString().slice(0, 10);
  const prevFrom = new Date(Date.now() - period * 2 * 24 * 3600 * 1000);
  const prevFromStr = prevFrom.toISOString().slice(0, 10);
  const prevToStr = dateFrom.toISOString().slice(0, 10);

  const graphData = await sellerTabFetchJson(
    OZON_ENDPOINTS.chartsV3,
    {
      current_period: { date_from: dateFromStr, date_to: dateToStr },
      granularity: "days",
      metrics: ["revenue_graph"],
      filters: { desc_type_ids: [], category_3_ids: [], category_2_ids: [] },
      brand_ids: [], model_ids: [], category_2_ids: [], category_3_ids: [],
      desc_type_ids: [], skus: [], no_totals: false
    },
    companyId
  );

  const tableData = await sellerTabFetchJson(
    OZON_ENDPOINTS.chartsV3TableBySku,
    {
      current_period: { date_from: dateFromStr, date_to: dateToStr },
      previous_period: { date_from: prevFromStr, date_to: prevToStr },
      filters: { desc_type_ids: [], category_3_ids: [], category_2_ids: [] },
      limit: "50", offset: "0",
      metrics: ["search_position", "search_views", "ordered_units", "revenue", "conv_pdp_views_to_cart", "pdp_views", "cancelled_units", "returned_units"],
      sort: { key: "ordered_units_sort", order: "desc" }
    },
    companyId
  );

  const totals = await sellerTabFetchJson(
    OZON_ENDPOINTS.chartsV3TableTotals,
    {
      current_period: { date_from: dateFromStr, date_to: dateToStr },
      previous_period: { date_from: prevFromStr, date_to: prevToStr },
      filters: { desc_type_ids: [], category_3_ids: [], category_2_ids: [] },
      metrics: ["search_position", "search_views", "ordered_units", "revenue", "conv_pdp_views_to_cart", "pdp_views"]
    },
    companyId
  );

  let recommendations = null;
  const skuList = (tableData.items || []).slice(0, 30).map(function (item) {
    return item.productInfo && item.productInfo.sku ? String(item.productInfo.sku) : "";
  }).filter(Boolean);

  if (skuList.length > 0) {
    try {
      recommendations = await sellerTabFetchJson(
        OZON_ENDPOINTS.chartsV3Recommendation,
        { period: "weekly", skus: skuList },
        companyId
      );
    } catch (e) {
      recommendations = { error: e.message };
    }
  }

  let salesFunnel = null;
  try {
    salesFunnel = await sellerTabFetchJson(
      OZON_ENDPOINTS.salesFunnelRevenue,
      { compare_type: "PREV_PERIOD", period: "period_7_days", price_range: 0 },
      companyId
    );
  } catch (e) {
    salesFunnel = { error: e.message };
  }

  return {
    version: "v3",
    period: period + "d",
    dateFrom: dateFromStr,
    dateTo: dateToStr,
    prevFrom: prevFromStr,
    prevTo: prevToStr,
    graphData,
    tableData,
    totals,
    recommendations,
    salesFunnel
  };
}

/**
 * 主入口：先尝试 V3，失败则回退到 Legacy。
 * 返回格式包含 version 字段，后端/前端据此判断渲染方式。
 */
async function syncShopGraphsWithFallback(companyId, period) {
  try {
    const v3Result = await syncShopGraphsV3(companyId, period);
    return { ...v3Result, fallbackUsed: false };
  } catch (v3Error) {
    const legacyResult = await syncShopGraphsLegacy(companyId, period);
    return {
      ...legacyResult,
      fallbackUsed: true,
      v3Error: v3Error && v3Error.message ? v3Error.message : String(v3Error)
    };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = await storageGet(STORAGE_KEYS.config);
  if (!current) {
    await saveConfig(DEFAULT_CONFIG);
  }
  flushOzonCollectEnrichmentQueue().catch(() => {});
  ensureOzonWorkbenchPublishPayloadAlarm();
  flushOzonWorkbenchPublishPayloadQueue().catch(() => {});
});

if (chrome.runtime && typeof chrome.runtime.onStartup?.addListener === "function") {
  chrome.runtime.onStartup.addListener(() => {
    flushOzonCollectEnrichmentQueue().catch(() => {});
    ensureOzonWorkbenchPublishPayloadAlarm();
    flushOzonWorkbenchPublishPayloadQueue().catch(() => {});
  });
}

ensureOzonWorkbenchPublishPayloadAlarm();
if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm || alarm.name !== OZON_WORKBENCH_PUBLISH_PAYLOAD_ALARM_NAME) return;
    flushOzonWorkbenchPublishPayloadQueue().catch((error) => {
      console.warn("[SS ERP] Ozon one-click publish payload queue failed:", normalizeErrorMessage(error));
    });
  });
}
// ---- Cookie 监控：检测 1688/淘宝/天猫登录态变化 ----
// 移植自 V3.1.74，_m_h5_tk 是 1688/淘宝系的防 CSRF token
chrome.cookies.onChanged.addListener((change) => {
  if (change.removed) return;
  const cookie = change.cookie;
  if (!cookie || cookie.name !== "_m_h5_tk") return;

  const rawValue = cookie.value || "";
  const tokenPart = rawValue.indexOf("_") > -1 ? rawValue.split("_")[0] : rawValue;

  if (!tokenPart || tokenPart.length === 0) return;

  const domain = cookie.domain || "";
  if (domain === ".taobao.com" || domain === "taobao.com") {
    storageSet({ spb_taobao_h5tk: tokenPart });
  } else if (domain === ".tmall.com" || domain === "tmall.com") {
    storageSet({ spb_tmall_h5tk: tokenPart });
  } else if (domain.includes("1688")) {
    storageSet({ spb_1688_h5tk: tokenPart });
  }
});

// === 调试工具：在 Service Worker 控制台直接调用 ===
globalThis.__testSpeed = async function(pid) {
  pid = pid || '2515213005';
  var tab = await getOzonPublicTab();
  if (!tab) { console.log('NO ozon.ru TAB'); return; }
  var r1 = await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',args:[pid],func:async function(id){var s=Date.now();var r=await fetch('/api/composer-api.bx/page/json/v2?url='+encodeURIComponent('/product/'+id+'/'),{credentials:'include',headers:{'x-o3-app-name':'dweb_client',accept:'application/json','x-o3-language':'ru','Accept-Language':'ru'}});var j=await r.json();return{ms:Date.now()-s,status:r.status,keys:Object.keys(j.widgetStates||{}).length}}});
  console.log('composer-api:', r1[0].result);
  var r2 = await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',args:[pid],func:async function(id){var s=Date.now();var r=await fetch('/api/entrypoint-api.bx/page/json/v2?url='+encodeURIComponent('/product/'+id+'/'),{credentials:'include',headers:{'x-o3-language':'ru','Accept-Language':'ru'}});var j=await r.json();return{ms:Date.now()-s,status:r.status,keys:Object.keys(j.widgetStates||{}).length}}});
  console.log('entrypoint-api:', r2[0].result);
};

globalThis.__testWidgets = async function(pid) {
  pid = pid || '2515213005';
  var tab = await getOzonPublicTab();
  if (!tab) { console.log('NO ozon.ru TAB'); return; }
  var r = await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',args:[pid],func:async function(id){var res=await fetch('/api/composer-api.bx/page/json/v2?url='+encodeURIComponent('/product/'+id+'/'),{credentials:'include',headers:{'x-o3-app-name':'dweb_client',accept:'application/json','x-o3-language':'ru','Accept-Language':'ru'}});var j=await res.json();var st=j.widgetStates||{};var out={};for(var k in st){if(k.indexOf('webShortCharacteristics')===0||k.indexOf('webDescription')===0||k.indexOf('webCharacteristics')===0||k.indexOf('textBlock')===0||k.indexOf('webRichAnnotation')===0){out[k]=st[k].slice(0,2000)}}return out}});
  console.log(JSON.stringify(r[0].result, null, 2));
};

globalThis.__testAttrs = async function(pid) {
  pid = pid || '2883334864';
  var r = await getOzonInsights(pid);
  if (r.detail) {
    console.log('DETAIL keys:', Object.keys(r.detail));
    if (r.detail.attributes) {
      var ids = r.detail.attributes.map(function(a) { return a.attribute_id; });
      console.log('All attribute_ids:', JSON.stringify(ids));
      console.log('Total attrs:', r.detail.attributes.length);
      // 打印所有属性的 value + dictionary_value_id 对照
      var suspicious = r.detail.attributes.filter(function(a) {
        if (!a.values || !a.values.length) return false;
        var v = a.values[0];
        var num = Number(v.value);
        return (!isNaN(num) && (num < -1000 || num > 1e9)) || String(a.attribute_id) === '8513' || String(a.attribute_id) === '85';
      });
      console.log('=== SUSPICIOUS / KEY ATTRS ===');
      suspicious.forEach(function(a) { console.log('attr ' + a.attribute_id + ':', JSON.stringify(a)); });
      console.log('=== ALL ATTRS WITH VALUES ===');
      r.detail.attributes.forEach(function(a) {
        if (a.values && a.values.length) {
          var v = a.values[0];
          console.log('  ' + a.attribute_id + ': value="' + v.value + '" dict_id=' + v.dictionary_value_id);
        }
      });
    }
    console.log('Top-level vendor:', r.detail.vendor);
    console.log('Top-level brand:', r.detail.brand);
    console.log('Top-level manufacturer:', r.detail.manufacturer);
  } else {
    console.log('no detail');
  }
};

async function waitForTabCompleteEvent(tabId, timeoutMs = 20000) {
  if (!tabId || !chrome.tabs || !chrome.tabs.onUpdated) return false;
  return new Promise((resolve) => {
    let settled = false;
    const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : null;
    const cleanup = (ok) => {
      if (settled) return;
      settled = true;
      try { chrome.tabs.onUpdated.removeListener(onUpdated); } catch (_e) {}
      try { chrome.tabs.onRemoved.removeListener(onRemoved); } catch (_e) {}
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve(ok);
    };
    const onUpdated = (updatedId, changeInfo) => {
      if (updatedId === tabId && changeInfo && changeInfo.status === "complete") {
        cleanup(true);
      }
    };
    const onRemoved = (removedId) => {
      if (removedId === tabId) cleanup(false);
    };
    const onAbort = () => cleanup(false);
    chrome.tabs.onUpdated.addListener(onUpdated);
    if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.addListener(onRemoved);
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    chrome.tabs.get(tabId).then((tab) => {
      if (tab && tab.status === "complete") cleanup(true);
    }).catch(() => cleanup(false));
  });
}

async function getOzonPublicTab(options = {}) {
  if (options && options.ozonPublicTab && options.ozonPublicTab.id) {
    try {
      const existing = await chrome.tabs.get(options.ozonPublicTab.id);
      if (existing && existing.id) return existing;
    } catch (_e) {}
  }
  const tabs = await chrome.tabs.query({ url: "https://www.ozon.ru/*" });
  if (tabs.length) {
    return tabs.find((t) => t.active) || tabs[0];
  }
  const kzTabs = await chrome.tabs.query({ url: "https://www.ozon.kz/*" });
  if (kzTabs.length) return kzTabs[0];
  const byTabs = await chrome.tabs.query({ url: "https://www.ozon.by/*" });
  if (byTabs.length) return byTabs[0];

  if (options && options.autoCreate === true && chrome.tabs && typeof chrome.tabs.create === "function") {
    try {
      const created = await chrome.tabs.create({ url: "https://www.ozon.ru/", active: false });
      if (created && created.id) {
        await waitForTabCompleteEvent(created.id, 20000);
        created.__ssErpAutoCreated = true;
        return created;
      }
    } catch (_e) {}
  }
  return null;
}

/**
 * 聚合多源 Premium 数据（按降级顺序拉取，能拿就拿，拿不到不阻塞）
 *
 * 数据来源优先级：
 *   1. seller.ozon.ru analytics（需要 Premium Plus，403/无权限时降级）
 *   2. OZON 公开 entrypoint API（提取 widgetStates 里的销量/卖家/评分）
 *   3. SS ERP 后端缓存（其他用户提交过的数据）
 *
 * 返回格式：{ ok: true, item: {...扁平字段...}, sources: [...] }
 */
function recordInsightSourceError(sourceErrors, source, error) {
  const message = normalizeErrorMessage(error).slice(0, 300);
  if (!message) return;
  sourceErrors.push({ source, error: message });
}

async function waitForOzonInsightCookieSync(sourceErrors, options = {}) {
  const ensureCurrentOzonCookieSyncedForInsights = globalThis.ensureCurrentOzonCookieSyncedForInsights;
  if (typeof ensureCurrentOzonCookieSyncedForInsights !== "function") return null;
  const timeoutMs = 2500;
  try {
    const timeout = new Promise((resolve) => {
      setTimeout(() => resolve({ ok: false, skipped: true, error: "Cookie 自动同步仍在后台执行" }), timeoutMs);
    });
    const result = await Promise.race([
      ensureCurrentOzonCookieSyncedForInsights({ reason: "aggregate_product_insights", ...options }),
      timeout,
    ]);
    if (result && result.error) recordInsightSourceError(sourceErrors, "cookie-sync", result.error);
    return result;
  } catch (error) {
    recordInsightSourceError(sourceErrors, "cookie-sync", error);
    return null;
  }
}

function hasInsightValue(value) {
  return value != null && value !== "" && !(Array.isArray(value) && value.length === 0);
}

function shouldFetchPublicProductFallback(item, options = {}) {
  const profile = options.profile === "list-card" ? "list-card" : "full";
  if (profile === "list-card") {
    return !hasInsightValue(item.title)
      || !hasInsightValue(item.brand)
      || (!hasInsightValue(item.category) && !hasInsightValue(item.category3) && !hasInsightValue(item.categoryPath));
  }
  return !hasInsightValue(item.title)
    || !hasInsightValue(item.brand)
    || !hasInsightValue(item.category)
    || !hasInsightValue(item.category3)
    || !hasInsightValue(item.images)
    || !hasInsightValue(item.variants)
    || !hasInsightValue(item.modelId);
}

async function applyOzonCommissionToAggregatedItem(item, sku) {
  if (!item || typeof item !== "object") return item;
  const helper = getOzonSkuWorkbenchHelper();
  const buildRow = helper && typeof helper.buildSkuWorkbenchRow === "function"
    ? helper.buildSkuWorkbenchRow
    : null;
  if (!buildRow) return item;
  const priceRub = toPositiveNumber(item.price)
    || toPositiveNumber(item.avgPrice)
    || toPositiveNumber(item.minFollowPriceRub)
    || toPositiveNumber(item.minSellerPrice)
    || 0;
  const commissionSnapshot = await getOzonCommissionSnapshotForWorkbench();
  const row = buildRow({
    sku,
    title: item.title || item.name || "",
    image: Array.isArray(item.images) && item.images.length ? item.images[0] : "",
    pagePrice: priceRub,
    pagePriceCurrency: item.priceCurrency || item.currency || "RUB",
    priceCurrency: item.priceCurrency || item.currency || "RUB",
    priceCny: item.priceCny,
    commissionSnapshot,
    metrics: item,
    offers: {
      sellerCount: item.sellerCount || 0,
      minPrice: item.minFollowPriceRub || item.minSellerPrice || null,
      maxPrice: item.maxFollowPriceRub || null,
      sellerListText: item.sellerListText || "",
      sellerNames: Array.isArray(item.sellerNames) ? item.sellerNames : [],
      offers: Array.isArray(item.sellerOffers) ? item.sellerOffers : [],
    },
    specs: item,
  });
  ["commissionRate", "commissionSource", "commissionMatch", "commissionCny", "rfbsCommission", "fbpCommission"].forEach((field) => {
    if (item[field] == null && row[field] != null) item[field] = row[field];
  });
  return item;
}

// 24h ERP 共享分析缓存批量读写器（120ms 读窗最多 30 SKU / 1.2s 写窗最多 30 SKU）：
// 列表页滚动命中共享缓存即可 0 请求 seller.ozon.ru 秒出数据，未命中时再查本地并批量回写。
const ERP_ANALYTICS_BATCH_READ_MAX = 30;
const ERP_ANALYTICS_BATCH_READ_WINDOW_MS = 120;
const ERP_ANALYTICS_BATCH_WRITE_MAX = 30;
const ERP_ANALYTICS_BATCH_WRITE_WINDOW_MS = 1200;
const erpAnalyticsReadQueue = { entries: [], timer: null };
const erpAnalyticsWriteQueue = { items: new Map(), timer: null };

async function resolveErpSalesInsightConnection() {
  try {
    if (typeof readExtensionDeviceCollectOperation === "function") {
      const op = await readExtensionDeviceCollectOperation();
      if (op && op.ok && op.operation && op.operation.baseUrl && op.operation.accessToken) {
        return {
          mode: "device",
          baseUrl: String(op.operation.baseUrl).replace(/\/+$/, ""),
          token: String(op.operation.accessToken).trim(),
        };
      }
    }
  } catch {}
  const legacy = await getStoredErpConnection();
  if (legacy && legacy.baseUrl && legacy.token) {
    return { mode: "legacy", baseUrl: legacy.baseUrl, token: legacy.token };
  }
  return null;
}

function enqueueBatchedErpAnalyticsCacheRead(sku) {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return Promise.resolve(null);
  return new Promise((resolve) => {
    erpAnalyticsReadQueue.entries.push({ sku: cleanSku, resolve });
    const flush = async () => {
      if (erpAnalyticsReadQueue.timer) {
        clearTimeout(erpAnalyticsReadQueue.timer);
        erpAnalyticsReadQueue.timer = null;
      }
      const batch = erpAnalyticsReadQueue.entries.splice(0, ERP_ANALYTICS_BATCH_READ_MAX);
      if (!batch.length) return;
      try {
        const conn = await resolveErpSalesInsightConnection();
        if (!conn || !conn.baseUrl || !conn.token) {
          for (const entry of batch) entry.resolve(null);
          return;
        }
        const skus = Array.from(new Set(batch.map((entry) => entry.sku)));
        const readPath = conn.mode === "device"
          ? "/api/extension-device/ozon-sales-insights/batch-get"
          : "/api/ozon-analytics/cache/batch-get";
        const r = await fetch(conn.baseUrl + readPath, {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: "Bearer " + conn.token },
          body: JSON.stringify({ skus }),
          credentials: "omit",
        });
        if (!r.ok) {
          for (const entry of batch) entry.resolve(null);
          return;
        }
        const j = await r.json().catch(() => null);
        const map = (j && j.code === 1 && j.data && typeof j.data === "object") ? j.data : {};
        for (const entry of batch) entry.resolve(map[entry.sku] || null);
      } catch {
        for (const entry of batch) entry.resolve(null);
      }
    };
    if (erpAnalyticsReadQueue.entries.length >= ERP_ANALYTICS_BATCH_READ_MAX) {
      flush();
    } else if (!erpAnalyticsReadQueue.timer) {
      erpAnalyticsReadQueue.timer = setTimeout(flush, ERP_ANALYTICS_BATCH_READ_WINDOW_MS);
    }
  });
}

function enqueueBatchedErpAnalyticsCacheWrite(sku, metrics, source) {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku || !metrics || typeof metrics !== "object") return;
  erpAnalyticsWriteQueue.items.set(cleanSku, { sku: cleanSku, metrics, source: source || "seller-analytics" });
  const flush = async () => {
    if (erpAnalyticsWriteQueue.timer) {
      clearTimeout(erpAnalyticsWriteQueue.timer);
      erpAnalyticsWriteQueue.timer = null;
    }
    const items = Array.from(erpAnalyticsWriteQueue.items.values()).slice(0, ERP_ANALYTICS_BATCH_WRITE_MAX);
    for (const item of items) erpAnalyticsWriteQueue.items.delete(item.sku);
    if (!items.length) return;
    try {
      const conn = await resolveErpSalesInsightConnection();
      if (!conn || !conn.baseUrl || !conn.token) return;
      const writePath = conn.mode === "device"
        ? "/api/extension-device/ozon-sales-insights/batch-cache"
        : "/api/ozon-analytics/cache/batch";
      await fetch(conn.baseUrl + writePath, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: "Bearer " + conn.token },
        body: JSON.stringify({ items }),
        credentials: "omit",
      }).catch(() => {});
    } catch {}
    if (erpAnalyticsWriteQueue.items.size > 0 && !erpAnalyticsWriteQueue.timer) {
      erpAnalyticsWriteQueue.timer = setTimeout(flush, ERP_ANALYTICS_BATCH_WRITE_WINDOW_MS);
    }
  };
  if (erpAnalyticsWriteQueue.items.size >= ERP_ANALYTICS_BATCH_WRITE_MAX) {
    flush();
  } else if (!erpAnalyticsWriteQueue.timer) {
    erpAnalyticsWriteQueue.timer = setTimeout(flush, ERP_ANALYTICS_BATCH_WRITE_WINDOW_MS);
  }
}

function hasSufficientSharedInsightCache(metrics, includeDetail) {
  if (!metrics || typeof metrics !== "object") return false;
  const hasMarketData = metrics.soldCount != null || metrics.soldSum != null || metrics.productCardViews != null;
  if (!hasMarketData) return false;
  if (includeDetail && metrics.weightGrams == null && metrics.lengthMm == null) return false;
  return true;
}

async function aggregateOzonProductInsights(productId, options = {}) {
  const sku = String(productId || "").trim();
  if (!sku) return { ok: false, error: "缺少 productId" };
  const includeOffers = options.includeOffers !== false;
  const profile = options.profile === "list-card" ? "list-card" : "full";
  const includeDetail = options.includeDetail !== false;

  const sources = [];
  const sourceErrors = [];
  let item = {};

  // 来源 0（快速通道）：批量读取 ERP 24h 团队共享缓存 + 可插拔外部商业销量中台（M36），命中且字段完整直接 0 请求 Ozon 秒返
  try {
    const cached = await enqueueBatchedErpAnalyticsCacheRead(sku);
    if (cached && cached.metrics && typeof cached.metrics === "object") {
      Object.assign(item, cached.metrics, { sku });
      sources.push(cached.source === "external-sales" ? "external-sales" : "erp-cache");
      if (profile === "list-card" && !includeOffers && hasSufficientSharedInsightCache(item, includeDetail)) {
        await applyOzonCommissionToAggregatedItem(item, sku);
        return { ok: true, item, sources, sourceErrors };
      }
    }
  } catch {}

  await waitForOzonInsightCookieSync(sourceErrors);

  // 来源 1：seller-analytics（仅当登录 + 有 Premium 时成功）
  try {
    const analytics = await getOzonInsights(sku, {
      includeOffers,
      includeDetail,
      companyId: options.companyId,
      requestPriority: profile === "list-card" ? "list" : "interactive",
      requestTimeoutMs: profile === "list-card" ? OZON_LIST_INSIGHT_REQUEST_DEADLINE_MS : undefined,
    });
    if (analytics && analytics.item) {
      if (analytics.analytics && Array.isArray(analytics.analytics.items) && analytics.analytics.items.length) {
        sources.push("seller-analytics");
      }
      if (analytics.searchItem) sources.push("seller-search");
      Object.assign(item, {
        sku,
        variantId: analytics.item.variantId,
        modelId: analytics.item.modelId,
        soldCount: analytics.item.soldCount,
        soldSum: analytics.item.soldSum,
        salesDynamics: analytics.item.salesDynamics,
        avgPrice: analytics.item.avgPrice,
        minSellerPrice: analytics.item.minSellerPrice,
        convToCartPdp: analytics.item.convToCartPdp,
        convToCartSearch: analytics.item.convToCartSearch,
        convViewToOrder: analytics.item.convViewToOrder,
        views: analytics.item.views,
        stock: analytics.item.stock,
        adExpenseShare: analytics.item.adExpenseShare,
        promoDays: analytics.item.promoDays,
        promoDiscountPercent: analytics.item.promoDiscountPercent,
        promoConversionRate: analytics.item.promoConversionRate,
        paidPromotionDays: analytics.item.paidPromotionDays,
        daysWithTrafarets: analytics.item.daysWithTrafarets,
        promoRevenueShare: analytics.item.promoRevenueShare,
        productCardViews: analytics.item.productCardViews,
        productCardAddToCartRate: analytics.item.productCardAddToCartRate,
        searchCatalogViews: analytics.item.searchCatalogViews,
        searchCatalogAddToCartRate: analytics.item.searchCatalogAddToCartRate,
        showConversionRate: analytics.item.showConversionRate,
        productClickRate: analytics.item.productClickRate,
        returnCancelRate: analytics.item.returnCancelRate,
        nullableRedemptionRate: analytics.item.nullableRedemptionRate,
        brand: analytics.item.brand,
        category1: analytics.item.category1,
        category3: analytics.item.category3,
        category1Id: analytics.item.category1Id,
        category2Id: analytics.item.category2Id,
        category3Id: analytics.item.category3Id,
        category: analytics.item.category,
        categoryPath: analytics.item.categoryPath,
        title: analytics.item.name || analytics.item.title || item.title,
        name: analytics.item.name || analytics.item.title || item.name,
        images: analytics.item.images || item.images,
        price: analytics.item.price || item.price,
        sellerId: analytics.item.sellerId,
        sellerName: analytics.item.sellerName,
        sellerCount: analytics.item.sellerCount,
        hasFollowSales: analytics.item.hasFollowSales,
        avgDeliveryDays: analytics.item.avgDeliveryDays,
        salesSchema: analytics.item.salesSchema,
        nullableCreateDate: analytics.item.nullableCreateDate || analytics.item.createDate,
        createDate: analytics.item.createDate,
        commission: analytics.item.commission,
        commissionRate: analytics.item.commissionRate,
        rfbsCommission: analytics.item.rfbsCommission,
        fbpCommission: analytics.item.fbpCommission,
        ptj: analytics.item.ptj,
        isCopyAllowed: analytics.item.isCopyAllowed,
      });
      if (analytics.offers) {
        const offerSellerCount = Number(analytics.offers.sellerCount);
        Object.assign(item, {
          sellerCount: Number.isFinite(offerSellerCount) && offerSellerCount > 0 ? offerSellerCount : item.sellerCount,
          minFollowPriceRub: analytics.offers.minPrice != null ? analytics.offers.minPrice : item.minFollowPriceRub,
          maxFollowPriceRub: analytics.offers.maxPrice != null ? analytics.offers.maxPrice : item.maxFollowPriceRub,
          sellerListText: analytics.offers.sellerListText || (Array.isArray(analytics.offers.sellerNames) && analytics.offers.sellerNames.length
            ? analytics.offers.sellerNames[0] + (analytics.offers.sellerNames.length > 1 ? " 等" + (analytics.offers.sellerCount || analytics.offers.sellerNames.length) + "个卖家" : "")
            : ""),
          sellerNames: Array.isArray(analytics.offers.sellerNames) ? analytics.offers.sellerNames.slice(0, 50) : [],
          sellerOffers: Array.isArray(analytics.offers.offers) ? analytics.offers.offers.slice(0, 50) : [],
        });
      }
    } else {
      recordInsightSourceError(sourceErrors, "seller-analytics", "seller.ozon.ru 未返回该 SKU 的分析数据");
    }
    if (analytics && analytics.analyticsError) {
      recordInsightSourceError(sourceErrors, "seller-analytics", analytics.analyticsError);
    }
    if (analytics && analytics.specs) {
      Object.assign(item, {
        weightGrams: analytics.specs.weightGrams,
        productWeightGrams: analytics.specs.productWeightGrams,
        lengthMm: analytics.specs.lengthMm,
        widthMm: analytics.specs.widthMm,
        heightMm: analytics.specs.heightMm,
      });
    } else if (analytics && analytics.item) {
      recordInsightSourceError(
        sourceErrors,
        "seller-detail",
        analytics.detailError || "seller.ozon.ru 未返回该 SKU 的重量/尺寸明细"
      );
    }
    if (analytics && analytics.item && analytics.item.weightGrams && !item.weightGrams) {
      item.weightGrams = analytics.item.weightGrams;
    }
    if (analytics && analytics.searchError) {
      recordInsightSourceError(sourceErrors, "seller-search", analytics.searchError);
    }
  } catch (e) {
    recordInsightSourceError(sourceErrors, "seller-analytics", e);
  }

  // 来源 2：OZON 公开 entrypoint API（widgetStates 提取）
  // seller 只返回部分字段时，也用公开接口补商品基础信息。
  if (shouldFetchPublicProductFallback(item, { profile })) {
    try {
      const pub = await fetchOzonProductViaTab(sku);
      if (pub && pub.ok && pub.data) {
        sources.push("public-entrypoint");
        const d = pub.data;
        // 公开 API 拿不到月销量/GMV，但能拿到标题/价格/评分/品牌/类目/图片/变体
        const publicTitle = normalizeCollectedTitleText(d.title);
        const nextTitle = publicTitle && (!containsCjkText(publicTitle) || !item.title || containsCjkText(item.title))
          ? publicTitle
          : item.title;
        Object.assign(item, {
          title: nextTitle || item.title,
          price: d.price || item.price,
          oldPrice: d.oldPrice,
          currency: d.currency,
          brand: d.brand || item.brand,
          category: d.category || item.category3,
          images: d.images,
          variants: d.variants,
          modelId: d.modelId,
          attributes: d.attributes,
          description: d.description,
          richDescriptionJson: d.richDescriptionJson || item.richDescriptionJson,
          sourceVideos: d.sourceVideos || item.sourceVideos,
        });
      } else {
        recordInsightSourceError(sourceErrors, "public-entrypoint", (pub && pub.error) || "OZON 公开商品接口无数据");
      }
    } catch (e) {
      recordInsightSourceError(sourceErrors, "public-entrypoint", e);
    }
  }

  // 拿到了 seller-analytics 或 seller-search 指标时，批量回写 24h 脱敏共享缓存（含 list-card 与 full）
  if (sources.includes("seller-analytics") || sources.includes("seller-search")) {
    enqueueBatchedErpAnalyticsCacheWrite(
      sku,
      item,
      sources.includes("seller-analytics") ? "seller-analytics" : "seller-search",
    );
  }

  await applyOzonCommissionToAggregatedItem(item, sku);

  return { ok: true, item, sources, sourceErrors };
}

async function getStoredErpConnection() {
  const result = await chrome.storage.local.get([
    "ss_erp_connection",
    "ozon-calc:erp-endpoint",
    "ozon-calc:erp-token",
  ]);
  const conn = result.ss_erp_connection || {};
  const endpoint = String(result["ozon-calc:erp-endpoint"] || "").trim();
  const endpointBase = endpoint ? endpoint.replace(/\/api\/.*$/, "").replace(/\/+$/, "") : "";
  return {
    baseUrl: String(endpointBase || conn.baseUrl || "").replace(/\/+$/, ""),
    token: String(result["ozon-calc:erp-token"] || conn.token || "").trim(),
  };
}

async function fetchOzonSellerOffers(productId) {
  const sku = String(productId || "").trim();
  if (!sku) return { ok: false, error: "缺少 productId" };
  const helper = getOzonSkuWorkbenchHelper();
  const parseOffers = helper && typeof helper.parseOzonSellerOffers === "function"
    ? helper.parseOzonSellerOffers
    : function () { return { offers: [], sellerCount: 0, minPrice: null, minPriceText: "" }; };

  async function fetchViaOzonTab() {
    const tab = await getOzonPublicTab();
    if (!tab || !tab.id) return null;
    const results = await executeScriptWithHostAccess({
      target: { tabId: tab.id },
      world: "MAIN",
      args: [sku],
      func: async function (id) {
        const path = "/modal/otherOffersFromSellers?product_id=" + encodeURIComponent(id) + "&page_changed=true";
        const url = "/api/entrypoint-api.bx/page/json/v2?url=" + encodeURIComponent(path);
        const response = await fetch(url, {
          credentials: "include",
          headers: {
            "accept": "application/json, text/plain, */*",
            "x-o3-language": "ru",
            "x-requested-with": "XMLHttpRequest"
          }
        });
        if (!response.ok) {
          return { ok: false, error: "HTTP " + response.status };
        }
        return { ok: true, data: await response.json() };
      }
    });
    return results && results[0] ? results[0].result : null;
  }

  async function fetchDirect() {
    const path = "/modal/otherOffersFromSellers?product_id=" + encodeURIComponent(sku) + "&page_changed=true";
    const url = "https://www.ozon.ru/api/entrypoint-api.bx/page/json/v2?url=" + encodeURIComponent(path);
    const response = await fetch(url, {
      credentials: "include",
      headers: {
        "accept": "application/json, text/plain, */*",
        "x-o3-language": "ru",
        "x-requested-with": "XMLHttpRequest"
      }
    });
    if (!response.ok) {
      return { ok: false, error: "HTTP " + response.status };
    }
    return { ok: true, data: await response.json() };
  }

  let payload = null;
  let lastError = "";
  try {
    const viaTab = await fetchViaOzonTab();
    if (viaTab && viaTab.ok && viaTab.data) payload = viaTab.data;
    else if (viaTab && viaTab.error) lastError = viaTab.error;
  } catch (error) {
    lastError = normalizeErrorMessage(error);
  }
  if (!payload) {
    try {
      const direct = await fetchDirect();
      if (direct.ok && direct.data) payload = direct.data;
      else lastError = direct.error || lastError;
    } catch (error) {
      lastError = normalizeErrorMessage(error);
    }
  }

  if (!payload) {
    return { ok: false, error: lastError || "未获取到 Ozon 跟卖数据" };
  }

  const parsed = helper && typeof helper.parseOzonSellerOffers === "function"
    ? helper.parseOzonSellerOffers(payload)
    : parseOffers(payload);
  return { ok: true, productId: sku, data: parsed };
}

async function getOzonCommissionSnapshotForWorkbench() {
  const fallback = globalThis.OZON_COMMISSION_FALLBACK_SNAPSHOT
    && typeof globalThis.OZON_COMMISSION_FALLBACK_SNAPSHOT === "object"
    ? globalThis.OZON_COMMISSION_FALLBACK_SNAPSHOT
    : null;
  try {
    if (!chrome || !chrome.storage || !chrome.storage.local) return fallback;
    const result = await chrome.storage.local.get([SS_ERP_OZON_COMMISSION_SNAPSHOT_KEY]);
    const snapshot = result && result[SS_ERP_OZON_COMMISSION_SNAPSHOT_KEY];
    return snapshot && typeof snapshot === "object" ? snapshot : fallback;
  } catch (error) {
    return fallback;
  }
}

function hasRichWorkbenchSeedRow(seed, options = {}) {
  if (!seed || typeof seed !== "object") return false;
  if (options.includeOffers !== false && !(Array.isArray(seed.sellerOffers) && seed.sellerOffers.length)) {
    return false;
  }
  const fields = [
    "soldCount",
    "soldSum",
    "adExpenseShare",
    "returnCancelRate",
    "nullableRedemptionRate",
    "sellerCount",
    "minFollowPriceRub",
    "maxFollowPriceRub",
    "commissionRate",
    "weightGrams",
    "salesSchema",
    "brand",
    "categoryPath",
    "category1",
    "category3",
  ];
  let count = 0;
  for (const field of fields) {
    const value = seed[field];
    if (value != null && value !== "" && !(Array.isArray(value) && value.length === 0)) count += 1;
    if (count >= 2) return true;
  }
  return false;
}

function normalizeOzonInsightProfile(value) {
  return value === "list-card" ? "list-card" : "full";
}

function invalidateOzonWorkbenchInsightContext() {
  ozonWorkbenchInsightContextEpoch += 1;
  ozonWorkbenchInsightCache.clear();
  ozonWorkbenchInsightInFlight.clear();
}
globalThis.invalidateOzonWorkbenchInsightContext = invalidateOzonWorkbenchInsightContext;

function getOzonWorkbenchInsightCacheKey(sku, includeOffers, options = {}) {
  const key = String(sku || "").trim();
  const contextKey = String(options.contextKey || "").trim();
  const profile = normalizeOzonInsightProfile(options.profile);
  const includeDetail = options.includeDetail !== false;
  return key && contextKey
    ? contextKey + ":" + profile + ":" + key + ":" + (includeOffers ? "offers" : "base")
      + ":" + (includeDetail ? "detail" : "summary")
    : "";
}

function getCachedOzonWorkbenchInsight(sku, options = {}) {
  const includeOffers = options.includeOffers !== false;
  const includeDetail = options.includeDetail !== false;
  const candidates = [
    { includeOffers, includeDetail },
    ...(!includeDetail ? [{ includeOffers, includeDetail: true }] : []),
    ...(!includeOffers ? [{ includeOffers: true, includeDetail }] : []),
    ...(!includeOffers && !includeDetail ? [{ includeOffers: true, includeDetail: true }] : []),
  ];
  const seen = new Set();
  for (const candidate of candidates) {
    const hitKey = getOzonWorkbenchInsightCacheKey(sku, candidate.includeOffers, {
      ...options,
      includeDetail: candidate.includeDetail,
    });
    if (!hitKey || seen.has(hitKey)) continue;
    seen.add(hitKey);
    const hit = ozonWorkbenchInsightCache.get(hitKey);
    if (!hit) continue;
    if (Date.now() - hit.ts > OZON_WORKBENCH_INSIGHT_TTL_MS) {
      ozonWorkbenchInsightCache.delete(hitKey);
      continue;
    }
    return hit.data;
  }
  return null;
}

function setCachedOzonWorkbenchInsight(sku, data, options = {}) {
  const key = getOzonWorkbenchInsightCacheKey(sku, options.includeOffers !== false, options);
  if (!key || !data) return data;
  ozonWorkbenchInsightCache.delete(key);
  while (ozonWorkbenchInsightCache.size >= OZON_WORKBENCH_INSIGHT_MAX_ENTRIES) {
    const oldestKey = ozonWorkbenchInsightCache.keys().next().value;
    if (!oldestKey) break;
    ozonWorkbenchInsightCache.delete(oldestKey);
  }
  ozonWorkbenchInsightCache.set(key, { data, ts: Date.now() });
  return data;
}

async function fetchCachedOzonWorkbenchInsight(sku, options = {}) {
  const includeOffers = options.includeOffers !== false;
  const profile = normalizeOzonInsightProfile(options.profile);
  const contextEpoch = ozonWorkbenchInsightContextEpoch;
  const companyId = String(options.companyId || await getSellerCompanyId().catch(() => "")).trim();
  const contextKey = companyId ? "epoch-" + contextEpoch + ":company-" + companyId : "";
  if (!contextKey) {
    return await aggregateOzonProductInsights(sku, {
      ...options,
      includeOffers,
      profile,
    });
  }
  const cacheOptions = { ...options, includeOffers, profile, companyId, contextKey };
  const key = getOzonWorkbenchInsightCacheKey(sku, includeOffers, cacheOptions);
  if (!key) return null;
  const cached = getCachedOzonWorkbenchInsight(sku, cacheOptions);
  if (cached) return cached;
  const inFlight = ozonWorkbenchInsightInFlight.get(key);
  if (inFlight) return await inFlight;
  const request = aggregateOzonProductInsights(sku, cacheOptions)
    .then((data) => (
      contextEpoch === ozonWorkbenchInsightContextEpoch
        ? setCachedOzonWorkbenchInsight(sku, data, cacheOptions)
        : null
    ))
    .finally(() => {
      if (ozonWorkbenchInsightInFlight.get(key) === request) {
        ozonWorkbenchInsightInFlight.delete(key);
      }
    });
  ozonWorkbenchInsightInFlight.set(key, request);
  return await request;
}

function buildOzonWorkbenchRowFromSeed(buildRow, sku, seed, options, costMap, priceMap, commissionSnapshot) {
  const pagePriceCurrency = seed.priceCurrency || seed.pagePriceCurrency || seed.currency || "RUB";
  return buildRow({
    sku,
    title: seed.title || seed.name || "",
    image: seed.image || (Array.isArray(seed.images) && seed.images.length ? seed.images[0] : ""),
    sourceUrl: seed.sourceUrl || seed.url || "",
    variantAttrs: seed.variantAttrs || null,
    pagePrice: priceMap[sku] != null ? priceMap[sku] : (seed.priceRub || seed.pagePrice || seed.price || seed.avgPrice || seed.minSellerPrice || 0),
    priceCny: seed.priceCny,
    pagePriceCurrency,
    priceCurrency: pagePriceCurrency,
    costCny: costMap[sku] != null ? costMap[sku] : (seed.costCny != null ? seed.costCny : 0),
    fxRate: options.fxRate,
    commissionRate: options.commissionRate,
    logisticsFeeCny: options.logisticsFeeCny,
    commissionSnapshot: commissionSnapshot,
    metrics: seed,
    offers: {
      sellerCount: seed.sellerCount || 0,
      minPrice: seed.minFollowPriceRub || seed.minSellerPrice || null,
      minPriceText: seed.minFollowPriceText || seed.minSellerPriceText || "",
      maxPrice: seed.maxFollowPriceRub || null,
      maxPriceText: seed.maxFollowPriceText || "",
      sellerListText: seed.sellerListText || "",
      sellerNames: Array.isArray(seed.sellerNames) ? seed.sellerNames : [],
      offers: Array.isArray(seed.sellerOffers) ? seed.sellerOffers : [],
    },
    specs: seed,
  });
}

async function fetchOzonWorkbenchRows(productIds, options = {}) {
  const ids = Array.from(new Set((Array.isArray(productIds) ? productIds : [])
    .map((id) => String(id || "").trim())
    .filter(Boolean))).slice(0, 100);
  if (!ids.length) return { ok: false, error: "缺少 productIds" };

  const helper = getOzonSkuWorkbenchHelper();
  const buildRow = helper && typeof helper.buildSkuWorkbenchRow === "function"
    ? helper.buildSkuWorkbenchRow
    : null;
  if (!buildRow) return { ok: false, error: "Ozon 工作台工具未加载" };

  const rows = [];
  const errors = [];
  const costMap = options.costs && typeof options.costs === "object" ? options.costs : {};
  const priceMap = options.prices && typeof options.prices === "object" ? options.prices : {};
  const commissionSnapshot = options.commissionSnapshot || await getOzonCommissionSnapshotForWorkbench();
  const includeOffers = options.includeOffers !== false;
  const seedRowsBySku = new Map((Array.isArray(options.rows) ? options.rows : [])
    .map((row) => [String(row && row.sku || "").trim(), row])
    .filter(([sku]) => sku));
  const workerCount = Math.min(ids.length, Math.max(1, Number(options.concurrency) || 6));
  let nextIndex = 0;
  async function workOne(index) {
    const sku = ids[index];
    const seed = seedRowsBySku.get(sku) || {};
    try {
      if (hasRichWorkbenchSeedRow(seed, { includeOffers })) {
        rows[index] = buildOzonWorkbenchRowFromSeed(buildRow, sku, seed, options, costMap, priceMap, commissionSnapshot);
        return;
      }

      const insights = await fetchCachedOzonWorkbenchInsight(sku, { includeOffers: options.includeOffers !== false });
      const item = insights && insights.item ? insights.item : {};
      const itemImage = Array.isArray(item.images) && item.images.length ? item.images[0] : "";
      const offers = {
        sellerCount: item.sellerCount || seed.sellerCount || 0,
        minPrice: item.minFollowPriceRub || item.minSellerPrice || seed.minFollowPriceRub || seed.minSellerPrice || null,
        minPriceText: item.minFollowPriceText || seed.minFollowPriceText || "",
        maxPrice: item.maxFollowPriceRub || seed.maxFollowPriceRub || null,
        maxPriceText: item.maxFollowPriceText || seed.maxFollowPriceText || "",
        sellerListText: item.sellerListText || seed.sellerListText || "",
        sellerNames: Array.isArray(item.sellerNames) ? item.sellerNames : (Array.isArray(seed.sellerNames) ? seed.sellerNames : []),
        offers: Array.isArray(item.sellerOffers) ? item.sellerOffers : (Array.isArray(seed.sellerOffers) ? seed.sellerOffers : []),
      };
      rows[index] = buildRow({
        sku,
        title: item.title || item.name || seed.title || seed.name || "",
        image: itemImage || seed.image || "",
        sourceUrl: item.sourceUrl || item.url || seed.sourceUrl || seed.url || "",
        variantAttrs: item.variantAttrs || seed.variantAttrs || null,
        pagePrice: priceMap[sku] != null ? priceMap[sku] : (item.price || item.avgPrice || seed.priceRub || seed.pagePrice || item.minSellerPrice || 0),
        priceCny: item.priceCny || seed.priceCny,
        pagePriceCurrency: item.priceCurrency || item.pagePriceCurrency || item.currency || seed.priceCurrency || seed.pagePriceCurrency || seed.currency || "RUB",
        priceCurrency: item.priceCurrency || item.pagePriceCurrency || item.currency || seed.priceCurrency || seed.pagePriceCurrency || seed.currency || "RUB",
        costCny: costMap[sku] != null ? costMap[sku] : 0,
        fxRate: options.fxRate,
        commissionRate: options.commissionRate,
        logisticsFeeCny: options.logisticsFeeCny,
        commissionSnapshot: commissionSnapshot,
        metrics: Object.assign({}, seed, item),
        offers,
        specs: {
          weightGrams: item.weightGrams || item.grossWeightGrams || item.weightG || seed.weightGrams || seed.grossWeightGrams || seed.weightG || null,
          productWeightGrams: item.productWeightGrams || seed.productWeightGrams || null,
          lengthMm: item.lengthMm || seed.lengthMm || null,
          widthMm: item.widthMm || seed.widthMm || null,
          heightMm: item.heightMm || seed.heightMm || null,
        },
      });
    } catch (error) {
      errors.push({ productId: sku, error: normalizeErrorMessage(error).slice(0, 240) });
      rows[index] = buildRow({
        sku,
        title: seed.title || seed.name || "",
        image: seed.image || "",
        sourceUrl: seed.sourceUrl || seed.url || "",
        variantAttrs: seed.variantAttrs || null,
        pagePrice: priceMap[sku] != null ? priceMap[sku] : (seed.priceRub || seed.pagePrice || 0),
        priceCny: seed.priceCny,
        pagePriceCurrency: seed.priceCurrency || seed.pagePriceCurrency || seed.currency || "RUB",
        priceCurrency: seed.priceCurrency || seed.pagePriceCurrency || seed.currency || "RUB",
        costCny: costMap[sku] != null ? costMap[sku] : 0,
        fxRate: options.fxRate,
        commissionRate: options.commissionRate,
        logisticsFeeCny: options.logisticsFeeCny,
        commissionSnapshot: commissionSnapshot,
        metrics: seed,
        offers: {
          sellerCount: seed.sellerCount || 0,
          minPrice: seed.minFollowPriceRub || seed.minSellerPrice || null,
          minPriceText: seed.minFollowPriceText || "",
          maxPrice: seed.maxFollowPriceRub || null,
          maxPriceText: seed.maxFollowPriceText || "",
          sellerListText: seed.sellerListText || "",
          sellerNames: Array.isArray(seed.sellerNames) ? seed.sellerNames : [],
        },
        specs: seed,
      });
    }
  }

  async function worker() {
    while (nextIndex < ids.length) {
      const index = nextIndex;
      nextIndex += 1;
      await workOne(index);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { ok: true, data: { rows: rows.filter(Boolean), errors } };
}

function setDefinedField(target, key, value) {
  if (value === undefined || value === null || value === "") return;
  target[key] = value;
}

function normalizeWorkbenchPublishImages(value) {
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 15);
}

function mapOzonProductToWorkbenchPublishRow(productData, fallbackRow = {}, productId = "", sourceUrl = "") {
  const p = productData && typeof productData === "object" ? productData : {};
  const row = fallbackRow && typeof fallbackRow === "object" ? fallbackRow : {};
  const sku = String(p.productId || p.sku || productId || row.sku || "").trim();
  const images = normalizeWorkbenchPublishImages(p.images && p.images.length ? p.images : (row.images && row.images.length ? row.images : row.image));
  const currency = String(p.pagePriceCurrency || p.currency || row.pagePriceCurrency || row.priceCurrency || row.currency || "RUB").trim() || "RUB";
  const price = p.pagePriceValue || p.currentPriceValue || p.price || row.pagePrice || row.priceRub || row.price;
  const next = {
    ...row,
    sku,
    title: p.publishTitle || p.title || row.title || ("Ozon SKU " + sku),
    image: images[0] || row.image || "",
    images: images.length ? images : undefined,
    sourceUrl: p.url || p.sourceUrl || sourceUrl || row.sourceUrl || (sku ? "https://www.ozon.ru/product/" + sku + "/" : ""),
    pagePrice: price,
    pagePriceCurrency: currency,
    priceCurrency: currency,
  };
  if (currency === "CNY") next.priceCny = price;
  else next.priceRub = price;
  setDefinedField(next, "description", p.description || row.description);
  setDefinedField(next, "richDescriptionJson", p.richDescriptionJson || row.richDescriptionJson);
  setDefinedField(next, "sourceVideos", Array.isArray(p.sourceVideos) && p.sourceVideos.length ? p.sourceVideos : row.sourceVideos);
  setDefinedField(next, "ozonAttributes", Array.isArray(p.ozonAttributes) && p.ozonAttributes.length ? p.ozonAttributes : row.ozonAttributes);
  setDefinedField(next, "descriptionCategoryId", p.descriptionCategoryId || row.descriptionCategoryId || row.categoryId);
  setDefinedField(next, "typeId", p.typeId || row.typeId);
  setDefinedField(next, "weightG", p.weight || p.weightG || row.weightG || row.weightGrams);
  setDefinedField(next, "lengthMm", p.length || p.lengthMm || row.lengthMm);
  setDefinedField(next, "widthMm", p.width || p.widthMm || row.widthMm);
  setDefinedField(next, "heightMm", p.height || p.heightMm || row.heightMm);
  setDefinedField(next, "manufacturerName", p.manufacturerName || row.manufacturerName);
  setDefinedField(next, "brandName", p.brandName || row.brandName || row.brand);
  setDefinedField(next, "variants", Array.isArray(p.variants) && p.variants.length ? p.variants : row.variants);
  setDefinedField(next, "modelId", p.modelId || row.modelId);
  setDefinedField(next, "widgetStatesDump", p.widgetStatesDump || row.widgetStatesDump);
  return next;
}

async function enrichOzonWorkbenchPublishProductData(productData, productId, sellerCompanyId, collectPolicy) {
  if (!productData || !sellerCompanyId || !collectPolicy.fetchRootSellerInsights) return productData;
  try {
    const insights = await getOzonInsights(productId);
    productData.ozonInsights = normalizeOzonCollectionInsights(insights);
    repairOzonCollectedTitleFromInsights(productData, insights);
    if (insights.detail && Array.isArray(insights.detail.attributes)) {
      productData.ozonAttributes = insights.detail.attributes;
    } else {
      productData._attrWarning = "seller API 无法获取该商品属性（analytics 未索引），上架可能退回 SKU 继承路径";
    }
    if (insights.detail) {
      productData.weight = insights.detail.weight || (insights.specs && insights.specs.weightGrams) || null;
      productData.length = insights.detail.depth || (insights.specs && insights.specs.lengthMm) || null;
      productData.width = insights.detail.width || (insights.specs && insights.specs.widthMm) || null;
      productData.height = insights.detail.height || (insights.specs && insights.specs.heightMm) || null;
      if (insights.detail.manufacturer) productData.manufacturerName = insights.detail.manufacturer;
      if (insights.detail.brand) productData.brandName = insights.detail.brand;
    } else if (insights.specs) {
      productData.weight = insights.specs.weightGrams;
      productData.length = insights.specs.lengthMm;
      productData.width = insights.specs.widthMm;
      productData.height = insights.specs.heightMm;
    }

    try {
      const treeRes = await sellerTabFetchJson(
        "https://seller.ozon.ru/api/v1/seller-tree/resolve/by-sku",
        { skus: [String(productId)] },
        sellerCompanyId
      );
      const resolved = treeRes && treeRes.resolved_categories_by_sku && treeRes.resolved_categories_by_sku[String(productId)];
      if (resolved) {
        productData.descriptionCategoryId = resolved.description_category_id_level_3 || null;
        productData.typeId = resolved.description_type_id || null;
      }
    } catch (e) {}

    if ((collectPolicy.fetchVariantSellerInsights || collectedOzonVariantsNeedSellerRepair(productData.variants)) && Array.isArray(productData.variants) && productData.variants.length > 0) {
      const subPids = productData.variants
        .map((v) => v && v.sku ? String(v.sku) : null)
        .filter((s) => s && s !== String(productId));
      if (subPids.length) {
        const subMap = await fetchVariantInsightsConcurrent(subPids, 2, 200);
        productData.variants.forEach((v) => {
          if (!v || !v.sku) return;
          const sku = String(v.sku);
          if (sku === String(productId)) {
            v.ozonAttributes = productData.ozonAttributes || null;
            v.weight = productData.weight || null;
            v.depth = productData.length || null;
            v.width = productData.width || null;
            v.height = productData.height || null;
          } else if (subMap[sku] && subMap[sku].attributes) {
            v.ozonAttributes = subMap[sku].attributes;
            v.weight = subMap[sku].weight;
            v.depth = subMap[sku].depth;
            v.width = subMap[sku].width;
            v.height = subMap[sku].height;
            if (subMap[sku].manufacturer) v.manufacturerName = subMap[sku].manufacturer;
            if (subMap[sku].brand) v.brandName = subMap[sku].brand;
          } else {
            v._attrMissing = (subMap[sku] && subMap[sku].error) || "no insights";
          }
        });
      }
    }
  } catch (e) {
    productData._attrWarning = normalizeErrorMessage(e).slice(0, 200);
  }
  // M39：Ozon 复制跟卖自动把竞品主视频经本机已登录卖家后台转存为本店铺官方临时 MP4，失败则保留原链接交给 ERP 服务端兜底
  try {
    const dvu = globalThis.SS_ERP_DIRECT_VIDEO_UPLOAD;
    if (dvu && typeof dvu.reuploadOzonCompetitorVideo === "function") {
      await dvu.reuploadOzonCompetitorVideo(productData, { companyId: sellerCompanyId || "" });
    }
  } catch (e) {}
  return productData;
}

async function buildOzonWorkbenchPublishRows(productIds, options = {}) {
  const inputs = normalizeOzonCollectionInputs(productIds, options.productUrls);
  const fallbackRows = Array.isArray(options.rows) ? options.rows : [];
  const rowBySku = new Map(fallbackRows.map((row) => [String(row && row.sku || "").trim(), row]));
  if (!inputs.length) return fallbackRows;

  const collectPolicy = resolveOzonCollectionPolicy({ mode: "complete" });
  const collectionRunOptions = {
    ...collectPolicy,
    fetchVariantDescriptionDetails: options.fetchVariantDescriptionDetails === true,
  };
  const productTimeoutMs = Number(options.productTimeoutMs) || 45 * 1000;
  const variantTimeoutMs = Number(options.variantTimeoutMs) || 45 * 1000;
  let sellerCompanyId = null;
  try { sellerCompanyId = await getSellerCompanyId(); } catch (e) {}

  const out = [];
  const errors = [];
  for (let i = 0; i < inputs.length; i++) {
    const pid = inputs[i].productId;
    const sourceUrl = inputs[i].sourceUrl;
    const fallbackRow = rowBySku.get(String(pid)) || { sku: String(pid), sourceUrl };
    try {
      const r = await withTimeout(fetchOzonProductViaTab(pid, sourceUrl, collectionRunOptions), productTimeoutMs);
      if (!r || !r.ok) throw new Error(r && r.error || "OZON 公开数据获取失败");
      const productData = r.data || {};
      await withTimeout(completeOzonProductVariantsForCollection(productData, pid, collectionRunOptions), variantTimeoutMs);
      await enrichOzonWorkbenchPublishProductData(productData, pid, sellerCompanyId, collectPolicy);
      if (Array.isArray(productData.variants) && productData.variants.length > 0) {
        productData.variants = sanitizeCollectedOzonVariantAttrs(productData.variants);
      }
      out.push(mapOzonProductToWorkbenchPublishRow(productData, fallbackRow, pid, sourceUrl));
    } catch (error) {
      const message = normalizeErrorMessage(error).slice(0, 200);
      errors.push({ productId: pid, error: message });
      out.push({ ...fallbackRow, sku: String(pid), sourceUrl: sourceUrl || fallbackRow.sourceUrl, publishDataWarning: message });
    }
    if (i < inputs.length - 1) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return out.map((row) => row && row.sku ? row : null).filter(Boolean);
}

async function buildOzonWorkbenchPublishPayload(productIds, options = {}) {
  const sourceSkus = Array.isArray(productIds)
    ? productIds.map((sku) => String(sku || "").trim()).filter(Boolean)
    : [];
  const rows = await buildOzonWorkbenchPublishRows(productIds, options);
  const productUrls = Array.isArray(options.productUrls)
    ? options.productUrls.map((url) => String(url || "").trim())
    : [];
  const publish = {
    publishMode: options.publishMode === "follow" ? "follow" : "clone",
    followBrand: options.followBrand === true,
    markupPct: Number(options.markupPct) || 0,
    randomOfferId: options.randomOfferId !== false,
    costs: options.costs && typeof options.costs === "object" ? options.costs : undefined,
    prices: options.prices && typeof options.prices === "object" ? options.prices : undefined,
    fxRate: Number(options.fxRate) || undefined,
    commissionRate: Number(options.commissionRate) || undefined,
    logisticsFeeCny: Number(options.logisticsFeeCny) || undefined,
    categoryId: options.categoryId ? Number(options.categoryId) : undefined,
    typeId: options.typeId ? Number(options.typeId) : undefined,
  };
  return {
    shopId: String(options.shopId || "").trim(),
    entry: options.entry || "extension-workbench",
    mode: publish.publishMode,
    sourceSkus,
    productUrls,
    rows,
    itemCount: sourceSkus.length,
    watermark: options.watermark || null,
    publish,
  };
}

function buildOzonWorkbenchInitialPublishPayload(productIds, options = {}) {
  const sourceSkus = Array.isArray(productIds)
    ? productIds.map((sku) => String(sku || "").trim()).filter(Boolean)
    : [];
  const productUrls = Array.isArray(options.productUrls)
    ? options.productUrls.map((url) => String(url || "").trim())
    : [];
  const publish = {
    publishMode: options.publishMode === "follow" ? "follow" : "clone",
    followBrand: options.followBrand === true,
    markupPct: Number(options.markupPct) || 0,
    randomOfferId: options.randomOfferId !== false,
    costs: options.costs && typeof options.costs === "object" ? options.costs : undefined,
    prices: options.prices && typeof options.prices === "object" ? options.prices : undefined,
    fxRate: Number(options.fxRate) || undefined,
    commissionRate: Number(options.commissionRate) || undefined,
    logisticsFeeCny: Number(options.logisticsFeeCny) || undefined,
    categoryId: options.categoryId ? Number(options.categoryId) : undefined,
    typeId: options.typeId ? Number(options.typeId) : undefined,
  };
  return {
    shopId: String(options.shopId || "").trim(),
    entry: options.entry || "extension-workbench",
    mode: publish.publishMode,
    sourceSkus,
    productUrls,
    rows: [],
    itemCount: sourceSkus.length,
    watermark: options.watermark || null,
    publish,
    deferStart: true,
  };
}

async function patchOzonWorkbenchPublishJob(conn, jobId, body) {
  const deviceApi = globalThis.SS_ERP_EXTENSION_DEVICE_ONE_CLICK;
  if (!deviceApi || typeof deviceApi.patch !== "function") {
    throw new Error("设备上架通道未加载，请重新加载扩展");
  }
  const reconcileUnknownOutcome = async (error) => {
    let observed = null;
    if (typeof deviceApi.read === "function") {
      try { observed = await deviceApi.read(jobId); } catch (_readError) {}
    }
    const receipt = observed && observed.ok === true && observed.data && typeof observed.data === "object"
      ? observed.data
      : null;
    const requestedRows = body && body.payload && Array.isArray(body.payload.rows)
      ? body.payload.rows
      : [];
    const canonicalJson = (value) => {
      if (value === null || typeof value !== "object") return JSON.stringify(value);
      if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
      return `{${Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
        .join(",")}}`;
    };
    const hashRow = async (row) => {
      const digest = new Uint8Array(await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(canonicalJson(row)),
      ));
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    };
    const acceptedRowHashes = receipt && receipt.acceptedRowHashes
      && typeof receipt.acceptedRowHashes === "object" && !Array.isArray(receipt.acceptedRowHashes)
      ? receipt.acceptedRowHashes
      : {};
    const requestedRowHashes = await Promise.all(requestedRows.map(async (row) => ({
      sku: String(row && (row.sku || row.productId) || "").trim(),
      hash: await hashRow(JSON.parse(JSON.stringify(row))),
    })));
    const handoff = receipt && receipt.handoff;
    const completionRequested = Boolean(body && body.payload
      && body.payload.browserPayloadReady === true
      && body.payload.browserPayloadComplete === true);
    if ((completionRequested && isOzonWorkbenchReviewHandoff(handoff))
      || (requestedRowHashes.length > 0 && requestedRowHashes.every((entry) => (
        entry.sku && acceptedRowHashes[entry.sku] === entry.hash
      )))) {
      return { ok: true, data: receipt, reconciled: true };
    }
    throw Object.assign(
      new Error("ERP 是否已接收本次商品数据暂无法确认；已停止自动重放，请在 ERP 上架日志核对任务"),
      {
        code: "browser_payload_outcome_unknown",
        errorCode: "browser_payload_outcome_unknown",
        outcome: "UNKNOWN_OUTCOME",
        automaticRetryAllowed: false,
        terminal: true,
        cause: error,
      },
    );
  };
  let result;
  try {
    result = await deviceApi.patch(jobId, body);
  } catch (error) {
    if (!error || error.automaticRetryAllowed !== false) throw error;
    return reconcileUnknownOutcome(error);
  }
  if (!result || result.ok !== true) {
    if (result && result.automaticRetryAllowed === false) {
      return reconcileUnknownOutcome(result);
    }
    throw Object.assign(new Error(result && result.error || "更新上架日志失败"), {
      code: result && result.errorCode || "device_publish_update_failed",
      errorCode: result && result.errorCode || "device_publish_update_failed",
      terminal: result && result.terminal === true,
    });
  }
  return result;
}

async function streamOzonWorkbenchPublishRowsToJob(conn, jobId, productIds, options = {}) {
  const inputs = normalizeOzonCollectionInputs(productIds, options.productUrls);
  const fallbackRows = Array.isArray(options.rows) ? options.rows : [];
  const rowBySku = new Map(fallbackRows.map((row) => [String(row && row.sku || "").trim(), row]));
  const collectPolicy = resolveOzonCollectionPolicy({ mode: "complete" });
  const collectionRunOptions = {
    ...collectPolicy,
    fetchVariantDescriptionDetails: options.fetchVariantDescriptionDetails === true,
  };
  const productTimeoutMs = Number(options.productTimeoutMs) || 45 * 1000;
  const variantTimeoutMs = Number(options.variantTimeoutMs) || 45 * 1000;
  let sellerCompanyId = null;
  try { sellerCompanyId = await getSellerCompanyId(); } catch (e) {}

  const rows = [];
  const errors = [];
  const streamRows = inputs.length
    ? inputs
    : fallbackRows.map((row) => ({
      productId: String(row && (row.sku || row.productId) || "").trim(),
      sourceUrl: row && row.sourceUrl ? String(row.sourceUrl) : null,
      fallbackOnly: true,
    })).filter((input) => input.productId);

  for (let i = 0; i < streamRows.length; i++) {
    const pid = streamRows[i].productId;
    const sourceUrl = streamRows[i].sourceUrl;
    const fallbackRow = rowBySku.get(String(pid)) || { sku: String(pid), sourceUrl };
    let row = null;
    if (streamRows[i].fallbackOnly) {
      row = { ...fallbackRow, sku: String(pid), sourceUrl: sourceUrl || fallbackRow.sourceUrl };
    } else {
      try {
        const r = await withTimeout(fetchOzonProductViaTab(pid, sourceUrl, collectionRunOptions), productTimeoutMs);
        if (!r || !r.ok) throw new Error(r && r.error || "OZON 公开数据获取失败");
        const productData = r.data || {};
        await withTimeout(completeOzonProductVariantsForCollection(productData, pid, collectionRunOptions), variantTimeoutMs);
        await enrichOzonWorkbenchPublishProductData(productData, pid, sellerCompanyId, collectPolicy);
        if (Array.isArray(productData.variants) && productData.variants.length > 0) {
          productData.variants = sanitizeCollectedOzonVariantAttrs(productData.variants);
        }
        row = mapOzonProductToWorkbenchPublishRow(productData, fallbackRow, pid, sourceUrl);
      } catch (error) {
        const message = normalizeErrorMessage(error).slice(0, 200);
        errors.push({ productId: pid, error: message });
        row = { ...fallbackRow, sku: String(pid), sourceUrl: sourceUrl || fallbackRow.sourceUrl, publishDataWarning: message };
      }
    }

    if (row && row.sku) {
      await patchOzonWorkbenchPublishJob(conn, jobId, {
        status: "RUNNING",
        payload: {
          stage: "collecting",
          browserPayloadBatch: true,
          browserPayloadReady: false,
          rows: [row],
          browserPayloadBatchAt: new Date().toISOString(),
        },
      });
      rows.push(row);
    }
    if (i < streamRows.length - 1) await new Promise((resolve) => setTimeout(resolve, 300));
  }

  return { ok: true, count: rows.length, errors };
}

async function markOzonWorkbenchPublishJobFailed(conn, jobId, error) {
  try {
    await patchOzonWorkbenchPublishJob(conn, jobId, {
      status: "FAILED",
      errorMessage: "浏览器补全商品数据失败: " + normalizeErrorMessage(error).slice(0, 260),
      payload: {
        stage: "collect_failed",
        browserPayloadReady: false,
      },
    });
  } catch (patchError) {
    console.warn("[SS ERP] mark Ozon one-click listing job failed:", normalizeErrorMessage(patchError));
  }
}

async function completeOzonWorkbenchPublishJobPayload(conn, jobId, productIds, options = {}, lifecycle = {}) {
  try {
    const streamResult = await streamOzonWorkbenchPublishRowsToJob(conn, jobId, productIds, options);
    const completion = await patchOzonWorkbenchPublishJob(conn, jobId, {
      status: "RUNNING",
      payload: {
        stage: "submitted",
        browserPayloadReady: true,
        browserPayloadComplete: true,
        browserPayloadReadyAt: new Date().toISOString(),
        browserPayloadStream: {
          count: streamResult.count,
          errors: streamResult.errors,
        },
      },
    });
    const handoff = completion && completion.data && completion.data.handoff;
    if (!isOzonWorkbenchReviewHandoff(handoff)) {
      throw Object.assign(new Error("ERP 未返回完整的可审核草稿交接"), {
        errorCode: "browser_one_click_handoff_invalid",
        terminal: true,
      });
    }
    return { ok: true, count: streamResult.count, errors: streamResult.errors, handoff };
  } catch (error) {
    if (lifecycle && lifecycle.keepQueued === true) {
      let completionError = error;
      if (!isOzonWorkbenchPublishPayloadTerminalError(completionError)) {
        try {
          await patchOzonWorkbenchPublishJob(conn, jobId, {
            status: "RUNNING",
            errorMessage: "浏览器补全商品数据暂时中断，扩展会自动重试: " + normalizeErrorMessage(completionError).slice(0, 220),
            payload: {
              stage: "collecting",
              browserPayloadReady: false,
              browserPayloadRetrying: true,
              browserPayloadRetryAt: new Date().toISOString(),
              browserPayloadLastError: normalizeErrorMessage(completionError).slice(0, 260),
            },
          });
        } catch (patchError) {
          console.warn("[SS ERP] record Ozon one-click listing payload retry:", normalizeErrorMessage(patchError));
          if (isOzonWorkbenchPublishPayloadTerminalError(patchError)) completionError = patchError;
        }
      }
      return {
        ok: false,
        error: normalizeErrorMessage(completionError),
        errorCode: normalizeErrorCode(completionError),
        terminal: isOzonWorkbenchPublishPayloadTerminalError(completionError),
      };
    }
    await markOzonWorkbenchPublishJobFailed(conn, jobId, error);
    return {
      ok: false,
      error: normalizeErrorMessage(error),
      errorCode: normalizeErrorCode(error),
    };
  }
}

async function ensureOzonWorkbenchPublishCookieSynced(shopId, options = {}) {
  const syncFn = typeof globalThis.syncOzonCookieToShopForSync === "function"
    ? globalThis.syncOzonCookieToShopForSync
    : (typeof syncOzonCookieToShopForSync === "function" ? syncOzonCookieToShopForSync : null);
  if (typeof syncFn !== "function") {
    throw new Error("Ozon Cookie 自动同步组件未加载，请刷新扩展后重试");
  }
  try {
    return await syncFn(shopId, {
      companyId: options.companyId,
      useStoredCompanyId: true,
    });
  } catch (error) {
    throw new Error("上架前同步 Ozon Cookie/company_id 失败：" + normalizeErrorMessage(error));
  }
}

async function createOzonWorkbenchPublishJob(productIds, options = {}) {
  const shopId = String(options.shopId || "").trim();
  if (!shopId) return { ok: false, error: "请选择目标店铺" };
  await ensureOzonWorkbenchPublishCookieSynced(shopId, options);
  const intent = await loadOrCreateOzonWorkbenchPublishIntent(productIds, { ...options, shopId });
  const payload = {
    ...buildOzonWorkbenchInitialPublishPayload(productIds, options),
    clientRequestId: intent.clientRequestId,
  };
  const deviceApi = globalThis.SS_ERP_EXTENSION_DEVICE_ONE_CLICK;
  if (!deviceApi || typeof deviceApi.create !== "function") {
    await clearOzonWorkbenchPublishIntent(intent);
    return { ok: false, error: "设备上架通道未加载，请重新加载扩展" };
  }
  let parsed;
  try {
    parsed = await deviceApi.create(payload);
  } catch (error) {
    if (!retainOzonWorkbenchPublishIntentAfterCreateFailure(error)) {
      await clearOzonWorkbenchPublishIntent(intent);
    }
    return {
      ok: false,
      errorCode: error && (error.errorCode || error.code) || "device_create_outcome_unknown",
      error: normalizeErrorMessage(error) || "创建上架日志结果未知；请在 ERP 上架日志核对任务",
      outcome: error && error.outcome,
      requestDispatched: error && error.requestDispatched,
      automaticRetryAllowed: error && error.automaticRetryAllowed,
      clientRequestId: intent.clientRequestId,
    };
  }
  if (!parsed || parsed.ok !== true) {
    if (!retainOzonWorkbenchPublishIntentAfterCreateFailure(parsed)) {
      await clearOzonWorkbenchPublishIntent(intent);
    }
    return {
      ok: false,
      errorCode: parsed && parsed.errorCode,
      error: parsed && parsed.error || "创建上架日志失败",
      outcome: parsed && parsed.outcome,
      requestDispatched: parsed && parsed.requestDispatched,
      automaticRetryAllowed: parsed && parsed.automaticRetryAllowed,
      clientRequestId: intent.clientRequestId,
    };
  }
  const jobId = parsed.data && parsed.data.jobId ? String(parsed.data.jobId) : "";
  if (!jobId) {
    return {
      ok: false,
      error: "创建上架日志失败：ERP 未返回任务ID",
      errorCode: "device_create_receipt_invalid",
      clientRequestId: intent.clientRequestId,
    };
  }
  await upsertOzonWorkbenchPublishPayloadJob({ jobId, productIds, options });
  await clearOzonWorkbenchPublishIntent(intent);
  void flushOzonWorkbenchPublishPayloadQueue().catch(() => {});
  return {
    ok: true,
    jobId,
    data: {
      ...(parsed.data || {}),
      queued: true,
      count: Array.isArray(productIds) ? productIds.length : 0,
    },
    msg: parsed.msg || "采集任务已创建，浏览器正在补全商品数据；完成后请在 ERP 上架日志审核草稿",
  };
}

async function submitOzonWorkbenchPublishJob(productIds, options = {}) {
  if (!Array.isArray(productIds) || !productIds.length) {
    return { ok: false, error: "请选择要上架的 SKU" };
  }
  const shopId = String(options.shopId || "").trim();
  if (!shopId) return { ok: false, error: "请选择目标店铺" };

  const job = await createOzonWorkbenchPublishJob(productIds, options);
  if (!job.ok) return job;

  return {
    ok: true,
    jobId: job.jobId,
    msg: job.msg || "采集任务已创建，浏览器正在补全商品数据；完成后请在 ERP 上架日志审核草稿",
    data: {
      jobId: job.jobId,
      queued: true,
      count: productIds.length,
      ...(job.data && job.data.handoff ? { handoff: job.data.handoff } : {}),
    },
  };
}

async function getWatermarkTemplates(shopId) {
  try {
    const deviceApi = globalThis.SS_ERP_EXTENSION_DEVICE_ONE_CLICK;
    if (!deviceApi || typeof deviceApi.watermarks !== "function") {
      return { ok: false, error: "设备水印通道未加载，请重新加载扩展" };
    }
    return await deviceApi.watermarks(shopId);
  } catch (e) {
    return { ok: false, error: "获取水印模板失败: " + (e && e.message ? e.message : String(e)) };
  }
}

async function requestProductSelectionRuleCenter(path, options = {}) {
  const conn = await getStoredErpConnection();
  if (!conn.baseUrl || !conn.token) return { ok: false, error: "请先配置 ERP 连接" };
  const method = options.method || "GET";
  const response = await fetch(conn.baseUrl + "/api/extension-config/product-selection/rules" + (path || ""), {
    method: method,
    headers: {
      "Content-Type": "application/json;charset=utf-8",
      "Authorization": "Bearer " + conn.token,
    },
    body: options.body == null || method === "GET" ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let parsed = {};
  try { parsed = JSON.parse(text); } catch (e) {}
  if (!response.ok || parsed.code === 0) {
    return { ok: false, error: parsed.msg || ("ERP 选品规则请求失败: HTTP " + response.status + " " + text.slice(0, 200)), data: parsed };
  }
  return { ok: true, data: parsed.data || parsed };
}

async function listProductSelectionRules() {
  const device = globalThis.SS_ERP_EXTENSION_DEVICE_PRODUCT_SELECTION;
  if (device && typeof device.list === "function") {
    const paired = await Promise.resolve(typeof device.status === "function" ? device.status() : null).catch(() => null);
    if (paired && paired.ok === true) return await device.list();
    if (paired && paired.legacyFallbackAllowed !== true) {
      return { ok: false, error: paired.error || "设备授权不可用", errorCode: paired.errorCode };
    }
  }
  return await requestProductSelectionRuleCenter("", { method: "GET" });
}

async function saveProductSelectionRule(rule) {
  const device = globalThis.SS_ERP_EXTENSION_DEVICE_PRODUCT_SELECTION;
  if (device && typeof device.save === "function") {
    const paired = await Promise.resolve(typeof device.status === "function" ? device.status() : null).catch(() => null);
    if (paired && paired.ok === true) return await device.save(rule);
    if (paired && paired.legacyFallbackAllowed !== true) {
      return { ok: false, error: paired.error || "设备授权不可用", errorCode: paired.errorCode };
    }
  }
  return await requestProductSelectionRuleCenter("", { method: "POST", body: rule || {} });
}

async function toggleProductSelectionRule(ruleId, enabled) {
  const id = String(ruleId || "").trim();
  if (!id) return { ok: false, error: "缺少规则 ID" };
  const device = globalThis.SS_ERP_EXTENSION_DEVICE_PRODUCT_SELECTION;
  if (device && typeof device.toggle === "function") {
    const paired = await Promise.resolve(typeof device.status === "function" ? device.status() : null).catch(() => null);
    if (paired && paired.ok === true) return await device.toggle(id, enabled);
    if (paired && paired.legacyFallbackAllowed !== true) {
      return { ok: false, error: paired.error || "设备授权不可用", errorCode: paired.errorCode };
    }
  }
  return await requestProductSelectionRuleCenter("/" + encodeURIComponent(id) + "/toggle", {
    method: "POST",
    body: enabled == null ? {} : { enabled: enabled === true },
  });
}

async function deleteProductSelectionRule(ruleId) {
  const id = String(ruleId || "").trim();
  if (!id) return { ok: false, error: "缺少规则 ID" };
  const device = globalThis.SS_ERP_EXTENSION_DEVICE_PRODUCT_SELECTION;
  if (device && typeof device.delete === "function") {
    const paired = await Promise.resolve(typeof device.status === "function" ? device.status() : null).catch(() => null);
    if (paired && paired.ok === true) return await device.delete(id);
    if (paired && paired.legacyFallbackAllowed !== true) {
      return { ok: false, error: paired.error || "设备授权不可用", errorCode: paired.errorCode };
    }
  }
  return await requestProductSelectionRuleCenter("/" + encodeURIComponent(id), { method: "DELETE" });
}

async function requestProductSelectionPool(path, options = {}) {
  const conn = await getStoredErpConnection();
  if (!conn.baseUrl || !conn.token) return { ok: false, error: "请先配置 ERP 连接" };
  const method = options.method || "GET";
  const response = await fetch(conn.baseUrl + "/api/extension-config/product-selection/pool" + (path || ""), {
    method: method,
    headers: {
      "Content-Type": "application/json;charset=utf-8",
      "Authorization": "Bearer " + conn.token,
    },
    body: options.body == null || method === "GET" ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let parsed = {};
  try { parsed = JSON.parse(text); } catch (e) {}
  if (!response.ok || parsed.code === 0) {
    return { ok: false, error: parsed.msg || ("ERP 选品池请求失败: HTTP " + response.status + " " + text.slice(0, 200)), data: parsed };
  }
  return { ok: true, data: parsed.data || parsed };
}

async function upsertProductSelectionPoolItem(item) {
  return await requestProductSelectionPool("/items", { method: "POST", body: item || {} });
}

async function getProductSelectionPoolStatus(skus, platform) {
  const ids = Array.isArray(skus) ? skus.map(function (sku) { return String(sku || "").trim(); }).filter(Boolean) : [];
  if (!ids.length) return { ok: true, data: { skus: [], items: [], itemsBySku: {} } };
  return await requestProductSelectionPool("/status", {
    method: "POST",
    body: { skus: ids.slice(0, 500), platform: platform || "ozon" },
  });
}

function normalizeOzonProductPathForFetch(link, fallbackProductId) {
  const raw = String(link || "").trim();
  let path = "";
  if (raw) {
    try {
      const url = new URL(raw, "https://www.ozon.ru");
      if (/^\/product\//i.test(url.pathname)) {
        path = url.pathname + url.search;
      }
    } catch (e) {}
  }
  if (!path) {
    const pid = normalizeOzonDiscoveryId(fallbackProductId);
    if (!pid) return "";
    path = "/product/" + pid + "/";
  }

  try {
    const url = new URL(path, "https://www.ozon.ru");
    url.searchParams.set("language", "ru");
    return url.pathname + url.search;
  } catch (e) {
    return path.indexOf("?") >= 0 ? path + "&language=ru" : path + "?language=ru";
  }
}

function parseOzonProductIdFromCollectionUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, "https://www.ozon.ru");
    const path = url.pathname || "";
    const slugMatch = path.match(/-(\d{6,})\/?$/);
    if (slugMatch) return slugMatch[1];
    const bareMatch = path.match(/\/product\/(\d{6,})\/?$/);
    if (bareMatch) return bareMatch[1];
  } catch (e) {}
  const looseMatch = raw.split("?")[0].match(/[-/](\d{6,})\/?$/);
  return looseMatch ? looseMatch[1] : "";
}

function normalizeOzonCollectionInputs(productIds, productUrls) {
  const ids = Array.isArray(productIds)
    ? productIds.map((id) => String(id || "").trim())
    : [];
  const urls = Array.isArray(productUrls)
    ? productUrls.map((url) => String(url || "").trim())
    : [];
  const inputs = [];
  const seen = new Set();

  for (let i = 0; i < Math.max(ids.length, urls.length); i++) {
    const url = urls[i] || "";
    const id = normalizeOzonDiscoveryId(ids[i] || parseOzonProductIdFromCollectionUrl(url));
    if (!id || seen.has(id)) continue;
    seen.add(id);
    inputs.push({ productId: id, sourceUrl: url || null });
  }

  return inputs;
}

let ozonLanguageCookieQueue = Promise.resolve();

function withOzonRussianCookies(run) {
  const task = ozonLanguageCookieQueue.then(async () => {
    const saved = await switchOzonLanguageCookies("ru");
    try {
      return await run();
    } finally {
      await restoreOzonLanguageCookies(saved);
    }
  });
  ozonLanguageCookieQueue = task.catch(() => {});
  return task;
}

async function fetchOzonProductViaTab(productId, productPath, options = {}) {
  var guard = globalThis.SS_ERP_OZON_RISK_CONTROL_GUARD || null;
  var storedRisk = guard && chrome.storage && chrome.storage.local
    ? await chrome.storage.local.get(["ozonRiskControlState", "ss-erp:hot-config:v1"]).catch(() => ({}))
    : {};
  var riskState = storedRisk.ozonRiskControlState || null;
  var hotConfig = storedRisk["ss-erp:hot-config:v1"] ? storedRisk["ss-erp:hot-config:v1"].data : null;
  var customKeywords = hotConfig && hotConfig.ozonRiskControl && Array.isArray(hotConfig.ozonRiskControl.blockKeywords)
    ? hotConfig.ozonRiskControl.blockKeywords
    : undefined;

  if (guard && typeof guard.isOzonRiskCircuitOpen === "function" && guard.isOzonRiskCircuitOpen(riskState, Date.now())) {
    return {
      ok: false,
      riskCircuitOpen: true,
      error: "Ozon 12 小时内已触发 15 次风控熔断，已暂停采集以保护账号，请稍后再试",
    };
  }

  var tab = await getOzonPublicTab({
    ozonPublicTab: options && options.ozonPublicTab,
    autoCreate: options && options.autoCreatePublicTab !== false,
  });
  if (!tab || !tab.id) {
    return { ok: false, error: "无法访问 www.ozon.ru 页面，请检查网络或手动打开 www.ozon.ru 后重试" };
  }
  var collectPolicy = resolveOzonCollectionPolicy(options);

  try {
    var result = await withOzonRussianCookies(() => doFetchOzonProductViaTab(tab, productId, productPath, {
      fetchDescriptionDetails: !!collectPolicy.fetchDescriptionDetails,
    }));

    if (guard && result && result.ok) {
      if (riskState && Number(riskState.recoverAttempts) > 0) {
        var resetState = guard.resetOzonRiskControlRecover(riskState, Date.now());
        await chrome.storage.local.set({ ozonRiskControlState: resetState }).catch(() => {});
        await guard.clearOzonRecoveryRules().catch(() => {});
      }
      return result;
    }

    if (guard && result && !result.ok) {
      var sampleText = [result.error || "", result.riskSample || "", result.pageTitle || ""].join("\n");
      var signal = typeof guard.detectOzonRiskControlSignal === "function"
        ? guard.detectOzonRiskControlSignal(sampleText, customKeywords)
        : { blocked: false, reason: "" };
      var isHttpRisk = result.httpStatus === 403 || result.httpStatus === 429 || /\bHTTP (?:403|429)\b/.test(sampleText);
      if (signal.blocked || isHttpRisk) {
        var nextRiskState = guard.recordOzonRiskControlHit(riskState, Date.now());
        await chrome.storage.local.set({ ozonRiskControlState: nextRiskState }).catch(() => {});
        if (guard.isOzonRiskCircuitOpen(nextRiskState, Date.now())) {
          return {
            ok: false,
            riskCircuitOpen: true,
            error: "Ozon 12 小时内已累计触发 15 次风控熔断，已自动停止采集，请稍后再试",
          };
        }
        if (guard.shouldApplyTempUaRecovery(nextRiskState)) {
          await guard.activateTempRecoveryUaRule(nextRiskState.recoverAttempts, hotConfig).catch(() => false);
        }
        if (options.waitForRiskClear !== false && typeof guard.waitForRiskControlClear === "function") {
          var waitRes = await guard.waitForRiskControlClear(tab.id, {
            timeoutMs: Number(options.riskWaitTimeoutMs) || 120000,
            customKeywords: customKeywords,
          });
          if (waitRes && waitRes.cleared) {
            var retryResult = await withOzonRussianCookies(() => doFetchOzonProductViaTab(tab, productId, productPath, {
              fetchDescriptionDetails: !!collectPolicy.fetchDescriptionDetails,
            }));
            if (retryResult && retryResult.ok) {
              var clearedState = guard.resetOzonRiskControlRecover(nextRiskState, Date.now());
              await chrome.storage.local.set({ ozonRiskControlState: clearedState }).catch(() => {});
              await guard.clearOzonRecoveryRules().catch(() => {});
            }
            return retryResult;
          }
        }
      }
    }

    return result;
  } finally {
    if (tab.__ssErpAutoCreated && !(options && options.ozonPublicTab)) {
      chrome.tabs.remove(tab.id).catch(() => {});
    }
  }
}

async function switchOzonLanguageCookies(targetLang) {
  var saved = [];
  try {
    var all = await chrome.cookies.getAll({ domain: ".ozon.ru" });
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      var nameLower = c.name.toLowerCase();
      // 命中 language / locale / lang / abt_data 等可能影响语言/地区的 cookie
      var hitLanguage = nameLower.indexOf("language") >= 0 || nameLower.indexOf("locale") >= 0 || (nameLower === "lang");
      if (!hitLanguage) continue;
      saved.push({ url: cookieUrl(c), name: c.name, original: c });
      try {
        await chrome.cookies.set({
          url: cookieUrl(c),
          name: c.name,
          value: targetLang,
          domain: c.domain,
          path: c.path,
          secure: c.secure,
          httpOnly: c.httpOnly,
          sameSite: c.sameSite,
          expirationDate: c.expirationDate,
          storeId: c.storeId,
        });
      } catch (e) {
        console.warn("[lang-cookie] set failed:", c.name, e.message);
      }
    }
  } catch (e) {
    console.warn("[lang-cookie] enumerate failed:", e.message);
  }
  return saved;
}

async function restoreOzonLanguageCookies(saved) {
  for (var i = 0; i < saved.length; i++) {
    var c = saved[i].original;
    try {
      await chrome.cookies.set({
        url: saved[i].url,
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        secure: c.secure,
        httpOnly: c.httpOnly,
        sameSite: c.sameSite,
        expirationDate: c.expirationDate,
        storeId: c.storeId,
      });
    } catch (e) {
      console.warn("[lang-cookie] restore failed:", c.name, e.message);
    }
  }
}

function cookieUrl(c) {
  var protocol = c.secure ? "https://" : "http://";
  var host = c.domain.replace(/^\./, "");
  return protocol + host + c.path;
}

async function doFetchOzonProductViaTab(tab, productId, productPath, options = {}) {
  var fetchOptions = {
    fetchDescriptionDetails: options && options.fetchDescriptionDetails !== false,
  };
  var results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "MAIN",
    args: [String(productId), String(productPath || ""), fetchOptions],
    func: async (pid, requestedPath, fetchOptions) => {
      var shouldFetchDescriptionDetails = !fetchOptions || fetchOptions.fetchDescriptionDetails !== false;
      var priceCurrency = globalThis.SS_ERP_PRICE_CURRENCY || {};
      var parsePriceWithCurrency = priceCurrency.parsePriceWithCurrency || function (text, fallback) {
        return {
          price: text ? String(text).replace(/[^\d.,]/g, "").replace(",", ".") : null,
          currency: fallback || null
        };
      };
      var detectCurrencyFromText = priceCurrency.detectCurrencyFromText || function (text, fallback) {
        var raw = text == null ? "" : String(text);
        if (raw.indexOf("¥") >= 0 || raw.indexOf("￥") >= 0 || /\b(?:CNY|RMB)\b/i.test(raw)) return "CNY";
        if (raw.indexOf("₽") >= 0 || /\bRUB\b/i.test(raw)) return "RUB";
        if (raw.indexOf("₸") >= 0 || /\bKZT\b/i.test(raw)) return "KZT";
        if (/\bBYN\b/i.test(raw)) return "BYN";
        return fallback || null;
      };
      var fallbackCurrencyByHost = priceCurrency.fallbackCurrencyByHost || function (host) {
        var value = String(host || "").toLowerCase();
        if (value.indexOf("ozon.kz") >= 0) return "KZT";
        if (value.indexOf("ozon.by") >= 0) return "BYN";
        return "RUB";
      };
      function isHttpUrl(value) {
        return /^https?:\/\//i.test(String(value || "").trim());
      }
      function isVideoUrl(value) {
        var text = String(value || "").trim();
        return isHttpUrl(text) && (/\.(?:mp4|m3u8|webm|mov)(?:[?#].*)?$/i.test(text) || /(?:stream|playlist)/i.test(text));
      }
      function pickVideoUrl(obj) {
        var fields = ["videoUrl", "videoURL", "video", "mp4", "hls", "src", "url", "link"];
        for (var i = 0; i < fields.length; i++) {
          var raw = obj && obj[fields[i]];
          if (typeof raw === "string" && isVideoUrl(raw)) return raw.trim();
        }
        return "";
      }
      function pickCoverUrl(obj) {
        var fields = ["coverUrl", "coverURL", "coverImage", "cover", "poster", "preview", "thumbnail", "image", "src"];
        for (var i = 0; i < fields.length; i++) {
          var raw = obj && obj[fields[i]];
          if (typeof raw === "string" && isHttpUrl(raw) && !isVideoUrl(raw)) return raw.trim();
        }
        return "";
      }
      function pickVideoTitle(obj) {
        var raw = obj && (obj.title || obj.name || obj.caption);
        return typeof raw === "string" ? String(raw).replace(/\s+/g, " ").trim().slice(0, 200) : "";
      }
      function addSourceVideo(target, entry) {
        if (!entry || !entry.url || !isHttpUrl(entry.url)) return;
        for (var i = 0; i < target.length; i++) {
          if (target[i].url === entry.url) return;
        }
        var next = { url: entry.url };
        if (entry.coverUrl && isHttpUrl(entry.coverUrl)) next.coverUrl = entry.coverUrl;
        if (entry.title) next.title = entry.title;
        target.push(next);
      }
      function visitVideoValue(value, target, seen, depth) {
        if (value == null || depth > 8 || target.length >= 10) return;
        if (typeof value !== "object") return;
        if (seen.indexOf(value) >= 0) return;
        seen.push(value);
        if (Array.isArray(value)) {
          for (var i = 0; i < value.length; i++) visitVideoValue(value[i], target, seen, depth + 1);
          return;
        }
        var url = pickVideoUrl(value);
        if (url) addSourceVideo(target, { url: url, coverUrl: pickCoverUrl(value), title: pickVideoTitle(value) });
        var keys = Object.keys(value);
        for (var k = 0; k < keys.length; k++) visitVideoValue(value[keys[k]], target, seen, depth + 1);
      }
      function extractSourceVideosFromWidget(key, state, target) {
        if (!state || typeof state !== "object") return;
        if (!/(video|видео|gallery|media|rich)/i.test(key)) return;
        visitVideoValue(state, target, [], 0);
      }
      function normalizeRichDescriptionText(value) {
        return String(value || "")
          .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
          .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
          .replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/gi, " ")
          .replace(/&amp;/gi, "&")
          .replace(/&lt;/gi, "<")
          .replace(/&gt;/gi, ">")
          .replace(/\r/g, "\n")
          .replace(/[ \t]+/g, " ")
          .replace(/\n\s+/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
      }
      function visitRichDescriptionValue(value, parts, seen, depth) {
        if (value == null || depth > 8) return;
        if (typeof value === "string") {
          var text = normalizeRichDescriptionText(value);
          if (text) parts.push(text);
          return;
        }
        if (typeof value !== "object") return;
        if (seen.indexOf(value) >= 0) return;
        seen.push(value);
        if (Array.isArray(value)) {
          for (var i = 0; i < value.length; i++) visitRichDescriptionValue(value[i], parts, seen, depth + 1);
          return;
        }
        var preferredKeys = ["content", "text", "value", "title", "description", "children", "items", "blocks", "nodes"];
        for (var k = 0; k < preferredKeys.length; k++) {
          var key = preferredKeys[k];
          if (Object.prototype.hasOwnProperty.call(value, key)) {
            visitRichDescriptionValue(value[key], parts, seen, depth + 1);
          }
        }
      }
      function isStructuredRichValue(value, depth) {
        if (value == null || depth > 5) return false;
        if (Array.isArray(value)) {
          for (var i = 0; i < value.length; i++) {
            if (isStructuredRichValue(value[i], depth + 1)) return true;
          }
          return false;
        }
        if (typeof value !== "object") return false;
        var keys = Object.keys(value);
        for (var k = 0; k < keys.length; k++) {
          var key = keys[k];
          if (/^(?:richannotationjson|richannotation|content|blocks|children|items|nodes|widgets|gallery|img|image|picture|text|description|title)$/i.test(key)) {
            return true;
          }
          if (isStructuredRichValue(value[key], depth + 1)) return true;
        }
        return false;
      }
      function pickRichDescriptionJsonCandidate(state) {
        if (!state || typeof state !== "object") return null;
        var objectCandidates = [
          { key: "richAnnotationJson", value: state.richAnnotationJson },
          { key: "richAnnotation", value: state.richAnnotation },
          { key: "content", value: state.content },
          { key: "description", value: state.description },
          { key: "blocks", value: state.blocks },
          { key: "items", value: state.items },
          { key: "children", value: state.children },
          { key: "nodes", value: state.nodes },
          { key: "widgets", value: state.widgets }
        ];
        for (var i = 0; i < objectCandidates.length; i++) {
          var entry = objectCandidates[i];
          var candidate = entry.value;
          if ((candidate && typeof candidate === "object") || Array.isArray(candidate)) {
            if (!isStructuredRichValue(candidate, 0)) continue;
            if (entry.key === "richAnnotationJson" || entry.key === "richAnnotation") return candidate;
            if (Array.isArray(candidate)) {
              var wrapped = {};
              wrapped[entry.key] = candidate;
              return wrapped;
            }
            return candidate;
          }
        }
        return null;
      }
      function extractRichDescriptionPayload(state) {
        if (!state || typeof state !== "object") return { text: "", richJson: null };
        var richJson = pickRichDescriptionJsonCandidate(state);
        var candidates = [state.richAnnotation, state.description, state.text, state.content, state.blocks, richJson];
        var text = "";
        for (var i = 0; i < candidates.length; i++) {
          var parts = [];
          visitRichDescriptionValue(candidates[i], parts, [], 0);
          var next = normalizeRichDescriptionText(parts.join("\n")).slice(0, 5000);
          if (next && next.length > text.length) text = next;
        }
        return { text: text, richJson: richJson };
      }

      function normalizeRequestedProductPath(value, fallbackProductId) {
        var path = "";
        var raw = String(value || "").trim();
        if (raw) {
          try {
            var url = new URL(raw, "https://www.ozon.ru");
            if (/^\/product\//i.test(url.pathname)) path = url.pathname + url.search;
          } catch (e) {}
        }
        if (!path) path = "/product/" + fallbackProductId + "/";
        try {
          var parsed = new URL(path, "https://www.ozon.ru");
          parsed.searchParams.set("language", "ru");
          return parsed.pathname + parsed.search;
        } catch (e) {
          return path.indexOf("?") >= 0 ? path + "&language=ru" : path + "?language=ru";
        }
      }
      function buildDescriptionFetchRequests(fallbackProductId, currentProductPath) {
        var bases = [];
        function addBase(path) {
          path = String(path || "").split("?")[0];
          if (!path || !/^\/product\//i.test(path)) return;
          if (!/\/$/.test(path)) path += "/";
          if (bases.indexOf(path) < 0) bases.push(path);
        }
        addBase(currentProductPath);
        addBase("/product/" + fallbackProductId + "/");
        var out = [];
        for (var i = 0; i < bases.length; i++) {
          var paths = [
            bases[i] + "?layout_container=pdpPage2column&layout_page_index=2&oos_search=false&language=ru",
            bases[i] + "?layout_page_index=2&oos_search=false&language=ru",
            bases[i] + "?layout_container=pdpPage2column&layout_page_index=3&oos_search=false&language=ru"
          ];
          for (var pi = 0; pi < paths.length; pi++) {
            out.push({
              api: "entrypoint",
              path: paths[pi],
              url: "/api/entrypoint-api.bx/page/json/v2?url=" + encodeURIComponent(paths[pi])
            });
            out.push({
              api: "composer",
              path: paths[pi],
              url: "/api/composer-api.bx/page/json/v2?url=" + encodeURIComponent(paths[pi])
            });
          }
        }
        return out;
      }

      // 强制俄语：language=ru 放进内嵌 url，避免被中文 cookie 覆盖
      var productPath = normalizeRequestedProductPath(requestedPath, pid);
      var encodedPath = encodeURIComponent(productPath);
      var primaryUrl = "/api/entrypoint-api.bx/page/json/v2?url=" + encodedPath;
      var fallbackUrl = "/api/composer-api.bx/page/json/v2?url=" + encodedPath;

      async function doFetch(url) {
        var r = await fetch(url, { credentials: "include", headers: { "x-o3-app-name": "dweb_client", "accept": "application/json", "x-o3-language": "ru", "Accept-Language": "ru" } });
        if (!r.ok) {
          var errBody = await r.text().catch(function () { return ""; });
          var err = new Error("HTTP " + r.status);
          err.httpStatus = r.status;
          err.riskSample = String(errBody || "").slice(0, 1200);
          throw err;
        }
        return r.json();
      }

      var data;
      var usedApi = "entrypoint";
      try {
        data = await doFetch(primaryUrl);
      } catch (e1) {
        usedApi = "composer";
        try {
          data = await doFetch(fallbackUrl);
        } catch (e2) {
          return {
            ok: false,
            error: "both APIs failed: " + e1.message + " / " + e2.message,
            httpStatus: e2.httpStatus || e1.httpStatus || 0,
            riskSample: (e2.riskSample || e1.riskSample || "").slice(0, 1200),
            pageTitle: document.title || "",
          };
        }
      }

      var states = data && data.widgetStates;
      if (!states || typeof states !== "object") {
        var fallbackSample = "";
        try { fallbackSample = JSON.stringify(data || {}).slice(0, 1200); } catch (_e) {}
        return {
          ok: false,
          error: "no widgetStates",
          riskSample: fallbackSample,
          pageTitle: document.title || "",
        };
      }

      var widgets = [];
      var rawKeys = Object.keys(states);
      for (var i = 0; i < rawKeys.length; i++) {
        try { widgets.push({ key: rawKeys[i], state: JSON.parse(states[rawKeys[i]]) }); } catch (e) {}
      }

      var title = "";
      var images = [];
      var price = null;
      var oldPrice = null;
      var priceText = null;
      var currency = null;
      var description = "";
      var richDescriptionJson = null;
      var sourceVideos = [];
      var descriptionFetchDiagnostics = {
        enabled: shouldFetchDescriptionDetails,
        attempts: [],
        found: false
      };
      var brand = null;
      var category = null;
      var attributes = [];

      for (var w = 0; w < widgets.length; w++) {
        var k = widgets[w].key;
        var st = widgets[w].state;

        if (!title && /^(webProductHeading|webStickyProducts)/.test(k) && st && typeof st.title === "string") {
          title = st.title;
        }
        if (!title && /^webProduct/.test(k) && st && typeof st.name === "string") {
          title = st.name;
        }

        if (!images.length && /^(webGallery|webProductGallery|gallery)/.test(k) && st) {
          var src = st.images || st.coverImage || st.gallery || st.photos;
          if (Array.isArray(src)) {
            for (var ii = 0; ii < src.length; ii++) {
              var img = src[ii];
              var u = typeof img === "string" ? img : (img && (img.src || img.url || img.originalUrl));
              if (typeof u === "string" && u.indexOf("http") === 0) images.push(u);
            }
          }
        }

        if (!price && /^(webPrice|webSale|price)/.test(k) && st) {
          var rawBlack = st.price || st.finalPrice || st.tradePrice || '';
          var rawGreen = st.cardPrice || '';
          var rp = rawBlack || rawGreen;
          var ro = st.originalPrice || st.priceWithoutDiscount || st.oldPrice;
          var parsedBlack = typeof rawBlack === "string" && rawBlack ? parsePriceWithCurrency(rawBlack, currency || st.currency) : { price: 0, currency: null };
          var parsedGreen = typeof rawGreen === "string" && rawGreen ? parsePriceWithCurrency(rawGreen, currency || st.currency) : { price: 0, currency: null };
          var blackPrice = parsedBlack.price || parsedGreen.price || 0;
          var greenPrice = parsedGreen.price || blackPrice || 0;
          var formulaApi = globalThis.SS_ERP_OZON_PRICING_FORMULA;
          var actualSellPrice = formulaApi && typeof formulaApi.calculateOzonActualPrice === "function"
            ? formulaApi.calculateOzonActualPrice(blackPrice, greenPrice)
            : (blackPrice || greenPrice || 0);
          if (typeof rp === "string" && rp) {
            priceText = rp;
            var parsedPrice = parsePriceWithCurrency(rp, currency || st.currency);
            price = parsedPrice.price || blackPrice || greenPrice;
            currency = parsedPrice.currency || parsedBlack.currency || parsedGreen.currency || currency;
          }
          if (blackPrice > 0) st.__ssErpBlackPrice = blackPrice;
          if (greenPrice > 0) st.__ssErpGreenPrice = greenPrice;
          if (actualSellPrice > 0) st.__ssErpActualSellPrice = actualSellPrice;
          if (typeof ro === "string") {
            var parsedOldPrice = parsePriceWithCurrency(ro, currency || st.currency);
            oldPrice = parsedOldPrice.price;
            currency = currency || parsedOldPrice.currency;
          }
          currency = detectCurrencyFromText(st.disclaimerPriceHeader, currency || st.currency);
          if (Array.isArray(st.disclaimerPriceBodyRs)) {
            for (var dpi = 0; dpi < st.disclaimerPriceBodyRs.length; dpi++) {
              currency = detectCurrencyFromText(st.disclaimerPriceBodyRs[dpi] && st.disclaimerPriceBodyRs[dpi].content, currency);
            }
          }
        }

        if (/^(webDescription|webRichAnnotation|description)/.test(k) && st) {
          var firstDescriptionPayload = extractRichDescriptionPayload(st);
          if (firstDescriptionPayload.text && (!description || firstDescriptionPayload.text.length > description.length)) {
            description = firstDescriptionPayload.text;
          }
          if (!richDescriptionJson && firstDescriptionPayload.richJson) {
            richDescriptionJson = firstDescriptionPayload.richJson;
          }
        }

        extractSourceVideosFromWidget(k, st, sourceVideos);

        if (!category && /^breadCrumbs/.test(k) && st && Array.isArray(st.breadcrumbs) && st.breadcrumbs.length) {
          category = st.breadcrumbs[st.breadcrumbs.length - 1].text || null;
        }

        if (/^(webShortCharacteristics|webCharacteristics|characteristics)/.test(k) && st) {
          var chars = st.characteristics;
          if (Array.isArray(chars)) {
            for (var ci = 0; ci < chars.length; ci++) {
              var ch = chars[ci];
              var nm = "";
              if (ch.title && Array.isArray(ch.title.textRs) && ch.title.textRs.length) {
                nm = ch.title.textRs[0].content || "";
              } else if (typeof ch.title === "string") {
                nm = ch.title;
              } else if (ch.name) {
                nm = ch.name;
              }
              var vl = "";
              if (Array.isArray(ch.values)) {
                var parts = [];
                for (var vi = 0; vi < ch.values.length; vi++) {
                  var v = ch.values[vi];
                  var t = v.text || v.value || "";
                  if (t) parts.push(t.replace(/,\s*$/, ""));
                }
                vl = parts.join(", ");
              }
              if (nm && vl) attributes.push({ name: nm, value: vl });
            }
          }
        }
      }

      if (!title) {
        return { ok: false, error: "title not found (product may not exist)", _rawKeys: rawKeys };
      }

      for (var a = 0; a < attributes.length; a++) {
        if (!brand && /бренд|brand|品牌|Бренд/i.test(attributes[a].name)) {
          brand = attributes[a].value;
        }
      }

      // 占位：扫描 widgetStates 找 model_id + variants 候选 widget（结构未知，dump 候选给后端落库）
      var modelId = null;
      var variants = [];
      var aspectName = null;
      var variantCandidates = [];
      var allWidgetKeys = [];
      // sku → variant 索引，用于跨多个 aspects 合并同一个 SKU 的属性
      var variantSkuIndex = {};
      for (var wi = 0; wi < widgets.length; wi++) {
        var wk = widgets[wi].key;
        var wst = widgets[wi].state;
        allWidgetKeys.push(wk);
        // webAspects = OZON 真实变体维度（颜色/尺码等）
        if (/^webAspects/.test(wk) && wst && Array.isArray(wst.aspects) && wst.aspects.length) {
          // 首个 aspect 用作 modelId 提取 + fallback aspectName
          var firstAspect = wst.aspects[0];
          if (!aspectName) aspectName = firstAspect.aspectName || firstAspect.aspectKey || null;

          // 遍历所有维度（颜色 + 尺码 + 等），按 sku 合并 attrs
          for (var ai = 0; ai < wst.aspects.length; ai++) {
            var asp = wst.aspects[ai];
            var dimName = asp.aspectName || asp.aspectKey || null;
            if (!dimName || !Array.isArray(asp.variants)) continue;
            for (var avi = 0; avi < asp.variants.length; avi++) {
              var av = asp.variants[avi];
              if (!av || !av.sku) continue;
              var skuKey = String(av.sku);
              var avText = av.data && Array.isArray(av.data.textRs) && av.data.textRs[0] ? av.data.textRs[0].content : null;
              var avCover = av.data && av.data.coverImage ? av.data.coverImage : null;
              var avPriceText = av.data && av.data.price ? av.data.price : null;
              var avParsedPrice = parsePriceWithCurrency(avPriceText, currency);
              if (!variantSkuIndex[skuKey]) {
                var variantObj = {
                  sku: skuKey,
                  attrs: {},
                  price: avParsedPrice.price || (typeof av.price === "number" ? av.price : null),
                  priceCurrency: avParsedPrice.currency || currency || null,
                  priceText: avPriceText,
                  ozonInternalPrice: typeof av.price === "number" ? av.price : null,
                  images: avCover ? [avCover] : [],
                  availability: av.availability || null,
                  active: !!av.active,
                  title: av.data && av.data.title ? av.data.title : null,
                  link: av.link || null
                };
                variantSkuIndex[skuKey] = variantObj;
                variants.push(variantObj);
              }
              // 累加当前维度的值（颜色/尺码同时存在时不会互相覆盖）
              variantSkuIndex[skuKey].attrs[dimName] = avText || skuKey;
              // 补全缺失的元数据
              if (avPriceText && !variantSkuIndex[skuKey].priceText) variantSkuIndex[skuKey].priceText = avPriceText;
              if (avParsedPrice.price && !variantSkuIndex[skuKey].price) variantSkuIndex[skuKey].price = avParsedPrice.price;
              if (avParsedPrice.currency && !variantSkuIndex[skuKey].priceCurrency) variantSkuIndex[skuKey].priceCurrency = avParsedPrice.currency;
              if (avCover && !(variantSkuIndex[skuKey].images && variantSkuIndex[skuKey].images.length)) variantSkuIndex[skuKey].images = [avCover];
              if (av.link && !variantSkuIndex[skuKey].link) variantSkuIndex[skuKey].link = av.link;
            }
          }

          if (firstAspect.aspectModalInfo && firstAspect.aspectModalInfo.link) {
            var lm = String(firstAspect.aspectModalInfo.link).match(/from_sku=(\d+)/);
            if (lm) modelId = lm[1];
          }
          if (!modelId) modelId = String(pid);
        }
        if (/aspect|variant|model|sku/i.test(wk) && wst && typeof wst === "object") {
          var preview = "";
          // webAspects 是变体核心数据，需要完整 dump，其他候选只留摘要
          var maxLen = /^webAspects/.test(wk) ? 60000 : 1500;
          try {
            var s = JSON.stringify(wst);
            preview = s.length > maxLen ? s.slice(0, maxLen) + "...[truncated]" : s;
          } catch (e) { preview = String(wst).slice(0, 500); }
          variantCandidates.push({
            key: wk,
            keys: Object.keys(wst).slice(0, 30),
            preview: preview
          });
        }
      }
      // 收集所有 webAspects 下每个 aspect 的 modal 链接（多维度都要拉，去重）
      // 之前只取 aspects[0] 的 modal 导致变体维度遗漏（如颜色 12 个有 modal、尺码 8 个也有 modal）
      var modalLinks = [];
      var seenModalLink = {};
      for (var ww = 0; ww < widgets.length; ww++) {
        var wkk = widgets[ww].key;
        var wstt = widgets[ww].state;
        if (!/^webAspects/.test(wkk) || !wstt || !Array.isArray(wstt.aspects)) continue;
        for (var aspi = 0; aspi < wstt.aspects.length; aspi++) {
          var aspx = wstt.aspects[aspi];
          if (!aspx || !aspx.aspectModalInfo || !aspx.aspectModalInfo.link) continue;
          var lnk = aspx.aspectModalInfo.link;
          if (seenModalLink[lnk]) continue;
          seenModalLink[lnk] = true;
          modalLinks.push({
            link: lnk,
            realCount: parseInt(aspx.aspectModalInfo.realNumberOfVariants, 10) || null,
            fromAspect: aspx.aspectName || aspx.aspectKey || null,
          });
        }
      }
      // 兼容老字段：modalLink/modalRealCount 取首个用于诊断
      var modalLink = modalLinks.length ? modalLinks[0].link : null;
      var modalRealCount = modalLinks.length ? modalLinks[0].realCount : null;
      var modalVariantCount = 0;

      for (var mi = 0; mi < modalLinks.length; mi++) {
        var modalEntry = modalLinks[mi];
        try {
          var modalEncoded = encodeURIComponent(modalEntry.link);
          var modalData = await doFetch("/api/entrypoint-api.bx/page/json/v2?url=" + modalEncoded);
          var modalStates = modalData && modalData.widgetStates;
          if (!modalStates || typeof modalStates !== "object") continue;
          var modalKeys = Object.keys(modalStates);
          for (var mk = 0; mk < modalKeys.length; mk++) {
            var mwk = modalKeys[mk];
            var mwst;
            try { mwst = JSON.parse(modalStates[mwk]); } catch (e) { continue; }
            if (!/aspect/i.test(mwk)) continue;

            // modal 里也可能多维度：遍历所有 aspects；兼容顶层 variants[] 的旧结构
            var mAspectsList = (mwst && Array.isArray(mwst.aspects) && mwst.aspects.length)
              ? mwst.aspects
              : (mwst && Array.isArray(mwst.variants) ? [{ aspectName: modalEntry.fromAspect, variants: mwst.variants }] : null);
            if (!mAspectsList) continue;

            for (var mai = 0; mai < mAspectsList.length; mai++) {
              var mAsp = mAspectsList[mai];
              var mDimName = mAsp.aspectName || mAsp.aspectKey || modalEntry.fromAspect || null;
              var mVList = Array.isArray(mAsp.variants) ? mAsp.variants : null;
              if (!mDimName || !mVList) continue;
              for (var mv = 0; mv < mVList.length; mv++) {
                var mav = mVList[mv];
                if (!mav || !mav.sku) continue;
                var mSku = String(mav.sku);
                var mvText = mav.data && Array.isArray(mav.data.textRs) && mav.data.textRs[0] ? mav.data.textRs[0].content : null;
                var mvCover = mav.data && mav.data.coverImage ? mav.data.coverImage : null;
                var mvPriceText = mav.data && mav.data.price ? mav.data.price : null;
                var mvParsedPrice = parsePriceWithCurrency(mvPriceText, currency);
                if (!variantSkuIndex[mSku]) {
                  var mObj = {
                    sku: mSku,
                    attrs: {},
                    price: mvParsedPrice.price || (typeof mav.price === "number" ? mav.price : null),
                    priceCurrency: mvParsedPrice.currency || currency || null,
                    priceText: mvPriceText,
                    ozonInternalPrice: typeof mav.price === "number" ? mav.price : null,
                    images: mvCover ? [mvCover] : [],
                    availability: mav.availability || null,
                    active: !!mav.active,
                    title: mav.data && mav.data.title ? mav.data.title : null,
                    link: mav.link || null,
                    _fromModal: true
                  };
                  variantSkuIndex[mSku] = mObj;
                  variants.push(mObj);
                  modalVariantCount++;
                }
                // 合并维度值
                variantSkuIndex[mSku].attrs[mDimName] = mvText || mSku;
                if (mvPriceText && !variantSkuIndex[mSku].priceText) variantSkuIndex[mSku].priceText = mvPriceText;
                if (mvParsedPrice.price && !variantSkuIndex[mSku].price) variantSkuIndex[mSku].price = mvParsedPrice.price;
                if (mvParsedPrice.currency && !variantSkuIndex[mSku].priceCurrency) variantSkuIndex[mSku].priceCurrency = mvParsedPrice.currency;
                if (mvCover && !(variantSkuIndex[mSku].images && variantSkuIndex[mSku].images.length)) variantSkuIndex[mSku].images = [mvCover];
                if (mav.link && !variantSkuIndex[mSku].link) variantSkuIndex[mSku].link = mav.link;
              }
            }
          }
        } catch (e) {
          // modal 拉失败不致命，保留 widget 拿到的
        }
      }

      if (shouldFetchDescriptionDetails) try {
        var descriptionRequests = buildDescriptionFetchRequests(pid, productPath);
        var descriptionStates = null;
        for (var dpi = 0; dpi < descriptionRequests.length; dpi++) {
          var requestInfo = descriptionRequests[dpi];
          var attemptTrace = {
            api: requestInfo.api,
            path: String(requestInfo.path || "").slice(0, 260),
            ok: false,
            stateKeyCount: 0,
            descriptionKeyCount: 0
          };
          descriptionFetchDiagnostics.attempts.push(attemptTrace);
          try {
            var descriptionData = await doFetch(requestInfo.url);
            var candidateStates = descriptionData && descriptionData.widgetStates;
            if (candidateStates && typeof candidateStates === "object") {
              var candidateKeys = Object.keys(candidateStates);
              attemptTrace.ok = true;
              attemptTrace.stateKeyCount = candidateKeys.length;
              var descriptionKeysFound = candidateKeys.filter(function (stateKey) {
                return /^(webDescription|webRichAnnotation|description)/.test(stateKey);
              });
              var hasDescriptionState = descriptionKeysFound.length > 0;
              attemptTrace.descriptionKeyCount = descriptionKeysFound.length;
              if (hasDescriptionState) {
                descriptionStates = candidateStates;
                attemptTrace.used = true;
                descriptionFetchDiagnostics.found = true;
                break;
              }
            }
          } catch (e) {
            attemptTrace.error = e && e.message ? e.message.slice(0, 180) : String(e || "").slice(0, 180);
          }
        }
        if (descriptionStates && typeof descriptionStates === "object") {
          var descriptionKeys = Object.keys(descriptionStates);
          for (var dsk = 0; dsk < descriptionKeys.length; dsk++) {
            var dKey = descriptionKeys[dsk];
            var dState;
            try { dState = JSON.parse(descriptionStates[dKey]); } catch (e) { continue; }
            if (/^(webDescription|webRichAnnotation|description)/.test(dKey) && dState) {
              var descriptionPayload = extractRichDescriptionPayload(dState);
              if (descriptionPayload.text && (!description || descriptionPayload.text.length > description.length)) {
                description = descriptionPayload.text;
              }
              if (!richDescriptionJson && descriptionPayload.richJson) {
                richDescriptionJson = descriptionPayload.richJson;
              }
            }
            extractSourceVideosFromWidget(dKey, dState, sourceVideos);
            if (/^(webShortCharacteristics|webCharacteristics|characteristics)/.test(dKey) && dState) {
              var dChars = dState.characteristics;
              if (Array.isArray(dChars)) {
                for (var dci = 0; dci < dChars.length; dci++) {
                  var dCh = dChars[dci];
                  var dNm = "";
                  if (dCh.title && Array.isArray(dCh.title.textRs) && dCh.title.textRs.length) {
                    dNm = dCh.title.textRs[0].content || "";
                  } else if (typeof dCh.title === "string") {
                    dNm = dCh.title;
                  } else if (dCh.name) {
                    dNm = dCh.name;
                  }
                  var dVl = "";
                  if (Array.isArray(dCh.values)) {
                    var dParts = [];
                    for (var dvi = 0; dvi < dCh.values.length; dvi++) {
                      var dVal = dCh.values[dvi];
                      var dText = dVal.text || dVal.value || "";
                      if (dText) dParts.push(dText.replace(/,\s*$/, ""));
                    }
                    dVl = dParts.join(", ");
                  }
                  if (dNm && dVl && !attributes.some(function (attr) { return attr.name === dNm && attr.value === dVl; })) {
                    attributes.push({ name: dNm, value: dVl });
                  }
                }
              }
            }
          }
        }
      } catch (e) {
        descriptionFetchDiagnostics.error = e && e.message ? e.message.slice(0, 180) : String(e || "").slice(0, 180);
        // Description page is optional; keep first-page data if Ozon rejects it.
      }

      var descriptionFetchTrace = descriptionFetchDiagnostics;
      var widgetStatesDump = (variantCandidates.length || descriptionFetchTrace) ? {
        currentProductId: pid,
        modelIdGuess: modelId,
        aspectName: aspectName,
        parsedVariantCount: variants.length,
        modalLink: modalLink,
        modalRealCount: modalRealCount,
        modalAdded: modalVariantCount,
        allWidgetKeys: allWidgetKeys,
        candidates: variantCandidates.slice(0, 20),
        descriptionFetchTrace: descriptionFetchTrace,
        descriptionFetchDiagnostics: descriptionFetchDiagnostics
      } : null;

      return {
        ok: true,
        data: {
          productId: Number(pid),
          title: title,
          publishTitle: title,
          sourceTitleRaw: title,
          sourceLocale: "ru",
          images: images,
          price: price,
          priceText: priceText,
          oldPrice: oldPrice,
          currency: currency || fallbackCurrencyByHost(location.hostname),
          description: typeof description === "string" ? description.slice(0, 5000) : "",
          richDescriptionJson: richDescriptionJson ? JSON.stringify(richDescriptionJson).slice(0, 30000) : null,
          sourceVideos: sourceVideos.length ? sourceVideos : null,
          descriptionFetchDiagnostics: descriptionFetchDiagnostics,
          descriptionFetchTrace: descriptionFetchTrace,
          brand: brand,
          category: category,
          attributes: attributes,
          url: "https://www.ozon.ru" + String(productPath || ("/product/" + pid + "/")).split("?")[0],
          _usedApi: usedApi,
          modelId: modelId,
          variants: variants,
          widgetStatesDump: widgetStatesDump
        }
      };
    }
  });

  var result = results && results[0] ? results[0].result : null;
  if (!result) {
    return { ok: false, error: "脚本未返回结果，请确认 ozon.ru 页面已完全加载" };
  }
  if (result.ok && result.data && Array.isArray(result.data.variants)) {
    result.data.variants = enrichCollectedOzonVariants(result.data.variants);
  }
  return result;
}

async function discoverOzonVariantsRecursively(productData, rootProductId, options = {}) {
  if (!productData || !Array.isArray(productData.variants) || productData.variants.length === 0) {
    return productData;
  }

  const maxPages = Number.isFinite(Number(options.maxPages)) ? Number(options.maxPages) : 120;
  const maxDepth = Number.isFinite(Number(options.maxDepth)) ? Number(options.maxDepth) : 3;
  const delayMs = Number.isFinite(Number(options.delayMs)) ? Number(options.delayMs) : 350;
  const rootSku = normalizeOzonDiscoveryId(rootProductId || productData.productId);
  const visitedSkus = new Set(rootSku ? [rootSku] : []);
  const visitedProductIds = new Set(rootSku ? [rootSku] : []);
  const queuedKeys = new Set();
  const diagnostics = {
    enabled: true,
    rootProductId: String(rootProductId || productData.productId || ""),
    initialVariantCount: productData.variants.length,
    visitedPageCount: 0,
    queuedPageCount: 0,
    addedVariantCount: 0,
    mergedVariantCount: 0,
    finalVariantCount: productData.variants.length,
    maxPages,
    maxDepth,
    maxReached: false,
    variantDescriptionMode: options.fetchVariantDescriptionDetails === true ? "per-variant" : "root-shared",
    errors: [],
  };

  const queue = collectOzonVariantDiscoveryRefs(productData.variants, {
    excludeSkus: rootSku ? [rootSku] : [],
    seenSkus: Array.from(visitedSkus),
    seenProductIds: Array.from(visitedProductIds),
    limit: maxPages,
  }).map((ref) => ({ ...ref, depth: 1 }));

  queue.forEach((ref) => queuedKeys.add(ref.fetchId || ref.sku || ref.productId));
  diagnostics.queuedPageCount = queue.length;

  const tab = await getOzonPublicTab({
    ozonPublicTab: options && options.ozonPublicTab,
    autoCreate: options && options.autoCreatePublicTab !== false,
  });
  if (!tab || !tab.id) {
    diagnostics.errors.push({ error: "无法访问 www.ozon.ru 页面，请检查网络或手动打开 www.ozon.ru 后重试" });
    attachOzonVariantDiscoveryDiagnostics(productData, diagnostics);
    return productData;
  }

  await withOzonRussianCookies(async () => {
    while (queue.length > 0 && diagnostics.visitedPageCount < maxPages) {
      const ref = queue.shift();
      if (!ref || ref.depth > maxDepth) continue;

      const fetchId = normalizeOzonDiscoveryId(ref.fetchId || ref.sku || ref.productId);
      const sku = normalizeOzonDiscoveryId(ref.sku || fetchId);
      const productId = normalizeOzonDiscoveryId(ref.productId || fetchId);
      const visitKey = fetchId || sku || productId;
      if (!visitKey) continue;
      if (sku) {
        if (visitedSkus.has(sku)) continue;
      } else if (productId && visitedProductIds.has(productId)) {
        continue;
      }

      visitedSkus.add(sku || visitKey);
      visitedProductIds.add(productId || visitKey);
      diagnostics.visitedPageCount += 1;

      try {
        const productPath = normalizeOzonProductPathForFetch(ref.link, fetchId);
        const result = await doFetchOzonProductViaTab(tab, fetchId, productPath, {
          fetchDescriptionDetails: options.fetchVariantDescriptionDetails === true,
        });
        if (!result.ok || !result.data) {
          if (diagnostics.errors.length < 10) {
            diagnostics.errors.push({
              fetchId,
              error: result.error || "OZON 变体页公开数据获取失败",
            });
          }
        } else {
          const incomingVariants = Array.isArray(result.data.variants) ? result.data.variants : [];
          if (incomingVariants.length > 0) {
            const merged = mergeCollectedOzonVariantLists(productData.variants, incomingVariants);
            productData.variants = enrichCollectedOzonVariants(merged.variants);
            diagnostics.addedVariantCount += merged.addedCount || 0;
            diagnostics.mergedVariantCount += merged.mergedCount || 0;

            const nextRefs = collectOzonVariantDiscoveryRefs(incomingVariants, {
              excludeSkus: rootSku ? [rootSku] : [],
              seenSkus: Array.from(visitedSkus),
              seenProductIds: Array.from(visitedProductIds),
              limit: Math.max(0, maxPages - diagnostics.visitedPageCount),
            });
            nextRefs.forEach((nextRef) => {
              const nextFetchId = normalizeOzonDiscoveryId(nextRef.fetchId || nextRef.sku || nextRef.productId);
              if (!nextFetchId || queuedKeys.has(nextFetchId)) return;
              queuedKeys.add(nextFetchId);
              queue.push({ ...nextRef, depth: ref.depth + 1 });
            });
            diagnostics.queuedPageCount = Math.max(diagnostics.queuedPageCount, queuedKeys.size);
          }
        }
      } catch (error) {
        if (diagnostics.errors.length < 10) {
          diagnostics.errors.push({
            fetchId,
            error: normalizeErrorMessage(error).slice(0, 160),
          });
        }
      }

      if (delayMs > 0 && queue.length > 0 && diagnostics.visitedPageCount < maxPages) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  });

  diagnostics.maxReached = queue.length > 0 && diagnostics.visitedPageCount >= maxPages;
  diagnostics.finalVariantCount = Array.isArray(productData.variants) ? productData.variants.length : 0;
  attachOzonVariantDiscoveryDiagnostics(productData, diagnostics);
  return productData;
}

async function completeOzonProductVariantsForCollection(productData, productId, options = {}) {
  if (!productData || !Array.isArray(productData.variants) || productData.variants.length === 0) {
    return productData;
  }
  const policy = resolveOzonCollectionPolicy(options.mode || options.collectMode || options.discoverVariants !== undefined ? options : { mode: "complete" });
  if (!policy.discoverVariants) {
    attachOzonVariantDiscoveryDiagnostics(productData, {
      enabled: false,
      skipped: true,
      mode: policy.mode,
      rootProductId: String(productId || productData.productId || ""),
      initialVariantCount: productData.variants.length,
      finalVariantCount: productData.variants.length,
      reason: "quick collect skips recursive variant pages",
    });
    return productData;
  }
  try {
    return await discoverOzonVariantsRecursively(productData, productId, {
      ...(policy.recursive || {}),
      fetchVariantDescriptionDetails: options.fetchVariantDescriptionDetails === true,
    });
  } catch (error) {
    attachOzonVariantDiscoveryDiagnostics(productData, {
      enabled: true,
      mode: policy.mode,
      rootProductId: String(productId || ""),
      initialVariantCount: productData.variants.length,
      finalVariantCount: productData.variants.length,
      failed: true,
      error: normalizeErrorMessage(error).slice(0, 200),
    });
    return productData;
  }
}

async function collectOzonProductsToErp(productIds, options = {}) {
  const inputs = normalizeOzonCollectionInputs(productIds, options.productUrls);
  if (!inputs.length) {
    return { ok: false, error: "缺少 productIds" };
  }

  const erpConn = await getStoredErpConnection();
  const erpBase = erpConn.baseUrl;
  const erpToken = erpConn.token;
  const deviceCollect = globalThis.SS_ERP_EXTENSION_DEVICE_COLLECT;
  const deviceStatus = deviceCollect && typeof deviceCollect.status === "function"
    ? await deviceCollect.status()
    : { ok: false, state: "unpaired", legacyFallbackAllowed: true };
  if (deviceStatus.ok !== true && deviceStatus.legacyFallbackAllowed !== true) {
    return { ok: false, error: deviceStatus.error || "设备采集授权不可用", errorCode: deviceStatus.errorCode };
  }
  if (!erpBase || (deviceStatus.ok !== true && !erpToken)) {
    return { ok: false, error: "请先配置 ERP 连接" };
  }

  const emitProgress = (progress) => {
    if (!options || !options.senderTabId || !options.requestId || !chrome.tabs || typeof chrome.tabs.sendMessage !== "function") return;
    chrome.tabs.sendMessage(options.senderTabId, {
      type: "ss-erp:extension-progress",
      requestId: options.requestId,
      progress,
    }).catch(() => {});
  };

  let sharedPublicTab = null;
  try {
    sharedPublicTab = await getOzonPublicTab({ autoCreate: true });
  } catch (_e) {}

  let activeOfferIdRule = String(options.offerIdRule || "").trim();
  if (!activeOfferIdRule && chrome.storage && chrome.storage.local) {
    try {
      const ruleRes = await chrome.storage.local.get("ss-erp:offer-id-rule:v1");
      if (ruleRes && typeof ruleRes["ss-erp:offer-id-rule:v1"] === "string") {
        activeOfferIdRule = ruleRes["ss-erp:offer-id-rule:v1"].trim();
      }
    } catch (_e) {}
  }

  let sellerCompanyId = null;
  try { sellerCompanyId = await getSellerCompanyId(); } catch (e) {}
  const collectPolicy = resolveOzonCollectionPolicy(options);
  const collectionRunOptions = {
    ...collectPolicy,
    ozonPublicTab: sharedPublicTab,
    autoCreatePublicTab: true,
    fetchVariantDescriptionDetails: options.fetchVariantDescriptionDetails === true,
  };

  const collected = [];
  const errors = [];
  const productTimeoutMs = Number(options.productTimeoutMs) || 0;
  const variantTimeoutMs = Number(options.variantTimeoutMs) || 0;
  try {
  for (let i = 0; i < inputs.length; i++) {
    const pid = inputs[i].productId;
    const sourceUrl = inputs[i].sourceUrl;
    emitProgress({
      current: i + 1,
      total: inputs.length,
      sku: pid,
      phase: "fetching",
      succeeded: collected.length,
      failed: errors.length,
    });
    let r = null;
    try {
      r = productTimeoutMs > 0
        ? await withTimeout(fetchOzonProductViaTab(pid, sourceUrl, collectionRunOptions), productTimeoutMs)
        : await fetchOzonProductViaTab(pid, sourceUrl, collectionRunOptions);
    } catch (error) {
      r = { ok: false, error: normalizeErrorMessage(error) || "OZON 公开数据获取超时" };
    }
    if (!r.ok) {
      errors.push({ productId: pid, error: r.error || "OZON 公开数据获取失败" });
      emitProgress({
        current: i + 1,
        total: inputs.length,
        sku: pid,
        phase: "error",
        error: r.error || "OZON 公开数据获取失败",
        succeeded: collected.length,
        failed: errors.length,
      });
      if (i < inputs.length - 1) await new Promise((resolve) => setTimeout(resolve, 800));
      continue;
    }

    const productData = r.data;
    emitProgress({
      current: i + 1,
      total: inputs.length,
      sku: pid,
      phase: "variants",
      variantCount: Array.isArray(productData.variants) ? productData.variants.length : 0,
      succeeded: collected.length,
      failed: errors.length,
    });
    try {
      if (variantTimeoutMs > 0) {
        await withTimeout(completeOzonProductVariantsForCollection(productData, pid, collectionRunOptions), variantTimeoutMs);
      } else {
        await completeOzonProductVariantsForCollection(productData, pid, collectionRunOptions);
      }
    } catch (error) {
      productData._variantCompletionWarning = normalizeErrorMessage(error).slice(0, 200);
    }

    if (sellerCompanyId && collectPolicy.fetchRootSellerInsights) {
      try {
        const insights = await getOzonInsights(pid);
        productData.ozonInsights = normalizeOzonCollectionInsights(insights);
        repairOzonCollectedTitleFromInsights(productData, insights);
        if (insights.detail && Array.isArray(insights.detail.attributes)) {
          productData.ozonAttributes = insights.detail.attributes;
        } else {
          productData._attrWarning = "seller API 无法获取该商品属性（analytics 未索引），上架可能失败";
        }
        if (insights.detail) {
          productData.weight = insights.detail.weight || (insights.specs && insights.specs.weightGrams) || null;
          productData.length = insights.detail.depth || (insights.specs && insights.specs.lengthMm) || null;
          productData.width = insights.detail.width || (insights.specs && insights.specs.widthMm) || null;
          productData.height = insights.detail.height || (insights.specs && insights.specs.heightMm) || null;
          if (insights.detail.manufacturer) productData.manufacturerName = insights.detail.manufacturer;
          if (insights.detail.brand) productData.brandName = insights.detail.brand;
        } else if (insights.specs) {
          productData.weight = insights.specs.weightGrams;
          productData.length = insights.specs.lengthMm;
          productData.width = insights.specs.widthMm;
          productData.height = insights.specs.heightMm;
        }

        try {
          const treeRes = await sellerTabFetchJson(
            "https://seller.ozon.ru/api/v1/seller-tree/resolve/by-sku",
            { skus: [String(pid)] },
            sellerCompanyId
          );
          const resolved = treeRes && treeRes.resolved_categories_by_sku && treeRes.resolved_categories_by_sku[String(pid)];
          if (resolved) {
            productData.descriptionCategoryId = resolved.description_category_id_level_3 || null;
            productData.typeId = resolved.description_type_id || null;
          }
        } catch (e) {}

        if ((collectPolicy.fetchVariantSellerInsights || collectedOzonVariantsNeedSellerRepair(productData.variants)) && Array.isArray(productData.variants) && productData.variants.length > 0) {
          const subPids = productData.variants
            .map((v) => v && v.sku ? String(v.sku) : null)
            .filter((s) => s && s !== String(pid));
          if (subPids.length) {
            const subMap = await fetchVariantInsightsConcurrent(subPids, 2, 200);
            productData.variants.forEach((v) => {
              if (!v || !v.sku) return;
              const sku = String(v.sku);
              if (sku === String(pid)) {
                v.ozonAttributes = productData.ozonAttributes || null;
                v.weight = productData.weight || null;
                v.depth = productData.length || null;
                v.width = productData.width || null;
                v.height = productData.height || null;
              } else if (subMap[sku] && subMap[sku].attributes) {
                v.ozonAttributes = subMap[sku].attributes;
                v.weight = subMap[sku].weight;
                v.depth = subMap[sku].depth;
                v.width = subMap[sku].width;
                v.height = subMap[sku].height;
                if (subMap[sku].manufacturer) v.manufacturerName = subMap[sku].manufacturer;
                if (subMap[sku].brand) v.brandName = subMap[sku].brand;
              } else {
                v._attrMissing = (subMap[sku] && subMap[sku].error) || "no insights";
              }
            });
          }
        }
      } catch (e) {}
    }

    if (Array.isArray(productData.variants) && productData.variants.length > 0) {
      productData.variants = sanitizeCollectedOzonVariantAttrs(productData.variants);
    }

    if (activeOfferIdRule) {
      applyOfferIdRuleToCollectedProduct(productData, activeOfferIdRule);
    }

    collected.push(productData);
    emitProgress({
      current: i + 1,
      total: inputs.length,
      sku: pid,
      phase: "done",
      variantCount: Array.isArray(productData.variants) ? productData.variants.length : 0,
      succeeded: collected.length,
      failed: errors.length,
    });
    if (collectPolicy.rootProductDelayMs > 0 && i < inputs.length - 1) await new Promise((resolve) => setTimeout(resolve, collectPolicy.rootProductDelayMs));
  }
  } finally {
    if (sharedPublicTab && sharedPublicTab.__ssErpAutoCreated && sharedPublicTab.id) {
      chrome.tabs.remove(sharedPublicTab.id).catch(() => {});
    }
  }

  if (!collected.length) {
    const firstErr = Array.isArray(errors) && errors[0] ? errors[0].error : "";
    return { ok: false, error: firstErr ? `全部采集失败：${firstErr}` : "全部采集失败", errors };
  }

  const pushResult = await pushOzonCollectedProductsToErp(
    erpBase,
    erpToken,
    collected,
    errors,
    activeOfferIdRule ? { ...options, offerIdRule: activeOfferIdRule } : options,
  );
  if (pushResult.ok && collectPolicy.mode === "balanced") {
    await enqueueOzonCollectEnrichmentJob({
      productIds: inputs.map((input) => input.productId),
      productUrls: inputs.map((input) => input.sourceUrl || ""),
      fetchVariantDescriptionDetails: options.fetchVariantDescriptionDetails === true,
    });
    flushOzonCollectEnrichmentQueue().catch(() => {});
  }
  return pushResult;
}

async function writeShopAnalyticsSnapshotToErp(shopId, kind, payload) {
  if (!shopId) return { ok: false, error: "请指定店铺 ID" };

  // A revoked device becomes unpaired after 401/410. Falling back to a
  // retained account token here would bypass the device shop grant.
  const deviceAnalyticsWriter = globalThis.SS_ERP_EXTENSION_DEVICE_SHOP_ANALYTICS;
  if (typeof deviceAnalyticsWriter !== "function") {
    return {
      ok: false,
      errorCode: "device_analytics_writer_unavailable",
      error: "设备分析数据写入模块不可用，请重新加载扩展"
    };
  }
  let deviceResult;
  try {
    deviceResult = await deviceAnalyticsWriter({ shopId, kind, payload });
  } catch (error) {
    deviceResult = {
      ok: false,
      errorCode: "device_analytics_write_failed",
      error: normalizeErrorMessage(error) || "设备分析数据写入失败"
    };
  }
  return deviceResult || {
    ok: false,
    errorCode: "device_analytics_write_failed",
    error: "设备分析数据写入失败"
  };
}

async function syncShopAnalyticsToErp(shopId, companyIdInput) {
  const companyId = await getSellerCompanyId(companyIdInput);
  let analyticsItems = [];

  try {
    const dateTo = new Date();
    const dateFrom = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const dateFromStr = dateFrom.toISOString().slice(0, 10);
    const dateToStr = dateTo.toISOString().slice(0, 10);
    const prevFrom = new Date(Date.now() - 60 * 24 * 3600 * 1000);
    const prevFromStr = prevFrom.toISOString().slice(0, 10);
    const prevToStr = dateFromStr;
    const PAGE_SIZE = 50;
    const MAX_PAGES = 20;
    let offset = 0;

    for (let page = 0; page < MAX_PAGES; page++) {
      const tableResult = await sellerTabFetchJson(
        OZON_ENDPOINTS.chartsV3TableBySku,
        {
          current_period: { date_from: dateFromStr, date_to: dateToStr },
          previous_period: { date_from: prevFromStr, date_to: prevToStr },
          filters: { desc_type_ids: [], category_3_ids: [], category_2_ids: [] },
          limit: String(PAGE_SIZE), offset: String(offset),
          metrics: ["search_position", "search_views", "ordered_units", "revenue", "conv_pdp_views_to_cart", "pdp_views", "cancelled_units", "returned_units"],
          sort: { key: "ordered_units_sort", order: "desc" }
        },
        companyId
      );
      const pageItems = tableResult && Array.isArray(tableResult.items) ? tableResult.items : [];
      if (!pageItems.length) break;
      pageItems.forEach(function (item) {
        const info = item.productInfo || {};
        const m = item.metrics || {};
        analyticsItems.push({
          sku: info.sku || "",
          name: info.name || info.sku || "",
          image: info.image || "",
          article: info.article || "",
          soldCount: Number(m.orderedUnits) || 0,
          soldSum: Number(m.revenue) || 0,
          views: Number(m.pdpViews) || 0,
          searchViews: Number(m.searchViews) || 0,
          searchPosition: Number(m.searchPosition) || 0,
          convToCartPdp: Number(m.convPdpViewsToCart) || 0,
          cancellations: Number(m.cancelledUnits) || 0,
          returns: Number(m.returnedUnits) || 0,
          _source: "charts_v3_table"
        });
      });
      if (pageItems.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
  } catch (e) {
    const messageText = e.message || String(e);
    if (isOzonCompanyPermissionError(messageText)) return { ok: false, error: messageText };
    return { ok: false, error: "获取分析数据失败。请确认已登录 seller.lotmi.cn / seller.ozon.ru 并打开了卖家后台页面。错误: " + messageText };
  }

  if (!analyticsItems.length) return { ok: false, error: "未获取到分析数据，请确认已登录 seller.lotmi.cn / seller.ozon.ru" };
  const writeResult = await writeShopAnalyticsSnapshotToErp(shopId, "analytics", {
    items: analyticsItems,
    period: "30d"
  });
  if (!writeResult.ok) return writeResult;
  return {
    ok: true,
    data: {
      itemCount: analyticsItems.length,
      authMode: writeResult.authMode,
      erpResponse: writeResult.erpResponse || writeResult.data
    }
  };
}

async function syncShopGraphsToErp(shopId, companyIdInput, period) {
  const companyId = await getSellerCompanyId(companyIdInput);
  const v3Result = await syncShopGraphsWithFallback(companyId, period || 30);
  const writeResult = await writeShopAnalyticsSnapshotToErp(
    shopId,
    "analytics-graphs",
    v3Result
  );
  if (!writeResult.ok) return writeResult;
  return {
    ok: true,
    data: {
      ...v3Result,
      authMode: writeResult.authMode,
      erpResponse: writeResult.erpResponse || writeResult.data
    }
  };
}

globalThis.SS_ERP_COLLECT_BACKGROUND = Object.assign(globalThis.SS_ERP_COLLECT_BACKGROUND || {}, {
  aggregateOzonProductInsights,
  collectOzonProductsToErp,
  fetchOzonSellerDropoffPointsViaTab,
  fetchOzonSellerOffers,
  fetchOzonWorkbenchRows,
  submitOzonWorkbenchPublishJob,
  syncShopAnalyticsToErp,
  syncShopGraphsToErp,
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }
  if (!message.type.startsWith('spb-self-hosted:')) {
    return false;
  }
  const runtimeMessagePolicy = globalThis.SS_ERP_RUNTIME_MESSAGE_POLICY;
  if (!runtimeMessagePolicy
    || typeof runtimeMessagePolicy.isAllowedRuntimeMessageSender !== 'function'
    || !runtimeMessagePolicy.isAllowedRuntimeMessageSender(message.type, sender, chrome.runtime.id)) {
    sendResponse({ ok: false, error: '不允许的扩展消息来源' });
    return false;
  }

  (async () => {
    switch (message.type) {
      case "spb-self-hosted:get-config":
        return { ok: true, config: await getConfig() };
      case "spb-self-hosted:save-config":
        return { ok: true, config: await saveConfig(message.config) };
      case "spb-self-hosted:get-last-collected":
        return { ok: true, data: await getLastCollected() };
      case "spb-self-hosted:collect-current-tab":
        return { ok: true, data: await collectFromCurrentTab(sender && sender.tab) };
      case "spb-self-hosted:get-ozon-insights":
        try {
          return { ok: true, data: await getOzonInsights(message.productId || parseOzonProductId(message.sourceUrl || "")) };
        } catch (error) {
          if (isExtensionContextError(error)) {
            return { ok: false, error: "扩展刚刚被重新加载，请刷新当前 Ozon 商品页后重试数据一览。" };
          }
          throw error;
        }
      case "spb-self-hosted:get-ozon-seller-offers": {
        return await fetchOzonSellerOffers(message.productId || parseOzonProductId(message.sourceUrl || ""));
      }
      case "spb-self-hosted:fetch-ozon-workbench-rows": {
        return await fetchOzonWorkbenchRows(message.productIds, {
          prices: message.prices,
          costs: message.costs,
          fxRate: message.fxRate,
          commissionRate: message.commissionRate,
          logisticsFeeCny: message.logisticsFeeCny,
          rows: message.rows,
          includeOffers: message.includeOffers,
        });
      }
      case "spb-self-hosted:publish-ozon-workbench-rows": {
        return await submitOzonWorkbenchPublishJob(message.productIds, {
          productUrls: message.productUrls,
          rows: message.rows,
          prices: message.prices,
          costs: message.costs,
          fxRate: message.fxRate,
          commissionRate: message.commissionRate,
          logisticsFeeCny: message.logisticsFeeCny,
          shopId: message.shopId,
          entry: message.entry,
          publishMode: message.publishMode,
          followBrand: message.followBrand === true,
          markupPct: message.markupPct,
          categoryId: message.categoryId,
          typeId: message.typeId,
          randomOfferId: message.randomOfferId,
          watermark: message.watermark,
        });
      }
      case "spb-self-hosted:get-watermark-templates": {
        return await getWatermarkTemplates(message.shopId);
      }
      case "spb-self-hosted:list-product-selection-rules": {
        return await listProductSelectionRules();
      }
      case "spb-self-hosted:save-product-selection-rule": {
        return await saveProductSelectionRule(message.rule);
      }
      case "spb-self-hosted:toggle-product-selection-rule": {
        return await toggleProductSelectionRule(message.ruleId, message.enabled);
      }
      case "spb-self-hosted:delete-product-selection-rule": {
        return await deleteProductSelectionRule(message.ruleId);
      }
      case "spb-self-hosted:upsert-product-selection-pool-item": {
        return await upsertProductSelectionPoolItem(message.item || message.product || {});
      }
      case "spb-self-hosted:get-product-selection-pool-status": {
        return await getProductSelectionPoolStatus(message.skus || message.productIds || [], message.platform || "ozon");
      }
      case "spb-self-hosted:download-product":
        return await downloadProductJson(message.product);
      case "spb-self-hosted:download-ozon-workbench-excel":
        return await downloadOzonWorkbenchExcel({
          filename: message.filename,
          html: message.html,
          base64: message.base64,
          mime: message.mime,
        });
      case "spb-self-hosted:track-logistics":
        return { ok: true, data: await trackOrderLogistics(message.orders, message.platform) };
      case "spb-self-hosted:check-premium": {
        const status = await checkOzonPremiumActive();
        return { ok: true, ...status };
      }
      case "spb-self-hosted:check-logins":
        return { ok: true, logins: await checkPlatformLogins() };
      case "spb-self-hosted:sync-shop-analytics": {
        return await syncShopAnalyticsToErp(message.shopId, message.companyId);
      }
      case "spb-self-hosted:fetch-ozon-dropoff-points": {
        return {
          ok: true,
          data: await fetchOzonSellerDropoffPointsViaTab(message.companyId, {
            point: message.point,
            onProgress: function (progress) {
              sendExtensionProgress(sender, message.requestId, progress);
            }
          })
        };
      }
      case "spb-self-hosted:sync-shop-graphs": {
        return await syncShopGraphsToErp(message.shopId, message.companyId, message.period || 30);
      }
      case "spb-self-hosted:test-market-apis": {
        const companyId = await getSellerCompanyId(message.companyId);
        const testResults = await testMarketDataApis(companyId);
        return { ok: true, data: testResults };
      }
      case "spb-self-hosted:get-ozon-shops": {
        const deviceOnly = message.deviceOnly === true;
        // Prefer the scoped device session created by the new pairing flow.
        // The legacy account-equivalent token is intentionally optional and
        // may be empty even when the device is fully ACTIVE.
        const deviceShopReader = globalThis.SS_ERP_EXTENSION_DEVICE_SHOPS;
        if (typeof deviceShopReader === 'function') {
          let deviceResult;
          try {
            deviceResult = await deviceShopReader();
          } catch (error) {
            deviceResult = {
              ok: false,
              errorCode: 'device_shop_read_failed',
              error: normalizeErrorMessage(error) || '设备店铺读取失败',
            };
          }
          if (deviceResult && deviceResult.ok) return deviceResult;
          // Once this scoped reader exists, never fall back to an account-wide
          // legacy token. A revoked or unpaired device must be paired again.
          return deviceResult || {
            ok: false,
            errorCode: 'device_shop_read_failed',
            error: '设备店铺读取失败',
          };
        }

        if (deviceOnly) {
          return {
            ok: false,
            errorCode: 'device_shop_reader_unavailable',
            error: '设备店铺读取模块不可用，请重新加载扩展',
          };
        }

        // Compatibility fallback for older packages or an explicitly supplied
        // legacy token. This path is not used by a healthy scoped pairing.
        const shopConn = await getStoredErpConnection();
        const shopBaseUrl = shopConn.baseUrl;
        const shopToken = shopConn.token;

        if (!shopBaseUrl || !shopToken) {
          return { ok: false, error: "请先配置 ERP 连接" };
        }

        const shopsResponse = await fetch(shopBaseUrl + "/api/shops", {
          method: "GET",
          headers: { "Authorization": "Bearer " + shopToken }
        });

        if (!shopsResponse.ok) {
          return { ok: false, error: "获取店铺列表失败: HTTP " + shopsResponse.status };
        }

        const shopsData = await shopsResponse.json();
        if (shopsData.code !== 1) {
          return { ok: false, error: shopsData.msg || "获取店铺列表失败" };
        }

        const ozonShops = (shopsData.data || []).filter(function (s) {
          return s.platform === "OZON";
        });

        return { ok: true, data: ozonShops };
      }

      case "spb-self-hosted:fetch-ozon-product": {
        const productId = message.productId;
        if (!productId) return { ok: false, error: "缺少 productId" };
        const fetchResult = await fetchOzonProductViaTab(productId, message.sourceUrl || message.productUrl || null);
        if (fetchResult && fetchResult.ok && fetchResult.data) {
          await completeOzonProductVariantsForCollection(fetchResult.data, productId, {
            fetchVariantDescriptionDetails: message.fetchVariantDescriptionDetails === true,
          });
        }
        return fetchResult;
      }

      case "spb-self-hosted:aggregate-product-insights": {
        // 聚合多源数据（seller-analytics + 公开 API + ERP 缓存）
        // 失败的源静默降级，保证 list overlay 总能拿到能展示的字段
        const productId = message.productId;
        if (!productId) return { ok: false, error: "缺少 productId" };
        try {
          const includeOffers = message.includeOffers !== false;
          const profile = normalizeOzonInsightProfile(message.profile);
          return await fetchCachedOzonWorkbenchInsight(productId, {
            includeOffers,
            profile,
            includeDetail: message.includeDetail !== false,
          });
        } catch (e) {
          return { ok: false, error: e && e.message ? e.message : String(e) };
        }
      }

      case "spb-self-hosted:fetch-ozon-product-batch": {
        const productIds = message.productIds;
        if (!Array.isArray(productIds) || !productIds.length) {
          return { ok: false, error: "缺少 productIds 数组" };
        }
        const batchResults = [];
        for (let i = 0; i < productIds.length; i++) {
          const pid = productIds[i];
          const r = await fetchOzonProductViaTab(pid);
          if (r && r.ok && r.data) {
            await completeOzonProductVariantsForCollection(r.data, pid);
          }
          batchResults.push(r);
          if (i < productIds.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 800));
          }
        }
        return { ok: true, data: batchResults };
      }

      case "spb-self-hosted:get-listing-data": {
        const pids = message.productIds;
        if (!Array.isArray(pids) || !pids.length) {
          return { ok: false, error: "缺少 productIds" };
        }
        const companyId = await getSellerCompanyId();
        const listingResults = [];
        for (let i = 0; i < pids.length; i++) {
          const pid = pids[i];
          try {
            // 用 seller-tree/resolve/by-sku 直接拿 category_id + type_id
            let catId = null;
            let tId = null;
            try {
              const treeRes = await sellerTabFetchJson(
                "https://seller.ozon.ru/api/v1/seller-tree/resolve/by-sku",
                { skus: [String(pid)] },
                companyId
              );
              const resolved = treeRes && treeRes.resolved_categories_by_sku && treeRes.resolved_categories_by_sku[String(pid)];
              if (resolved) {
                catId = resolved.description_category_id_level_3 || resolved.description_category_id || null;
                tId = resolved.description_type_id || resolved.type_id || null;
              }
            } catch (e) {}

            // 补充重量/尺寸从 bundleByVariantId
            const insights = await getOzonInsights(pid);
            const specs = insights.specs || {};

            listingResults.push({
              ok: true,
              productId: pid,
              descriptionCategoryId: catId || (insights.detail && insights.detail.description_category_id) || null,
              typeId: tId,
              weight: specs.weightGrams || null,
              height: specs.heightMm || null,
              width: specs.widthMm || null,
              depth: specs.lengthMm || null,
              brand: insights.item && insights.item.brand || null,
              category: insights.item && (insights.item.category3 || insights.item.category1) || null,
            });
          } catch (e) {
            listingResults.push({ ok: false, productId: pid, error: e.message || String(e) });
          }
          if (i < pids.length - 1) await new Promise(r => setTimeout(r, 500));
        }
        return { ok: true, data: listingResults };
      }

      case "spb-self-hosted:fetch-ozon-product-to-erp": {
        return await collectOzonProductsToErp(message.productIds, {
          productUrls: message.productUrls,
          fetchVariantDescriptionDetails: message.fetchVariantDescriptionDetails === true,
          mode: message.mode || message.collectMode || "complete",
          requestId: message.requestId,
          senderTabId: sender && sender.tab && sender.tab.id,
          offerIdRule: message.offerIdRule,
        });
      }
    }
  })().then(sendResponse).catch((error) => {
    sendResponse({
      ok: false,
      error: error && error.message ? error.message : String(error),
      ...(error && error.errorCode ? { errorCode: error.errorCode } : {}),
    });
  });

  return true;
});

// Load list tools + follow-patrol & competitor-shop + M35 MTOP image-search modules co-located with getOzonPublicTab
try { importScripts('../shared/ozon/list-filter-and-export.js'); } catch (e) { console.warn('[SS ERP] list-filter-and-export load error:', e); }
try { importScripts('../shared/ozon/patrol-and-competitor.js'); } catch (e) { console.warn('[SS ERP] patrol-and-competitor load error:', e); }
try { importScripts('../shared/source-search/mtop-image-search.js'); } catch (e) { console.warn('[SS ERP] mtop-image-search load error:', e); }
try { importScripts('../shared/source-search/multi-platform-image-search.js'); } catch (e) { console.warn('[SS ERP] multi-platform-image-search load error:', e); }
try { importScripts('../shared/ozon/direct-video-upload.js'); } catch (e) { console.warn('[SS ERP] direct-video-upload load error:', e); }

// M65 阶段 A：本地多平台以图搜同款（淘宝 / 拼多多批发）。只做单次查询，遇未登录 / 滑块 / 429 / 502 立即停下，不自动重试。
// 淘宝：复用淘宝自己的「图片链接图搜结果页」；若浏览器没有淘宝登录态，淘宝会退化为公开图片搜索，同样能拿到同款结果。
async function searchTaobaoByImageLocal(imageUrl) {
  var multi = globalThis.SS_ERP_MULTI_PLATFORM_IMAGE_SEARCH;
  if (!multi || typeof multi.normalizeTaobaoCards !== 'function') {
    return { ok: false, provider: 'local_taobao', items: [], error: '多平台图搜模块未加载，请重载扩展后重试' };
  }
  var url = multi.normalizeHttpUrl(imageUrl);
  if (!url) return { ok: false, provider: 'local_taobao', items: [], error: '缺少待搜索的商品主图链接' };
  var tab = null;
  try {
    tab = await chrome.tabs.create({
      url: 'https://s.taobao.com/search?imgSearchUrl=' + encodeURIComponent(url) + '&tab=all&ie=utf8&search_type=item&imgFrom=upload',
      active: false,
    });
    if (!tab || !tab.id) return { ok: false, provider: 'local_taobao', items: [], error: '无法打开淘宝图搜页' };
    await waitForTabCompleteEvent(tab.id, 25000);
    var execRes = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => new Promise((resolve) => {
        const read = () => [...document.querySelectorAll('a[id^="item_id_"]')].map((a) => {
          const pick = (selector) => a.querySelector(selector);
          return {
            id: a.id.slice('item_id_'.length),
            href: a.getAttribute('href') || '',
            title: pick('[class*="title--"]') ? (pick('[class*="title--"]').getAttribute('title') || pick('[class*="title--"]').textContent || '') : '',
            price: pick('[class*="innerPriceWrapper--"]') ? pick('[class*="innerPriceWrapper--"]').textContent : '',
            sales: pick('[class*="realSales--"]') ? pick('[class*="realSales--"]').textContent : '',
            shop: pick('[class*="shopNameText--"]') ? pick('[class*="shopNameText--"]').textContent : '',
            img: (() => {
              const main = pick('img[class*="mainPic--"]');
              // 兜底：卡片里第一张商品图（排除 -2-tps- 图标精灵和 icon 类名的小图标）
              const fallback = main || [...a.querySelectorAll('img')].find((im) => {
                const src = im.getAttribute('src') || im.getAttribute('data-src') || '';
                return /alicdn\.com\/img\//i.test(src) && !/icon/i.test(String(im.className || '')) && !/-2-tps-/.test(src);
              });
              if (!fallback) return '';
              const src = fallback.getAttribute('src') || fallback.getAttribute('data-src') || fallback.currentSrc || '';
              if (!src) return '';
              return /^https?:\/\//i.test(src) ? src : ('https:' + src);
            })(),
          };
        });
        let observer = null;
        let deadline = 0;
        let cardPoll = 0;
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (observer) observer.disconnect();
          window.clearTimeout(deadline);
          window.clearInterval(cardPoll);
          const text = String(document.body && document.body.innerText || '').slice(0, 600);
          resolve({
            cards: read(),
            url: location.href,
            title: document.title || '',
            text,
            captcha: /验证码|滑动验证|滑块|安全验证|访问受限|拒绝访问/.test(text + ' ' + (document.title || '')),
          });
        };
        // 卡片先出现、图片懒加载：后台标签页里懒加载常常不触发，所以已有卡片时最多只再等 1.5 秒图片（等不到按无图返回，不拖慢批量）；
        // 一张卡片都没有时等页面渲染最多 15 秒。
        const ready = () => { const cards = read(); return cards.length > 0 && cards.some((card) => card.img); };
        if (ready()) { finish(); return; }
        const arm = () => { window.clearTimeout(deadline); deadline = window.setTimeout(finish, read().length > 0 ? 1500 : 15000); };
        observer = new MutationObserver(() => { if (ready()) finish(); });
        observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data-src'] });
        arm();
        cardPoll = window.setInterval(() => { if (read().length > 0) { window.clearInterval(cardPoll); arm(); } }, 300);
      }),
    });
    var snapshot = (execRes && execRes[0] && execRes[0].result) || {};
    var cards = Array.isArray(snapshot.cards) ? snapshot.cards : [];
    var items = multi.normalizeTaobaoCards(cards);
    if (items.length) {
      return { ok: true, provider: 'local_taobao', items: items, searchUrl: String(snapshot.url || '') };
    }
    if (snapshot.captcha || /login\.taobao\.com|login\.tmall\.com/i.test(String(snapshot.url || ''))) {
      return {
        ok: false,
        provider: 'local_taobao',
        captchaRequired: Boolean(snapshot.captcha),
        loginRequired: !snapshot.captcha,
        actionUrl: 'https://www.taobao.com/',
        items: [],
        error: snapshot.captcha ? '淘宝触发安全验证（滑块），请先在浏览器完成验证后再试' : '淘宝需要登录，请先在浏览器登录淘宝后再试',
      };
    }
    return {
      ok: false,
      provider: 'local_taobao',
      items: [],
      actionUrl: 'https://s.taobao.com/',
      error: '未匹配到淘宝同款商品（页面结构可能已变化或图片无结果）',
    };
  } catch (err) {
    return { ok: false, provider: 'local_taobao', items: [], error: String((err && err.message) || err) };
  } finally {
    if (tab && tab.id) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// 拼多多批发：在 pifa.pinduoduo.com 标签页里调用页面自己的请求函数（导出名会随页面版本变化，运行时按源码探测），
// 只调用一次上传与一次搜索；未登录会被跳到 mms 登录页，此时立即停下并提示登录。
async function searchPddByImageLocal(imageUrl) {
  var multi = globalThis.SS_ERP_MULTI_PLATFORM_IMAGE_SEARCH;
  if (!multi || typeof multi.normalizePddGoods !== 'function') {
    return { ok: false, provider: 'local_pdd', items: [], error: '多平台图搜模块未加载，请重载扩展后重试' };
  }
  var url = multi.normalizeHttpUrl(imageUrl);
  if (!url) return { ok: false, provider: 'local_pdd', items: [], error: '缺少待搜索的商品主图链接' };
  // 拼多多批发未登录时页面会把上传请求跳去 mms 登录页，脚本直接挂住；先看登录 cookie，未登录不发任何请求
  var pifaLogin = chrome.cookies && typeof chrome.cookies.get === 'function'
    ? await chrome.cookies.get({ url: 'https://pifa.pinduoduo.com/', name: 'SUB_PASS_ID' }).catch(() => null)
    : null;
  if (!pifaLogin || !String(pifaLogin.value || '').trim()) {
    return {
      ok: false,
      provider: 'local_pdd',
      loginRequired: true,
      actionUrl: 'https://pifa.pinduoduo.com/',
      items: [],
      error: '拼多多批发未登录，请先在浏览器登录 pifa.pinduoduo.com 后再试',
    };
  }
  var tab = null;
  try {
    tab = await chrome.tabs.create({ url: 'https://pifa.pinduoduo.com/', active: false });
    if (!tab || !tab.id) return { ok: false, provider: 'local_pdd', items: [], error: '无法打开拼多多批发页' };
    await waitForTabCompleteEvent(tab.id, 25000);
    var current = await chrome.tabs.get(tab.id).catch(() => null);
    if (!current || !/^https:\/\/pifa\.pinduoduo\.com\//i.test(String(current.url || ''))) {
      return {
        ok: false,
        provider: 'local_pdd',
        loginRequired: true,
        actionUrl: 'https://pifa.pinduoduo.com/',
        items: [],
        error: '拼多多批发未登录（已跳转到登录页），请先在浏览器登录 pifa.pinduoduo.com 后再试',
      };
    }
    // 页面内直接 fetch 跨域主图会被 CORS 拦截：由后台下载并转 JPEG base64 后传入页面
    var downloaded = typeof multi.fetchImageAsJpegBase64 === 'function'
      ? await multi.fetchImageAsJpegBase64(url)
      : { ok: false, error: '多平台图搜模块不支持图片下载' };
    if (!downloaded || !downloaded.ok || !downloaded.imageBase64) {
      return { ok: false, provider: 'local_pdd', items: [], error: String((downloaded && downloaded.error) || '下载商品主图失败') };
    }
    var pddScript = chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: async (imageBase64) => {
        const pick = (res) => {
          if (!res) return {};
          if (typeof res === 'string') { try { return JSON.parse(res); } catch (_e) { return {}; } }
          return res.data && typeof res.data === 'object' ? res.data : res;
        };
        const withTimeout = (promise, ms) => Promise.race([
          promise,
          new Promise((_resolve, reject) => setTimeout(() => reject(new Error('页面请求超时')), ms)),
        ]);
        let req = null;
        try {
          window.webpackJsonp.push([[987001], { 'ss-erp-pifa-probe': (_m, _e, r) => { req = r; } }, [['ss-erp-pifa-probe', 987001]]]);
          const mod = req && req('ErOA');
          if (mod) {
            // 导出的是通用请求函数（源码不含接口路径），导出名随版本变化（旧 c，2027-01 实测 b）：先按源码匹配，再按 b / c 兜底
            const values = Object.keys(mod).map((k) => mod[k]).filter((v) => typeof v === 'function');
            const fn = values.find((v) => /uploadSearchImage/.test(String(v)))
              || (typeof mod.b === 'function' ? mod.b : null)
              || (typeof mod.c === 'function' ? mod.c : null);
            if (fn) req = fn;
          }
        } catch (_e) { req = null; }
        if (typeof req !== 'function') return { stage: 'probe', error: '拼多多批发页面请求模块不可用' };
        const binary = atob(String(imageBase64 || ''));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const form = new FormData();
        form.append('file', new File([bytes], 'ss-erp-ozon-' + Date.now() + '.jpg', { type: 'image/jpeg' }));
        const up = pick(await withTimeout(req('/mille/slow/upload/uploadSearchImage', form, { dataType: 'file' }), 20000));
        const uploadedUrl = up && (up.imageUrl || (up.result && up.result.imageUrl));
        if (!uploadedUrl) return { stage: 'upload', error: String((up && (up.errorMsg || up.error_msg || up.message)) || '拼多多未返回图片地址') };
        const search = pick(await withTimeout(req('/pifa/search/searchImageGoods', { level: 1, optId: 0, page: 1, propertyItems: [], size: 20, sort: 0, url: uploadedUrl }), 20000));
        return { stage: 'search', payload: search };
      },
      args: [downloaded.imageBase64],
    });
    // 页面被跳转（登录/风控）时注入脚本的 promise 永远不会返回：给一个有上限的等待，超时即停，不重试
    var execRes = await Promise.race([
      pddScript,
      new Promise((resolve) => { setTimeout(() => resolve([{ result: { stage: 'timeout', error: '拼多多批发页面被跳转或无响应（可能需要重新登录），请稍后再试' } }]), 60000); }),
    ]);
    var outcome = (execRes && execRes[0] && execRes[0].result) || {};
    if (!outcome.error && execRes && execRes[0] && execRes[0].exceptionDetails) {
      outcome.error = '拼多多批发图搜脚本异常：' + String(execRes[0].exceptionDetails.text || '').slice(0, 80);
    }
    if (outcome.stage === 'search' && outcome.payload) {
      var payload = outcome.payload;
      var items = multi.normalizePddGoods(payload);
      if (items.length) return { ok: true, provider: 'local_pdd', items: items };
      if (Number(payload.errorCode) === 1000000) {
        return { ok: false, provider: 'local_pdd', items: [], error: '未匹配到拼多多批发同款商品' };
      }
      return { ok: false, provider: 'local_pdd', items: [], error: String(payload.errorMsg || payload.error_msg || '拼多多批发图搜未返回结果') };
    }
    var message = String(outcome.error || (execRes && execRes[0] && execRes[0].exceptionDetails && execRes[0].exceptionDetails.text) || '拼多多批发图搜失败');
    if (/登录|login/i.test(message)) {
      return { ok: false, provider: 'local_pdd', loginRequired: true, actionUrl: 'https://pifa.pinduoduo.com/', items: [], error: message };
    }
    return { ok: false, provider: 'local_pdd', items: [], error: message };
  } catch (err) {
    return { ok: false, provider: 'local_pdd', items: [], error: String((err && err.message) || err) };
  } finally {
    if (tab && tab.id) chrome.tabs.remove(tab.id).catch(() => {});
  }
}
