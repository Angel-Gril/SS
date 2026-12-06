// Ozon 直连客户端（在 service worker 里跑）
//
// 为什么要在 SW 里：
//   panel iframe 是 chrome-extension:// origin，它的 fetch 受 iframe 上下文约束，
//   出问题时报 "Failed to fetch" 且拿不到原因。SW 有 host_permissions（manifest 已含
//   https://*/*），能拿到真实的 HTTP 状态码与响应体，便于把错误报到界面。
//
// 参考实现（精铺 ui/modules/ozon/api.js）：
//   - 429 重试 ×3，退避 (i+1)*2000ms
//   - 60 秒滑动窗口限流 80 次
//   这两条都保留，另加：
//   - 单次请求超时（Ozon 直连实测 1.3s，代理故障时 16-18s 才断，所以给 20s 上限）
//   - 启动自检 probe()，把「代理坏了」和「凭据错了」区分开
//   - 错误信息带上 HTTP 状态码和响应体片段（精铺把 403 报成 Model not exist 的教训）

const OZON_BASE = 'https://api-seller.ozon.ru';
const REQUEST_TIMEOUT_MS = 20000;
const TREE_TIMEOUT_MS = 60000;
const MAX_RETRY = 3;
const RATE_WINDOW_MS = 60000;
const RATE_LIMIT = 80;

let windowTimestamps = [];
let serial = Promise.resolve();

const DIRECT_CREDENTIALS_KEY = 'ss-erp:ozon:direct-credentials:v1';

/** 读取直连凭据 */
async function readCredentials() {
  try {
    const stored = await chrome.storage.local.get(DIRECT_CREDENTIALS_KEY);
    const value = stored && stored[DIRECT_CREDENTIALS_KEY];
    if (!value || typeof value !== 'object') return null;
    const clientId = String(value.clientId || '').trim();
    const apiKey = String(value.apiKey || '').trim();
    if (!clientId || !apiKey) return null;
    return { clientId, apiKey, label: String(value.label || '').slice(0, 60) };
  } catch {
    return null;
  }
}

async function writeCredentials({ clientId, apiKey, label }) {
  const cid = String(clientId || '').trim();
  const key = String(apiKey || '').trim();
  if (!/^\d{4,12}$/.test(cid)) throw new Error('Client-Id 应为 4-12 位数字');
  if (key.length < 20) throw new Error('Api-Key 长度异常');
  await chrome.storage.local.set({
    [DIRECT_CREDENTIALS_KEY]: { clientId: cid, apiKey: key, label: String(label || '').slice(0, 60), savedAt: Date.now() },
  });
  return { clientId: cid, label: String(label || '').slice(0, 60) };
}

async function throttle() {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  while (windowTimestamps.length && windowTimestamps[0] <= cutoff) windowTimestamps.shift();
  if (windowTimestamps.length < RATE_LIMIT) {
    windowTimestamps.push(now);
    return;
  }
  const wait = Math.max(25, windowTimestamps[0] + RATE_WINDOW_MS - now + 25);
  await new Promise((r) => setTimeout(r, wait));
  return throttle();
}

function describeFailure({ path, status, body, error }) {
  if (error) {
    const code = String((error && error.cause && error.cause.code) || error.code || error.name || '');
    if (/Timeout|AbortError|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT/i.test(code) || /timeout|aborted/i.test(String(error.message || ''))) {
      return `Ozon 请求超时（${path}）。若浏览器走了代理，请确认代理对 *.ozon.ru 的转发正常。`;
    }
    if (/Failed to fetch|ERR_|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(String(error.message || '') + code)) {
      return `Ozon 连接失败（${path}）。常见原因：代理无法转发 *.ozon.ru，或网络被拦截。原始：${code || error.message}`;
    }
    return `Ozon 请求失败（${path}）：${String(error.message || error).slice(0, 160)}`;
  }
  const snippet = String(body || '').replace(/\s+/g, ' ').slice(0, 200);
  if (status === 401 || status === 403) {
    return `Ozon 拒绝认证（${status} ${path}）：Client-Id / Api-Key 无效或无权限。${snippet}`;
  }
  if (status === 429) return `Ozon 限流（429 ${path}），已重试 ${MAX_RETRY} 次。${snippet}`;
  return `Ozon 返回 ${status}（${path}）：${snippet}`;
}

const DIRECT_JOURNALED_IMPORT_PATH = '/v3/product/import';
const DIRECT_JOURNALED_STATUS_PATH = '/v1/product/import/info';
const MAX_TRACKED_IMPORTS = 100;

function importJournalKey(clientId) {
  return 'ss-erp:ozon:direct-imports:v1:' + clientId;
}

async function loadImportJournal(key) {
  const stored = await chrome.storage.local.get(key);
  return Array.isArray(stored?.[key]) ? stored[key] : [];
}

async function inspectProductImport(clientId, body, reserve = false) {
  const offers = (Array.isArray(body?.items) ? body.items : []).map(item => String(item?.offer_id || '').trim());
  if (!offers.length || offers.length > 100 || offers.some(id => !id || id.length > 200) || new Set(offers).size !== offers.length) {
    throw new Error('导入商品需要有效且不重复的货号');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)));
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const key = importJournalKey(clientId);
  const records = await loadImportJournal(key);
  const exact = records.find(record => record.fingerprint === fingerprint);
  if (exact?.taskId) return { replayTaskId: exact.taskId };
  const overlaps = record => record.offers.some(offer => offers.includes(offer));
  const pending = records.find(record => !record.confirmed && overlaps(record));
  if (pending) {
    const message = pending.taskId
      ? '货号已有待核对的 Ozon 导入任务：' + pending.taskId
      : '上次导入回执未返回，请先到 Ozon 核对这些货号';
    throw Object.assign(new Error(message), { outcome: 'UNKNOWN_OUTCOME' });
  }
  if (!reserve) return null;
  const active = records.filter(record => !record.confirmed);
  if (active.length >= MAX_TRACKED_IMPORTS) throw new Error('待核对的 Ozon 导入任务过多');
  const historyLimit = MAX_TRACKED_IMPORTS - active.length - 1;
  const history = historyLimit > 0
    ? records.filter(record => record.confirmed && !overlaps(record)).slice(-historyLimit) : [];
  const record = { offers, fingerprint, taskId: null, confirmed: false };
  const next = [...history, ...active, record];
  await chrome.storage.local.set({ [key]: next });
  return {
    async accept(data) {
      const taskId = Number(data?.result?.task_id);
      if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error('Ozon 导入回执缺少任务号');
      record.taskId = taskId;
      await chrome.storage.local.set({ [key]: next });
    },
    async reject() {
      await chrome.storage.local.set({ [key]: records });
    },
  };
}

async function observeImportResult(clientId, taskId, result) {
  const key = importJournalKey(clientId);
  const records = await loadImportJournal(key);
  const record = records.find(entry => entry.taskId === Number(taskId) && !entry.confirmed);
  if (!record) return;
  const rows = Array.isArray(result?.items) ? result.items : [];
  const statuses = new Map(rows.map(item => [String(item?.offer_id || ''), String(item?.status || '').toLowerCase()]));
  const observed = record.offers.map(offer => statuses.get(offer));
  const failed = result?.status === 'failed' || observed.every(status => status === 'failed');
  const terminal = observed.every(status => ['imported', 'partial_success', 'failed'].includes(status));
  if (!failed && !terminal) return;
  record.confirmed = true;
  await chrome.storage.local.set({ [key]: failed ? records.filter(entry => entry !== record) : records });
}

/**
 * 发一次 Ozon POST。串行化 + 限流 + 429 重试 + 超时。
 * @returns 解析后的 JSON
 */
async function ozonPost(path, body, options = {}) {
  const readOnly = [
    '/v1/description-category/tree', '/v1/description-category/attribute',
    '/v1/description-category/attribute/values', '/v1/product/import/info',
    '/v2/warehouse/list', '/v3/product/info/list', '/v4/product/info/attributes',
  ].includes(path);
  const credentials = options.credentials || (await readCredentials());
  if (!credentials) throw new Error('尚未配置 Ozon 直连凭据（Client-Id / Api-Key）');

  const task = serial.then(async () => {
    const reservation = path === DIRECT_JOURNALED_IMPORT_PATH ? await inspectProductImport(credentials.clientId, body, true) : null;
    if (reservation?.replayTaskId) return { result: { task_id: reservation.replayTaskId } };
    await throttle();
    const timeoutMs = Number(options.timeoutMs) > 0
      ? Number(options.timeoutMs)
      : (path === '/v1/description-category/tree' ? TREE_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
    let lastError = null;
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(OZON_BASE + path, {
          method: 'POST',
          headers: {
            'Client-Id': credentials.clientId,
            'Api-Key': credentials.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body || {}),
          signal: controller.signal,
        });
        if (response.status === 429 && attempt < MAX_RETRY - 1) {
          await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
          continue;
        }
        const text = await response.text();
        if (!response.ok) {
          if (response.status < 500 && response.status !== 408) await reservation?.reject();
          throw Object.assign(new Error(describeFailure({ path, status: response.status, body: text })), {
            httpStatus: response.status,
            ozonPath: path,
            outcome: !readOnly && (response.status === 408 || response.status >= 500) ? 'UNKNOWN_OUTCOME' : undefined,
          });
        }
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error('Ozon 响应正文无法解析：' + path);
        }
        if (reservation) await reservation.accept(data);
        if (path === DIRECT_JOURNALED_STATUS_PATH) {
          try {
            await observeImportResult(credentials.clientId, body?.task_id, data?.result);
          } catch {
            // Status readback is still useful when the local journal cannot be updated.
          }
        }
        return data;
      } catch (error) {
        clearTimeout(timer);
        if (error && error.httpStatus) throw error;              // 已带可读信息，不再包装
        lastError = error;
        if (readOnly && attempt < MAX_RETRY - 1 && !/abort/i.test(String(error && error.name))) {
          await new Promise((r) => setTimeout(r, (attempt + 1) * 1500));
          continue;
        }
        throw Object.assign(new Error(describeFailure({ path, error })), {
          outcome: readOnly ? undefined : 'UNKNOWN_OUTCOME',
        });
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(describeFailure({ path, error: lastError }));
  });

  serial = task.catch(() => {});
  return task;
}

/**
 * 启动自检：区分「代理坏了」「凭据错了」「都正常」。
 * 用一个最小请求（类目树）试探。
 */
async function probe(credentialsOverride) {
  const startedAt = Date.now();
  try {
    const credentials = credentialsOverride || (await readCredentials());
    if (!credentials) {
      return { ok: false, kind: 'NO_CREDENTIALS', message: '尚未配置 Ozon 直连凭据' };
    }
    const result = await ozonPost('/v1/description-category/tree', { language: 'ZH_HANS' }, { credentials });
    const elapsedMs = Date.now() - startedAt;
    const topCount = Array.isArray(result && result.result) ? result.result.length : 0;
    return {
      ok: true,
      kind: 'OK',
      elapsedMs,
      topCategories: topCount,
      message: `Ozon 直连正常（${elapsedMs}ms，${topCount} 个顶级类目）`,
    };
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    const message = String((error && error.message) || error).slice(0, 300);
    const kind = /认证|401|403/.test(message) ? 'BAD_CREDENTIALS'
      : /超时|连接失败|Failed to fetch|代理/.test(message) ? 'NETWORK'
        : 'UNKNOWN';
    return { ok: false, kind, elapsedMs, message };
  }
}

/** 常用端点 */
const ENDPOINTS = Object.freeze({
  categoryTree: '/v1/description-category/tree',
  categoryAttributes: '/v1/description-category/attribute',
  attributeValues: '/v1/description-category/attribute/values',
  importProduct: '/v1/product/import',
  importStatus: '/v1/product/import/info',
  productList: '/v3/product/list',
});

/**
 * 读取类目的官方属性 schema（直连 Ozon，不经过 ERP）。
 *
 * ERP 的 EDITOR_ATTRIBUTES 在草稿刚建/刚改类目时会长时间不响应，实测挂死
 * 100 秒以上且一条 postMessage 都没发出。属性 schema 本身是 Ozon 的公开
 * 接口，没必要绕一层。
 *
 * Ozon 返回的字段结构 → 工作台编辑器需要的结构：
 *   id            -> attributeId
 *   name          -> name
 *   is_required   -> required
 *   dictionary_id -> dictionaryId（有值即 STRICT_DICTIONARY + DROPDOWN）
 *   type          -> valueType
 *   is_collection -> cardinality / maxValues
 */
async function readCategoryAttributes(categoryId, typeId, options = {}) {
  const cid = Number(categoryId), tid = Number(typeId);
  if (!Number.isSafeInteger(cid) || cid <= 0) throw new Error('类目 ID 无效');
  if (!Number.isSafeInteger(tid) || tid <= 0) throw new Error('类型 ID 无效');

  // 2026-11：schema 按「类目:类型」缓存到 chrome.storage.session。
  // 属性 schema 对同一类目是稳定的，而它是一次 30-80KB 的响应。
  // 缓存后同一类目的第二个商品几乎零延迟，也让「反复点预填」不再打 Ozon。
  const cacheKey = 'ss-erp:direct:schema:' + cid + ':' + tid;
  const TTL_MS = 6 * 60 * 60 * 1000;
  const bypass = Boolean(options && options.bypassCache);
  if (!bypass) {
    try {
      const got = await chrome.storage.session.get(cacheKey);
      const hit = got && got[cacheKey];
      if (hit && Array.isArray(hit.fields) && hit.fields.length && (Date.now() - Number(hit.at || 0)) < TTL_MS) {
        return { categoryId: cid, typeId: tid, fields: hit.fields, total: hit.fields.length, cached: true };
      }
    } catch (_e) { /* 缓存读失败就当没有 */ }
  }

  const reply = await ozonPost(ENDPOINTS.categoryAttributes, {
    description_category_id: cid, type_id: tid, language: 'ZH_HANS',
  }, options);
  const raw = Array.isArray(reply && reply.result) ? reply.result : [];
  const fields = raw.map((item) => {
    const dictionaryId = Number(item && item.dictionary_id) || 0;
    const isCollection = Boolean(item && item.is_collection);
    return {
      attributeId: Number(item && item.id),
      name: String((item && item.name) || ''),
      required: Boolean(item && item.is_required),
      dictionaryId,
      // ERP 里这两项决定「能不能编辑」和「填文本还是选下拉」
      valuePolicy: dictionaryId ? 'STRICT_DICTIONARY' : 'FREE_TEXT',
      editorMode: dictionaryId ? 'DROPDOWN' : 'TEXT',
      valueType: String((item && item.type) || 'String'),
      cardinality: isCollection ? 'MULTIPLE' : 'SINGLE',
      maxValues: isCollection ? 10 : 1,
      isCollection,
      isAspect: Boolean(item && item.is_aspect),
      // 变体属性（颜色/尺码）Ozon 侧由 is_aspect 区分；这里保留 ownership:'SKU' 兼容旧调用方，
      // 调用方可通过 isAspect / isCollection 识别真实变体维度。
      ownership: 'SKU',
      description: String((item && item.description) || '').slice(0, 400),
    };
  }).filter((f) => Number.isSafeInteger(f.attributeId) && f.attributeId > 0 && f.name);

  // 写缓存（失败不影响返回）
  if (fields.length) {
    try {
      await chrome.storage.session.set({ [cacheKey]: { at: Date.now(), fields } });
    } catch (_e) { /* 配额或权限问题忽略 */ }
  }
  return { categoryId: cid, typeId: tid, fields, total: fields.length, cached: false };
}

/**
 * 查字典值（直连）。query 用 `value` 参数，Ozon 对部分字典（如品牌）忽略它，
 * 所以调用方仍需准备兜底 id。
 */
async function readAttributeValues(input, options = {}) {
  // 批量模式：一次消息取多个 attributeId。
  // 逐个属性各发一条消息时，某个属性偶发不回就要等满超时；27 个属性能拖成几分钟。
  const batchIds = Array.isArray(input && input.attributeIds)
    ? input.attributeIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)
    : [];
  if (batchIds.length) {
    const startedAt = Date.now();
    const values = {};
    for (let i = 0; i < batchIds.length; i += 6) {
      const chunk = batchIds.slice(i, i + 6);
      const rows = await Promise.all(chunk.map((id) => readAttributeValues(
        Object.assign({}, input, { attributeIds: null, attributeId: id }), options,
      ).catch(() => ({ values: [], hasNext: false }))));
      chunk.forEach((id, index) => { values[id] = (rows[index] && rows[index].values) || []; });
    }
    return { values, batch: true, elapsedMs: Date.now() - startedAt };
  }
  const cid = Number(input && input.categoryId), tid = Number(input && input.typeId);
  const attributeId = Number(input && input.attributeId);
  if (!Number.isSafeInteger(attributeId) || attributeId <= 0) throw new Error('属性 ID 无效');
  if (!Number.isSafeInteger(cid) || !Number.isSafeInteger(tid)) throw new Error('类目/类型 ID 无效');
  const body = {
    description_category_id: cid, type_id: tid, attribute_id: attributeId,
    language: String((input && input.language) || 'ZH_HANS'), limit: Math.min(Math.max(Number(input && input.limit) || 50, 1), 1000),
    last_value_id: Number(input && input.lastValueId) || 0,
  };
  const query = String((input && input.query) || '').trim();
  if (query) body.value = query;
  const reply = await ozonPost(ENDPOINTS.attributeValues, body, options);
  const raw = Array.isArray(reply && reply.result) ? reply.result : [];
  return {
    values: raw.map((v) => ({ id: Number(v && v.id), value: String((v && v.value) || '') }))
      .filter((v) => Number.isSafeInteger(v.id) && v.id > 0),
    hasNext: Boolean(reply && reply.has_next),
  };
}

// MV3 service worker 是 classic script，不支持 ES module。
// 这里挂到 globalThis，由 service-worker.js 用 importScripts 引入。
globalThis.SSERP_DIRECT_OZON = Object.freeze({
  DIRECT_CREDENTIALS_KEY,
  ENDPOINTS,
  readCredentials,
  writeCredentials,
  ozonPost,
  async existingImportTask(body) {
    const credentials = await readCredentials();
    if (!credentials) throw new Error('尚未配置 Ozon 直连凭据');
    const result = await inspectProductImport(credentials.clientId, body);
    return result?.replayTaskId || null;
  },
  probe,
  // 2026-11：属性 schema 与字典也走直连，不再依赖 ERP 的 EDITOR_ATTRIBUTES /
  // EDITOR_DICTIONARY（那条路实测会挂死，且一条 postMessage 都不发出）。
  readCategoryAttributes,
  readAttributeValues,
});