// 生成图、翻译图转存到 ERP 图床（P4a，方案第 10 节第 4 条；2026-12-03 定：出图后马上转存）。经后台的 ss-erp:direct-image-host
// （shared/ozon/direct-image-host.js：设备令牌，POST /api/extension-device/images）一张一张地转，由第 6a、6b 阶段调用：
//   - 只认 hosted 为真、https 的结果（调用方拒绝 hosted:false）。两个阶段的产出里只放转存后的地址，所以审核和上传只认转存过的图；
//   - 转存不成时所在阶段停下，原来的地址留在进度里，下次「继续」只补转存，不重新生成、不重新翻译；
//   - 下载原来的地址时 HTTP 4xx（408、429 除外）多半是临时地址过期了，这张再也转存不了（sourceLost），由所在阶段改成
//     重新生成或重新翻译；
//   - 请求结果不确定（后台断开）也按转存失败处理，下次重转：ERP 那边最多多存一份同样的图，不会多扣生图费。
// 没连 ERP 设备授权（或缺商品采集权限）时后台回的原因写进提示，这两个阶段过不去。
import { isRunLost } from './workflow.js';

export const HOST_MESSAGE = 'ss-erp:direct-image-host';

const text = (value) => String(value ?? '').trim();
const reasonOf = (value) => text(value).slice(0, 160) || '没有转存成功';

/**
 * 转存一张图。source 是 { url }（https 地址）或 { b64 }（生图服务只回了图片数据）；jobId 进 ERP 那边的文件名；
 * shopId 可选（本地 ERP 走 ozon-cdn 兜底时需要指定店铺）。
 * 返回 { url }（转存后的 https 地址），或 { reason, sourceLost }。send 见 messages.js。
 */
export async function hostImage(send, source, jobId, shopId = '') {
  try {
    const cleanShop = text(shopId);
    const result = await send(HOST_MESSAGE, { ...source, jobId: text(jobId), ...(cleanShop ? { shopId: cleanShop } : {}) });
    const url = text(result?.url);
    if (result?.hosted === true && /^https:\/\//u.test(url)) return { url };
    const status = Number(result?.sourceStatus) || 0;
    return { reason: reasonOf(result?.reason), sourceLost: status >= 400 && status < 500 && status !== 408 && status !== 429 };
  } catch (error) {
    if (isRunLost(error)) throw error;
    return { reason: reasonOf(error?.message || error), sourceLost: false };
  }
}
