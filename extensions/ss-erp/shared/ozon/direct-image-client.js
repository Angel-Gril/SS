// 生图直连客户端（在 service worker 里跑）
//
// 参考实现（精铺 modules/image-generation/runner.js 的 executeImageProvider）：
//   走 runtime message 转 provider，支持 OpenAI 兼容的 /v1/images/generations。
//
// 实测数据（本机 shinyapi.com/v1）：
//   /v1/models                    [200]  1,530ms
//   /v1/images/generations        [超时] 30,362ms  ← 30 秒不够！gpt-image-2 比文本慢得多
// 所以这里默认 180 秒，且区分「提交超时」与「生成失败」。
//
// 另一条路：DashScope 原生文生图需要 X-DashScope-Async: enable + /tasks/{id} 轮询
// （长任务同步必超时，见 reports/05 的 G3 条目）。两种都支持。

const DEFAULT_TIMEOUT_MS = 180000;
const IMAGE_CREDENTIALS_KEY = 'ss-erp:image-provider:v1';
const IMAGE_PROFILES_KEY = 'ss-erp:image-provider-profiles:v1';

const RELAY_PROFILES = [
  { id: 'async-task-relay', patterns: [/gpt-best/i, /t8star/i], asyncTask: true, responseFormat: 'url' },
  { id: 'direct-url-relay', patterns: [/shinyapi\.com/i, /wucur\.com/i, /kuai\.host/i, /zhongzhuan\.chat/i, /keai\.yun/i], asyncTask: false, responseFormat: 'url' },
];

function resolveImageRelayMode(baseUrl, options) {
  const raw = String(baseUrl || '').trim();
  const hit = RELAY_PROFILES.find((p) => p.patterns.some((re) => re.test(raw))) || null;
  const explicitAsync = options && typeof options.asyncTask === 'boolean' ? options.asyncTask : null;
  return {
    relayId: hit ? hit.id : 'generic-openai',
    asyncTask: explicitAsync !== null ? explicitAsync : Boolean(hit && hit.asyncTask),
    responseFormat: (hit && hit.responseFormat) || 'url',
  };
}

function normalizeImageProviderBaseUrl(rawUrl, mode) {
  let baseUrl = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return '';
  if (mode === 'dashscope-async' || mode === 'dashscope') {
    return baseUrl.replace(/\/api\/v1(?:\/.*)?$/i, '');
  }
  baseUrl = baseUrl.replace(/\/images\/(?:edits|generations)$/i, '');
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol === 'https:' && (!parsed.pathname || parsed.pathname === '/')) {
      return `${parsed.origin}/v1`;
    }
  } catch { /* keep raw for validation */ }
  return baseUrl;
}

async function readImageProvider() {
  try {
    const stored = await chrome.storage.local.get(IMAGE_CREDENTIALS_KEY);
    const v = stored && stored[IMAGE_CREDENTIALS_KEY];
    if (!v || typeof v !== 'object') return null;
    const mode = (v.mode === 'dashscope-async' || v.mode === 'dashscope') ? 'dashscope-async' : 'openai-images';
    const baseUrl = normalizeImageProviderBaseUrl(v.baseUrl, mode);
    const apiKey = String(v.apiKey || '').trim();
    const model = String(v.model || '').trim();
    if (!baseUrl || !apiKey || !model) return null;
    return {
      baseUrl,
      apiKey,
      model,
      size: String(v.size || '1008x1344').slice(0, 20),
      quality: String(v.quality || 'high').slice(0, 20),
      mode,
      aspectRatio: String(v.aspectRatio || '3:4').slice(0, 8),
    };
  } catch {
    return null;
  }
}

async function listImageProviderProfiles() {
  try {
    const stored = await chrome.storage.local.get([IMAGE_PROFILES_KEY, IMAGE_CREDENTIALS_KEY]);
    const state = stored && stored[IMAGE_PROFILES_KEY];
    const current = stored && stored[IMAGE_CREDENTIALS_KEY];
    let profiles = Array.isArray(state && state.profiles) ? state.profiles.filter((p) => p && p.id && p.baseUrl && p.model) : [];
    let selectedProfileId = String((state && state.selectedProfileId) || '').trim();
    if (!profiles.length && current && current.baseUrl && current.apiKey && current.model) {
      const fallback = {
        id: 'default',
        name: String(current.name || '默认生图'),
        baseUrl: normalizeImageProviderBaseUrl(current.baseUrl, current.mode),
        apiKey: String(current.apiKey),
        model: String(current.model),
        size: String(current.size || '1008x1344'),
        quality: String(current.quality || 'high'),
        mode: (current.mode === 'dashscope-async' || current.mode === 'dashscope') ? 'dashscope-async' : 'openai-images',
        aspectRatio: String(current.aspectRatio || '3:4'),
      };
      profiles = [fallback];
      selectedProfileId = fallback.id;
    }
    if (!profiles.some((p) => p.id === selectedProfileId) && profiles[0]) selectedProfileId = profiles[0].id;
    return {
      selectedProfileId,
      profiles: profiles.map((p) => ({
        id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, size: p.size, mode: p.mode,
      })),
    };
  } catch {
    return { selectedProfileId: '', profiles: [] };
  }
}

async function selectImageProviderProfile(profileId) {
  const id = String(profileId || '').trim();
  const stored = await chrome.storage.local.get(IMAGE_PROFILES_KEY);
  const state = stored && stored[IMAGE_PROFILES_KEY];
  const profiles = Array.isArray(state && state.profiles) ? state.profiles : [];
  const chosen = profiles.find((p) => p && p.id === id);
  if (!chosen) throw new Error('未找到对应的生图配置档');
  await chrome.storage.local.set({
    [IMAGE_PROFILES_KEY]: { selectedProfileId: chosen.id, profiles },
    [IMAGE_CREDENTIALS_KEY]: { ...chosen, savedAt: Date.now() },
  });
  return {
    id: chosen.id, name: chosen.name, baseUrl: chosen.baseUrl, model: chosen.model, mode: chosen.mode,
    selectedProfileId: chosen.id,
    profiles: profiles.map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, mode: p.mode })),
  };
}

async function deleteImageProviderProfile(profileId) {
  const id = String(profileId || '').trim();
  const stored = await chrome.storage.local.get(IMAGE_PROFILES_KEY);
  const state = stored && stored[IMAGE_PROFILES_KEY];
  const profiles = (Array.isArray(state && state.profiles) ? state.profiles : []).filter((p) => p && p.id !== id);
  const nextActive = profiles[0] || null;
  await chrome.storage.local.set({
    [IMAGE_PROFILES_KEY]: { selectedProfileId: nextActive ? nextActive.id : '', profiles },
    ...(nextActive ? { [IMAGE_CREDENTIALS_KEY]: { ...nextActive, savedAt: Date.now() } } : {}),
  });
  return {
    selectedProfileId: nextActive ? nextActive.id : '',
    baseUrl: nextActive ? nextActive.baseUrl : '',
    model: nextActive ? nextActive.model : '',
    mode: nextActive ? nextActive.mode : 'openai-images',
    profiles: profiles.map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, mode: p.mode })),
  };
}

async function writeImageProvider(input) {
  if (input && input.action === 'select' && input.profileId) return await selectImageProviderProfile(input.profileId);
  if (input && input.action === 'delete' && input.profileId) return await deleteImageProviderProfile(input.profileId);
  const mode = (input && (input.mode === 'dashscope-async' || input.mode === 'dashscope')) ? 'dashscope-async' : 'openai-images';
  const baseUrl = normalizeImageProviderBaseUrl(input && input.baseUrl, mode);
  const apiKey = String((input && input.apiKey) || '').trim();
  const model = String((input && input.model) || '').trim();
  if (!/^https:\/\//.test(baseUrl)) throw new Error('baseUrl 必须是 https:// 开头');
  if (apiKey.length < 10) throw new Error('API Key 长度异常');
  if (!model) throw new Error('必须填写模型名');
  let hostLabel = model;
  try { hostLabel = new URL(baseUrl).hostname.replace(/^api\./i, ''); } catch { /* ignore */ }
  const name = String((input && input.name) || `${hostLabel} · ${model}`).trim().slice(0, 32);
  const profileId = String((input && input.profileId) || `${hostLabel}:${model}`.toLowerCase().replace(/[^a-z0-9:._-]+/g, '-')).slice(0, 64);
  const entry = {
    id: profileId,
    name,
    baseUrl, apiKey, model,
    size: String((input && input.size) || '1008x1344').slice(0, 20),
    quality: String((input && input.quality) || 'high').slice(0, 20),
    mode,
    aspectRatio: String((input && input.aspectRatio) || '3:4').slice(0, 8),
    savedAt: Date.now(),
  };
  const prevState = (await chrome.storage.local.get(IMAGE_PROFILES_KEY))[IMAGE_PROFILES_KEY] || {};
  const prevList = Array.isArray(prevState.profiles) ? prevState.profiles.filter((p) => p && p.id !== profileId) : [];
  const nextProfiles = [entry, ...prevList].slice(0, 12);
  await chrome.storage.local.set({
    [IMAGE_CREDENTIALS_KEY]: entry,
    [IMAGE_PROFILES_KEY]: { selectedProfileId: profileId, profiles: nextProfiles },
  });
  return {
    id: profileId,
    name,
    baseUrl,
    model,
    mode,
    selectedProfileId: profileId,
    profiles: nextProfiles.map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, mode: p.mode })),
  };
}

function pickImageUrl(response) {
  const first = Array.isArray(response) ? response[0]
    : Array.isArray(response && response.images) ? response.images[0]
      : Array.isArray(response && response.data) ? response.data[0]
        : response && (response.data || response.image || response);
  const url = first && (first.url || first.imageUrl || first.outputUrl);
  if (url) return { url: String(url), b64: '' };
  const b64 = first && (first.b64_json || first.b64Json);
  if (b64) return { url: '', b64: String(b64) };
  const taskId = (response && (response.output && response.output.task_id)) || (response && response.task_id);
  if (taskId) return { url: '', b64: '', taskId: String(taskId) };
  return { url: '', b64: '' };
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const redirect = init && init.redirect ? init.redirect : 'error';
    const response = await fetch(url, { ...init, redirect, credentials: 'omit', signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 生成一张图。
 *
 * @param {object} input
 *   prompt       提示词
 *   inputImageUrls  参考图 URL（图生图时传）
 *   provider     可选，覆盖已存配置
 * @returns { url, b64, taskId, elapsedMs, model }
 */
async function generateImage(input, options = {}) {
  const rawProvider = (input && input.provider) || (await readImageProvider());
  if (!rawProvider) throw new Error('尚未配置生图 Provider（baseUrl / apiKey / model）');
  const provider = {
    ...rawProvider,
    baseUrl: normalizeImageProviderBaseUrl(rawProvider.baseUrl, rawProvider.mode),
  };

  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  // 参考图是 1688 原图，里面带中文水印；如果不明确禁止，模型会把中文照抄进成品图。
  // 实测：之前上架的图里出现中文，就是缺了这段约束。
  const TEXT_FREE_RULE = [
    "Absolutely no text of any kind:",
    "no Chinese characters, no Japanese, no Korean, no letters, no numbers,",
    "no watermark, no logo, no brand mark, no price tag, no caption.",
    "Do not copy any text from the reference image. Clean product photography only.",
  ].join(" ");
  const PRESERVE_RU_RULE = [
    "Absolutely no Chinese, Japanese, or Korean characters anywhere in the image.",
    "Keep translated Russian text, numbers, dimensions, and units crisp and legible.",
  ].join(" ");
  // M29：Ozon 2026 详情俄文信息图专属规则（仅用于第 2~8 张详情展示图，首图仍严格走 TEXT_FREE_RULE）：
  // 严禁任何中日韩字符与 Ozon 违禁促销/外链/价格/物流文案，明确放行清晰现代俄文西里尔信息图排版、图标与局部放大标注。
  const RUSSIAN_INFOGRAPHIC_RULE = [
    "Ozon marketplace Russian e-commerce infographic (Инфографика, 3:4 vertical layout).",
    "Absolutely NO Chinese, Japanese, or Korean characters anywhere in the image.",
    "Strictly NO prices, discounts, percentages, URLs, phone numbers, contacts, shipping/return promises, call-to-action buttons, watermarks, or Chestny Znak badges.",
    "Render ALL specified Russian Cyrillic headlines, short benefit callouts, minimalist flat icons, zoom-in detail circles, and thin pointer arrows cleanly with crisp spelling and high contrast.",
    "Keep the exact reference product unmistakable, uncropped, and visually dominant.",
  ].join(" ");
  const preserveText = Boolean(input && input.preserveText);
  const allowRussianInfographic = Boolean(input && input.allowRussianInfographic);
  const textRule = preserveText
    ? PRESERVE_RU_RULE
    : (allowRussianInfographic ? RUSSIAN_INFOGRAPHIC_RULE : TEXT_FREE_RULE);
  const prompt = [String((input && input.prompt) || "").trim(), textRule]
    .filter(Boolean).join("\n\n");
  const negativePrompt = String((input && input.negativePrompt) || "").trim()
    || ((preserveText || allowRussianInfographic)
      ? "chinese characters, japanese characters, korean characters, garbled text, misspelled text, price tag, discount badge, url, phone number, watermark, logo, chestny znak"
      : "text, letters, chinese characters, watermark, logo, label, caption, numbers");
  if (!prompt) throw new Error('提示词为空');
  const body = {};
  const startedAt = Date.now();

  // 千问/百炼域名必须走原生异步接口；/images/generations 在该网关上是 404。
  if (provider.mode === 'dashscope-async') {
    try {
      return await generateDashScopeAsync({ provider, prompt, input, timeoutMs, startedAt });
    } catch (error) {
      throw Object.assign(error, { outcome: error?.httpStatus >= 400 && error.httpStatus < 500 && error.httpStatus !== 408
        ? 'NOT_SUBMITTED' : 'UNKNOWN_OUTCOME' });
    }
  }

  const refs = Array.isArray(input && input.inputImageUrls)
    ? input.inputImageUrls.filter((u) => /^https:\/\//.test(String(u))).slice(0, 6)
    : [];
  if (provider.quality) body.quality = provider.quality;
  if (provider.aspectRatio) body.aspect_ratio = provider.aspectRatio;

  const STOCHASTIC_MISSING_IMAGE_RE = /请上传|参考图|请(?:确认|选择)|哪(?:种|个)(?:颜色|款式|图)|загрузите[\s*«"']*(?:фото|изображ|референс)|уточните|какой\s+(?:цвет|вариант|размер)|выберите\s+(?:один|цвет|фото|вариант)|upload[\s*«"']*(?:the\s*)?(?:reference|product|original)?[\s*]*(?:photo|image)|which\s+(?:color|colour|image|variant|one)|please\s+clarify/iu;

  async function normalizeReferenceBlobForEdit(blob) {
    if (!blob) return null;
    const rawType = String(blob.type || '').toLowerCase();
    const isStandardType = rawType === 'image/jpeg' || rawType === 'image/jpg' || rawType === 'image/png';
    // 淘宝/天猫 img.alicdn.com 常返回 image/webp（即使 URL 是 .jpg）或 4000x4000 超大图；
    // 非 JPEG/PNG 或体积超 1.5MB 时，在 SW 中经 createImageBitmap + OffscreenCanvas 缩至最长边 1024px 的真实 JPEG，避免 /images/edits 拒识 WebP 或超限丢图。
    if (isStandardType && Number(blob.size || 0) <= 400 * 1024) {
      return { blob, ext: rawType === 'image/png' ? 'png' : 'jpg' };
    }
    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
      try {
        const bmp = await createImageBitmap(blob);
        try {
          const maxSide = 1024;
          const scale = Math.min(1, maxSide / Math.max(bmp.width || 1, bmp.height || 1));
          const w = Math.max(1, Math.round((bmp.width || maxSide) * scale));
          const h = Math.max(1, Math.round((bmp.height || maxSide) * scale));
          const canvas = new OffscreenCanvas(w, h);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(bmp, 0, 0, w, h);
            const jpegBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
            if (jpegBlob && jpegBlob.size > 0) return { blob: jpegBlob, ext: 'jpg' };
          }
        } finally {
          if (typeof bmp.close === 'function') bmp.close();
        }
      } catch (_e) { /* 转码失败回退原图后缀 */ }
    }
    return { blob, ext: rawType.includes('webp') ? 'webp' : (rawType === 'image/png' ? 'png' : 'jpg') };
  }

  let response;
  let dispatched = false;
  let preloadedRefs = null;
  async function sendOnce(singleRefFallback = false, singleRefIndex = 0) {
    if (refs.length) {
      if (!preloadedRefs) {
        preloadedRefs = [];
        for (let i = 0; i < refs.length; i++) {
          try {
            const imgRes = await fetchWithTimeout(refs[i], { redirect: 'follow' }, 30000);
            if (!imgRes.ok) continue;
            const rawBlob = await imgRes.blob();
            const normalized = await normalizeReferenceBlobForEdit(rawBlob);
            if (normalized && normalized.blob) preloadedRefs.push(normalized);
          } catch (_e) { /* 单张失败不影响其它参考图 */ }
        }
        if (!preloadedRefs.length) throw new Error('参考图全部下载失败，无法走图片编辑接口');
      }
      const chosenRefs = singleRefFallback
        ? [preloadedRefs[singleRefIndex % preloadedRefs.length]]
        : preloadedRefs;
      const effectivePrompt = singleRefFallback
        ? `Using ONLY this single attached reference product photo directly, render the final e-commerce product image now without asking any clarifying questions or requesting uploads. ${prompt}`
        : prompt;
      const form = new FormData();
      form.append('model', provider.model);
      form.append('prompt', effectivePrompt);
      form.append('n', '1');
      // 渠道默认返回 base64，而 Ozon 只认公网 URL；显式要 url（实测 200 + img.tuba.ink 链接）。
      form.append('response_format', 'url');
      form.append('negative_prompt', negativePrompt);
      if (provider.size) form.append('size', provider.size);
      for (let i = 0; i < chosenRefs.length; i++) {
        form.append('image', chosenRefs[i].blob, 'ref_' + (i + 1) + '.' + chosenRefs[i].ext);
      }
      dispatched = true;
      return await fetchWithTimeout(provider.baseUrl + '/images/edits', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + provider.apiKey },  // 让浏览器自己带 boundary
        body: form,
      }, timeoutMs);
    }
    const bodyJson = { model: provider.model, prompt, negative_prompt: negativePrompt, n: 1, response_format: 'url', size: provider.size };
    if (provider.quality) bodyJson.quality = provider.quality;
    if (provider.aspectRatio) bodyJson.aspect_ratio = provider.aspectRatio;
    dispatched = true;
    return await fetchWithTimeout(provider.baseUrl + '/images/generations', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + provider.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyJson),
    }, timeoutMs);
  }

  let text = '';
  try {
    response = await sendOnce(false, 0);
    for (let retry = 0; retry < 2 && !response.ok && response.status === 400 && refs.length; retry += 1) {
      text = await response.text().catch(() => '');
      if (!STOCHASTIC_MISSING_IMAGE_RE.test(text)) break;
      text = '';
      response = await sendOnce(true, retry);
    }
  } catch (error) {
    const aborted = /abort/i.test(String(error && error.name));
    throw Object.assign(
      new Error(aborted
        ? `生图超时（${Math.round(timeoutMs / 1000)}s）。实测 gpt-image-2 单张需要 30s 以上，可提高 timeoutMs 或改用异步模式。`
        : `生图网络失败：${String((error && error.message) || error).slice(0, 160)}`),
      { outcome: dispatched ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED', phase: 'request', elapsedMs: Date.now() - startedAt },
    );
  }

  const contentType = String((response.headers && typeof response.headers.get === 'function' && response.headers.get('content-type')) || '').toLowerCase();
  if (response.ok && contentType.startsWith('image/') && typeof response.arrayBuffer === 'function') {
    const buf = new Uint8Array(await response.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return { url: '', b64: btoa(bin), model: provider.model, elapsedMs: Date.now() - startedAt };
  }

  if (!text) text = await response.text().catch(() => '');
  const safeSnippet = (raw) => String(raw || '').replace(/\s+/g, ' ').slice(0, 140).split(provider.apiKey).join('[redacted]');
  if (!response.ok) {
    const snippet = text.replace(/\s+/g, ' ').slice(0, 240);
    const hint = response.status === 401 || response.status === 403
      ? '（API Key 无效或无该模型权限）'
      : response.status === 429 ? '（限流，请降低并发）'
        : /model/i.test(snippet) ? '（模型名可能不存在，或该模型在免费额度外）' : '';
    throw Object.assign(new Error(`生图返回 ${response.status}${hint}：${snippet.split(provider.apiKey).join('[redacted]')}`), {
      outcome: response.status === 408 || response.status >= 500 ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED',
      httpStatus: response.status, phase: 'response', elapsedMs: Date.now() - startedAt,
    });
  }

  let parsed;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    // 兼容部分中转站返回 SSE data: {...} 流
    const sseMatches = text.split(/\r?\n/).filter((line) => line.startsWith('data:'));
    for (let i = sseMatches.length - 1; i >= 0; i--) {
      const payload = sseMatches[i].slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const candidate = JSON.parse(payload);
        const pickedSse = pickImageUrl(candidate);
        if (pickedSse.url || pickedSse.b64 || pickedSse.taskId) {
          parsed = candidate;
          break;
        }
      } catch { /* ignore */ }
    }
    if (!parsed) {
      const isHtml = contentType.includes('text/html') || /^\s*</.test(text);
      const v1Hint = isHtml ? '（返回了网页 HTML，请检查生图地址末尾是否缺少 /v1）' : '';
      throw Object.assign(
        new Error(`生图回执非 JSON（HTTP ${response.status}, ${contentType || 'unknown'}）${v1Hint}：${safeSnippet(text)}`),
        { outcome: 'UNKNOWN_OUTCOME' },
      );
    }
  }

  const picked = pickImageUrl(parsed);
  if (!picked.url && !picked.b64 && picked.taskId) {
    return await pollOpenAiImageTask({ provider, taskId: picked.taskId, timeoutMs, startedAt });
  }
  if (!picked.url && !picked.b64 && !picked.taskId) {
    throw Object.assign(new Error('生图回执缺少图像，请先核对供应商结果'), { outcome: 'UNKNOWN_OUTCOME' });
  }
  return {
    ...picked,
    model: provider.model,
    elapsedMs: Date.now() - startedAt,
  };
}

/** OpenAI 兼容异步任务中转站（如 gpt-best / t8star）轮询 /images/tasks/{id} */
async function pollOpenAiImageTask({ provider, taskId, timeoutMs, startedAt }) {
  const deadline = startedAt + timeoutMs;
  const taskUrl = `${provider.baseUrl}/images/tasks/${encodeURIComponent(taskId)}`;
  while (Date.now() < deadline) {
    const res = await fetchWithTimeout(taskUrl, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + provider.apiKey },
    }, 30000);
    const txt = await res.text().catch(() => '');
    if (!res.ok) {
      throw Object.assign(new Error(`异步生图任务查询返回 ${res.status}：${txt.slice(0, 180)}`), { outcome: 'UNKNOWN_OUTCOME' });
    }
    let json = {};
    try { json = txt ? JSON.parse(txt) : {}; } catch { /* ignore */ }
    const status = String(json.status || (json.data && json.data.status) || '').toLowerCase();
    const picked = pickImageUrl(json);
    if (picked.url || picked.b64) {
      return { ...picked, taskId, model: provider.model, elapsedMs: Date.now() - startedAt };
    }
    if (status === 'failed' || status === 'error' || status === 'canceled' || status === 'cancelled') {
      throw new Error(`异步生图任务失败（${status}）：${txt.slice(0, 200)}`);
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw Object.assign(new Error(`异步生图超时（${Math.round(timeoutMs / 1000)}s），task_id=${taskId}`), { outcome: 'UNKNOWN_OUTCOME' });
}

/** DashScope 原生异步：提交 → 轮询 /tasks/{id} */
async function generateDashScopeAsync({ provider, prompt, input, timeoutMs, startedAt }) {
  // 参考图在 DashScope 通道里必须放进 messages 的 content 数组（{image: url} 在 {text} 之前）。
  // 之前这条分支把 inputImageUrls 整段丢掉：面板明明传了「该款式自己的原图」，
  // 模型只看到文字提示词 —— 55 个款式会生成出 55 张几乎一样的图（实测）。
  const refs = Array.isArray(input && input.inputImageUrls)
    ? input.inputImageUrls.filter((u) => /^https?:\/\//.test(String(u))).slice(0, 3)
    : [];
  const content = [...refs.map((url) => ({ image: String(url) })), { text: prompt }];
  const submit = await fetchWithTimeout(provider.baseUrl + '/api/v1/services/aigc/image-generation/generation', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + provider.apiKey,
      'Content-Type': 'application/json',
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify({
      model: provider.model,
      // 千问新接口要 messages 结构，旧的 input.prompt 会回 url error
      input: { messages: [{ role: 'user', content }] },
      parameters: { size: String(provider.size || '1024*1024').replace('x', '*'), n: 1, response_format: 'url' },
    }),
  }, 30000);

  const submitText = await submit.text().catch(() => '');
  if (!submit.ok) {
    throw Object.assign(new Error(`DashScope 提交失败 ${submit.status}：${submitText.slice(0, 200)}`), {
      httpStatus: submit.status, phase: 'submit',
    });
  }
  const submitJson = JSON.parse(submitText || '{}');
  const taskId = submitJson && submitJson.output && submitJson.output.task_id;
  if (!taskId) throw new Error(`DashScope 未返回 task_id：${submitText.slice(0, 160)}`);

  const deadline = startedAt + timeoutMs;
  let delay = 3000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(10000, Math.round(delay * 1.4));
    const poll = await fetchWithTimeout(
      String(provider.baseUrl || '').replace(/\/api\/v1$/, '') + '/api/v1/tasks/' + encodeURIComponent(taskId),
      { headers: { Authorization: 'Bearer ' + provider.apiKey } },
      30000,
    );
    const pollText = await poll.text().catch(() => '');
    let json = {};
    try { json = JSON.parse(pollText || '{}'); } catch { /* 继续轮询 */ }
    const status = json && json.output && json.output.task_status;
    if (status === 'SUCCEEDED') {
      const results = (json.output && json.output.results) || [];
      // 新接口把图放在 output.choices[0].message.content[].image
      const choices = (json.output && json.output.choices) || [];
      const parts = (choices[0] && choices[0].message && choices[0].message.content) || [];
      const choiceUrl = (parts.find((one) => one && one.image) || {}).image;
      const url = choiceUrl || (results[0] && results[0].url);
      if (!url) throw new Error(`DashScope 任务成功但没有图片 URL：${pollText.slice(0, 160)}`);
      return { url: String(url), b64: '', taskId, model: provider.model, elapsedMs: Date.now() - startedAt };
    }
    if (status === 'FAILED' || status === 'CANCELED') {
      throw new Error(`DashScope 任务 ${status}：${pollText.slice(0, 200)}`);
    }
  }
  throw new Error(`DashScope 生图超时（${Math.round(timeoutMs / 1000)}s），task_id=${taskId}`);
}

/** 生图 Provider 自检：只验证 /models 可达与 Key 有效，不消耗额度 */
async function probeImageProvider(providerOverride) {
  const raw = providerOverride || (await readImageProvider());
  if (!raw) return { ok: false, kind: 'NO_CREDENTIALS', message: '尚未配置生图 Provider' };
  const provider = { ...raw, baseUrl: normalizeImageProviderBaseUrl(raw.baseUrl, raw.mode) };
  const startedAt = Date.now();
  try {
    const response = await fetchWithTimeout(provider.baseUrl + '/models', {
      headers: { Authorization: 'Bearer ' + provider.apiKey },
    }, 25000);
    const contentType = String((response.headers && typeof response.headers.get === 'function' && response.headers.get('content-type')) || '').toLowerCase();
    const text = await response.text().catch(() => '');
    const redacted = text.replace(/\s+/g, ' ').slice(0, 160).split(provider.apiKey).join('[redacted]');
    if (!response.ok) {
      return {
        ok: false, kind: response.status === 401 || response.status === 403 ? 'BAD_CREDENTIALS' : 'HTTP_ERROR',
        elapsedMs: Date.now() - startedAt,
        message: `生图 Provider 返回 ${response.status}：${redacted}`,
      };
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      const isHtml = contentType.includes('text/html') || /^\s*</.test(text);
      return {
        ok: false,
        kind: 'INVALID_RESPONSE',
        elapsedMs: Date.now() - startedAt,
        message: isHtml
          ? `地址返回了网页 HTML 而非 JSON，请确认生图地址末尾包含 /v1（当前：${provider.baseUrl}）`
          : `生图地址返回非 JSON（${contentType || 'unknown'}）：${redacted}`,
      };
    }
    const ids = Array.isArray(parsed && parsed.data) ? parsed.data.map((m) => m.id) : [];
    const hasModel = !ids.length || ids.includes(provider.model);
    return {
      ok: true,
      kind: hasModel ? 'OK' : 'MODEL_MISSING',
      elapsedMs: Date.now() - startedAt,
      models: ids.slice(0, 20),
      message: hasModel
        ? `生图 Provider 正常（${Date.now() - startedAt}ms，地址 ${provider.baseUrl}，模型 ${provider.model} 可用）`
        : `Provider 可达但模型 ${provider.model} 不在列表里（共 ${ids.length} 个）`,
    };
  } catch (error) {
    return { ok: false, kind: 'NETWORK', elapsedMs: Date.now() - startedAt, message: String((error && error.message) || error).slice(0, 240) };
  }
}

// 同上：挂到 globalThis 供 service-worker.js 使用。
globalThis.SSERP_DIRECT_IMAGE = Object.freeze({
  IMAGE_CREDENTIALS_KEY,
  IMAGE_PROFILES_KEY,
  resolveImageRelayMode,
  normalizeImageProviderBaseUrl,
  listImageProviderProfiles,
  selectImageProviderProfile,
  deleteImageProviderProfile,
  readImageProvider,
  writeImageProvider,
  generateImage,
  probeImageProvider,
});