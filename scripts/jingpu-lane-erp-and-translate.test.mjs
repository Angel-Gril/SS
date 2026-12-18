// ERP 连接自愈与一键引导 + 双引擎图片翻译（独立按量 Key / gpt-image-2 原地汉译俄自动兜底）测试（RED → GREEN）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ALIYUN_KEY, MODEL_DEFAULTS, aliyunConfig, aliyunSettings, translateKeyOf } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { readErpConnectionState } from '../extensions/ss-erp/lanes/jingpu/stores.js';
import { createTranslateStage } from '../extensions/ss-erp/lanes/jingpu/translate.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

const DETAIL = (n) => `https://cbu01.alicdn.com/fixture/detail-${n}.jpg`;
const HOSTED = (n) => `https://app.ss-erp.com/api/cdn/users/u/raw/tr-${n}.png`;

async function seededStorage(entries = {}) {
  const storage = memoryStorage();
  for (const [k, v] of Object.entries(entries)) await storage.set(k, v);
  return storage;
}

test('E1: readErpConnectionState inspects paired/revoked/unpaired state without exposing tokens and builds one-click ERP connect URL', async () => {
  const paired = await readErpConnectionState(await seededStorage({
    'ss-erp:extension-device:credential:v1': {
      baseUrl: 'https://app.ss-erp.com',
      sessionId: 'sess-1',
      ownerUserId: 'user-1',
      refreshToken: 'SUPER-SECRET-REFRESH-TOKEN',
      expiresAt: '2027-01-01T00:00:00.000Z',
    },
    'ss-erp:extension-device-authority:v1': { state: 'paired', updatedAt: '2026-12-07T00:00:00.000Z' },
  }));
  assert.equal(paired.status, 'paired');
  assert.equal(paired.connectUrl, 'https://app.ss-erp.com/dashboard?extensionAuth=connect');
  assert.equal(JSON.stringify(paired).includes('SUPER-SECRET'), false, '绝不能把 refreshToken 暴露给 UI');

  const revoked = await readErpConnectionState(await seededStorage({
    'ss-erp:extension-device-authority:v1': { state: 'paired', ownerUserId: 'user-1' },
    'ozon-calc:erp-endpoint': 'https://app.ss-erp.cn/api/collect',
  }));
  assert.equal(revoked.status, 'revoked');
  assert.equal(revoked.connectUrl, 'https://app.ss-erp.cn/dashboard?extensionAuth=connect');

  const unpaired = await readErpConnectionState(memoryStorage());
  assert.equal(unpaired.status, 'unpaired');
  assert.equal(unpaired.connectUrl, 'https://ss-erp.com/dashboard?extensionAuth=connect');

  const html = fs.readFileSync('extensions/ss-erp/lanes/jingpu/workbench.html', 'utf8');
  assert.match(html, /id="jingpu-settings-erp"/, '设置弹窗包含 ERP 连接状态区块');
  assert.match(html, /id="jingpu-erp-connect-link"/, '设置弹窗包含一键打开 ERP 连接按钮');
  assert.match(html, /name="translateApiKey"/, '设置弹窗包含可选的图片翻译专用按量 Key 输入框');
});

test('E2: dedicated pay-as-you-go translateApiKey routes qwen-mt-image to official DashScope even when primary key is Coding Plan sk-sp-', async () => {
  const planKey = 'sk-sp-coding-plan-key-123456';
  const paygKey = 'sk-payg-translate-key-987654';
  const saved = aliyunSettings({
    apiKey: planKey,
    baseUrl: 'https://coding.dashscope.aliyuncs.com/v1',
    translateApiKey: paygKey,
  });
  assert.equal(saved.translateApiKey, paygKey);
  // 留空保存沿用已存 translateApiKey
  assert.equal(aliyunSettings({ apiKey: '' }, saved).translateApiKey, paygKey);
  const cfg = aliyunConfig(saved);
  assert.equal(translateKeyOf(cfg), paygKey);

  const storage = await seededStorage({
    [ALIYUN_KEY]: saved,
    'ss-erp:image-provider:v1': { baseUrl: 'https://img.example/v1', apiKey: 'sk-img-0123456789', model: 'gpt-image-2' },
  });
  const calls = [];
  const stage = createTranslateStage({
    storage,
    send: async (type, payload) => {
      calls.push({ type, payload });
      if (type === 'ss-erp:direct-image-translate') return { taskId: 'task-payg-1', status: 'PENDING' };
      throw new Error(`unexpected ${type}`);
    },
  });
  await assert.rejects(
    stage.run({ productId: '1054095623161', outputs: { sku: { skus: [], translate: [DETAIL(1)] } }, progress: null, save: async () => {} }),
    /等阿里云处理 1 张/,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'ss-erp:direct-image-translate');
  assert.equal(calls[0].payload.apiKey, paygKey);
  assert.equal(calls[0].payload.baseUrl, 'https://dashscope.aliyuncs.com/api/v1');
  assert.equal(calls[0].payload.model, MODEL_DEFAULTS.translate);
});

test('E3: Coding Plan sk-sp- key without dedicated translateApiKey auto-falls back to configured gpt-image-2 in-place zh->ru image translation and hosts on ERP', async () => {
  const storage = await seededStorage({
    [ALIYUN_KEY]: { apiKey: 'sk-sp-coding-plan-only-123456', baseUrl: 'https://coding.dashscope.aliyuncs.com/v1', visionModel: '', textModel: '', visionEnabled: false },
    'ss-erp:image-provider:v1': { baseUrl: 'https://img.example/v1', apiKey: 'sk-img-0123456789', model: 'gpt-image-2' },
  });
  const calls = [];
  let seq = 0;
  const savedSnapshots = [];
  const stage = createTranslateStage({
    storage,
    send: async (type, payload) => {
      calls.push({ type, payload });
      if (type === 'ss-erp:direct-image-generate') {
        seq += 1;
        return { url: `https://provider.example/translated-${seq}.png`, model: 'gpt-image-2' };
      }
      if (type === 'ss-erp:direct-image-host') {
        return { url: HOSTED(seq), hosted: true };
      }
      throw new Error(`unexpected ${type}`);
    },
  });
  const out = await stage.run({
    productId: '1054095623161',
    outputs: { sku: { skus: [], translate: [DETAIL(1), DETAIL(2)] } },
    progress: null,
    save: async (snap) => { savedSnapshots.push(structuredClone(snap)); },
  });
  assert.equal(out.model, 'gpt-image-2');
  assert.equal(out.images.length, 2);
  assert.deepEqual(out.images.map((i) => i.url), [HOSTED(1), HOSTED(2)]);
  assert.equal(out.failed.length, 0);
  const genCalls = calls.filter((c) => c.type === 'ss-erp:direct-image-generate');
  assert.equal(genCalls.length, 2);
  assert.deepEqual(genCalls[0].payload.inputImageUrls, [DETAIL(1)]);
  assert.equal(genCalls[0].payload.preserveText, true, '图片翻译必须传 preserveText:true，禁止 direct-image-client 追加去文字规则');
  assert.match(genCalls[0].payload.prompt, /Russian/i);
  assert.match(genCalls[0].payload.prompt, /translat.*Chinese/i);
  assert.ok(savedSnapshots.length >= 2, '每张翻译后立即保存断点');
  assert.ok(out.notes.some((n) => n.includes('gpt-image-2') && n.includes('兜底')));

  const clientSrc = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-image-client.js', 'utf8');
  assert.match(clientSrc, /preserveText/, 'direct-image-client 必须支持 preserveText 放行俄文与尺寸数字');
});
