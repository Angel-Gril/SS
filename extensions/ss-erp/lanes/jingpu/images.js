// 第 6a 阶段「AI 套图」（方案第 2 节、第 8 节第 1 项）：按 variant-images.js 的规则排出要生成的图，逐张发
// ss-erp:direct-image-generate（后台走「设置 → 直连密钥」里的生图服务，有参考图时是 OpenAI 兼容的 /images/edits）。
//   - 每张生成完马上用 ctx.save 存进这个商品的状态记录；重试时已经存下的图不再生成，只重跑没生成出来的几张；
//   - 一张失败不影响别的，全部跑完后有失败的就让这一阶段失败，下次「继续」只补这几张；
//   - 结果不确定（UNKNOWN_OUTCOME：超时、网关 5xx）时停下，不接着发：生图服务可能已经在扣费出图。
// 生图接口是同步的，没有可以查询的任务：check 不查外部，沿用已存的结果。结果不确定的那一张下次会重新生成，
// 服务那边如果其实已经出了图，这一张会多扣一次费。
// 生成图的地址是生图服务给的临时地址，转存到图床在 P4 接上。
import { UNKNOWN_OUTCOME } from './messages.js';
import { heroGroups, imageSlots } from './variant-images.js';
import { isRunLost } from './workflow.js';

const TIMEOUT_MS = 240000;
const LISTED_IN_ERROR = 5;

const text = (value) => String(value ?? '').trim();
const errorText = (error) => String(error?.message || error).slice(0, 160);

/** 第 1、2、3、5 阶段的产出 → 这次要生成的组和图（不发请求）。 */
export function planImages(outputs) {
  const copy = outputs.copy;
  if (!copy?.skuKeys?.length) throw new Error('还没有文案和属性');
  const kept = new Set(copy.skuKeys);
  const skus = (outputs.sku?.skus || []).filter((sku) => kept.has(String(sku.key)));
  const split = Boolean(copy.split?.enabled);
  const groups = heroGroups({ skus, rows: copy.rows, split });
  const nameOf = new Map((copy.fields || []).map((field) => [Number(field.attributeId), text(field.name)]));
  const product = {
    title: text(outputs.collect?.product?.global_data?.product_name) || copy.title,
    typeName: text(outputs.category?.ruName),
    attributes: copy.rows.filter((row) => row.skuKey === null || row.skuKey === copy.skuKeys[0])
      .map((row) => ({ name: nameOf.get(row.attributeId) || '', value: text(row.value) }))
      .filter((one) => one.name && one.value),
    mainImages: outputs.collect?.product?.global_data?.media_gallery?.main_images || [],
  };
  return { groups, slots: imageSlots({ product, groups, split }) };
}

/** send 见 messages.js。 */
export function createImagesStage({ send }) {
  if (typeof send !== 'function') throw new TypeError('createImagesStage 需要 send');
  return Object.freeze({
    run: async (ctx) => {
      const { groups, slots } = planImages(ctx.outputs);
      const results = { ...(ctx.progress?.results || {}) };
      const failed = [];
      for (const slot of slots) {
        if (results[slot.id]) continue;
        try {
          const result = await send('ss-erp:direct-image-generate', { prompt: slot.prompt, inputImageUrls: slot.references, timeoutMs: TIMEOUT_MS });
          const url = text(result?.url);
          if (!/^https:\/\//u.test(url)) throw new Error('生图服务没有返回 https 图片地址');
          results[slot.id] = url;
          await ctx.save({ results });
        } catch (error) {
          if (isRunLost(error)) throw error;
          failed.push(`${slot.id}：${errorText(error)}`);
          if (error?.outcome === UNKNOWN_OUTCOME) break;
        }
      }
      if (failed.length) {
        const done = slots.filter((slot) => results[slot.id]).length;
        const listed = failed.slice(0, LISTED_IN_ERROR).join('；');
        throw new Error(`已生成 ${done}/${slots.length} 张，没生成出来：${listed}${failed.length > LISTED_IN_ERROR ? ` 等 ${failed.length} 张` : ''}。点「继续」只补没生成的`);
      }
      return {
        groups: groups.map(({ key, label, mode, skuKeys }) => ({ key, label, mode, skuKeys })),
        slots: slots.map(({ id, kind, group }) => ({ id, kind, group, url: results[id] })),
      };
    },
    check: async () => undefined,
  });
}
