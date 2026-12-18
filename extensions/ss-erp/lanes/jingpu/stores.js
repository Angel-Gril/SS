// 本地多 Ozon 店铺管理（P4c，Feature C）：在浏览器本机保存多组 Ozon 店铺（Client-Id / Api-Key / 备注名 / 可选 ERP shopId），
// 顶栏下拉一键切换，不用每次换店重填 Key；切换时同步写入后台的 ss-erp:direct-ozon-credentials-write。
// 若填了对应的 ERP shopId，第 6a/6b 转存图片（兼容本地 ERP 的 ozon-cdn 登录态兜底）和第 9 阶段同步都会自动带上它。
export const OZON_STORES_KEY = 'ss-erp:jingpu:ozon-stores:v1';
export const STORE_TYPES = Object.freeze({ CROSS_BORDER: 'cross-border', LOCAL: 'local' });
export const BRAND_POLICIES = Object.freeze({ NONE: 'none', OWN: 'own', SOURCE: 'source' });

const CLIENT_ID_SHAPE = /^\d{4,12}$/u;
const SHOP_ID_SHAPE = /^[A-Za-z0-9_-]{4,64}$/u;
const MAX_STORES = 30;
const VALID_STORE_TYPES = new Set(Object.values(STORE_TYPES));
const VALID_BRAND_POLICIES = new Set(Object.values(BRAND_POLICIES));

const text = (value) => String(value ?? '').trim();

function sanitizeStore(raw) {
  const clientId = text(raw?.clientId);
  const apiKey = text(raw?.apiKey);
  if (!CLIENT_ID_SHAPE.test(clientId) || apiKey.length < 20) return null;
  const erpShopId = text(raw?.erpShopId);
  const storeType = VALID_STORE_TYPES.has(text(raw?.storeType)) ? text(raw?.storeType) : STORE_TYPES.CROSS_BORDER;
  const ownBrand = text(raw?.ownBrand).slice(0, 60);
  let brandPolicy = VALID_BRAND_POLICIES.has(text(raw?.brandPolicy)) ? text(raw?.brandPolicy) : BRAND_POLICIES.NONE;
  if (brandPolicy === BRAND_POLICIES.OWN && !ownBrand) brandPolicy = BRAND_POLICIES.NONE;
  const defaultStock = Number.isSafeInteger(Number(raw?.defaultStock)) && Number(raw?.defaultStock) >= 0 && Number(raw?.defaultStock) <= 100000 ? Number(raw.defaultStock) : undefined;
  const defaultWarehouseId = Number.isSafeInteger(Number(raw?.defaultWarehouseId)) && Number(raw?.defaultWarehouseId) > 0 ? Number(raw.defaultWarehouseId) : undefined;
  const watermarkText = text(raw?.watermarkText).slice(0, 40);
  const watermarkLocked = Boolean(raw?.watermarkLocked && watermarkText);
  return {
    clientId, apiKey, label: text(raw?.label).slice(0, 60) || `店铺 ${clientId}`,
    erpShopId: SHOP_ID_SHAPE.test(erpShopId) ? erpShopId : '', storeType, brandPolicy, ownBrand,
    ...(watermarkText ? { watermarkText, watermarkLocked } : {}),
    ...(defaultStock !== undefined ? { defaultStock } : {}),
    ...(defaultWarehouseId !== undefined ? { defaultWarehouseId } : {}),
    savedAt: Number(raw?.savedAt) || 0,
  };
}

/** 从 storage 读出的原始对象 → 规范化的 { activeClientId, stores }。 */
export function normalizeStoreState(raw) {
  const seen = new Set();
  const stores = [];
  for (const item of Array.isArray(raw?.stores) ? raw.stores : []) {
    const clean = sanitizeStore(item);
    if (!clean || seen.has(clean.clientId)) continue;
    seen.add(clean.clientId);
    stores.push(clean);
    if (stores.length >= MAX_STORES) break;
  }
  const active = text(raw?.activeClientId);
  const activeClientId = stores.some((one) => one.clientId === active) ? active : (stores[0]?.clientId || '');
  return { activeClientId, stores };
}

/** 校验并整理新增/编辑的一条店铺配置；修改已有店铺且 Api-Key 留空时沿用已存的那把。 */
export function prepareStoreEntry(input, previous) {
  const clientId = text(input?.clientId);
  if (!CLIENT_ID_SHAPE.test(clientId)) throw new Error('Client-Id 应为 4～12 位数字');
  const apiKey = text(input?.apiKey) || text(previous?.apiKey);
  if (apiKey.length < 20) throw new Error('Api-Key 长度异常（至少 20 个字符）');
  const erpShopId = text(input?.erpShopId);
  if (erpShopId && !SHOP_ID_SHAPE.test(erpShopId)) throw new Error('ERP 店铺 ID 格式不对（应为字母、数字或连字符）');
  const rawType = text(input?.storeType ?? previous?.storeType);
  const storeType = VALID_STORE_TYPES.has(rawType) ? rawType : STORE_TYPES.CROSS_BORDER;
  const ownBrand = text(input?.ownBrand !== undefined ? input.ownBrand : previous?.ownBrand).slice(0, 60);
  const rawPolicy = text(input?.brandPolicy ?? previous?.brandPolicy);
  const brandPolicy = VALID_BRAND_POLICIES.has(rawPolicy) ? rawPolicy : BRAND_POLICIES.NONE;
  if (brandPolicy === BRAND_POLICIES.OWN && !ownBrand) {
    throw new Error('选择「使用自有品牌」时请填写店铺自有品牌名');
  }
  const watermarkText = text(input?.watermarkText !== undefined ? input.watermarkText : previous?.watermarkText).slice(0, 40);
  const watermarkLocked = Boolean((input?.watermarkLocked !== undefined ? input.watermarkLocked : previous?.watermarkLocked) && watermarkText);
  return {
    clientId, apiKey, label: text(input?.label).slice(0, 60) || text(previous?.label).slice(0, 60) || `店铺 ${clientId}`,
    erpShopId, storeType, brandPolicy, ownBrand,
    ...(watermarkText ? { watermarkText, watermarkLocked } : {}),
    ...(previous?.defaultStock !== undefined ? { defaultStock: previous.defaultStock } : {}),
    ...(previous?.defaultWarehouseId !== undefined ? { defaultWarehouseId: previous.defaultWarehouseId } : {}),
    savedAt: Date.now(),
  };
}

/** 按店铺记住最近一次确认的初始库存与仓库，下次审核自动预填。 */
export async function rememberStoreDefaults(storage, clientId, { stock, warehouseId } = {}) {
  if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') return null;
  const state = await readStoreState(storage);
  const targetId = text(clientId) || state.activeClientId;
  const idx = state.stores.findIndex((one) => one.clientId === targetId);
  if (idx < 0) return null;
  const patch = {};
  if (Number.isSafeInteger(Number(stock)) && Number(stock) >= 0 && Number(stock) <= 100000) patch.defaultStock = Number(stock);
  if (Number.isSafeInteger(Number(warehouseId)) && Number(warehouseId) > 0) patch.defaultWarehouseId = Number(warehouseId);
  if (!Object.keys(patch).length) return state.stores[idx];
  const next = { ...state, stores: state.stores.map((s, i) => (i === idx ? { ...s, ...patch } : s)) };
  await writeStoreState(storage, next);
  return next.stores[idx];
}

/** 解析当前店铺的上架品牌策略（默认跨境无品牌；本土/自有品牌店按 ownBrand 替换）。 */
export function resolveStoreBrandPolicy(store) {
  const policy = VALID_BRAND_POLICIES.has(text(store?.brandPolicy)) ? text(store?.brandPolicy) : BRAND_POLICIES.NONE;
  const ownBrand = text(store?.ownBrand).slice(0, 60);
  if (policy === BRAND_POLICIES.OWN && ownBrand) return { mode: BRAND_POLICIES.OWN, brand: ownBrand };
  if (policy === BRAND_POLICIES.SOURCE) return { mode: BRAND_POLICIES.SOURCE, brand: '' };
  return { mode: BRAND_POLICIES.NONE, brand: '' };
}

/** 新增或更新一个店铺并设为当前店铺。 */
export function upsertStore(rawState, input) {
  const state = normalizeStoreState(rawState);
  const existing = state.stores.find((one) => one.clientId === text(input?.clientId)) || null;
  const entry = prepareStoreEntry(input, existing);
  const stores = existing
    ? state.stores.map((one) => (one.clientId === entry.clientId ? entry : one))
    : [...state.stores.slice(0, MAX_STORES - 1), entry];
  return { state: { activeClientId: entry.clientId, stores }, entry };
}

/** 切换当前店铺。 */
export function selectStore(rawState, clientId) {
  const state = normalizeStoreState(rawState);
  const target = state.stores.find((one) => one.clientId === text(clientId)) || null;
  if (!target) throw new Error(`找不到已保存的店铺：${text(clientId).slice(0, 30)}`);
  return { state: { activeClientId: target.clientId, stores: state.stores }, active: target };
}

/** 删除一个已保存的店铺；删掉的是当前店铺时切到剩下的第一个。 */
export function removeStore(rawState, clientId) {
  const state = normalizeStoreState(rawState);
  const stores = state.stores.filter((one) => one.clientId !== text(clientId));
  const activeClientId = stores.some((one) => one.clientId === state.activeClientId)
    ? state.activeClientId
    : (stores[0]?.clientId || '');
  return { activeClientId, stores };
}

export function activeStoreOf(rawState) {
  const state = normalizeStoreState(rawState);
  return state.stores.find((one) => one.clientId === state.activeClientId) || null;
}

export async function readStoreState(storage) {
  if (!storage || typeof storage.get !== 'function') return { activeClientId: '', stores: [] };
  try {
    return normalizeStoreState(await storage.get(OZON_STORES_KEY));
  } catch {
    return { activeClientId: '', stores: [] };
  }
}

export async function writeStoreState(storage, state) {
  const clean = normalizeStoreState(state);
  await storage.set(OZON_STORES_KEY, clean);
  return clean;
}

/** 当前选中 Ozon 店铺对应的 ERP shopId（未配置时返回空串）。 */
export async function activeErpShopId(storage) {
  return activeStoreOf(await readStoreState(storage))?.erpShopId || '';
}

const DEFAULT_ERP_ORIGIN = 'https://ss-erp.com';

function originOfUrl(raw) {
  const value = text(raw);
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

/**
 * 读取扩展与 ERP 的设备连接状态（只读非敏感元数据，绝不读取或暴露 refreshToken）。
 * 返回 { status: 'paired' | 'revoked' | 'unpaired', erpOrigin, connectUrl, expiresAt }。
 */
export async function readErpConnectionState(storage) {
  const fallback = {
    status: 'unpaired',
    erpOrigin: DEFAULT_ERP_ORIGIN,
    connectUrl: `${DEFAULT_ERP_ORIGIN}/dashboard?extensionAuth=connect`,
    expiresAt: '',
  };
  if (!storage || typeof storage.get !== 'function') return fallback;
  try {
    const [cred, authority, conn, endpoint] = await Promise.all([
      storage.get('ss-erp:extension-device:credential:v1'),
      storage.get('ss-erp:extension-device-authority:v1'),
      storage.get('ss_erp_connection'),
      storage.get('ozon-calc:erp-endpoint'),
    ]);
    const erpOrigin = originOfUrl(cred?.baseUrl)
      || originOfUrl(conn?.baseUrl)
      || originOfUrl(endpoint)
      || DEFAULT_ERP_ORIGIN;
    const hasSession = Boolean(text(cred?.sessionId));
    const status = hasSession ? 'paired' : (authority ? 'revoked' : 'unpaired');
    return {
      status,
      erpOrigin,
      connectUrl: `${erpOrigin}/dashboard?extensionAuth=connect`,
      expiresAt: hasSession ? text(cred?.expiresAt) : '',
    };
  } catch {
    return fallback;
  }
}
