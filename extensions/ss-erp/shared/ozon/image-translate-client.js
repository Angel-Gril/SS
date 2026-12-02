// 图片翻译（阿里云百炼 qwen-mt-image 的原生异步接口），在 service worker 里跑，给精铺上架通道的第 6b 阶段用。
// 每条消息只做一件事：提交一张图的翻译任务（submit），或者查一次任务结果（task）。这里不轮询、不等待，
// 什么时候再查由通道决定（每点一次「继续」查一轮，见 lanes/jingpu/translate.js）。
// 页面里直接 fetch 阿里云会被 CORS 挡住（见 ai-text-client.js 开头的说明），所以和 AI 文本一样放在 SW 里。
// 由 service-worker.js 用 importScripts 引入，挂到 globalThis.SSERP_DIRECT_IMAGE_TRANSLATE。
//   - 地址是通道给的「…/api/v1」（lanes/jingpu/models.js 由设置里的阿里云地址推出），只收 https；
//   - 请求超时用 AbortSignal.timeout，不用计时器；
//   - 提交时超时、断网，或者回复读不出任务号：任务可能已经建了，报 UNKNOWN_OUTCOME；
//     阿里云明确回了错误（HTTP 4xx、5xx）时任务没有建，按普通错误报，错误里带 HTTP 状态和阿里云的错误码；
//   - 接口文档：https://help.aliyun.com/zh/model-studio/qwen-mt-image-api（任务号和结果地址都只保留 24 小时）。
(function () {
  'use strict';

  const SUBMIT_TIMEOUT_MS = 20000;
  const QUERY_TIMEOUT_MS = 15000;
  const KEY_SHAPE = /^[\x21-\x7e]{8,200}$/;
  const MODEL_NAME = /^[A-Za-z0-9][\w.:/-]{0,99}$/;
  const LANGUAGE = /^[a-z]{2}$/;
  const TASK_ID = /^[A-Za-z0-9-]{1,100}$/;
  // 领域提示只支持英文（接口文档），建议不超过 200 个英文单词
  const HINT_SHAPE = /^[\x20-\x7e]{0,1500}$/;

  function apiBase(value) {
    const text = String(value || '').trim().replace(/\/+$/, '');
    let url;
    try {
      url = new URL(text);
    } catch (_error) {
      throw new Error('图片翻译地址不是有效的网址');
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/\/api\/v1$/.test(url.pathname)) {
      throw new Error('图片翻译地址要是 https 的「…/api/v1」');
    }
    return text;
  }

  function apiKey(value) {
    const key = String(value || '').trim();
    if (!key) throw new Error('缺少阿里云 API Key');
    if (!KEY_SHAPE.test(key)) throw new Error('阿里云 API Key 的格式不对');
    return key;
  }

  function imageUrl(value) {
    const text = String(value || '').trim();
    let url = null;
    try {
      url = new URL(text);
    } catch (_error) {
      url = null;
    }
    // 接口要求地址里不能有中文；这里只收 https、不带空白和非 ASCII 字符的地址
    if (!url || url.protocol !== 'https:' || !/^[\x21-\x7e]+$/.test(text)) throw new Error('要翻译的图片地址要是 https，不能带中文和空格');
    return text;
  }

  function checked(value, shape, message) {
    const text = String(value || '').trim();
    if (!shape.test(text)) throw new Error(message);
    return text;
  }

  function failure(message, unsure) {
    const error = new Error(message);
    if (unsure) error.outcome = 'UNKNOWN_OUTCOME';
    return error;
  }

  // 发一次请求，返回解析好的 JSON。unsure 为真（提交）时，没有回应或回复读不懂都算结果不确定
  async function call(url, init, timeoutMs, phase, unsure) {
    let response;
    try {
      response = await fetch(url, Object.assign({}, init, {
        redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
      }));
    } catch (error) {
      const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      const reason = timedOut ? '超时（' + Math.round(timeoutMs / 1000) + ' 秒）' : String((error && error.message) || error).slice(0, 160);
      throw failure('图片翻译' + phase + '没有回应：' + reason, unsure);
    }
    const text = await response.text().catch(() => '');
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (_error) {
      body = null;
    }
    if (!response.ok) {
      const code = String((body && body.code) || '').slice(0, 80);
      const message = String((body && body.message) || text).replace(/\s+/g, ' ').trim().slice(0, 200);
      throw new Error('图片翻译' + phase + '失败：HTTP ' + response.status + (code ? ' ' + code : '') + (message ? '：' + message : ''));
    }
    if (!body || typeof body !== 'object') throw failure('图片翻译' + phase + '的回复读不懂：' + text.slice(0, 120), unsure);
    return body;
  }

  /**
   * 提交一张图的翻译任务。input = { baseUrl, apiKey, model, imageUrl, sourceLang, targetLang, domainHint }。
   * 返回 { taskId, status, requestId }。
   */
  async function submit(input) {
    const base = apiBase(input && input.baseUrl);
    const key = apiKey(input && input.apiKey);
    const model = checked(input && input.model, MODEL_NAME, '图片翻译的模型名不对');
    const image = imageUrl(input && input.imageUrl);
    const source = checked(input && input.sourceLang, LANGUAGE, '原文语种要是两个小写字母');
    const target = checked(input && input.targetLang, LANGUAGE, '译文语种要是两个小写字母');
    const hint = checked(input && input.domainHint, HINT_SHAPE, '领域提示只能用英文，最多 1500 个字符');
    const ext = { config: { imageSegment: false } };
    if (hint) ext.domainHint = hint;
    const body = await call(base + '/services/aigc/image2image/image-synthesis', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'X-DashScope-Async': 'enable' },
      body: JSON.stringify({ model, input: { image_url: image, source_lang: source, target_lang: target, ext } }),
    }, SUBMIT_TIMEOUT_MS, '提交', true);
    const output = body.output || {};
    const taskId = String(output.task_id || '');
    if (!TASK_ID.test(taskId)) throw failure('阿里云的回复里没有任务号：' + JSON.stringify(body).slice(0, 160), true);
    return { taskId, status: String(output.task_status || 'PENDING'), requestId: String(body.request_id || '').slice(0, 100) };
  }

  /**
   * 查一次任务。input = { baseUrl, apiKey, taskId }。返回 { taskId, status, url, code, message }：
   * status 是 PENDING、RUNNING、SUCCEEDED、FAILED、CANCELED、UNKNOWN（任务不存在或已过 24 小时）；
   * url 是成功时阿里云给的结果图地址（原样返回，通道再核对）。
   */
  async function task(input) {
    const base = apiBase(input && input.baseUrl);
    const key = apiKey(input && input.apiKey);
    const taskId = checked(input && input.taskId, TASK_ID, '图片翻译的任务号不对');
    const body = await call(base + '/tasks/' + encodeURIComponent(taskId), {
      method: 'GET', headers: { Authorization: 'Bearer ' + key },
    }, QUERY_TIMEOUT_MS, '查询', false);
    const output = body.output || {};
    const results = Array.isArray(output.results) ? output.results : [];
    return {
      taskId,
      status: String(output.task_status || '').toUpperCase(),
      url: String(output.image_url || (results[0] && results[0].url) || ''),
      code: String(output.code || '').slice(0, 80),
      message: String(output.message || '').slice(0, 200),
    };
  }

  globalThis.SSERP_DIRECT_IMAGE_TRANSLATE = Object.freeze({ submit, task, SUBMIT_TIMEOUT_MS, QUERY_TIMEOUT_MS });
}());
