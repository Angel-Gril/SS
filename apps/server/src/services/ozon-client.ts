import { normalizeV4Posting } from './ozon-order-sync-contract.js';
import { downloadOzonLabel } from './ozon-label-download.js';

interface OzonConfig {
  clientId: string;
  apiKey: string;
  maxRetries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  requestFetch?: typeof globalThis.fetch;
}

interface OzonRequestOptions {
  method?: string;
  body?: unknown;
  skipRetry?: boolean;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

export interface OzonAttributeValue {
  id: number;
  value: string;
  info: string;
  picture: string;
}

export interface OzonAttributeValuePage<T extends { id: number } = OzonAttributeValue> {
  values: T[];
  hasNext: boolean;
  nextCursor: number | null;
}

export type OzonAttributeValuesPage = OzonAttributeValuePage<OzonAttributeValue>;

export interface OzonAttributeValuesParams {
  description_category_id: number;
  type_id: number;
  attribute_id: number;
  language?: string;
  last_value_id?: number;
  limit?: number;
}

export interface OzonAttributeValueSearchParams {
  description_category_id: number;
  type_id: number;
  attribute_id: number;
  value: string;
  language?: string;
  limit?: number;
}

export interface OzonAttributePaginationLimits {
  maxPages?: number;
  maxRows?: number;
}

export interface CompleteOzonAttributeValues<T extends { id: number }> {
  values: T[];
  complete: true;
  pageCount: number;
  finalCursor: number;
}

export async function collectOzonAttributeValuePages<T extends { id: number }>(
  fetchPage: (cursor: number, limit: number) => Promise<OzonAttributeValuePage<T>>,
  options: OzonAttributePaginationLimits & { initialCursor?: number; pageSize?: number } = {},
): Promise<CompleteOzonAttributeValues<T>> {
  const maxPages = positiveInt(options.maxPages, 100);
  const maxRows = positiveInt(options.maxRows, 100_000);
  const pageSize = positiveInt(options.pageSize, 5000);
  const initialCursor = Number(options.initialCursor);
  let cursor = Number.isSafeInteger(initialCursor) && initialCursor >= 0 ? initialCursor : 0;
  let pageCount = 0;
  let observedRows = 0;
  const values: T[] = [];
  const seenIds = new Set<number>();

  while (true) {
    const remainingRows = maxRows - observedRows;
    if (remainingRows <= 0) {
      throw new Error(`Ozon attribute dictionary exceeded row limit ${maxRows}`);
    }
    const page = await fetchPage(cursor, Math.min(pageSize, remainingRows));
    pageCount += 1;
    const pageValues = Array.isArray(page.values) ? page.values : [];
    observedRows += pageValues.length;
    if (observedRows > maxRows) {
      throw new Error(`Ozon attribute dictionary exceeded row limit ${maxRows}`);
    }

    let newValueCount = 0;
    for (const value of pageValues) {
      const id = Number(value?.id);
      if (!Number.isSafeInteger(id) || id <= 0 || seenIds.has(id)) continue;
      seenIds.add(id);
      values.push(value);
      newValueCount += 1;
    }

    const nextCursor = Number(page.nextCursor);
    if (!page.hasNext) {
      return {
        values,
        complete: true,
        pageCount,
        finalCursor: Number.isSafeInteger(nextCursor) && nextCursor > cursor ? nextCursor : cursor,
      };
    }
    if (observedRows >= maxRows) {
      throw new Error(`Ozon attribute dictionary exceeded row limit ${maxRows}`);
    }
    if (pageCount >= maxPages) {
      throw new Error(`Ozon attribute dictionary exceeded page limit ${maxPages}`);
    }
    if (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor || newValueCount === 0) {
      throw new Error('Ozon attribute dictionary pagination cursor did not advance');
    }
    cursor = nextCursor;
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function positiveInt(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

async function readOzonResponseText(response: Response, limit?: number): Promise<string> {
  if (limit === undefined) return response.text();
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 32 * 1024 * 1024) throw new Error('Invalid Ozon JSON response limit');
  if (Number(response.headers.get('content-length') || 0) > limit) {
    await response.body?.cancel(); throw new Error('Ozon JSON response exceeds size limit');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing Ozon JSON response body');
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error('Ozon JSON response exceeds size limit'); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks).toString('utf8');
}

import { ProxyAgent, fetch as undiciFetch } from 'undici';
const PROXY_URL =
  process.env.HTTPS_PROXY || process.env.https_proxy ||
  process.env.HTTP_PROXY || process.env.http_proxy ||
  process.env.ALL_PROXY || process.env.all_proxy || '';
const proxyDispatcher = PROXY_URL ? new ProxyAgent(PROXY_URL) : undefined;
const httpFetch: typeof globalThis.fetch = proxyDispatcher
  ? ((url: any, init: any) => undiciFetch(url, { ...init, dispatcher: proxyDispatcher }) as any)
  : globalThis.fetch;

export class OzonClient {
  private baseUrl = 'https://api-seller.ozon.ru';
  private clientId: string;
  private apiKey: string;
  private maxRetries: number;
  private baseDelayMs: number;
  private timeoutMs: number;
  private requestFetch: typeof globalThis.fetch;

  constructor(config: OzonConfig) {
    this.clientId = config.clientId;
    this.apiKey = config.apiKey;
    this.maxRetries = config.maxRetries ?? 3;
    this.baseDelayMs = config.baseDelayMs ?? 2000;
    this.timeoutMs = config.timeoutMs ?? positiveInt(process.env.OZON_API_TIMEOUT_MS, 20_000);
    this.requestFetch = config.requestFetch || httpFetch;
  }

  async request<T = unknown>(path: string, options: OzonRequestOptions = {}): Promise<T> {
    const { method = 'POST', body, skipRetry } = options;
    const maxAttempts = skipRetry ? 1 : this.maxRetries + 1;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;

    let lastError: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = timeoutMs > 0 ? new AbortController() : null;
      const timeout = controller
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
      timeout?.unref?.();

      try {
        const res = await this.requestFetch(`${this.baseUrl}${path}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'Client-Id': this.clientId,
            'Api-Key': this.apiKey,
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller?.signal,
        });
        if (res.status === 429 && attempt < maxAttempts - 1) {
          const retryAfter = Number(res.headers.get('retry-after')) || 0;
          const wait = retryAfter > 0 ? retryAfter * 1000 : this.baseDelayMs * 2 ** attempt;
          await readOzonResponseText(res, options.maxResponseBytes);
          if (timeout) clearTimeout(timeout);
          await sleep(wait);
          continue;
        }

        if (res.status >= 500 && res.status < 600 && attempt < maxAttempts - 1) {
          await readOzonResponseText(res, options.maxResponseBytes);
          if (timeout) clearTimeout(timeout);
          await sleep(this.baseDelayMs * 2 ** attempt);
          continue;
        }

        if (!res.ok) {
          const text = await readOzonResponseText(res, options.maxResponseBytes);
          throw new OzonApiError(res.status, text, path);
        }

        if (options.maxResponseBytes === undefined) return await res.json() as T;
        return JSON.parse(await readOzonResponseText(res, options.maxResponseBytes)) as T;
      } catch (e) {
        if (e instanceof OzonApiError) throw e;
        const normalizedError = new OzonNetworkError(path, e, timeoutMs);
        lastError = normalizedError;
        if (attempt < maxAttempts - 1) {
          await sleep(this.baseDelayMs * 2 ** attempt);
          continue;
        }
        throw normalizedError;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }
    throw lastError ?? new Error(`OZON request failed after ${maxAttempts} attempts: ${path}`);
  }

  async requestBinary(path: string, body: unknown): Promise<{ buffer: Buffer; contentType: string }> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Id': this.clientId,
        'Api-Key': this.apiKey,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new OzonApiError(res.status, text, path);
    }

    const arrayBuffer = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType: res.headers.get('content-type') || 'application/pdf',
    };
  }

  async testConnection(): Promise<{ success: boolean; name?: string; error?: string }> {
    try {
      const data = await this.getSellerInfo();
      return { success: true, name: data.name };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'Unknown error' };
    }
  }

  async getSellerInfo(): Promise<{ name: string }> {
    const res = await this.request<{
      company: { name: string; legal_name: string; country: string };
    }>('/v1/seller/info');
    return { name: res.company.name };
  }

  async getPromotionActions(): Promise<unknown> {
    return this.request('/v1/actions', { method: 'GET' });
  }

  async getPromotionProducts(actionId: number, params: { limit?: number; last_id?: string } = {}): Promise<unknown> {
    return this.request('/v2/actions/products', {
      body: {
        action_id: actionId,
        limit: params.limit ?? 100,
        last_id: params.last_id ?? '',
      },
    });
  }

  async deactivatePromotionProducts(actionId: number, productIds: number[]): Promise<unknown> {
    return this.request('/v2/actions/products/deactivate', {
      body: {
        action_id: actionId,
        product_ids: productIds.map(String),
      },
    });
  }

  /**
   * 促销止损真闭环：优先调用 /v2/actions/products/deactivate；若店铺已切入 Ozon「统一价格 / 自动入促」
   * 导致旧接口报 400，自动走 /v1/product/import/prices 关闭 auto_action_enabled + auto_add_to_ozon_actions_list_enabled 并抬高 min_price。
   */
  async deactivateOrProtectPromotionProducts(
    actionId: number,
    items: Array<{
      productId: number;
      price?: string | number | null;
      oldPrice?: string | number | null;
      minPrice?: string | number | null;
      currencyCode?: string | null;
    }>,
  ): Promise<{
    mode: 'deactivated' | 'unified_price_protection';
    raw: unknown;
    protectedCount: number;
  }> {
    const productIds = Array.from(new Set(items.map((x) => Number(x.productId)).filter((n) => Number.isSafeInteger(n) && n > 0)));
    if (!productIds.length) {
      return { mode: 'deactivated', raw: { result: { product_ids: [], rejected: [] } }, protectedCount: 0 };
    }
    try {
      const raw = await this.deactivatePromotionProducts(actionId, productIds);
      return { mode: 'deactivated', raw, protectedCount: productIds.length };
    } catch (error: any) {
      const rawMsg = String(error?.publicMessage || error?.message || error || '');
      const isUnifiedPriceReject =
        /unified\s*price|auto[_\s-]?action|not\s+allowed\s+to\s+deactivate|automatic\s+promotion|min[_\s-]?price/iu.test(rawMsg);
      if (!isUnifiedPriceReject) throw error;

      const basePayloads = items
        .filter((x) => Number.isSafeInteger(Number(x.productId)) && Number(x.productId) > 0 && Number(x.price) > 0)
        .map((x) => ({
          product_id: Number(x.productId),
          price: Number(x.price).toFixed(2),
          ...(Number(x.oldPrice) > Number(x.price) ? { old_price: Number(x.oldPrice).toFixed(2) } : {}),
          ...(Number(x.minPrice) > 0 ? { min_price: Number(x.minPrice).toFixed(2) } : {}),
          currency_code: String(x.currencyCode || 'CNY').toUpperCase(),
        }));
      if (!basePayloads.length) throw error;

      // Cross-border Ozon accounts reject auto_add_to_ozon_actions_list_enabled with HTTP 403 PermissionDenied;
      // prefer auto_action_enabled: 'DISABLED', and gracefully degrade to min_price-only if an account forbids it too.
      let updated: Awaited<ReturnType<OzonClient['updatePrices']>>;
      try {
        updated = await this.updatePrices(basePayloads.map((p) => ({ ...p, auto_action_enabled: 'DISABLED' as const })));
      } catch (priceErr: any) {
        const priceErrMsg = String(priceErr?.publicMessage || priceErr?.message || priceErr || '');
        const isAutoFlagPermissionDenied =
          Number(priceErr?.status) === 403
          || /permission\s+check\s+failed|cannot\s+use\s+auto_action_enabled|PermissionDenied/iu.test(priceErrMsg);
        if (!isAutoFlagPermissionDenied) throw priceErr;
        updated = await this.updatePrices(basePayloads);
      }
      const okCount = (updated.result || []).filter((r) => r && r.updated).length;
      return { mode: 'unified_price_protection', raw: updated, protectedCount: okCount };
    }
  }

  async getProductList(params: {
    last_id?: string;
    limit?: number;
    filter?: {
      visibility?: string;
      offer_id?: string[];
      product_id?: number[];
    };
  }): Promise<{
    items: OzonProductListItem[];
    total: number;
    total_items?: number;
    last_id: string;
  }> {
    const body = { ...params, filter: params.filter || { visibility: 'ALL' } };
    const res = await this.request<{
      result: { items: OzonProductListItem[]; total?: number; total_items?: number; last_id: string };
    }>('/v3/product/list', { body });
    return { ...res.result, total: res.result.total_items ?? res.result.total ?? 0 };
  }

  async getProductInfo(params: {
    product_id?: number;
    offer_id?: string;
    sku?: number;
  }): Promise<OzonProductInfo> {
    const items = await this.getProductInfoList([params.product_id!]);
    return items[0]!;
  }

  async getProductInfoList(productIds: number[]): Promise<OzonProductInfo[]> {
    const res = await this.request<{ items: OzonProductInfo[] }>(
      '/v3/product/info/list',
      { body: { product_id: productIds } },
    );
    return res.items;
  }

  async getProductStocks(productIds: number[]): Promise<OzonProductStockInfo[]> {
    const out: OzonProductStockInfo[] = [];
    for (let i = 0; i < productIds.length; i += 100) {
      const batch = productIds.slice(i, i + 100);
      const res = await this.request<{ items?: OzonProductStockInfo[]; result?: { items?: OzonProductStockInfo[] } }>(
        '/v4/product/info/stocks',
        { body: { filter: { product_id: batch }, limit: batch.length } },
      );
      out.push(...(res.items ?? res.result?.items ?? []));
      if (i + 100 < productIds.length) await sleep(500);
    }
    return out;
  }

  async getWarehouseList(): Promise<OzonWarehouse[]> {
    const res = await this.request<{ warehouses: OzonWarehouse[] }>('/v2/warehouse/list', {
      body: {},
    });
    return res.warehouses ?? [];
  }

  async listFboWarehouses(filterBySupplyType?: string): Promise<OzonFboWarehouse[]> {
    const res = await this.request<{ result: OzonFboWarehouse[] }>('/v1/warehouse/fbo/list', {
      body: filterBySupplyType ? { filter_by_supply_type: filterBySupplyType } : {},
    });
    return res.result ?? [];
  }

  async createWarehouseAggregator(payload: OzonAggregatorWarehousePayload): Promise<{ operation_id: string }> {
    return this.request('/v1/warehouse/erfbs/aggregator/create', { body: payload });
  }

  async createWarehouseNonIntegrated(payload: OzonNonIntegratedWarehousePayload): Promise<{ operation_id: string }> {
    return this.request('/v1/warehouse/erfbs/non-integrated/create', { body: payload });
  }

  async updateWarehouseErfbs(payload: { warehouse_id: number; name?: string; phone?: string; address_coordinates: { latitude: number; longitude: number }; timetable_warehouse?: unknown }): Promise<{ operation_id: string }> {
    return this.request('/v1/warehouse/erfbs/update', { body: payload });
  }

  async updateAggregatorDeliveryMethod(payload: OzonAggregatorDeliveryMethodPayload): Promise<{ operation_id: string }> {
    const method = payload.delivery_method;
    const methodId = payload.delivery_method_id ?? method.delivery_method_id;
    if (!Number.isSafeInteger(methodId) || !methodId || methodId <= 0) throw new Error('更新物流方式需要明确的 delivery_method_id');
    const { delivery_method_id: _id, ...fields } = method;
    if (fields.delivery_costs && Object.keys(fields.delivery_costs).some(key => !['min_weight', 'max_weight', 'min_order_price', 'max_order_price', 'seller_payment'].includes(key))) {
      throw new Error('旧版配送费用字段已停用，请重新配置计重、订单金额区间和 seller_payment');
    }
    return this.request('/v1/warehouse/erfbs/aggregator/delivery-method/update', {
      body: { ...fields, warehouse_id: payload.warehouse_id, delivery_method_id: methodId }, skipRetry: true,
    });
  }

  async updateNonIntegratedDeliveryMethod(payload: { warehouse_id: number; delivery_method: unknown }): Promise<{ operation_id: string }> {
    return this.request('/v1/warehouse/erfbs/non-integrated/delivery-method/update', { body: payload });
  }

  async getOperationStatus(operationId: string): Promise<OzonOperationStatus> {
    const res = await this.request<OzonOperationStatus>('/v1/warehouse/operation/status', {
      body: { operation_id: operationId },
    });
    return res;
  }

  async listDeliveryMethods(params: { limit?: number; offset?: number; filter?: { provider_id?: number; status?: string; warehouse_id?: number | null } } = {}): Promise<OzonDeliveryMethod[]> {
    const res = await this.request<{ result?: OzonDeliveryMethod[]; delivery_methods?: OzonDeliveryMethod[] }>('/v2/delivery-method/list', {
      body: { limit: params.limit ?? 50, offset: params.offset ?? 0, filter: params.filter ?? {} },
    });
    return res.delivery_methods ?? res.result ?? [];
  }

  async listDeliveryPoints(): Promise<OzonDeliveryPoint[]> {
    const res = await this.request<{ points: OzonDeliveryPoint[] }>('/v1/delivery/point/list', {
      body: {},
    });
    return res.points ?? [];
  }

  // 搜索 FBS 仓库的 drop-off 点（按地址搜索，对应官方"在地图上选择"+ 自动匹配）
  async searchFbsDropOffPoints(params: {
    address?: string;
    coordinates?: { latitude: number; longitude: number };
    countryCode?: string;
    isKgt?: boolean;
    types?: string[];
    warehouseId?: number;
  } = {}): Promise<OzonDropOffPoint[]> {
    if (!hasValidCoordinates(params.coordinates)) {
      throw new Error('搜索 FBS 揽收点需要仓库经纬度，请先选择或填写仓库位置');
    }
    const res = await this.request<{ points?: OzonDropOffPoint[]; result?: OzonDropOffPoint[] }>(
      '/v1/warehouse/fbs/create/drop-off/list',
      {
        body: {
          coordinates: params.coordinates,
          country_code: params.countryCode ?? 'CN',
          is_kgt: params.isKgt ?? false,
          search: { address: params.address ?? '', types: params.types ?? ['PPZ'] },
          warehouse_id: params.warehouseId ?? 0,
        },
      },
    );
    return res.points ?? res.result ?? [];
  }

  // 获取 FBS 仓库的退货点列表
  async listFbsReturnPoints(params: {
    coordinates?: { latitude: number; longitude: number };
    countryCode?: string;
    address?: string;
    types?: string[];
    limit?: number;
    lastId?: number;
    selectedDropoffPointId?: number;
  } = {}): Promise<OzonReturnPoint[]> {
    const res = await this.request<{ points?: OzonReturnPoint[]; result?: OzonReturnPoint[] }>(
      '/v1/warehouse/fbs/create/return-point/list',
      {
        body: {
          coordinates: params.coordinates ?? { latitude: 0, longitude: 0 },
          country_code: params.countryCode ?? 'CN',
          last_id: params.lastId ?? 0,
          limit: params.limit ?? 50,
          search: { address: params.address ?? '', types: params.types ?? ['PVZ'] },
          selected_dropoff_point_id: params.selectedDropoffPointId ?? 0,
        },
      },
    );
    return res.points ?? res.result ?? [];
  }

  // 创建 FBS 仓库（rFBS 跨境）
  async createFbsWarehouse(payload: OzonFbsCreatePayload): Promise<{ operation_id: string }> {
    return this.request<{ operation_id: string }>('/v1/warehouse/fbs/create', {
      body: payload,
    });
  }

  async updateFbsWarehouse(payload: OzonFbsCreatePayload & { warehouse_id: number }): Promise<{ operation_id: string }> {
    return this.request<{ operation_id: string }>('/v1/warehouse/fbs/update', {
      body: payload,
    });
  }

  async updateStock(
    stocks: { offer_id: string; product_id: number; stock: number; warehouse_id: number }[],
  ): Promise<{ result: unknown[] }> {
    if (stocks.length <= 100) {
      return this.request('/v2/products/stocks', { body: { stocks } });
    }
    const merged: unknown[] = [];
    for (let i = 0; i < stocks.length; i += 100) {
      const chunk = stocks.slice(i, i + 100);
      const res = await this.request<{ result: unknown[] }>('/v2/products/stocks', {
        body: { stocks: chunk },
      });
      merged.push(...(res.result ?? []));
      if (i + 100 < stocks.length) await sleep(1000);
    }
    return { result: merged };
  }

  async getPostingsList(params: {
    dir?: string;
    sort_dir?: 'ASC' | 'DESC';
    filter?: {
      since?: string;
      to?: string;
      status?: string;
      statuses?: string[];
    };
    limit?: number;
    offset?: number;
    cursor?: string;
    with?: { analytics_data?: boolean; financial_data?: boolean; addressee?: boolean; barcodes?: boolean; legal_info?: boolean };
  }): Promise<{ postings: OzonPosting[]; has_next: boolean; cursor: string }> {
    const body = {
      sort_dir: params.sort_dir ?? (params.dir === 'ASC' ? 'ASC' : 'DESC'),
      filter: {
        ...(params.filter?.since ? { since: params.filter.since } : {}),
        ...(params.filter?.to ? { to: params.filter.to } : {}),
        ...(params.filter?.statuses ? { statuses: params.filter.statuses } : params.filter?.status ? { statuses: [params.filter.status] } : {}),
      },
      limit: Math.min(Math.max(params.limit ?? 100, 1), 100),
      cursor: params.cursor ?? '',
      with: { analytics_data: params.with?.analytics_data ?? false, financial_data: params.with?.financial_data ?? false,
        ...(params.with?.barcodes === undefined ? {} : { barcodes: params.with.barcodes }),
        ...(params.with?.legal_info === undefined ? {} : { legal_info: params.with.legal_info }) },
    };
    const res = await this.request<{ postings: any[]; has_next: boolean; cursor?: string }>(
      '/v4/posting/fbs/list', { body },
    );
    if (!Array.isArray(res.postings) || typeof res.has_next !== 'boolean'
      || (res.cursor != null && typeof res.cursor !== 'string')) throw new Error('Ozon posting response is invalid');
    return { postings: res.postings.map(normalizeV4Posting), has_next: res.has_next, cursor: res.cursor ?? '' };
  }

  async getDescriptionCategoryTree(params?: { language?: string }): Promise<OzonDescriptionCategory[]> {
    const res = await this.request<{ result: OzonDescriptionCategory[] }>('/v1/description-category/tree', {
      body: params || { language: 'DEFAULT' },
    });
    return res.result;
  }

  async getDescriptionCategoryAttributes(params: {
    description_category_id: number;
    type_id: number;
    language?: string;
  }): Promise<OzonCategoryAttribute[]> {
    const res = await this.request<{ result: OzonCategoryAttribute[] }>('/v1/description-category/attribute', {
      body: { ...params, language: params.language || 'DEFAULT' },
    });
    return res.result;
  }

  async getAttributeValuesPage(params: OzonAttributeValuesParams): Promise<OzonAttributeValuesPage> {
    const res = await this.request<{ result: OzonAttributeValue[]; has_next: boolean }>(
      '/v1/description-category/attribute/values',
      {
        body: {
          description_category_id: params.description_category_id,
          type_id: params.type_id,
          attribute_id: params.attribute_id,
          language: params.language || 'DEFAULT',
          last_value_id: params.last_value_id ?? 0,
          limit: params.limit ?? 5000,
        },
      },
    );
    const values = Array.isArray(res.result) ? res.result : [];
    let nextCursor: number | null = null;
    for (let index = values.length - 1; index >= 0; index -= 1) {
      const id = Number(values[index]?.id);
      if (Number.isSafeInteger(id) && id > 0) {
        nextCursor = id;
        break;
      }
    }
    return { values, hasNext: res.has_next === true, nextCursor };
  }

  async searchAttributeValues(params: OzonAttributeValueSearchParams): Promise<OzonAttributeValue[]> {
    const value = String(params.value || '').normalize('NFKC').trim();
    const limit = Math.min(100, positiveInt(params.limit, 100));
    if (!value || value.length > 200) throw new Error('Ozon attribute dictionary search value is invalid');
    const res = await this.request<{ result: OzonAttributeValue[] }>(
      '/v1/description-category/attribute/values/search',
      {
        body: {
          description_category_id: params.description_category_id,
          type_id: params.type_id,
          attribute_id: params.attribute_id,
          language: params.language || 'DEFAULT',
          value,
          limit,
        },
      },
    );
    return Array.isArray(res.result) ? res.result : [];
  }

  async getAttributeValues(
    params: OzonAttributeValuesParams,
    limits: OzonAttributePaginationLimits = {},
  ): Promise<OzonAttributeValue[]> {
    const result = await collectOzonAttributeValuePages(
      (cursor, limit) => this.getAttributeValuesPage({
        ...params,
        last_value_id: cursor,
        limit,
      }),
      {
        ...limits,
        initialCursor: params.last_value_id,
        pageSize: params.limit,
      },
    );
    return result.values;
  }

  async updatePrices(
    prices: {
      product_id: number;
      price: string;
      old_price?: string;
      min_price?: string;
      currency_code?: string;
      auto_action_enabled?: 'ENABLED' | 'DISABLED' | 'UNKNOWN';
      auto_add_to_ozon_actions_list_enabled?: 'ENABLED' | 'DISABLED' | 'UNKNOWN';
    }[],
  ): Promise<{ result: { updated: boolean; errors?: unknown[] }[] }> {
    if (prices.length <= 100) {
      return this.request('/v1/product/import/prices', { body: { prices } });
    }
    const merged: { updated: boolean; errors?: unknown[] }[] = [];
    for (let i = 0; i < prices.length; i += 100) {
      const chunk = prices.slice(i, i + 100);
      const res = await this.request<{ result: { updated: boolean; errors?: unknown[] }[] }>(
        '/v1/product/import/prices',
        { body: { prices: chunk } },
      );
      merged.push(...(res.result ?? []));
      if (i + 100 < prices.length) await sleep(1000);
    }
    return { result: merged };
  }

  async archiveProducts(product_id: number[]): Promise<{ result: boolean }> {
    return this.request('/v1/product/archive', { body: { product_id } });
  }

  async unarchiveProducts(product_id: number[]): Promise<{ result: boolean }> {
    return this.request('/v1/product/unarchive', { body: { product_id } });
  }

  async updateProductAttributes(items: OzonProductUpdateItem[]): Promise<{
    result: { task_id: number };
  }> {
    return this.request('/v1/product/attributes/update', { body: { items } });
  }

  async getProductInfoByOfferId(offer_ids: string[]): Promise<OzonProductInfo[]> {
    const res = await this.request<{ items: OzonProductInfo[] }>(
      '/v3/product/info/list',
      { body: { offer_id: offer_ids } },
    );
    return res.items;
  }

  async importProductPictures(params: { offer_id: string; images: string[]; color_image?: string; primary_image?: string }): Promise<{ task_id: number | string }> {
    return this.request('/v2/product/pictures/import', { body: { items: [params] }, skipRetry: true });
  }

  async getImportInfo(task_id: number | string): Promise<OzonImportInfo> {
    const res = await this.request<{ result: OzonImportInfo }>(
      '/v1/product/import/info',
      { body: { task_id } },
    );
    return res.result;
  }

  async waitForImportTask(task_id: number | string, options: { maxAttempts?: number; delayMs?: number } = {}): Promise<OzonImportInfo> {
    const maxAttempts = Math.min(Math.max(options.maxAttempts ?? 15, 1), 60);
    const delayMs = Math.min(Math.max(options.delayMs ?? 2000, 100), 10_000);
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) await sleep(delayMs);
      const info = await this.getImportInfo(task_id);
      const items = Array.isArray(info.items) ? info.items : [];
      const failures = items.filter((item) => item.status === 'failed' || (Array.isArray(item.errors) && item.errors.length > 0));
      if (failures.length) throw new Error(`Ozon 图片任务失败（任务 ${task_id}）：${failures.slice(0, 3).map((item) => (item.errors || []).map((e) => e.description || e.code).join(', ') || item.status).join('；')}`);
      if (items.length > 0 && items.every((item) => item.status === 'imported' || item.status === 'skipped')) return info;
    }
    throw new Error(`Ozon 图片任务超时（${task_id}），未重复提交`);
  }

  async importProducts(items: OzonImportItem[]): Promise<{ result: { task_id: number } }> {
    return this.request('/v3/product/import', { body: { items } });
  }

  async importProductsOnce(items: OzonImportItem[]): Promise<{ result: { task_id: number } }> {
    return this.request('/v3/product/import', { body: { items }, skipRetry: true });
  }

  async importBySku(items: { sku: number; name: string; offer_id: string; price: string; old_price: string; currency_code: string; vat: string }[]): Promise<{ result: { task_id: number; unmatched_sku_list?: number[] } }> {
    return this.request('/v1/product/import-by-sku', { body: { items } });
  }

  async getProductInfoAttributes(params: {
    product_id?: string[];
    offer_id?: string[];
    sku?: string[];
    limit?: number;
  }): Promise<OzonProductAttributesItem[]> {
    const filter: Record<string, unknown> = {};
    if (params.product_id?.length) filter.product_id = params.product_id;
    if (params.offer_id?.length) filter.offer_id = params.offer_id;
    if (params.sku?.length) filter.sku = params.sku;
    const res = await this.request<{ result: OzonProductAttributesItem[] }>(
      '/v4/product/info/attributes',
      { body: { filter, limit: params.limit ?? 100, sort_dir: 'ASC' } },
    );
    return res.result ?? [];
  }

  async getProductInfoBySku(skus: number[]): Promise<OzonProductInfo[]> {
    const res = await this.request<{ items: OzonProductInfo[] }>(
      '/v3/product/info/list',
      { body: { sku: skus } },
    );
    return res.items ?? [];
  }

  async shipPackage(params: {
    posting_number: string;
    packages: { products: { product_id: number; quantity: number }[] }[];
  }): Promise<{ result: string[] }> {
    return this.request('/v4/posting/fbs/ship', { body: params, skipRetry: true });
  }

  async cancelPosting(params: {
    posting_number: string;
    cancel_reason_id: number;
    cancel_reason_message?: string;
  }): Promise<{ result: boolean }> {
    return this.request('/v2/posting/fbs/cancel', { body: params });
  }

  async getCancelReasons(): Promise<OzonCancelReason[]> {
    const res = await this.request<{ result: OzonCancelReason[] }>(
      '/v2/posting/fbs/cancel-reason/list',
    );
    return res.result;
  }

  async createPackageLabelTasks(posting_numbers: string[]): Promise<{ tasks: { task_id: number | string; task_type: 'big_label' | 'small_label' }[] }> {
    return this.request('/v3/posting/fbs/package-label/create', { body: { posting_numbers }, skipRetry: true });
  }

  async getPackageLabelTask(task_id: number | string): Promise<{ status: { code: 'pending' | 'in_progress' | 'completed' | 'error'; postings_count?: number; printed_postings_count?: number; unprinted_postings?: { posting_number: string; message?: string }[] }; file_url?: string; error?: { code?: string; message?: string } }> {
    return this.request('/v2/posting/fbs/package-label/get', { body: { task_id } });
  }

  async fetchUrl(url: string): Promise<{ buffer: Buffer; contentType: string }> {
    return downloadOzonLabel(url);
  }

  async getProductPrices(productIds: number[]): Promise<OzonProductPrice[]> {
    const res = await this.request<{ items?: OzonProductPrice[]; result?: { items?: OzonProductPrice[] } }>(
      '/v5/product/info/prices',
      { body: { filter: { product_id: productIds }, limit: 1000 } },
    );
    return res.items ?? res.result?.items ?? [];
  }

  async getReturnsList(params: {
    filter?: {
      posting_number?: string;
      status?: string[];
      logistic_return_date?: { time_from: string; time_to: string };
      storage_tariffication_start_date?: { time_from: string; time_to: string };
      visual_status_change_moment?: { time_from: string; time_to: string };
    };
    last_id?: string | number;
    limit?: number;
  }): Promise<{ returns: OzonReturn[]; has_next: boolean }> {
    const res = await this.request<{ returns: OzonReturn[]; has_next: boolean }>(
      '/v1/returns/list',
      { body: { ...params, limit: params.limit ?? 100 } },
    );
    return res;
  }

  async getPostingByNumber(posting_number: string): Promise<OzonPosting> {
    const res = await this.request<{ result: OzonPosting }>(
      '/v3/posting/fbs/get',
      {
        body: {
          posting_number,
          with: { analytics_data: true, financial_data: true, products: true },
        },
        maxResponseBytes: 4_000_000,
      },
    );
    return res.result;
  }

  // ─── Chat / Messaging API ───

  async getChatList(params: { cursor?: string; filter?: unknown; limit?: number } = {}): Promise<OzonChatListResult> {
    return this.request('/v3/chat/list', { body: { ...params, limit: Math.min(params.limit || 30, 100), cursor: params.cursor || '' } });
  }

  async getChatHistory(chatId: string, params: { from_message_id?: number; limit?: number; direction?: 'Forward' | 'Backward'; filter?: unknown } = {}): Promise<OzonChatHistoryResult> {
    return this.request('/v3/chat/history', { body: { chat_id: chatId, limit: Math.min(params.limit || 50, 1000), direction: params.direction || 'Backward', ...(params.from_message_id ? { from_message_id: params.from_message_id } : {}), ...(params.filter ? { filter: params.filter } : {}) } });
  }

  async sendChatMessage(chatId: string, text: string): Promise<{ result: string }> {
    return this.request('/v1/chat/send/message', { body: { chat_id: chatId, text } });
  }

  async markChatRead(chatId: string, from_message_id: number): Promise<{ result: { unread_count: number } }> {
    return this.request('/v2/chat/read', { body: { chat_id: chatId, from_message_id } });
  }

  async getFinanceAccrualByDay(input: { date: string; last_id: string }): Promise<unknown> {
    return this.request('/v1/finance/accrual/by-day', { body: input });
  }

  async getFinanceAccrualTypes(): Promise<unknown> {
    return this.request('/v1/finance/accrual/types', { body: {} });
  }

  /**
   * 官方 OpenAPI：拉取店铺商品在 Ozon 搜索中的真实出词与曝光/点击/转化数据
   * POST /v1/analytics/product-queries（纯 Seller API Key，零网页风控）
   */
  async getAnalyticsProductQueries(params: {
    dateFrom: string;
    dateTo: string;
    skus: string[];
    pageSize?: number;
    sortBy?: 'BY_SEARCHES' | 'BY_VIEWS' | 'BY_POSITION' | 'BY_CONVERSION' | 'BY_GMV';
    sortDir?: 'DESCENDING' | 'ASCENDING';
  }): Promise<Array<{
    sku: string;
    query: string;
    impressions: number;
    clicks: number;
    orders: number;
    gmv: number;
    position: number | null;
  }>> {
    const skus = Array.from(new Set((params.skus || []).map((s) => String(s || '').trim()).filter(Boolean))).slice(0, 100);
    if (!skus.length) return [];
    const data = await this.request<any>('/v1/analytics/product-queries', {
      body: {
        date_from: params.dateFrom,
        date_to: params.dateTo,
        skus,
        page_size: Math.min(1000, Math.max(10, Number(params.pageSize) || 100)),
        sort_by: params.sortBy || 'BY_SEARCHES',
        sort_dir: params.sortDir || 'DESCENDING',
      },
    });
    const rawItems = Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.analytics_data)
        ? data.analytics_data
        : [];
    return rawItems
      .map((row: any) => ({
        sku: String(row?.sku ?? ''),
        query: String(row?.query ?? row?.search_query ?? row?.name ?? '').trim(),
        impressions: Number(row?.impressions ?? row?.views ?? row?.unique_search_users ?? 0) || 0,
        clicks: Number(row?.clicks ?? row?.unique_view_users ?? 0) || 0,
        orders: Number(row?.orders ?? row?.order_count ?? 0) || 0,
        gmv: Number(row?.gmv ?? row?.revenue ?? 0) || 0,
        position: Number.isFinite(Number(row?.position ?? row?.avg_position)) ? Number(row?.position ?? row?.avg_position) : null,
      }))
      .filter((row: any) => row.query.length >= 2);
  }

  /**
   * 官方 OpenAPI：拉取店铺近 7/14/30 天经营分析数据（曝光、浏览、加购、下单件数、营收）
   * POST /v1/analytics/data（纯 Seller API Key，无需浏览器插件）
   */
  async getAnalyticsData(params: {
    dateFrom: string;
    dateTo: string;
    dimension: Array<'sku' | 'day' | 'week' | 'month' | 'category1' | 'category2' | 'category3' | 'brand'>;
    metrics: string[];
    limit?: number;
    offset?: number;
  }): Promise<{
    data: Array<{ dimensions: Array<{ id: string; name: string }>; metrics: number[] }>;
    totals: number[];
  }> {
    const res = await this.request<{
      result?: {
        data?: Array<{ dimensions?: Array<{ id?: string; name?: string }>; metrics?: number[] }>;
        totals?: number[];
      };
    }>('/v1/analytics/data', {
      body: {
        date_from: params.dateFrom,
        date_to: params.dateTo,
        dimension: params.dimension,
        metrics: params.metrics,
        limit: Math.min(1000, Math.max(1, Number(params.limit) || 200)),
        offset: Math.max(0, Number(params.offset) || 0),
      },
    });
    const rows = Array.isArray(res?.result?.data) ? res.result.data : [];
    return {
      data: rows.map((row) => ({
        dimensions: Array.isArray(row.dimensions)
          ? row.dimensions.map((d) => ({ id: String(d?.id ?? ''), name: String(d?.name ?? '') }))
          : [],
        metrics: Array.isArray(row.metrics) ? row.metrics.map((m) => Number(m) || 0) : [],
      })),
      totals: Array.isArray(res?.result?.totals) ? res.result.totals.map((m) => Number(m) || 0) : [],
    };
  }

}

/** 把 Ozon 移出促销活动时的常见报错（特别是统一价格逻辑 / 自动入促）转成清晰的中文处理指引 */
export function formatOzonPromotionDeactivateError(error: unknown): string {
  const raw = String((error as any)?.publicMessage || (error as any)?.message || error || '').trim();
  if (/unified\s*price|auto[_\s-]?action|not\s+allowed\s+to\s+deactivate|automatic\s+promotion|min[_\s-]?price/iu.test(raw)) {
    return '该店铺已启用 Ozon「统一价格 / 自动入促」逻辑，平台禁止通过旧接口直接移出促销。请前往「在售商品」将商品最低价（min_price）提高至成本保护线以上，并在 Ozon 后台关闭该商品的自动入促（auto_action_enabled）。';
  }
  if (/403|permission|forbidden|unauthorized/iu.test(raw)) {
    return `Ozon API Key 缺少促销管理（Actions）写权限：${raw.slice(0, 160)}`;
  }
  return raw ? `OZON 移出促销活动失败：${raw.slice(0, 220)}` : 'OZON 移出促销活动失败，请稍后重试';
}

function hasValidCoordinates(value: { latitude: number; longitude: number } | undefined): value is { latitude: number; longitude: number } {
  if (!value) return false;
  if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) return false;
  return value.latitude !== 0 || value.longitude !== 0;
}

export class OzonApiError extends Error {
  public details: unknown;
  public code: unknown;
  public publicMessage: string;

  constructor(
    public status: number,
    body: string,
    public path: string,
  ) {
    let parsed: any = null;
    try {
      parsed = JSON.parse(body);
    } catch {}

    const errorMsg = buildOzonPublicErrorMessage(status, path, body, parsed);
    super(`OZON API error ${status} on ${path}: ${errorMsg}`);
    this.name = 'OzonApiError';
    this.details = sanitizeOzonErrorDetails(parsed);
    this.code = parsed?.code ?? parsed?.error_code ?? null;
    this.publicMessage = errorMsg;
  }

  toLogContext() {
    return {
      name: this.name,
      status: this.status,
      path: this.path,
      code: this.code,
      message: this.publicMessage,
      details: this.details,
    };
  }
}

export class OzonNetworkError extends Error {
  public code: string | null;
  public causeMessage: string | null;

  constructor(public path: string, cause: unknown, public timeoutMs: number) {
    const anyCause = cause as any;
    const nested = anyCause?.cause;
    const code = String(nested?.code || anyCause?.code || '').trim();
    const name = String(anyCause?.name || nested?.name || '').trim();
    const causeMessage = String(nested?.message || anyCause?.message || cause || '').trim();
    const timeoutText = timeoutMs > 0 ? `（${timeoutMs}ms）` : '';
    let message = `OZON API 网络请求失败: ${path}`;
    if (name === 'AbortError') {
      message = `OZON API 请求超时${timeoutText}: ${path}`;
    } else if (code === 'UND_ERR_CONNECT_TIMEOUT') {
      message = `OZON API 连接超时${timeoutText}: ${path}`;
    } else if (code === 'ECONNRESET') {
      message = `OZON API 连接被中断: ${path}`;
    } else if (causeMessage) {
      message = `OZON API 网络请求失败: ${path} — ${causeMessage}`;
    }
    super(message);
    this.name = 'OzonNetworkError';
    this.code = code || null;
    this.causeMessage = causeMessage || null;
  }
}

function buildOzonPublicErrorMessage(status: number, path: string, body: string, parsed: any): string {
  const candidates = [
    parsed?.message,
    parsed?.error?.message,
    parsed?.error,
    parsed?.description,
    parsed?.details?.[0]?.message,
    parsed?.details?.[0]?.value,
  ].filter((v) => typeof v === 'string' && v.trim());

  const message = candidates[0] || body || `HTTP ${status}`;
  if (status === 403 && /company\s+is\s+blocked|company\s+blocked|компан\p{L}*\s+заблок/iu.test(String(message))) {
    return '当前 Ozon 店铺或公司已被平台限制，无法调用该接口。请选择其他店铺，或到 Ozon Seller 后台/客服确认店铺状态。';
  }
  return `${message}`.replace(/\s+/g, ' ').slice(0, 500) || `OZON API ${path} 返回 HTTP ${status}`;
}

function sanitizeOzonErrorDetails(value: unknown, depth = 0): unknown {
  if (value == null) return value;
  if (depth > 4) return '[truncated]';
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').slice(0, 500);
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => sanitizeOzonErrorDetails(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (/authorization|api[-_]?key|client[-_]?id|cookie|token|secret|password/i.test(key)) {
      out[key] = '[redacted]';
    } else {
      out[key] = sanitizeOzonErrorDetails(item, depth + 1);
    }
  }
  return out;
}

export interface OzonProductListItem {
  product_id: number;
  offer_id: string;
}

export interface OzonProductInfo {
  id: number;
  name: string;
  offer_id: string;
  barcodes: string[];
  description_category_id: number;
  type_id: number;
  created_at: string;
  images: string[];
  primary_image: string;
  description?: string;
  model_info?: { model_id: number; count: number };
  min_price: string;
  old_price: string;
  price: string;
  currency_code: string;
  vat?: string;
  sku: number;
  sources: { sku: number; source: string }[];
  stocks: {
    has_stock: boolean;
    stocks: { present: number; reserved: number; sku: number; source: string }[];
  };
  visibility_details: { has_price: boolean; has_stock: boolean };
  statuses: {
    status: string;
    status_failed: string;
    moderate_status: string;
    status_name: string;
    status_description: string;
    is_created: boolean;
  };
  is_archived: boolean;
  updated_at?: string;
}

export interface OzonProductStockInfo {
  product_id: number;
  offer_id?: string;
  stocks: {
    present?: number;
    reserved?: number;
    warehouse_id?: number;
    warehouse_name?: string;
  }[];
}

export interface OzonWarehouse {
  warehouse_id: number;
  name: string;
  is_rfbs: boolean;
  status: string;
  warehouse_type?: string;
  is_kgt?: boolean;
  working_days?: number[];
  first_mile_type?: {
    dropoff_point_id?: string;
    dropoff_timeslot_id?: number;
    first_mile_type?: string;
    first_mile_is_changing?: boolean;
  };
  min_working_days?: number;
  phone?: string;
  address?: string;
  address_coordinates?: { latitude: number; longitude: number };
  address_info?: {
    address?: string;
    latitude?: number;
    longitude?: number;
    utc?: string;
  };
}

export function getOzonWarehouseCoordinates(
  warehouse: Pick<OzonWarehouse, 'address_coordinates' | 'address_info'>,
): { latitude: number | null; longitude: number | null } {
  const latitude = warehouse.address_coordinates?.latitude ?? warehouse.address_info?.latitude;
  const longitude = warehouse.address_coordinates?.longitude ?? warehouse.address_info?.longitude;
  return {
    latitude: Number.isFinite(latitude) ? Number(latitude) : null,
    longitude: Number.isFinite(longitude) ? Number(longitude) : null,
  };
}

export function normalizeOzonWarehouseAddressEvidence(
  warehouse: Pick<OzonWarehouse, 'warehouse_id' | 'address_coordinates' | 'address_info'>,
  expectedPlatformWarehouseId: string | number,
): { countryCode: 'CN'; city: string; zipCode?: string } | null | undefined {
  if (String(warehouse.warehouse_id) !== String(expectedPlatformWarehouseId)) return null;

  const address = String(warehouse.address_info?.address || '').trim();
  if (!address) return undefined;
  const parts = address.split(',').map((part) => part.trim()).filter(Boolean);
  const normalizedCountry = String(parts[0] || '').toLowerCase().replace(/[\s_-]+/g, '');
  const countryMatches =
    ['china', 'cn', '中国', '中华人民共和国'].includes(normalizedCountry);
  if (!countryMatches) return undefined;

  const zipCode = /^\d{6}$/.test(parts[1] || '') ? parts[1] : undefined;
  const city = parts[zipCode ? 3 : 2];
  if (!city) return undefined;
  const normalizedCity = city.toLowerCase().replace(/[\s_-]+/g, '');
  const cityIsXiamen =
    ['xiamen', 'xiamencity', '厦门', '厦门市'].includes(normalizedCity);

  const coordinateSources = [warehouse.address_info, warehouse.address_coordinates];
  let coordinatesProvided = false;
  for (const source of coordinateSources) {
    if (!source) continue;
    const hasLatitude = source.latitude !== null && source.latitude !== undefined;
    const hasLongitude = source.longitude !== null && source.longitude !== undefined;
    if (hasLatitude !== hasLongitude) return undefined;
    if (!hasLatitude) continue;
    coordinatesProvided = true;
    const latitude = Number(source.latitude);
    const longitude = Number(source.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
    const sourceMatchesXiamen =
      latitude >= 24.35 &&
      latitude <= 24.95 &&
      longitude >= 117.8 &&
      longitude <= 118.5;
    if (sourceMatchesXiamen !== cityIsXiamen) return null;
  }
  if (!coordinatesProvided) return undefined;

  return {
    countryCode: 'CN',
    city,
    ...(zipCode ? { zipCode } : {}),
  };
}

export interface OzonFboWarehouse {
  warehouse_id: number;
  name: string;
  address?: string;
  type?: string;
  schedule?: unknown;
}

export interface OzonAggregatorWarehousePayload {
  name: string;
  phone: string;
  address_coordinates: { latitude: number; longitude: number };
  first_mile_type: 'DROP_OFF' | 'PICK_UP';
  drop_off_point_id?: number;
  cut_in_time: number;
  timeslot_id: number;
  return_point_id?: number;
  is_kgt: boolean;
  working_days: string[];
  options?: {
    comment?: string;
    courier_phones?: string[];
    is_auto_assembly?: boolean;
    is_waybill_enabled?: boolean;
  };
}

export interface OzonAggregatorDeliveryMethodPayload {
  warehouse_id: number;
  delivery_method_id?: number;
  delivery_method: {
    delivery_method_id?: number;
    cut_in?: number;
    courier_cutoff?: number;
    name?: string;
    deliver_to_pvz?: boolean;
    delivery_costs?: {
      min_weight?: number;
      max_weight?: number;
      min_order_price?: number;
      max_order_price?: number;
      seller_payment?: number;
    };
    return_settings?: {
      contact_days?: number;
      post_office_zipcode?: string;
      return_method?: string;
      transport_company_name?: string;
    };
  };
}

export interface OzonNonIntegratedWarehousePayload {
  name: string;
  phone: string;
  address_coordinates: { latitude: number; longitude: number };
  delivery_method: {
    courier_cutoff: number;
    cut_in: number;
    delivery_polygons?: { id: number; time: number }[];
    name: string;
    return_settings?: unknown;
  };
  min_order_value?: number;
  timetable_warehouse: {
    holidays?: { day: string; from: string; to: string }[];
    working_days: { day: string; from: string; to: string }[];
  };
}

export interface OzonOperationStatus {
  status: string;
  warehouse_id?: number;
  error?: string;
  errors?: { code: string; description: string }[];
}

export interface OzonDeliveryMethod {
  id: number;
  name: string;
  status: string;
  warehouse_id: number;
  provider_id: number;
  provider_name?: string;
  cutoff?: string;
  sla_cut_in?: number;
  tpl_integration_type?: string;
  tpl_dropoff_point_id?: string | number;
  tpl_dropoff_point?: {
    address?: string;
    name?: string;
    code?: string;
    address_coordinates?: { latitude: number; longitude: number };
  };
}

export interface OzonDeliveryPoint {
  delivery_method?: {
    address?: string;
    address_details?: { city?: string; house?: string; region?: string; street?: string };
    coordinates?: { lat: number; long: number };
    name?: string;
    map_point_id?: number;
    location_id?: string;
  };
  enabled?: boolean;
}

export interface OzonDropOffPoint {
  id?: number;
  address?: string;
  address_details?: {
    region?: string;
    city?: string;
    street?: string;
    house?: string;
    zip_code?: string;
  };
  coordinates?: { latitude: number; longitude: number };
  name?: string;
  type?: string; // PPZ / PVZ
  cut_in_time?: number;
  timeslot_id?: number;
  working_days?: string[];
  contact_info?: string;
}

export interface OzonReturnPoint {
  id?: number;
  address?: string;
  address_details?: {
    region?: string;
    city?: string;
    street?: string;
    house?: string;
    zip_code?: string;
  };
  coordinates?: { latitude: number; longitude: number };
  name?: string;
  type?: string;
  carrier?: string;
}

export interface OzonFbsCreatePayload {
  name: string;
  phone: string;
  address_coordinates: { latitude: number; longitude: number };
  is_auto_assembly?: boolean;
  min_order_value?: number;
  delivery_method?: {
    name?: string;
    cut_in?: number;
    courier_cutoff?: number;
    delivery_polygons?: Array<{ id: number; time: number }>;
    return_settings?: {
      contact_days?: number;
      post_office_zipcode?: string;
      return_method?: 'COURIER' | 'POST' | string;
      transport_company_name?: string;
    };
  };
  timetable_warehouse?: {
    holidays?: Array<{ day: string; from: string; to: string }>;
    working_days?: Array<{ day: string; from: string; to: string }>;
  };
  // 聚合器/Ozon Partners 专用
  first_mile_type?: string;
  drop_off_point_id?: number;
  cut_in_time?: number;
  timeslot_id?: number;
  return_point_id?: number;
  is_kgt?: boolean;
  options?: {
    comment?: string;
    courier_phones?: string[];
    is_auto_assembly?: boolean;
    is_waybill_enabled?: boolean;
  };
  working_days?: string[];
}

export interface OzonPosting {
  posting_number: string;
  order_id: number | string;
  order_number: string;
  status: string;
  substatus: string;
  tracking_number?: string;
  products: { sku: number; name: string; quantity: number; offer_id: string; price: string; currency_code?: string }[];
  in_process_at: string;
  shipment_date: string;
  delivering_date: string;
  delivered_at?: string;
  addressee?: { name?: string; phone?: string };
  customer?: { address?: { city?: string; district?: string; region?: string; address_tail?: string; zip_code?: string } };
  delivery_method?: { id: number; name: string; warehouse_id?: number; warehouse?: string; tpl_provider_id?: number; tpl_provider?: string };
}

export interface OzonCategory {
  category_id: number;
  title: string;
  children: OzonCategory[];
}

export interface OzonDescriptionCategory {
  description_category_id: number;
  category_name: string;
  disabled: boolean;
  children: OzonDescriptionCategory[];
  type_id?: number;
  type_name?: string;
}

export interface OzonCategoryAttribute {
  id: number;
  name: string;
  description: string;
  type: string;
  is_collection: boolean;
  is_required: boolean;
  dictionary_id?: number;
}

export interface OzonProductUpdateItem {
  offer_id: string;
  attributes: { id: number; values: { value: string }[] }[];
}

export interface OzonImportInfo {
  total: number;
  items: {
    offer_id: string;
    product_id: number;
    status: string;
    errors: { code: string; state: string; level: string; description: string; field: string }[];
  }[];
}

export interface OzonImportItem {
  description_category_id: number;
  type_id: number;
  name: string;
  offer_id: string;
  price: string;
  old_price: string;
  vat: string;
  dimension_unit: string;
  weight_unit: string;
  weight: number;
  height: number;
  depth: number;
  width: number;
  images: string[];
  attributes?: { id: number; complex_id?: number; values: { dictionary_value_id?: number; value: string }[] }[];
  currency_code: string;
  description?: string;
}

export interface OzonCancelReason {
  id: number;
  title: string;
  type_id: string;
  is_available_for_cancellation: boolean;
}

export interface OzonReturn {
  id: number | string;
  company_id?: number;
  return_reason_name?: string;
  type?: string;
  schema?: string;
  order_id?: number;
  order_number?: string;
  place?: { id?: number; name?: string };
  posting?: { posting_number?: string };
  product?: {
    sku?: number;
    offer_id?: string;
    name?: string;
    quantity?: number;
    price?: { currency_code?: string; price?: string };
  };
  return_clearing_id?: number;
  return_date?: string;
  preliminary_decision?: string;
  visual_status?: { display_name?: string; system_name?: string };
  source_id?: number;
  storage?: { sum?: { currency_code?: string; price?: string } };
  arrived_moment?: string;
  moved_to_warehouse?: boolean;
  [key: string]: any;
}

export interface OzonProductPrice {
  product_id: number;
  offer_id: string;
  price: {
    price: string | number;
    old_price: string | number;
    min_price: string | number;
    marketing_price?: string | number;
    marketing_seller_price?: string | number;
    auto_action_enabled_price?: string | number;
    currency_code: string;
  };
  price_indexes?: Record<string, unknown>;
  commissions:
    | { percent: number; min_value: number; value: number; sale_schema: string; delivery_amount: number; return_amount: number }[]
    | {
      sales_percent_fbo?: number;
      sales_percent_fbs?: number;
      sales_percent_rfbs?: number;
      sales_percent_fbp?: number;
    };
}

export interface OzonProductAttributesItem {
  id: number;
  offer_id: string;
  description_category_id: number;
  type_id: number;
  name: string;
  images: string[];
  height: number;
  depth: number;
  width: number;
  weight: number;
  dimension_unit: string;
  weight_unit: string;
  attributes: { id: number; name: string; values: { value: string; dictionary_value_id?: number }[] }[];
}

export interface OzonChatListResult {
  chats: OzonChat[];
  total_chats_count: number;
  total_unread_count: number;
}

export interface OzonChat {
  chat_id: string;
  chat_type: string;
  created_at: string;
  last_message_id: number;
  first_unread_message_id: number;
  unread_count: number;
  last_message_text?: string;
  chat_status?: string;
}

export interface OzonChatHistoryResult {
  messages: OzonChatMessage[];
  has_next: boolean;
  chat_id: string;
}

export interface OzonChatMessage {
  message_id: number;
  created_at: string;
  is_read: boolean;
  sender: 'Seller' | 'Customer' | 'System';
  data: { text?: string; image?: { url: string } };
}

export interface OzonFinanceOperation {
  operation_id: number;
  operation_type: string;
  operation_type_name: string;
  operation_date: string;
  posting: { posting_number: string; order_id?: number };
  accruals_for_sale: number;
  sale_commission: number;
  amount: number;
  type: string;
  items: { name: string; sku: number }[];
  services: { name: string; price: number }[];
}

export interface OzonFinanceTransactionListResponse {
  result: {
    operations: OzonFinanceOperation[];
    page_count: number;
    row_count: number;
  };
}
