// 第 6a 阶段「AI 套图」（方案第 2 节、第 8 节第 1 项）：按 variant-images.js 的规则排出要生成的图，逐张发
// ss-erp:direct-image-generate（后台走「设置 → 直连密钥」里的生图服务，有参考图时是 OpenAI 兼容的 /images/edits）。
//   - 每张生成完马上用 ctx.save 存进这个商品的状态记录，接着转存到 ERP 图床（image-host.js，P4a），转存后的地址也马上存；
//     重试时已经存下的图不再生成，已经转存的不再转存，只重跑没生成出来的几张；
//   - 一张生成失败不影响别的，全部跑完后有失败的就让这一阶段失败，下次「继续」只补这几张；
//   - 转存失败时马上停下，后面的图先不生成（多半是 ERP 没连上，接着生成只会多扣费、多攒几张会过期的临时地址），
//     下次「继续」先补转存。临时地址已经过期的那一张只能重新生成，提示里说会再扣一次费；
//   - 生图服务只回图片数据（base64，没有地址）时当场转存。转存不成时这张存不下来（状态记录在 chrome.storage.local，
//     一共只有 10 MB），下次「继续」重新生成；
//   - 结果不确定（UNKNOWN_OUTCOME：超时、网关 5xx）时停下，不接着发：生图服务可能已经在扣费出图。
// 生图接口是同步的，没有可以查询的任务：check 不查外部，沿用已存的结果。结果不确定的那一张下次会重新生成，
// 服务那边如果其实已经出了图，这一张会多扣一次费。
// 进度是 { results: { 图: 生图服务给的地址 }, hosted: { 图: 转存后的地址 } }；产出的 slots[].url 是转存后的地址。
import { planInfographicScripts } from '../../shared/ozon/infographic-templates.js';
import { hostImage } from './image-host.js';
import { IMAGE_MODES, filterCandidateImages, readImagePreferences } from './image-mode.js';
import { UNKNOWN_OUTCOME } from './messages.js';
import { readAliyunConfig } from './models.js';
import { activeErpShopId } from './stores.js';
import { heroGroups, imageSlots } from './variant-images.js';
import { isRunLost } from './workflow.js';

export const PRODUCTION_CONCURRENCY = 6;
export const HOST_VERIFIED_KEY = 'ss-erp:jingpu:host-verified:v1';
const HOST_VERIFIED_TTL_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 240000;
const LISTED_IN_ERROR = 5;
const STOP_ON_HTTP = /\b(?:429|502)\b/u;

const text = (value) => String(value ?? '').trim();
const errorText = (error) => String(error?.message || error).slice(0, 160);

/** 第 1、2、3、5 阶段的产出 → 这次要生成的组和图（不发请求）。 */
export function planImages(outputs, { sharedCount, customPrompt = '', imageTemplate = 'auto', infographicScripts = null } = {}) {
  const copy = outputs.copy;
  if (!copy?.skuKeys?.length) throw new Error('还没有文案和属性');
  const kept = new Set(copy.skuKeys);
  const skus = (outputs.sku?.skus || []).filter((sku) => kept.has(String(sku.key)));
  const split = Boolean(copy.split?.enabled);
  const groups = heroGroups({ skus, rows: copy.rows, split });
  const nameOf = new Map((copy.fields || []).map((field) => [Number(field.attributeId), text(field.name)]));
  const gd = outputs.collect?.product?.global_data || {};
  const gallery = gd.media_gallery || {};
  const fallbackSkuImages = skus.map((sku) => text(sku?.image)).filter((u) => /^https:\/\//u.test(u));
  const rawMainImages = Array.isArray(gallery.main_images) && gallery.main_images.length
    ? gallery.main_images
    : (Array.isArray(gd.images) && gd.images.length ? gd.images : fallbackSkuImages);
  const rawDetailImages = Array.isArray(gallery.detail_images) && gallery.detail_images.length
    ? gallery.detail_images
    : (Array.isArray(outputs.collect?.product?.detail_images) ? outputs.collect.product.detail_images : []);
  const product = {
    title: text(gd.product_name) || copy.title,
    typeName: text(outputs.category?.ruName) || text(outputs.category?.zhName),
    attributes: copy.rows.filter((row) => row.skuKey === null || row.skuKey === copy.skuKeys[0])
      .map((row) => ({ name: nameOf.get(row.attributeId) || '', value: text(row.value) }))
      .filter((one) => one.name && one.value),
    mainImages: [...new Set([...rawMainImages, ...fallbackSkuImages])].filter((u) => /^https:\/\//u.test(text(u))),
    detailImages: filterCandidateImages(rawDetailImages, { limit: 6 }),
  };
  const vision = outputs.vision?.report || null;
  return {
    groups,
    slots: imageSlots({
      product, groups, split, sharedCount, vision, customPrompt, imageTemplate, infographicScripts,
    }),
  };
}

// 转存失败时停下的说明：原来的地址还在就下次补转存，存不下来或过期了就下次重新生成
function hostStopped(slot, outcome, kept) {
  const head = `${slot.id} 转存到 ERP 图床失败（${outcome.reason}）`;
  if (kept) return `${head}，后面的图先不生成。点「继续」先补转存，已生成的不重新生成`;
  const why = outcome.sourceLost ? '生图服务给的临时地址已经失效' : '生图服务只回了图片数据、没给地址，存不下来';
  return `${head}，${why}。点「继续」会重新生成这一张（再扣一次费）`;
}

/**
 * send 见 messages.js；storage 可选，读取图片处理模式、共享图张数和当前店铺 shopId。
 * concurrency > 1 时先单张探路（同时确认生图和 ERP 转存可用），探路通过后按受控并发池管线化生成与转存，
 * 遇到转存失败、结果不确定或 429/502 立刻停止派发新槽位。
 */
export function createImagesStage({ send, storage = null, concurrency = 1 }) {
  if (typeof send !== 'function') throw new TypeError('createImagesStage 需要 send');
  const limit = Math.max(1, Math.min(4, Math.floor(Number(concurrency) || 1)));

  async function generate(slot, results, save) {
    const result = await send('ss-erp:direct-image-generate', {
      prompt: slot.prompt,
      inputImageUrls: slot.references,
      allowRussianInfographic: Boolean(slot.allowRussianInfographic),
      timeoutMs: TIMEOUT_MS,
    });
    const url = text(result?.url);
    if (/^https:\/\//u.test(url)) {
      results[slot.id] = url;
      await save();
      return { url };
    }
    if (text(result?.b64)) return { b64: text(result.b64) };
    throw new Error('生图服务没有返回 https 图片地址');
  }

  return Object.freeze({
    run: async (ctx) => {
      const missingRequired = Array.isArray(ctx.outputs?.copy?.missingRequired) ? ctx.outputs.copy.missingRequired : [];
      if (missingRequired.length) {
        const catName = text(ctx.outputs?.category?.zhName) || text(ctx.outputs?.category?.ruName) || text(ctx.outputs?.category?.typeId) || '当前类目';
        throw new Error(`类目「${catName}」缺必填属性：${missingRequired.join('、')}（已提前拦截，未调用生图服务；请换更匹配的类目或开启视觉分析后重试）`);
      }
      const { mode, sharedCount, customPrompt, imageTemplate } = await readImagePreferences(storage);
      if (mode === IMAGE_MODES.TRANSLATE_ONLY) return { groups: [], slots: [], mode };
      // 若已配置阿里云且未选 pure_studio，生图前先做 1 次轻量俄文信息图脚本策划（~1.5s，失败自动降级不影响出图）
      let infographicScripts = null;
      if (mode === IMAGE_MODES.AI_SUITE && imageTemplate !== 'pure_studio' && storage) {
        const aliyun = await readAliyunConfig(storage).catch(() => null);
        if (aliyun?.apiKey) {
          const copy = ctx.outputs?.copy;
          const nameOf = new Map((copy?.fields || []).map((f) => [Number(f.attributeId), text(f.name)]));
          const attrs = (copy?.rows || []).filter((r) => r.skuKey === null || r.skuKey === copy?.skuKeys?.[0])
            .map((r) => ({ name: nameOf.get(r.attributeId) || '', value: text(r.value) }))
            .filter((x) => x.name && x.value);
          const sizes = [...new Set((ctx.outputs?.sku?.skus || []).map((s) => text(s?.size)).filter(Boolean))];
          const scriptRes = await planInfographicScripts({
            templateId: imageTemplate,
            categoryName: text(ctx.outputs?.category?.ruName) || text(ctx.outputs?.category?.zhName),
            title: text(ctx.outputs?.collect?.product?.global_data?.product_name) || copy?.title,
            attributes: attrs,
            vision: ctx.outputs?.vision?.report || null,
            sizes,
            sendText: async (promptText) => {
              const reply = await send('ss-erp:direct-ai-text', {
                baseUrl: aliyun.baseUrl,
                apiKey: aliyun.apiKey,
                model: aliyun.textModel,
                messages: [{ role: 'user', content: promptText }],
                temperature: 0.25,
                maxTokens: 900,
                timeoutMs: 25000,
                enableThinking: false,
              });
              return String(reply?.text || reply?.content || '');
            },
          });
          infographicScripts = scriptRes.bySlot;
        }
      }
      const planned = planImages(ctx.outputs, { sharedCount, customPrompt, imageTemplate, infographicScripts });
      const { groups } = planned;
      const slots = mode === IMAGE_MODES.AI_MAIN_TRANSLATE
        ? planned.slots.filter((slot) => slot.kind !== 'gallery')
        : planned.slots;
      const shopId = await activeErpShopId(storage);
      const results = { ...(ctx.progress?.results || {}) };
      const hosted = { ...(ctx.progress?.hosted || {}) };
      let saveChain = Promise.resolve();
      const save = () => {
        const snapshot = { results: { ...results }, hosted: { ...hosted } };
        saveChain = saveChain.then(() => ctx.save(snapshot));
        return saveChain;
      };
      const failed = [];
      let stopped = '';
      let halted = false;
      let runLostError = null;

      async function processSlot(slot) {
        let source = results[slot.id] ? { url: results[slot.id] } : null;
        if (!source) {
          try {
            source = await generate(slot, results, save);
          } catch (error) {
            if (isRunLost(error)) {
              halted = true;
              runLostError = error;
              return;
            }
            const msg = errorText(error);
            failed.push(`${slot.id}：${msg}`);
            if (error?.outcome === UNKNOWN_OUTCOME || STOP_ON_HTTP.test(msg)) halted = true;
            return;
          }
        }
        const outcome = await hostImage(send, source, `${text(ctx.productId)}-${slot.id}`, shopId);
        if (outcome.url) {
          hosted[slot.id] = outcome.url;
          await save();
          if (storage?.set) storage.set(HOST_VERIFIED_KEY, { verifiedAt: Date.now() }).catch(() => {});
          return;
        }
        const kept = Boolean(source.url) && !outcome.sourceLost;
        if (!kept && results[slot.id]) {
          delete results[slot.id];
          await save();
        }
        if (!outcome.sourceLost && storage?.set) storage.set(HOST_VERIFIED_KEY, { verifiedAt: 0 }).catch(() => {});
        if (!stopped) stopped = hostStopped(slot, outcome, kept);
        halted = true;
      }

      const pending = slots.filter((slot) => !hosted[slot.id]);
      const alreadyHosted = slots.length - pending.length;
      let hostVerified = false;
      if (storage?.get) {
        try {
          const rec = await storage.get(HOST_VERIFIED_KEY);
          hostVerified = Number(rec?.verifiedAt) > 0 && Date.now() - Number(rec.verifiedAt) < HOST_VERIFIED_TTL_MS;
        } catch { hostVerified = false; }
      }
      let queue = pending;
      // 首次跑且最近未验证过 ERP 转存时先单张探路：未配对 ERP 或 Key 错时绝不并发白烧多张图；
      // 已验证过转存健康时直接全速并发，避免首张长尾白白卡住整轮出图。
      if (limit > 1 && alreadyHosted === 0 && !hostVerified && pending.length > 1) {
        await processSlot(pending[0]);
        queue = pending.slice(1);
      }
      if (!halted && queue.length) {
        let cursor = 0;
        const worker = async () => {
          while (!halted && cursor < queue.length) {
            const next = queue[cursor];
            cursor += 1;
            await processSlot(next);
          }
        };
        const workers = Array.from({ length: Math.min(limit, queue.length) }, () => worker());
        await Promise.all(workers);
      }
      await saveChain;
      if (runLostError) throw runLostError;
      if (failed.length || stopped) {
        const generated = slots.filter((slot) => results[slot.id] || hosted[slot.id]).length;
        const listed = failed.slice(0, LISTED_IN_ERROR).join('；') + (failed.length > LISTED_IN_ERROR ? ` 等 ${failed.length} 张` : '');
        const head = `已生成 ${generated}/${slots.length} 张`;
        if (!stopped) throw new Error(`${head}，没生成出来：${listed}。点「继续」只补没生成的`);
        const hostedCount = slots.filter((slot) => hosted[slot.id]).length;
        throw new Error(`${head}，转存 ${hostedCount} 张；${failed.length ? `没生成出来：${listed}；` : ''}${stopped}`);
      }
      return {
        groups: groups.map(({ key, label, mode, skuKeys }) => ({ key, label, mode, skuKeys })),
        slots: slots.map(({ id, kind, group }) => ({ id, kind, group, url: hosted[id] })),
      };
    },
    check: async () => undefined,
  });
}
