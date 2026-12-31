import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import {
  noonOffer, noonSku, noonCategories, noonCategoryCode, noonAttributes, noonContent,
  noonWarehouseCode, noonWarehouses, noonStock, noonOrders, noonCursor, noonMode, noonTransferPrice,
  type NoonMode, type NoonRead, type NoonResults,
} from 'shared/noon';

const gateway = 'https://noon-api-gateway.noon.partners';
const sandbox = 'https://noon-sandbox-api-gateway.noon.partners';
const userAgent = 'SS-ERP/1.0 (noon)';
type Credentials = { key_id: string; project_code: string; private_key: string };

export class NoonError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function invalidResponse(): never {
  throw new NoonError(502, 'Noon 响应格式或数据范围异常，请检查接口版本');
}

async function readJson(response: Response, limit = 2 * 1024 * 1024): Promise<unknown> {
  if (response.status !== 200 || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    if (response.status === 429) throw new NoonError(429, 'Noon 项目请求已达上限，请稍后重试');
    if (response.status === 404) throw new NoonError(404, 'Noon 账户下没有找到该记录');
    if ([401, 403].includes(response.status)) throw new NoonError(502, 'Noon 授权失败，请检查项目、角色和服务账号有效期');
    if (response.status === 400) throw new NoonError(400, 'Noon 未接受查询参数，请核对后重试');
    throw new NoonError(502, 'Noon 服务暂时不可用或返回数据过大');
  }
  const reader = response.body?.getReader();
  if (!reader) return invalidResponse();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) { await reader.cancel(); return invalidResponse(); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data) || 'status_id' in data || 'status_code' in data) return invalidResponse();
  return data;
}

const itemStatus = z.object({
  status_id: z.number().int().optional(), status_code: z.string().optional(), code: z.number().int().optional(),
});

// Static sandbox can emit { code: 0 }. Require explicit rpcStatus success for real items.
function confirmed(status: z.infer<typeof itemStatus>, mode: NoonMode) {
  if ((status.code ?? 0) !== 0 || (status.status_id ?? 0) !== 0 || (status.status_code ?? 'OK') !== 'OK') return false;
  return status.status_id === 0 || status.status_code === 'OK' || (mode === 'sandbox' && status.code === 0);
}

// A client is scoped to one ERP request. Never put a project cookie in a global jar.
export class NoonClient {
  constructor(
    private readonly keys: Credentials,
    private readonly mode: NoonMode,
    private readonly send: typeof fetch = fetch,
  ) {}

  private async read<T extends z.ZodTypeAny>(schema: T, path: string, body?: object): Promise<z.output<T>> {
    if (!noonMode.safeParse(this.mode).success) throw new NoonError(400, '无效的 Noon 读取环境');
    const signal = AbortSignal.timeout(15_000);
    const common = { signal, credentials: 'omit', redirect: 'error' } as const;
    const headers = { Accept: 'application/json', 'User-Agent': userAgent, 'Content-Type': 'application/json' };
    try {
      const token = jwt.sign({ sub: this.keys.key_id, jti: randomUUID() }, this.keys.private_key, { algorithm: 'RS256' });
      // Noon has no separate identity service for its static sandbox.
      const login = await this.send(gateway + '/identity/public/v1/api/login', {
        ...common, method: 'POST', headers,
        body: JSON.stringify({ token, default_project_code: this.keys.project_code }),
      });
      await readJson(login, 64 * 1024);
      const parts = login.headers.getSetCookie().map(entry => entry.split(';', 1)[0]!.trim());
      const cookie = parts.join('; ');
      if (!cookie || cookie.length > 8192 || parts.some(v => !/^[\w.-]+=[^\s;,]+$/u.test(v))) {
        throw new NoonError(502, 'Noon 登录未返回有效会话');
      }
      const result = await this.send((this.mode === 'sandbox' ? sandbox : gateway) + path, {
        ...common, method: body ? 'POST' : 'GET',
        headers: { ...headers, Cookie: cookie, 'X-Project': this.keys.project_code },
        ...(body && { body: JSON.stringify(body) }),
      });
      const parsed = schema.safeParse(await readJson(result));
      if (!parsed.success) return invalidResponse();
      // Even a whitelisted display field must not echo the authenticated request.
      const projection = JSON.stringify(parsed.data);
      if (projection.includes(token) || parts.some(part => {
        const value = part.slice(part.indexOf('=') + 1);
        return projection.includes(part) || (value.length >= 12 && projection.includes(value));
      })) return invalidResponse();
      return parsed.data;
    } catch (error) {
      if (error instanceof NoonError) throw error;
      if (signal.aborted || (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))) {
        throw new NoonError(504, 'Noon 读取超时，请稍后重试');
      }
      throw new NoonError(502, '无法读取 Noon，请检查服务账号配置和网络连接');
    }
  }

  async listWarehouses(cursor = '') {
    if (!noonCursor.safeParse(cursor).success) throw new NoonError(400, '仓库分页参数错误');
    const page = await this.read(noonWarehouses, '/warehouse-platform/v1/warehouses/list', { next_token: cursor });
    if (cursor && page.next_token === cursor) return invalidResponse();
    return page;
  }

  async listOrders(warehouse: string, cursor = '') {
    const code = noonWarehouseCode.safeParse(warehouse);
    if (!code.success || !noonCursor.safeParse(cursor).success) throw new NoonError(400, '仓库代码或订单分页参数错误');
    const query = new URLSearchParams({ next_token: cursor });
    const page = await this.read(noonOrders, '/fbpi/v1/fbpi-orders/list?' + query, { warehouse_code: code.data });
    if ((cursor && page.next_token === cursor) || page.orders.some(order => order.warehouse_code !== code.data)) return invalidResponse();
    return page;
  }

  async getTransferPrice(partnerSku: string) {
    const sku = noonSku.safeParse(partnerSku);
    if (!sku.success) throw new NoonError(400, '请输入有效的 Noon 卖家 SKU');
    const schema = z.object({ items: z.array(noonTransferPrice.extend({ status: itemStatus })).length(1) });
    const { items } = await this.read(schema, '/xborder-pricing/v1/transfer-price/get', {
      items: [{ partner_sku: sku.data }],
    });
    const { status, ...price } = items[0]!;
    if (price.partner_sku !== sku.data || !confirmed(status, this.mode)) {
      throw new NoonError(502, 'Noon 未确认 Global 供货价，请核对卖家 SKU 和跨境定价权限');
    }
    return price;
  }

  async getStock(warehouse: string, partnerSku: string) {
    const code = noonWarehouseCode.safeParse(warehouse);
    const sku = noonSku.safeParse(partnerSku);
    if (!code.success || !sku.success) throw new NoonError(400, '仓库代码或卖家 SKU 错误');
    const schema = z.object({ items: z.array(noonStock.extend({ status: itemStatus })).length(1) });
    const { items } = await this.read(schema, '/stock/v1/stock-list', {
      items: [{ warehouse_code: code.data, partner_sku: sku.data }],
    });
    const item = items[0]!;
    if (item.warehouse_code !== code.data || item.partner_sku !== sku.data) return invalidResponse();
    const { status, ...stock } = item;
    if (!confirmed(status, this.mode)) {
      throw new NoonError(502, 'Noon 未确认这项库存，请核对仓库及卖家 SKU');
    }
    return stock;
  }

  listCategories() {
    return this.read(noonCategories, '/content/v1/categories/list', {});
  }

  async categoryRequirements(category: string) {
    const code = noonCategoryCode.safeParse(category);
    if (!code.success) throw new NoonError(400, '请输入有效的 Noon 类目代码');
    const { attributes } = await this.read(noonAttributes, '/content/v1/categories/attributes/list', { category_code: code.data });
    return { required: attributes.filter(a => a.is_mandatory), total: attributes.length };
  }

  async contentStatus(parent: string) {
    const id = noonSku.safeParse(parent);
    if (!id.success) throw new NoonError(400, '请输入有效的 Noon 父商品编码');
    const result = await this.read(noonContent, '/content/v1/product/content/get', { sku_parent: id.data });
    if (result.sku_parent !== id.data) return invalidResponse();
    return result;
  }

  async getOffer(partnerSku: string) {
    const sku = noonSku.safeParse(partnerSku);
    if (!sku.success) throw new NoonError(400, '请输入有效的 Noon 卖家 SKU');
    const result = await this.read(noonOffer, '/offer/v1/product/' + encodeURIComponent(sku.data));
    if (result.partner_sku !== sku.data) return invalidResponse();
    return result;
  }

  async checkConnection() {
    await this.read(z.object({ user_code: z.string().min(1), username: z.string().min(1) }), '/identity/v1/whoami');
    return { connected: true as const };
  }
}

export function runNoonRead(client: NoonClient, input: NoonRead): Promise<NoonResults[keyof NoonResults]> {
  switch (input.action) {
    case 'test': return client.checkConnection();
    case 'offer': return client.getOffer(input.sku);
    case 'transferPrice': return client.getTransferPrice(input.sku);
    case 'content': return client.contentStatus(input.parent);
    case 'categories': return client.listCategories();
    case 'requirements': return client.categoryRequirements(input.category);
    case 'warehouses': return client.listWarehouses(input.cursor);
    case 'stock': return client.getStock(input.warehouse, input.sku);
    case 'orders': return client.listOrders(input.warehouse, input.cursor);
  }
}
