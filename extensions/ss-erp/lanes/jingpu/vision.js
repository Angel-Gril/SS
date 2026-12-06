// 第 4 阶段「视觉分析」（方案第 2 节）：视觉模型看 1688 主图（最多 3 张），产出一份视觉报告，第 5 阶段用它补属性、
// 写描述、给 AI 标题作参考。用「设置 → 直连密钥」里的阿里云 Key 和视觉模型（models.js），经后台 ss-erp:direct-ai-text 调用。
// 这一阶段可选（stages.js 的 onError: continue）：没填 Key、没有 https 主图、模型失败时记下原因、标为跳过，流程照常往下走。
// 请求和报告解析用旧面板的 shared/ozon/vision-ai.js（超时会照它的做法再试一次，多一次费用），入参照旧面板 runVisionDescription：
//   - SKU 表：每个 SKU 的规格名，和从规格名里认出的中文颜色、尺码（attribute-prefill.js 的 parseVariantSpecs）；
//   - 类目属性：必填的排前面，取前 12 个交给模型写「属性观察」；读不到属性时照样看图，只是没有属性观察。
// 和旧面板不同：类目在第 3 阶段已经选定（旧面板没填类目时不给属性）；SKU 表只有这次确认上架的 SKU。
import { parseVariantSpecs } from '../../shared/ozon/attribute-prefill.js';
import { describeProductWithAi } from '../../shared/ozon/vision-ai.js';
import { skuLabelOf } from './attribute-plan.js';
import { readAliyunConfig } from './models.js';

const MAX_FIELDS = 12;

const text = (value) => String(value ?? '').trim();
const isRequired = (field) => Boolean(field?.required || field?.isRequired || field?.is_required);

/** 交给视觉模型的类目属性：必填的排前面，取前 12 个。 */
export function visionFields(fields) {
  const named = (Array.isArray(fields) ? fields : []).filter((field) => field && field.name);
  return [...named.filter(isRequired), ...named.filter((field) => !isRequired(field))].slice(0, MAX_FIELDS)
    .map((field) => ({ name: field.name, description: field.description || '', options: field.options || [] }));
}

/** 视觉提示词里的 SKU 表：规格名，和规格名里认出的第一个中文颜色、第一个尺码。 */
export function visionSkus(skus) {
  return (Array.isArray(skus) ? skus : []).map((sku) => {
    const label = skuLabelOf(sku);
    const parsed = parseVariantSpecs([{ label }]);
    return { label, color: parsed.colorsZh[0] || '', size: parsed.sizes[0] || '' };
  });
}

/**
 * send 见 messages.js，storage 见 run-store.js。用第 1 阶段的标题和主图、第 2 阶段的 SKU、第 3 阶段的类目。
 * 产出 { model, images, report, summary }：report 是解析出的报告（模型没按 JSON 回答时为 null），
 * summary 是「视觉总结 ｜ 前 3 条核心卖点」，没有报告时是回答的第一行。
 */
export function createVisionStage({ send, storage }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createVisionStage 需要 send 和 storage');
  return Object.freeze({
    run: async (ctx) => {
      const config = await readAliyunConfig(storage);
      if (!config) throw new Error('没填阿里云 Key，跳过视觉分析（在「设置 → 直连密钥」里填）');
      if (!config.visionEnabled) throw new Error('默认关闭视觉分析（可在「设置」里开启）');
      const product = ctx.outputs.collect?.product?.global_data || {};
      const imageUrls = (product.media_gallery?.main_images || []).map(text).filter((url) => /^https:\/\//u.test(url));
      if (!imageUrls.length) throw new Error('商品没有 https 主图，跳过视觉分析');
      const category = ctx.outputs.category || {};
      let fields = [];
      try {
        const schema = await send('ss-erp:direct-ozon-attributes', { categoryId: category.categoryId, typeId: category.typeId });
        fields = visionFields(schema?.fields);
      } catch {
        fields = []; // 读不到类目属性也能看图，只是没有属性观察（旧面板同样处理）
      }
      const result = await describeProductWithAi({
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model: config.visionModel,
        imageUrls,
        product: { title: text(product.product_name), skus: visionSkus(ctx.outputs.sku?.skus) },
        fields,
        categoryTitle: text(category.zhName) || text(category.ruName),
      }, send);
      return { model: result.model, images: result.images, report: result.report, summary: text(result.summary) };
    },
  });
}
