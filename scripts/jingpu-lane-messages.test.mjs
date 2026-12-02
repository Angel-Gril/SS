// 精铺上架通道发给后台的消息（extensions/ss-erp/lanes/jingpu/messages.js、retry.js），对应方案第 10 节第 1 条：
// 消息分「只读」和「有副作用」两类，只有只读消息在 port closed 时自动重发；有副作用的消息不重发，
// 报 UNKNOWN_OUTCOME，由所在阶段在重试前先查询状态。后台是假实现，不发真实消息。
import assert from 'node:assert/strict';
import test from 'node:test';
import { UNKNOWN_OUTCOME, createMessenger, isReadOnlyMessage } from '../extensions/ss-erp/lanes/jingpu/messages.js';

const PORT_CLOSED = 'The message port closed before a response was received.';
const NO_RECEIVER = 'Could not establish connection. Receiving end does not exist.';

// chrome.runtime.sendMessage 的替身：按顺序给出回复，Error 表示这一次传输失败；最后一个回复一直重复
function fakeBackground(...replies) {
  const sent = [];
  const sendMessage = async (message) => {
    sent.push(message);
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { sent, sendMessage };
}

function messenger(background) {
  const waits = [];
  const { send } = createMessenger({ sendMessage: background.sendMessage, sleep: async (ms) => { waits.push(ms); } });
  return { send, waits };
}

test('a message is read-only only when its background handler only reads', () => {
  const readOnly = [
    ['ss-erp:direct-ozon-probe', {}],
    ['ss-erp:direct-ozon-credentials-read', {}],
    ['ss-erp:direct-ozon-attributes', { categoryId: 17028922, typeId: 92851 }],
    ['ss-erp:direct-ozon-attribute-values', { attributeId: 10096 }],
    ['ss-erp:direct-image-probe', {}],
    ['ss-erp:direct-image-provider-read', {}],
    ['ss-erp:direct-publish-verify', { offerId: 'RED-S' }],
    ['ss-erp:direct-publish-build', { item: {} }],
    ...['/v2/warehouse/list', '/v3/product/info/list', '/v4/product/info/attributes', '/v1/description-category/tree']
      .map((path) => ['ss-erp:direct-ozon-post', { path }]),
    ...['poll', 'products', 'verify'].map((action) => ['ss-erp:direct-publish-step', { action }]),
    ['ss-erp:direct-image-translate-task', { taskId: '0385dc79-5ff8-4d82-bcb6-000000000000' }],
  ];
  const sideEffects = [
    ['ss-erp:direct-ozon-post', { path: '/v2/products/stocks' }],
    ['ss-erp:direct-ozon-post', { path: '/v3/product/import' }],
    ...['pictures', 'import', 'price', 'stock', undefined].map((action) => ['ss-erp:direct-publish-step', { action }]),
    ['ss-erp:direct-publish', { items: [] }],
    ['ss-erp:direct-image-generate', { prompt: 'платье' }],
    ['ss-erp:direct-ai-text', { messages: [] }],
    ['ss-erp:direct-ozon-credentials-write', {}],
    ['ss-erp:direct-image-provider-write', {}],
    ['ss-erp:direct-image-translate', {}],
    ['ss-erp:direct-image-host', { url: 'https://img.example.test/1.png' }],
    ['ss-erp:direct-erp-sync', { items: [] }],
  ];
  for (const [type, payload] of readOnly) assert.equal(isReadOnlyMessage(type, payload), true, `${type} ${JSON.stringify(payload)}`);
  for (const [type, payload] of sideEffects) assert.equal(isReadOnlyMessage(type, payload), false, `${type} ${JSON.stringify(payload)}`);
});

test('a read-only message is sent again when the port closes or nobody is listening yet', async () => {
  const background = fakeBackground(new Error(PORT_CLOSED), new Error(NO_RECEIVER), { ok: true, result: { attributes: 3 } });
  const { send, waits } = messenger(background);
  assert.deepEqual(await send('ss-erp:direct-ozon-attributes', { categoryId: 17028922, typeId: 92851 }), { attributes: 3 });
  assert.equal(background.sent.length, 3);
  assert.deepEqual(background.sent[0], { type: 'ss-erp:direct-ozon-attributes', payload: { categoryId: 17028922, typeId: 92851 } });
  assert.deepEqual(waits, [250, 500]);
});

test('a read-only message gives up after four resends', async () => {
  const background = fakeBackground(new Error(PORT_CLOSED));
  const { send, waits } = messenger(background);
  await assert.rejects(send('ss-erp:direct-publish-step', { action: 'poll', taskId: 7 }), { message: PORT_CLOSED });
  assert.equal(background.sent.length, 5);
  assert.deepEqual(waits, [250, 500, 1000, 2000]);
});

test('a message with side effects is sent once, and a lost reply is reported as an unknown outcome', async () => {
  const cases = [
    ['ss-erp:direct-publish-step', { action: 'import', items: [{ offerId: 'RED-S' }] }],
    ['ss-erp:direct-image-generate', { prompt: 'платье', inputImageUrls: [] }],
    ['ss-erp:direct-ozon-post', { path: '/v2/products/stocks', body: {} }],
  ];
  for (const [type, payload] of cases) {
    for (const lost of [new Error(PORT_CLOSED), new Error(NO_RECEIVER)]) {
      const background = fakeBackground(lost, { ok: true, result: {} });
      const { send, waits } = messenger(background);
      await assert.rejects(send(type, payload),
        (error) => error.outcome === UNKNOWN_OUTCOME && error.message.includes('重试前要先查询状态'), type);
      assert.equal(background.sent.length, 1, `${type} 只发一次`);
      assert.deepEqual(waits, []);
    }
  }
});

test('errors reported by the background are passed on and never resent', async () => {
  const rejected = fakeBackground({ ok: false, error: 'Ozon 返回 400（/v3/product/info/list）' });
  await assert.rejects(messenger(rejected).send('ss-erp:direct-ozon-post', { path: '/v3/product/info/list', body: {} }),
    (error) => error.message === 'Ozon 返回 400（/v3/product/info/list）' && error.outcome === undefined);
  assert.equal(rejected.sent.length, 1);

  const pending = fakeBackground({ ok: false, error: '货号已有待核对的 Ozon 导入任务：7', outcome: UNKNOWN_OUTCOME });
  await assert.rejects(messenger(pending).send('ss-erp:direct-publish-step', { action: 'import', items: [{}] }),
    (error) => error.message === '货号已有待核对的 Ozon 导入任务：7' && error.outcome === UNKNOWN_OUTCOME);
  assert.equal(pending.sent.length, 1);
});

test('a read-only message is not resent for failures other than a lost connection', async () => {
  const background = fakeBackground(new Error('Extension context invalidated.'));
  const { send, waits } = messenger(background);
  await assert.rejects(send('ss-erp:direct-ozon-credentials-read'), { message: 'Extension context invalidated.' });
  assert.equal(background.sent.length, 1);
  assert.deepEqual(waits, []);
});

test('a missing reply is an error, and an unknown outcome for a message with side effects', async () => {
  await assert.rejects(messenger(fakeBackground(undefined)).send('ss-erp:direct-ozon-probe'),
    (error) => error.message === '后台没有返回结果' && error.outcome === undefined);
  await assert.rejects(messenger(fakeBackground(undefined)).send('ss-erp:direct-ai-text', { messages: [] }),
    (error) => error.outcome === UNKNOWN_OUTCOME && error.message.includes('后台没有返回结果'));
});
