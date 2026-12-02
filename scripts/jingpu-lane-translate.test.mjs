// 精铺上架第 6b 阶段「图片翻译」：后台的翻译客户端 shared/ozon/image-translate-client.js（在 vm 里跑，fetch 是假的）、
// 通道的阶段实现 lanes/jingpu/translate.js（后台是假实现），以及确认 SKU 时勾的详情图（sku.js）。不调用真实的阿里云。
// 请求和回复的形状照阿里云文档 https://help.aliyun.com/zh/model-studio/qwen-mt-image-api（异步调用：创建任务、按任务号查结果）。
// P4a：翻译好的图在同一次运行里转存到 ERP 图床（假实现），产出里是转存后的地址。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { UNKNOWN_OUTCOME } from '../extensions/ss-erp/lanes/jingpu/messages.js';
import { ALIYUN_KEY, MODEL_DEFAULTS, aliyunApiBase } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { acceptSkuDrafts, prepareSkuDrafts } from '../extensions/ss-erp/lanes/jingpu/sku.js';
import {
  DOMAIN_HINT, MAX_TRANSLATE, acceptPicks, createTranslateStage, detailImagesOf, resultUrl,
} from '../extensions/ss-erp/lanes/jingpu/translate.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';

const CLIENT = 'extensions/ss-erp/shared/ozon/image-translate-client.js';
const KEY = 'sk-test-0123456789abcdef';
const API = 'https://dashscope.aliyuncs.com/api/v1';
const OSS = 'dashscope-result-bj.oss-cn-beijing.aliyuncs.com';
const DETAIL = (n) => `https://cbu01.alicdn.com/img/ibank/O1CN01detail${n}_!!2200000000000-0-cib.jpg`;
// vm 里建的对象原型不同，比较前转成普通对象
const plain = (value) => JSON.parse(JSON.stringify(value));

// 假 fetch：按顺序给出回复（{ status, body } 或 Error，Error 表示没有回应），记下每次请求
function fakeFetch(...replies) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply instanceof Error) throw reply;
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
    return { ok: reply.status >= 200 && reply.status < 300, status: reply.status, text: async () => text };
  };
  return { fetch, requests };
}

// 照后台的做法载入客户端：importScripts 之后挂在 globalThis 上
function loadClient(fetch) {
  const context = vm.createContext({ fetch, AbortSignal, URL });
  vm.runInContext(fs.readFileSync(CLIENT, 'utf8'), context, { filename: 'image-translate-client.js' });
  return context.SSERP_DIRECT_IMAGE_TRANSLATE;
}

const submitInput = (overrides = {}) => ({
  baseUrl: API, apiKey: KEY, model: 'qwen-mt-image', imageUrl: DETAIL(1), sourceLang: 'zh', targetLang: 'ru', domainHint: DOMAIN_HINT,
  ...overrides,
});

test('the background client submits one translation task the way the Aliyun docs describe and returns its task id', async () => {
  const { fetch, requests } = fakeFetch({ status: 200, body: { output: { task_status: 'PENDING', task_id: '0385dc79-5ff8-4d82-bcb6-000000000001' }, request_id: 'request-1' } });
  const client = loadClient(fetch);
  assert.deepEqual(plain(await client.submit(submitInput())), { taskId: '0385dc79-5ff8-4d82-bcb6-000000000001', status: 'PENDING', requestId: 'request-1' });
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, `${API}/services/aigc/image2image/image-synthesis`);
  assert.equal(init.method, 'POST');
  assert.deepEqual(plain(init.headers), { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'X-DashScope-Async': 'enable' });
  assert.deepEqual(JSON.parse(init.body), {
    model: 'qwen-mt-image',
    input: { image_url: DETAIL(1), source_lang: 'zh', target_lang: 'ru', ext: { domainHint: DOMAIN_HINT, config: { imageSegment: false } } },
  });
  assert.deepEqual([init.redirect, init.credentials, init.cache, init.signal instanceof AbortSignal], ['error', 'omit', 'no-store', true]);
});

test('the background client queries a task once and reports its status and result address as given', async () => {
  const { fetch, requests } = fakeFetch(
    { status: 200, body: { request_id: 'r', output: { task_id: 't-1', task_status: 'SUCCEEDED', image_url: `http://${OSS}/1.jpg?Expires=1` }, usage: { image_count: 1 } } },
    { status: 200, body: { output: { task_id: 't-2', task_status: 'SUCCEEDED', results: [{ url: `https://${OSS}/2.jpg` }] } } },
    { status: 200, body: { output: { task_id: 't-3', task_status: 'FAILED', code: 'InternalError', message: 'xxxxxx' } } },
    { status: 200, body: { output: { task_id: 't-4', task_status: 'running' } } },
  );
  const client = loadClient(fetch);
  const results = [];
  for (const taskId of ['t-1', 't-2', 't-3', 't-4']) results.push(plain(await client.task({ baseUrl: `${API}/`, apiKey: KEY, taskId })));
  assert.deepEqual(results, [
    { taskId: 't-1', status: 'SUCCEEDED', url: `http://${OSS}/1.jpg?Expires=1`, code: '', message: '' },
    { taskId: 't-2', status: 'SUCCEEDED', url: `https://${OSS}/2.jpg`, code: '', message: '' },
    { taskId: 't-3', status: 'FAILED', url: '', code: 'InternalError', message: 'xxxxxx' },
    { taskId: 't-4', status: 'RUNNING', url: '', code: '', message: '' },
  ]);
  assert.deepEqual(requests.map(({ url, init }) => [url, init.method, plain(init.headers)]),
    ['t-1', 't-2', 't-3', 't-4'].map((id) => [`${API}/tasks/${id}`, 'GET', { Authorization: `Bearer ${KEY}` }]));
});

test('the background client checks its input before sending anything', async () => {
  const { fetch, requests } = fakeFetch({ status: 200, body: {} });
  const client = loadClient(fetch);
  const refused = [
    [client.submit(submitInput({ apiKey: '' })), /缺少阿里云 API Key/],
    [client.submit(submitInput({ apiKey: 'sk-短' })), /阿里云 API Key 的格式不对/],
    [client.submit(submitInput({ baseUrl: 'http://dashscope.aliyuncs.com/api/v1' })), /https 的「…\/api\/v1」/],
    [client.submit(submitInput({ baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' })), /https 的「…\/api\/v1」/],
    [client.submit(submitInput({ imageUrl: 'https://cbu01.alicdn.com/img/尺码表.jpg' })), /不能带中文和空格/],
    [client.submit(submitInput({ imageUrl: 'http://cbu01.alicdn.com/img/a.jpg' })), /要是 https/],
    [client.submit(submitInput({ model: '' })), /模型名不对/],
    [client.submit(submitInput({ targetLang: 'Russian' })), /两个小写字母/],
    [client.submit(submitInput({ domainHint: '翻译成俄文' })), /只能用英文/],
    [client.task({ baseUrl: API, apiKey: KEY, taskId: '../models' }), /任务号不对/],
  ];
  for (const [promise, message] of refused) await assert.rejects(promise, message);
  assert.equal(requests.length, 0);
});

test('Aliyun errors come back with the HTTP status and code; a submit without an answer has an unknown outcome', async () => {
  const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const { fetch } = fakeFetch(
    { status: 400, body: { code: 'InvalidParameter', message: 'The image size is not supported', request_id: 'r' } },
    { status: 429, body: { code: 'Throttling.RateQuota', message: 'Requests rate limit exceeded, please try again later.' } },
    timeout,
    new TypeError('Failed to fetch'),
    { status: 200, body: { output: {}, request_id: 'r' } },
    { status: 200, body: '<html>gateway</html>' },
    timeout,
    { status: 200, body: '<html>gateway</html>' },
  );
  const client = loadClient(fetch);
  const outcomeOf = async (promise) => {
    try {
      await promise;
      return 'resolved';
    } catch (error) {
      assert.ok(!error.message.includes(KEY), '错误里不带 Key');
      return [error.message, error.outcome ?? null];
    }
  };
  const results = [];
  for (let n = 0; n < 6; n += 1) results.push(await outcomeOf(client.submit(submitInput())));
  for (let n = 0; n < 2; n += 1) results.push(await outcomeOf(client.task({ baseUrl: API, apiKey: KEY, taskId: 't-1' })));
  assert.deepEqual(results, [
    ['图片翻译提交失败：HTTP 400 InvalidParameter：The image size is not supported', null],
    ['图片翻译提交失败：HTTP 429 Throttling.RateQuota：Requests rate limit exceeded, please try again later.', null],
    ['图片翻译提交没有回应：超时（20 秒）', UNKNOWN_OUTCOME],
    ['图片翻译提交没有回应：Failed to fetch', UNKNOWN_OUTCOME],
    ['阿里云的回复里没有任务号：{"output":{},"request_id":"r"}', UNKNOWN_OUTCOME],
    ['图片翻译提交的回复读不懂：<html>gateway</html>', UNKNOWN_OUTCOME],
    ['图片翻译查询没有回应：超时（15 秒）', null],
    ['图片翻译查询的回复读不懂：<html>gateway</html>', null],
  ]);
});

test('the translation address comes from the Aliyun address in the settings', () => {
  assert.equal(aliyunApiBase(''), API, '留空用官方地址');
  assert.equal(aliyunApiBase('https://dashscope.aliyuncs.com/compatible-mode/v1'), API);
  assert.equal(aliyunApiBase('https://ws-abc123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'), 'https://ws-abc123.cn-beijing.maas.aliyuncs.com/api/v1');
  assert.equal(aliyunApiBase('https://proxy.example.com/v1'), '', '推不出来');
  assert.equal(MODEL_DEFAULTS.translate, 'qwen-mt-image');
});

test('the result address is used over https; an address outside Aliyun OSS must already be https', () => {
  assert.equal(resultUrl(`http://${OSS}/1d/x.jpg?Expires=1&OSSAccessKeyId=a&Signature=b%2Bc`), `https://${OSS}/1d/x.jpg?Expires=1&OSSAccessKeyId=a&Signature=b%2Bc`);
  assert.equal(resultUrl(`https://${OSS}/y.jpg`), `https://${OSS}/y.jpg`);
  assert.equal(resultUrl('http://img.example.com/x.jpg'), '');
  assert.equal(resultUrl(`ftp://${OSS}/x.jpg`), '');
  assert.equal(resultUrl(''), '');
});

const collected = (detail) => ({ product: {
  sku_matrix: [{ sku_unique_id: 'sku-1', specs: { color_name_cn: '黑色', size_name_cn: 'S' }, price: { amount: '32' }, stock_quantity: 5 }],
  global_data: { media_gallery: { main_images: [DETAIL(0)], detail_images: detail } },
} });

test('the SKU confirmation lists the 1688 detail images and takes at most six of them to translate', () => {
  const prepared = prepareSkuDrafts(collected([DETAIL(1), DETAIL(2), DETAIL(1), 'http://cbu01.alicdn.com/img/plain.jpg', 'not a url',
    ...[3, 4, 5, 6, 7, 8].map(DETAIL)]));
  assert.deepEqual(prepared.detailImages, [1, 2, 3, 4, 5, 6, 7, 8].map(DETAIL), '只要 https、去重、顺序不变');
  const drafts = prepared.drafts.map(({ key }) => ({ key, uploadEnabled: true, priceCny: null }));
  assert.deepEqual(acceptSkuDrafts({ drafts }, prepared).translate, [], '没提交这一项算一张都不翻译');
  assert.deepEqual(acceptSkuDrafts({ drafts, translate: [DETAIL(3), DETAIL(1), DETAIL(3)] }, prepared).translate, [DETAIL(1), DETAIL(3)]);
  assert.equal(MAX_TRANSLATE, 6);
  assert.throws(() => acceptSkuDrafts({ drafts, translate: [1, 2, 3, 4, 5, 6, 7].map(DETAIL) }, prepared), /最多勾 6 张.*勾了 7 张/);
  assert.throws(() => acceptSkuDrafts({ drafts, translate: ['https://cbu01.alicdn.com/img/elsewhere.jpg'] }, prepared), /不在采集到的图里/);
  assert.throws(() => acceptSkuDrafts({ drafts, translate: DETAIL(1) }, prepared), /勾选的详情图格式不对/);
  assert.deepEqual(detailImagesOf({ product: {} }), []);
  assert.deepEqual(acceptPicks(null, [DETAIL(1)]), []);
});

const PICKS = [1, 2, 3].map(DETAIL);
const PRODUCT_ID = '990499606077';
const outputsWith = (translate = PICKS) => ({ sku: { skus: [], translate } });
const translatedUrl = (taskId) => `https://${OSS}/${taskId}.jpg?Expires=1`;
const hostedOf = (taskId) => `https://erp.example.test/hosted/${taskId}.jpg`;
// 翻译结果地址里的任务号（假后台按任务号起文件名）
const taskOf = (url) => new URL(url).pathname.split('/').pop().replace(/\.jpg$/u, '');
const REMAINING = '隔一会儿点「继续」，只查询、提交和转存没完成的';

async function keyed(stored = { apiKey: KEY, baseUrl: '', visionModel: '', textModel: '' }) {
  const storage = memoryStorage();
  if (stored) await storage.set(ALIYUN_KEY, stored);
  return storage;
}

/**
 * 后台的假实现：提交时 submit(payload, n) 可以抛错或返回替代的回复（n 是第几次提交），否则建一个任务；
 * 查询时 decide(taskId, n) 给状态字符串、整个回复或抛错（n 是这个任务第几次被查），默认一查就成功（结果地址是 http）；
 * 转存时 host(payload, n) 可以返回替代的回复或抛错，默认转存成功、地址是 hostedOf(任务号)。
 * picks 是勾的图，steps() 把每条消息写成「交 第几张图」「查 任务号」「存 任务号」。
 */
function fakeAliyun({ submit = () => undefined, decide = () => 'SUCCEEDED', host = () => undefined, picks = PICKS } = {}) {
  const calls = [];
  const polls = new Map();
  let submits = 0;
  let created = 0;
  let hosts = 0;
  const send = async (type, payload) => {
    calls.push({ type, payload: structuredClone(payload) });
    if (type === 'ss-erp:direct-image-host') {
      hosts += 1;
      const replaced = await host(payload, hosts);
      return replaced === undefined ? { url: hostedOf(taskOf(payload.url)), hosted: true } : replaced;
    }
    if (type === 'ss-erp:direct-image-translate') {
      submits += 1;
      const replaced = await submit(payload, submits);
      if (replaced !== undefined) return replaced;
      created += 1;
      return { taskId: `task-${created}`, status: 'PENDING', requestId: `request-${created}` };
    }
    if (type === 'ss-erp:direct-image-translate-task') {
      const n = (polls.get(payload.taskId) || 0) + 1;
      polls.set(payload.taskId, n);
      const status = await decide(payload.taskId, n);
      if (typeof status === 'object') return status;
      const url = status === 'SUCCEEDED' ? `http://${OSS}/${payload.taskId}.jpg?Expires=1` : '';
      return { taskId: payload.taskId, status, url, code: status === 'FAILED' ? 'InternalError' : '', message: '' };
    }
    throw new Error(`没想到的消息 ${type}`);
  };
  const steps = () => calls.map(({ type, payload }) => {
    if (type === 'ss-erp:direct-image-host') return `存 ${taskOf(payload.url)}`;
    return type.endsWith('-task') ? `查 ${payload.taskId}` : `交 ${picks.indexOf(payload.imageUrl) + 1}`;
  });
  return { send, calls, steps };
}

// 照 workflow.js 一次次地跑这个阶段：第二次起先 check 再 run；save 存一份拷贝，和状态记录一样
function attempts(stage, outputs) {
  let progress = null;
  let attempt = 0;
  const ctx = () => ({ productId: PRODUCT_ID, outputs, progress, attempt, save: async (value) => { progress = structuredClone(value); } });
  return {
    async next() {
      attempt += 1;
      if (attempt > 1) {
        const checked = await stage.check(ctx());
        if (checked !== undefined) progress = checked;
      }
      return stage.run(ctx());
    },
    states: () => progress.items.map((item) => item.state),
    progress: () => progress,
  };
}

test('the first run submits every picked image and stops; each later run queries every unfinished task once', async () => {
  const aliyun = fakeAliyun({ decide: (taskId, n) => (taskId === 'task-2' && n === 1 ? 'RUNNING' : 'SUCCEEDED') });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith());
  await assert.rejects(run.next(), { message: `翻译还没完成：完成 0/3；等阿里云处理 3 张；${REMAINING}` });
  assert.deepEqual(aliyun.steps(), ['交 1', '交 2', '交 3'], '刚提交的这一轮不查');
  assert.deepEqual(aliyun.calls[0].payload, {
    baseUrl: API, apiKey: KEY, model: 'qwen-mt-image', imageUrl: DETAIL(1), sourceLang: 'zh', targetLang: 'ru', domainHint: DOMAIN_HINT,
  });
  assert.deepEqual(run.progress().items.map((item) => [item.state, item.taskId]), [1, 2, 3].map((n) => ['pending', `task-${n}`]), '任务号存下了');
  await assert.rejects(run.next(), /^Error: 翻译还没完成：完成 2\/3；等阿里云处理 1 张；/u);
  assert.deepEqual(aliyun.steps().slice(3), ['查 task-1', '查 task-2', '查 task-3', '存 task-1', '存 task-3'], '每个任务查一次，不重新提交；翻译好的马上转存');
  assert.deepEqual(aliyun.calls.find((one) => one.type === 'ss-erp:direct-image-host').payload,
    { url: translatedUrl('task-1'), jobId: `${PRODUCT_ID}-translate-1` }, '转存的是改成 https 的阿里云结果地址');
  const output = await run.next();
  assert.deepEqual(aliyun.steps().slice(8), ['查 task-2', '存 task-2'], '只查没完成的');
  assert.deepEqual(output, {
    model: 'qwen-mt-image',
    images: [1, 2, 3].map((n) => ({ source: DETAIL(n), url: hostedOf(`task-${n}`), taskId: `task-${n}` })),
    failed: [],
    notes: ['翻译图 3 张（qwen-mt-image），排在生成图后面：请核对俄文有没有错字、有没有被截断'],
  });
});

test('a failed or expired task, a refused submit or query and an unusable address each drop only that image', async () => {
  const picks = [1, 2, 3, 4, 5, 6].map(DETAIL);
  const aliyun = fakeAliyun({
    picks,
    submit: (payload) => {
      if (payload.imageUrl === DETAIL(4)) throw new Error('图片翻译提交失败：HTTP 400 InvalidParameter：The image size is not supported');
    },
    decide: (taskId) => {
      if (taskId === 'task-4') throw new Error('图片翻译查询失败：HTTP 403 AccessDenied：Access denied.');
      return {
        'task-1': 'FAILED',
        'task-2': 'UNKNOWN',
        'task-3': { taskId, status: 'SUCCEEDED', url: 'http://img.example.com/x.jpg', code: '', message: '' },
        'task-5': { taskId, status: 'SUCCEEDED', url: `http://${OSS}/task-5.jpg?Expires=1`, code: '', message: 'No text detected for translation' },
      }[taskId];
    },
  });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith(picks));
  await assert.rejects(run.next(), { message: `翻译还没完成：完成 0/6；等阿里云处理 5 张；没翻译成 1 张，不上传；${REMAINING}` });
  const output = await run.next();
  assert.deepEqual(output.images, [{ source: DETAIL(6), url: hostedOf('task-5'), taskId: 'task-5' }]);
  assert.deepEqual(output.failed.map((one) => [picks.indexOf(one.source) + 1, one.error]), [
    [1, '翻译任务 FAILED：InternalError'],
    [2, '翻译任务 UNKNOWN'],
    [3, '阿里云返回的结果图地址不能用'],
    [4, '图片翻译提交失败：HTTP 400 InvalidParameter：The image size is not supported'],
    [5, '图片翻译查询失败：HTTP 403 AccessDenied：Access denied.'],
  ]);
  assert.deepEqual(output.notes.slice(0, 2), [
    '翻译图 1 张（qwen-mt-image），排在生成图后面：请核对俄文有没有错字、有没有被截断',
    '其中 1 张阿里云说图上没有要翻译的文字，结果和原图一样',
  ]);
  assert.match(output.notes[2], /^没翻译成、不上传的详情图 5 张：翻译任务 FAILED：InternalError；翻译任务 UNKNOWN；/u);
});

test('a query lost on the network keeps the task for the next run', async () => {
  const aliyun = fakeAliyun({
    decide: (taskId, n) => {
      if (n === 1) throw new Error('图片翻译查询没有回应：Failed to fetch');
      return 'SUCCEEDED';
    },
  });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith([DETAIL(1)]));
  await assert.rejects(run.next(), /等阿里云处理 1 张/);
  await assert.rejects(run.next(), /完成 0\/1；等阿里云处理 1 张；其中 1 张这次没查到（图片翻译查询没有回应：Failed to fetch）；/);
  assert.deepEqual((await run.next()).images.map((one) => one.taskId), ['task-1']);
  assert.deepEqual(aliyun.steps(), ['交 1', '查 task-1', '查 task-1', '存 task-1']);
});

test('when Aliyun throttles, the run stops sending and the rest wait for the next run', async () => {
  const limited = (phase) => new Error(`图片翻译${phase}失败：HTTP 429 Throttling.RateQuota：Requests rate limit exceeded, please try again later.`);
  let queries = 0;
  const aliyun = fakeAliyun({
    submit: (payload, n) => {
      if (n === 2) throw limited('提交');
    },
    decide: () => {
      queries += 1;
      if (queries === 1) throw limited('查询');
      return 'SUCCEEDED';
    },
  });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith());
  // 第 2 张提交时限流：第 3 张这一轮不提交
  await assert.rejects(run.next(), /完成 0\/3；等阿里云处理 1 张；还没提交 2 张；阿里云限流（图片翻译提交失败：HTTP 429 Throttling\.RateQuota/);
  assert.deepEqual(aliyun.steps(), ['交 1', '交 2']);
  // 下一轮先查第 1 张，查询也限流：这一轮什么都不再发
  await assert.rejects(run.next(), /还没提交 2 张；阿里云限流（图片翻译查询失败：HTTP 429/);
  assert.deepEqual(aliyun.steps().slice(2), ['查 task-1']);
  // 再下一轮查完第 1 张，补交第 2、3 张，再转存第 1 张（转存走 ERP，不受阿里云限流影响）
  await assert.rejects(run.next(), /完成 1\/3；等阿里云处理 2 张；/);
  assert.deepEqual(aliyun.steps().slice(3), ['查 task-1', '交 2', '交 3', '存 task-1']);
  assert.equal((await run.next()).images.length, 3);
  assert.deepEqual(aliyun.steps().slice(7), ['查 task-2', '查 task-3', '存 task-2', '存 task-3']);
});

test('a submit with an unknown outcome stops the run; before the retry that image goes back to be submitted again', async () => {
  const aliyun = fakeAliyun({
    submit: (payload, n) => {
      if (n === 2) throw Object.assign(new Error('请求结果不确定（The message port closed before a response was received.），重试前要先查询状态'), { outcome: UNKNOWN_OUTCOME });
    },
  });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith());
  await assert.rejects(run.next(), { message: `翻译还没完成：完成 0/3；等阿里云处理 1 张；提交结果不确定 1 张，下次重新提交；还没提交 1 张；${REMAINING}` });
  assert.deepEqual(aliyun.steps(), ['交 1', '交 2'], '结果不确定时不接着发');
  assert.deepEqual(run.states(), ['pending', 'sending', 'new']);
  // 重试前 check 把结果不确定的那张改回待提交（没有任务号可查）；有任务号的照常查，不重新提交
  await assert.rejects(run.next(), /完成 1\/3；等阿里云处理 2 张；/);
  assert.deepEqual(aliyun.steps().slice(2), ['查 task-1', '交 2', '交 3', '存 task-1']);
  assert.deepEqual((await run.next()).images.map((one) => [PICKS.indexOf(one.source) + 1, one.taskId]), [[1, 'task-1'], [2, 'task-2'], [3, 'task-3']]);
});

test('without picked images, an Aliyun key or a usable address the stage finishes without calling Aliyun', async () => {
  const aliyun = fakeAliyun();
  const once = async (storage, outputs = outputsWith()) => createTranslateStage({ send: aliyun.send, storage })
    .run({ outputs, progress: null, save: async () => { throw new Error('不该存进度'); } });
  assert.deepEqual(await once(await keyed(), outputsWith([])), { model: '', images: [], failed: [], notes: [] });
  assert.deepEqual(await once(await keyed(), { sku: { skus: [] } }), { model: '', images: [], failed: [], notes: [] }, 'P3e 之前确认的 SKU 没有这一项');
  assert.deepEqual((await once(await keyed(null))).notes, ['没填阿里云 Key：勾选的 3 张详情图没有翻译，不上传（在「设置 → 直连密钥」里填）']);
  assert.deepEqual((await once(await keyed({ apiKey: KEY, baseUrl: 'https://proxy.example.com/v1' }))).notes,
    ['阿里云地址 https://proxy.example.com/v1 不是「…/compatible-mode/v1」，推不出图片翻译的接口地址：勾选的 3 张详情图没有翻译，不上传']);
  assert.equal(aliyun.calls.length, 0);
  // 页面交给流程的阶段实现就是它
  const handlers = createHandlers({ requestCapture: async () => null, send: aliyun.send, storage: await keyed() });
  assert.deepEqual(await handlers.translate.run({ outputs: outputsWith([]), progress: null, save: async () => {} }), { model: '', images: [], failed: [], notes: [] });
  // 百炼业务空间的地址：翻译接口用同一个主机
  const workspace = fakeAliyun();
  const storage = await keyed({ apiKey: KEY, baseUrl: 'https://ws-abc123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' });
  await assert.rejects(attempts(createTranslateStage({ send: workspace.send, storage }), outputsWith([DETAIL(1)])).next(), /翻译还没完成/);
  assert.equal(workspace.calls[0].payload.baseUrl, 'https://ws-abc123.cn-beijing.maas.aliyuncs.com/api/v1');
});

test('in the workflow the stage keeps the run stopped until the results are in, then the run goes on to the review', async () => {
  const storage = await keyed();
  const aliyun = fakeAliyun({ decide: (taskId, n) => (n === 1 ? 'PENDING' : 'SUCCEEDED') });
  const store = createRunStore({ storage, exclusive: memoryLocks() });
  const plainStage = { run: async () => ({}) };
  const withCheck = { run: async () => ({}), check: async () => undefined };
  const waits = (output) => ({ run: async () => ({}), accept: async () => output });
  const workflow = createWorkflow({
    store,
    handlers: {
      collect: plainStage, sku: waits({ skus: [], translate: [DETAIL(1), DETAIL(2)] }), category: waits({}), vision: plainStage, copy: plainStage,
      images: withCheck, translate: createTranslateStage({ send: aliyun.send, storage }),
      review: { run: async (ctx) => ({ translated: ctx.outputs.translate.images.map((one) => one.url) }), accept: async () => ({}) },
      upload: withCheck, sync: withCheck,
    },
  });
  const product = { platform: '1688', productId: '990499606077' };
  await workflow.start(product);
  await workflow.start({ ...product, confirm: { stageId: 'sku', value: {} } });
  const submitted = await workflow.start({ ...product, confirm: { stageId: 'category', value: {} } });
  assert.deepEqual([submitted.state, submitted.stageId], ['failed', 'translate']);
  assert.match(submitted.error.message, /^翻译还没完成：完成 0\/2；等阿里云处理 2 张；/u);
  const record = await store.read(product.platform, product.productId);
  assert.deepEqual(record.stages.translate.progress.items.map((item) => item.taskId), ['task-1', 'task-2'], '任务号存进了状态记录');
  assert.equal((await workflow.start(product)).stageId, 'translate', '第一次查时还在排队');
  const resumed = await workflow.start(product);
  assert.deepEqual([resumed.state, resumed.stageId], ['waiting', 'review']);
  const done = await store.read(product.platform, product.productId);
  assert.equal(done.stages.translate.status, 'done');
  assert.deepEqual(done.stages.review.prepared.translated, [hostedOf('task-1'), hostedOf('task-2')], '审核拿到的是转存后的地址');
  assert.deepEqual(aliyun.steps(), ['交 1', '交 2', '查 task-1', '查 task-2', '查 task-1', '查 task-2', '存 task-1', '存 task-2'],
    '每次「继续」只查一轮，不重新提交');
});

test('a translated image is hosted in the same run; when hosting fails the next run only hosts, without translating again', async () => {
  const aliyun = fakeAliyun({ host: (_payload, n) => (n === 1 ? { url: '', hosted: false, reason: '设备缺少商品采集权限' } : undefined) });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith([DETAIL(1), DETAIL(2)]));
  await assert.rejects(run.next(), /等阿里云处理 2 张/);
  await assert.rejects(run.next(), { message: `翻译还没完成：完成 0/2；翻译好了、还没转存到 ERP 图床 2 张（设备缺少商品采集权限）；${REMAINING}` });
  assert.deepEqual(aliyun.steps().slice(2), ['查 task-1', '查 task-2', '存 task-1'], 'ERP 出错后这一轮不再转');
  const output = await run.next();
  assert.deepEqual(aliyun.steps().slice(5), ['存 task-1', '存 task-2'], '只补转存，不重新提交、不重新查');
  assert.deepEqual(output.images.map((one) => one.url), [hostedOf('task-1'), hostedOf('task-2')]);
});

test('a translation result that expired before it was hosted goes back to be translated again', async () => {
  const aliyun = fakeAliyun({ host: (_payload, n) => (n === 1 ? { url: '', hosted: false, reason: '下载图片失败：HTTP 403', sourceStatus: 403 } : undefined) });
  const run = attempts(createTranslateStage({ send: aliyun.send, storage: await keyed() }), outputsWith([DETAIL(1)]));
  await assert.rejects(run.next(), /等阿里云处理 1 张/);
  await assert.rejects(run.next(), {
    message: `翻译还没完成：完成 0/1；还没提交 1 张；其中 1 张的翻译结果在转存前过期了（下载图片失败：HTTP 403），要重新翻译（再扣一次费）；${REMAINING}`,
  });
  await assert.rejects(run.next(), /等阿里云处理 1 张/);
  const output = await run.next();
  assert.deepEqual(aliyun.steps(), ['交 1', '查 task-1', '存 task-1', '交 1', '查 task-2', '存 task-2']);
  assert.deepEqual(output.images, [{ source: DETAIL(1), url: hostedOf('task-2'), taskId: 'task-2' }]);
});
