// 第 6b 阶段「图片翻译」（方案第 2 节、第 8 节第 1 项）：第 2 阶段勾选的 1688 详情图（尺码表、参数图这类），用阿里云
// qwen-mt-image 把图上的中文换成俄文，只翻译文字、不重画整张图。照精铺 translateImage 的写法：先提交任务，再查结果。
//   - 每张图一个任务：经后台 ss-erp:direct-image-translate 提交（有副作用），任务号马上用 ctx.save 存进记录；
//     ss-erp:direct-image-translate-task 查一次（只读）。后台每条消息只发一次请求（shared/ozon/image-translate-client.js）；
//   - 不等待：每次「开始」「继续」对之前提交的任务各查一次，还有结果没出来就让这一阶段停下（失败），提示隔一会儿再点
//     「继续」，和上传一样。所以阶段表里这一阶段失败时是「停下」：标成跳过的阶段不会再跑，提交了的任务就丢了；
//   - 单张失败（阿里云回了错误、任务失败、结果地址不能用）就不用这张，原因写进产出给审核页看，不影响套图和别的图；
//   - 没勾图、没填阿里云 Key、地址推不出翻译接口时这一阶段直接完成，不调用阿里云，原因写进 notes；
//   - 提交结果不确定（超时、后台断开，UNKNOWN_OUTCOME）时停下，不接着发。没有任务号可查，下次 check 把这一张改回待提交、
//     重新提交：阿里云那边如果其实已经建了任务，这张会多扣一次费（qwen-mt-image 每张 0.003 元，失败的不计费）；
//   - 阿里云限流（HTTP 429）时这一轮不再发，剩下的下次「继续」再查、再提交（查询接口默认每秒 1 次）；
//   - 结果图是阿里云 OSS 上的临时地址（24 小时有效）。阿里云给的是 http，同一个地址改用 https；
//   - 翻译好的图在同一次运行里马上转存到 ERP 图床（image-host.js，P4a），转存后的地址存进 hosted。转存失败时停下，
//     下次「继续」只补转存，不重新翻译；阿里云的地址已经过期（转存时下载报 4xx）的那张改回待提交，下次重新翻译（再扣一次费）。
// 产出 { model, images: [{ source, url, taskId }], failed: [{ source, error }], notes }：images 是翻译好并转存了的图，url 是转存后的
// 地址，review.js 把它们排在生成的共用图后面，上传硬校验认它们；notes 是给审核页看的说明。
// 和精铺不同：不轮询（精铺每 1.5 秒查一次、最多查 28 秒）；不带精铺那份汽车配件的术语表；领域提示照抄精铺。
import { hostImage } from './image-host.js';
import { IMAGE_MODES, readImageMode, sourceImagesOf } from './image-mode.js';
import { UNKNOWN_OUTCOME } from './messages.js';
import {
  MODEL_DEFAULTS, aliyunApiBase, isPlanKey, readAliyunConfig, translateBaseUrlOf, translateKeyOf,
} from './models.js';
import { activeErpShopId } from './stores.js';
import { isRunLost } from './workflow.js';

// 每个货号最多 15 张图，生成图最多占 9 张（封面、主图、7 张共享详情图），所以详情图最多勾 6 张
export const MAX_TRANSLATE = 6;
const MAX_CANDIDATES = 40;
const LISTED = 5;
const SOURCE_LANG = 'zh';
const TARGET_LANG = 'ru';
const IMAGE_PROVIDER_KEY = 'ss-erp:image-provider:v1';
const MODEL_UNSUPPORTED = /HTTP 404|ModelNotExist|Model\s+not\s+exist|InvalidParameter.*model/iu;
// 精铺 dashscope-client.js 给俄文用的领域提示，照抄（接口只收英文）
export const DOMAIN_HINT = [
  'These images are product banners and ecommerce listing images from a Chinese B2C marketplace.',
  'Translate only the Chinese marketing copy into concise, natural Russian.',
  'Preserve standalone English brand names, model codes, OEM, ODM, ABS, PP, and numbers.',
  'Keep the visual layout readable and close to the original banner style.',
].join(' ');
export const IMAGE_TRANSLATE_PROMPT = [
  'Edit this e-commerce product detail image by translating all visible Chinese text into concise, natural Russian.',
  'Keep the exact product photo, shape, colors, background, tables, badges, icons, and visual layout unchanged.',
  'Preserve numbers, dimensions, units, and standalone English brand/model codes.',
  'Render crisp, legible Russian typography with zero Chinese characters remaining anywhere in the image.',
].join(' ');
const RATE_LIMITED = /HTTP 429|Throttling|RateQuota/iu;
// 阿里云明确拒绝的查询（Key、地址、任务号不对）：再查也一样，这张不用了
const REJECTED = /HTTP 4\d\d/u;
const ENDED = new Set(['FAILED', 'CANCELED', 'UNKNOWN']);
const OPEN = new Set(['new', 'sending', 'pending']);
const NO_TEXT = /no text detected/iu;

const text = (value) => String(value ?? '').trim();
const errorText = (error) => String(error?.message || error).slice(0, 200);

function httpsOf(value) {
  try {
    const url = new URL(text(value));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

/** 第 1 阶段采集到的 1688 详情图（https、去重，最多 40 张），第 2 阶段列出来给人勾。 */
export function detailImagesOf(collected) {
  const list = collected?.product?.global_data?.media_gallery?.detail_images;
  return [...new Set((Array.isArray(list) ? list : []).map(httpsOf).filter(Boolean))].slice(0, MAX_CANDIDATES);
}

/** 第 2 阶段确认时勾选的详情图：只认列出来的，按列出来的顺序排，最多 6 张；没提交这一项算没勾。 */
export function acceptPicks(value, candidates = []) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('勾选的详情图格式不对');
  const known = new Set(candidates);
  const picked = new Set();
  for (const url of value) {
    if (typeof url !== 'string' || !known.has(url)) throw new Error(`勾选的详情图不在采集到的图里：${text(url).slice(0, 80)}`);
    picked.add(url);
  }
  if (picked.size > MAX_TRANSLATE) {
    throw new Error(`详情图最多勾 ${MAX_TRANSLATE} 张（每个货号最多 15 张图，生成图要占 9 张），现在勾了 ${picked.size} 张`);
  }
  return candidates.filter((url) => picked.has(url));
}

/** 阿里云给的结果图地址 → 能上传的 https 地址：阿里云 OSS（*.aliyuncs.com）的 http 地址改成 https，别的不是 https 的不要。 */
export function resultUrl(value) {
  let url;
  try {
    url = new URL(text(value));
  } catch {
    return '';
  }
  if (url.protocol === 'http:' && /\.aliyuncs\.com$/iu.test(url.hostname)) url.protocol = 'https:';
  return httpsOf(url.href);
}

// 翻译好了、还没转存到 ERP 图床的
const unhosted = (item) => item.state === 'done' && !item.hosted;

function summary(items, limited) {
  const count = (state) => items.filter((item) => item.state === state).length;
  const troubled = items.filter((item) => item.state === 'pending' && item.error);
  const waiting = items.filter(unhosted);
  const expired = items.filter((item) => item.state === 'new' && item.hostError);
  return [
    `翻译还没完成：完成 ${count('done') - waiting.length}/${items.length}`,
    count('pending') ? `等阿里云处理 ${count('pending')} 张` : '',
    troubled.length ? `其中 ${troubled.length} 张这次没查到（${troubled[0].error.slice(0, 80)}）` : '',
    waiting.length ? `翻译好了、还没转存到 ERP 图床 ${waiting.length} 张（${(waiting.find((item) => item.hostError)?.hostError || '这一轮没轮到').slice(0, 80)}）` : '',
    count('sending') ? `提交结果不确定 ${count('sending')} 张，下次重新提交` : '',
    count('new') ? `还没提交 ${count('new')} 张` : '',
    expired.length ? `其中 ${expired.length} 张的翻译结果在转存前过期了（${expired[0].hostError.slice(0, 80)}），要重新翻译（再扣一次费）` : '',
    count('failed') ? `没翻译成 ${count('failed')} 张，不上传` : '',
    limited ? `阿里云限流（${limited.slice(0, 80)}），这一轮没有发完` : '',
    '隔一会儿点「继续」，只查询、提交和转存没完成的',
  ].filter(Boolean).join('；');
}

function finished(items, model, notes = []) {
  const done = items.filter((item) => item.state === 'done');
  const failed = items.filter((item) => item.state === 'failed');
  const untouched = done.filter((item) => NO_TEXT.test(item.note || ''));
  const listed = failed.slice(0, LISTED).map((item) => item.error).join('；') + (failed.length > LISTED ? ' 等' : '');
  return {
    model,
    images: done.map(({ source, hosted, taskId }) => ({ source, url: hosted, taskId })),
    failed: failed.map(({ source, error }) => ({ source, error })),
    notes: [
      ...notes,
      done.length ? `翻译图 ${done.length} 张（${model}），排在生成图后面：请核对俄文有没有错字、有没有被截断` : '',
      untouched.length ? `其中 ${untouched.length} 张阿里云说图上没有要翻译的文字，结果和原图一样` : '',
      failed.length ? `没翻译成、不上传的详情图 ${failed.length} 张：${listed}` : '',
    ].filter(Boolean),
  };
}

/** send 见 messages.js，storage 见 run-store.js（阿里云 Key 存在 chrome.storage.local，见 models.js）。 */
export function createTranslateStage({ send, storage }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createTranslateStage 需要 send 和 storage');

  // 查一次之前提交的任务，结果写进 item；限流时返回阿里云的错误信息
  async function query(item, request) {
    try {
      const task = await send('ss-erp:direct-image-translate-task', { ...request, taskId: item.taskId });
      const status = text(task?.status).toUpperCase();
      if (status === 'SUCCEEDED') {
        const url = resultUrl(task.url);
        Object.assign(item, url ? { state: 'done', url, note: text(task.message), error: '' } : { state: 'failed', error: '阿里云返回的结果图地址不能用' });
      } else if (ENDED.has(status)) {
        const reason = [task.code, task.message].map(text).filter(Boolean).join(' ');
        Object.assign(item, { state: 'failed', error: `翻译任务 ${status}${reason ? `：${reason}` : ''}`.slice(0, 200) });
      } else {
        item.error = '';
      }
      return '';
    } catch (error) {
      if (isRunLost(error)) throw error;
      const message = errorText(error);
      if (RATE_LIMITED.test(message)) return message;
      if (REJECTED.test(message)) Object.assign(item, { state: 'failed', error: message });
      else item.error = message;
      return '';
    }
  }

  async function readConfiguredImageProvider() {
    try {
      const raw = await storage.get(IMAGE_PROVIDER_KEY);
      if (!raw || typeof raw !== 'object') return null;
      const baseUrl = text(raw.baseUrl);
      const apiKey = text(raw.apiKey);
      if (!baseUrl || !apiKey) return null;
      return { baseUrl, model: text(raw.model) || MODEL_DEFAULTS.image };
    } catch {
      return null;
    }
  }

  async function runImageProviderFallback({ ctx, picks, shopId, provider, reasonNote }) {
    const model = provider.model || MODEL_DEFAULTS.image;
    const progress = structuredClone(ctx.progress?.engine === 'image-provider'
      ? ctx.progress
      : { engine: 'image-provider', items: picks.map((source) => ({ source, state: 'new', url: '', hosted: '', error: '', hostError: '' })) });
    const { items } = progress;
    const save = () => ctx.save(progress);
    for (const [index, item] of items.entries()) {
      if (item.state === 'done' && item.hosted) continue;
      if (item.state === 'failed') continue;
      let generated = item.url ? { url: item.url } : null;
      if (!generated) {
        Object.assign(item, { state: 'sending', error: '', hostError: '' });
        await save();
        try {
          const result = await send('ss-erp:direct-image-generate', {
            prompt: IMAGE_TRANSLATE_PROMPT,
            inputImageUrls: [item.source],
            preserveText: true,
          });
          const url = httpsOf(result?.url);
          const b64 = text(result?.b64);
          if (!url && !b64) throw new Error('生图服务没有返回翻译后的图片');
          if (url) {
            Object.assign(item, { state: 'done', url, error: '' });
            await save();
            generated = { url };
          } else {
            generated = { b64 };
          }
        } catch (error) {
          if (isRunLost(error)) throw error;
          const message = errorText(error);
          if (error?.outcome === UNKNOWN_OUTCOME) {
            item.error = message;
            await save();
            break;
          }
          if (RATE_LIMITED.test(message)) {
            Object.assign(item, { state: 'new', error: message });
            await save();
            break;
          }
          Object.assign(item, { state: 'failed', error: message });
          await save();
          continue;
        }
      }
      const outcome = await hostImage(send, generated, `${text(ctx.productId)}-translate-${index + 1}`, shopId);
      if (outcome.url) {
        Object.assign(item, { state: 'done', hosted: outcome.url, hostError: '', taskId: `gen-${index + 1}` });
        await save();
      } else if (outcome.sourceLost || !generated.url) {
        Object.assign(item, { state: 'new', url: '', hosted: '', hostError: outcome.reason });
        await save();
        break;
      } else {
        Object.assign(item, { state: 'done', hostError: outcome.reason });
        await save();
        break;
      }
    }
    if (items.some((item) => OPEN.has(item.state) || unhosted(item))) throw new Error(summary(items, ''));
    const done = items.filter((item) => item.state === 'done');
    const failed = items.filter((item) => item.state === 'failed');
    const listed = failed.slice(0, LISTED).map((item) => item.error).join('；') + (failed.length > LISTED ? ' 等' : '');
    const wanModelWarning = done.length && /wan2\.7|wanx|wan-?2/iu.test(model)
      ? `提示：当前兜底生图模型 ${model} 适合无字纯棚拍，但俄文文字拼写不稳定；如需精准俄文图片翻译，建议在「设置 → 直连密钥 → 图片翻译专用按量 Key」填阿里云按量 Key 走原生 qwen-mt-image（¥0.003/张）或切换 gpt-image-2.6-cdn`
      : '';
    return {
      model,
      images: done.map(({ source, hosted, taskId }) => ({ source, url: hosted, taskId: taskId || '' })),
      failed: failed.map(({ source, error }) => ({ source, error })),
      notes: [
        done.length ? `翻译图 ${done.length} 张（由 ${model} 原地汉译俄兜底，${reasonNote}；如需 ¥0.003/张 阿里云原生翻译可在设置里填按量计费翻译 Key）` : '',
        wanModelWarning,
        failed.length ? `没翻译成、不上传的详情图 ${failed.length} 张：${listed}` : '',
      ].filter(Boolean),
    };
  }

  return Object.freeze({
    run: async (ctx) => {
      const mode = await readImageMode(storage);
      const explicit = (Array.isArray(ctx.outputs.sku?.translate) ? ctx.outputs.sku.translate : [])
        .map(httpsOf).filter(Boolean).slice(0, MAX_TRANSLATE);
      const picks = explicit.length
        ? explicit
        : mode === IMAGE_MODES.AI_MAIN_TRANSLATE
          ? sourceImagesOf(ctx.outputs.collect, { includeMain: false }).slice(0, MAX_TRANSLATE)
          : mode === IMAGE_MODES.TRANSLATE_ONLY
            ? sourceImagesOf(ctx.outputs.collect, { includeMain: true }).slice(0, MAX_TRANSLATE)
            : [];
      if (!picks.length) return finished([], '');
      const shopId = await activeErpShopId(storage);
      const imageProvider = await readConfiguredImageProvider();
      if (ctx.progress?.engine === 'image-provider' && imageProvider) {
        return runImageProviderFallback({ ctx, picks, shopId, provider: imageProvider, reasonNote: '续跑原地汉译俄' });
      }
      const config = await readAliyunConfig(storage);
      const apiKey = translateKeyOf(config);
      const baseUrl = config ? translateBaseUrlOf(config) : '';
      const planKeyBlocked = Boolean(apiKey && isPlanKey(apiKey));
      if (!config || !apiKey || !baseUrl || planKeyBlocked) {
        if (imageProvider) {
          const reasonNote = planKeyBlocked
            ? '当前阿里云 Key 为套餐 Key（sk-sp-）不支持 qwen-mt-image'
            : !config
              ? '未填阿里云 Key'
              : '当前阿里云地址不支持 qwen-mt-image';
          return runImageProviderFallback({ ctx, picks, shopId, provider: imageProvider, reasonNote });
        }
        if (!config) return finished([], '', [`没填阿里云 Key：${picks.length} 张待翻译图没有翻译，不上传（在「设置 → 直连密钥」里填）`]);
        if (planKeyBlocked) {
          return finished([], '', [`当前为阿里云套餐 Key（sk-sp-）不支持 qwen-mt-image，且未配置生图服务兜底：${picks.length} 张待翻译图没有翻译，不上传`]);
        }
        return finished([], '', [`阿里云地址 ${config.baseUrl.slice(0, 80)} 不是「…/compatible-mode/v1」，推不出图片翻译的接口地址：${picks.length} 张待翻译图没有翻译，不上传`]);
      }
      const request = { baseUrl, apiKey };
      const progress = structuredClone(ctx.progress || { items: picks.map((source) => ({ source, state: 'new', taskId: '', url: '', error: '' })) });
      const { items } = progress;
      const save = () => ctx.save(progress);
      let limited = '';
      for (const item of items.filter((one) => one.state === 'pending')) {
        limited = await query(item, request);
        if (limited) break;
      }
      await save();
      for (const item of items.filter((one) => one.state === 'new')) {
        if (limited) break;
        Object.assign(item, { state: 'sending', taskId: '', error: '', hostError: '' });
        await save();
        try {
          const submitted = await send('ss-erp:direct-image-translate', {
            ...request, model: MODEL_DEFAULTS.translate, imageUrl: item.source,
            sourceLang: SOURCE_LANG, targetLang: TARGET_LANG, domainHint: DOMAIN_HINT,
          });
          const taskId = text(submitted?.taskId);
          if (!taskId) throw Object.assign(new Error('后台没有回任务号'), { outcome: UNKNOWN_OUTCOME });
          Object.assign(item, { state: 'pending', taskId });
        } catch (error) {
          if (isRunLost(error)) throw error;
          const message = errorText(error);
          if (imageProvider && MODEL_UNSUPPORTED.test(message) && items.every((one) => !one.taskId)) {
            return runImageProviderFallback({ ctx, picks, shopId, provider: imageProvider, reasonNote: 'qwen-mt-image 接口不可用' });
          }
          if (error?.outcome === UNKNOWN_OUTCOME) {
            item.error = message;
            await save();
            break;
          }
          if (RATE_LIMITED.test(message)) {
            Object.assign(item, { state: 'new', error: message });
            limited = message;
          } else {
            Object.assign(item, { state: 'failed', error: message });
          }
        }
        await save();
      }
      // 翻译好的马上转存。ERP 那边出错时这一轮不再转，下次「继续」再转；阿里云的地址过期的那张改回待提交
      for (const [index, item] of items.entries()) {
        if (!unhosted(item)) continue;
        const outcome = await hostImage(send, { url: item.url }, `${text(ctx.productId)}-translate-${index + 1}`, shopId);
        if (outcome.url) Object.assign(item, { hosted: outcome.url, hostError: '' });
        else if (outcome.sourceLost) Object.assign(item, { state: 'new', taskId: '', url: '', note: '', hostError: outcome.reason });
        else item.hostError = outcome.reason;
        await save();
        if (!outcome.url && !outcome.sourceLost) break;
      }
      if (items.some((item) => OPEN.has(item.state) || unhosted(item))) throw new Error(summary(items, limited));
      return finished(items, MODEL_DEFAULTS.translate);
    },
    // 重试前：提交结果不确定的那一张没有任务号可查，改回待提交；有任务号的在 run 里查
    check: async (ctx) => {
      if (!ctx.progress) return undefined;
      const progress = structuredClone(ctx.progress);
      for (const item of progress.items) if (item.state === 'sending') item.state = 'new';
      return progress;
    },
  });
}
