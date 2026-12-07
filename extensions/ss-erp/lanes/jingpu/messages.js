// 通道页面发给后台的 ss-erp:direct-* 消息（方案第 10 节第 1 条）分两类：
//   只读：读 Ozon（类目树、属性、字典、仓库、商品信息、导入结果）、读配置、探测连通性、查图片翻译任务，以及只在后台
//         组装数据的 direct-publish-build。传输断开（port closed、后台还没在听）时自动重发。
//   有副作用：图片导入、商品导入、设价格、设库存、生图、提交图片翻译、AI 文本、写配置，以及写 ERP 的转存图片
//         （direct-image-host）和同步上架结果（direct-erp-sync）。传输断开时不重发，报 UNKNOWN_OUTCOME：请求可能已经执行了，
//         由所在阶段在重试前先查询状态（workflow.js 的 check）。转存和同步重做也不会多出东西，所在阶段直接重发。
// 不在下面只读清单里的消息一律按有副作用处理。清单对照 background/service-worker.js 的 ss-erp:direct-* 分支。
import { retry } from './retry.js';

export const UNKNOWN_OUTCOME = 'UNKNOWN_OUTCOME';

const READ_ONLY_TYPES = new Set([
  'ss-erp:direct-ozon-probe',
  'ss-erp:direct-ozon-credentials-read',
  'ss-erp:direct-ozon-attributes',
  'ss-erp:direct-ozon-attribute-values',
  'ss-erp:direct-image-probe',
  'ss-erp:direct-image-provider-read',
  'ss-erp:direct-publish-verify',
  'ss-erp:direct-publish-build',
  'ss-erp:direct-image-translate-task',
  'ss-erp:jingpu-upload-queue-read',
]);
// direct-ozon-post 后台只放行 5 个路径，另一个 /v2/products/stocks 是设库存
const READ_ONLY_OZON_PATHS = new Set([
  '/v2/warehouse/list', '/v3/product/info/list', '/v4/product/info/attributes', '/v1/description-category/tree',
]);
// direct-publish-step 里只查询的动作；其余动作（图片导入、商品导入、设价格、设库存）有副作用
const READ_ONLY_PUBLISH_ACTIONS = new Set(['poll', 'products', 'verify']);
// 消息没送到或回复丢了：后台被回收重启、扩展刚更新时会出现
const CONNECTION_LOST = /message port closed|Could not establish connection|Receiving end does not exist/iu;

export function isReadOnlyMessage(type, payload) {
  if (READ_ONLY_TYPES.has(type)) return true;
  if (type === 'ss-erp:direct-ozon-post') return READ_ONLY_OZON_PATHS.has(payload?.path);
  if (type === 'ss-erp:direct-publish-step') return READ_ONLY_PUBLISH_ACTIONS.has(payload?.action);
  return false;
}

const errorText = (error) => String(error?.message || error);

function unknownOutcome(reason) {
  return Object.assign(new Error(`请求结果不确定（${reason.slice(0, 200)}），重试前要先查询状态`), { outcome: UNKNOWN_OUTCOME });
}

/**
 * sendMessage(message) 把 { type, payload } 发给后台并返回后台的回复（页面里是 chrome.runtime.sendMessage）；
 * sleep 只给测试替换。send(type, payload) 返回回复里的 result；后台报错时抛出后台的错误信息，不重发。
 */
export function createMessenger({ sendMessage, sleep }) {
  if (typeof sendMessage !== 'function') throw new TypeError('createMessenger 需要 sendMessage');

  async function send(type, payload = {}) {
    const message = { type, payload };
    const readOnly = isReadOnlyMessage(type, payload);
    let response;
    if (readOnly) {
      response = await retry(() => sendMessage(message), { shouldRetry: (error) => CONNECTION_LOST.test(errorText(error)), sleep });
    } else {
      try {
        response = await sendMessage(message);
      } catch (error) {
        throw unknownOutcome(errorText(error));
      }
    }
    if (!response || typeof response !== 'object') {
      if (readOnly) throw new Error('后台没有返回结果');
      throw unknownOutcome('后台没有返回结果');
    }
    if (response.ok !== true) {
      const error = new Error(String(response.error || '后台请求失败').slice(0, 400));
      if (response.outcome === UNKNOWN_OUTCOME) error.outcome = UNKNOWN_OUTCOME;
      throw error;
    }
    return response.result;
  }

  return Object.freeze({ send });
}
