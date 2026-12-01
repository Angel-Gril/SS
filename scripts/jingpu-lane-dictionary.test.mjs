// 精铺上架的 Ozon 属性字典（extensions/ss-erp/lanes/jingpu/dictionary-match.js）。
// 字典值来自提交记录里的真实上架结果（scripts/fixtures/jingpu/ozon-recorded.json）；匹配规则和冻结的旧面板
// matchDictionaryValue 比对，旧面板排错的两处（数值尺码、前两字）单独写了新预期。后台和存储是假实现。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDictionaries, dictionaryKey, exactDictionaryValue, matchDictionaryValue,
} from '../extensions/ss-erp/lanes/jingpu/dictionary-match.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';
import { RECORDED, legacyMatchDictionaryValue } from './jingpu-lane-ozon-fixtures.mjs';

const { skirtColour: COLOUR, oneSize: ONE_SIZE } = RECORDED.dictionaries;
const SKIRT = { categoryId: COLOUR.categoryId, typeId: COLOUR.typeId };
const DAY = 24 * 60 * 60 * 1000;
// 数值型字典（尺码）：提交记录没有写下 4295 的取值，这几行是占位，只用来和旧面板比数值规则
const NUMBERS = [{ id: 1, value: '116' }, { id: 2, value: '122' }, { id: 3, value: '128' }, { id: 4, value: '134' }, { id: 5, value: '44' }];

test('matching text to a dictionary value gives the same row as the old panel where the old order was right', () => {
  const legacy = legacyMatchDictionaryValue();
  // 旧面板对 '120'、'130cm' 给 116，是排错的那一处，见下一个测试
  const cases = [
    [COLOUR.values, ['бежевый', 'Черный', ' темно серый ', 'тёмно-серый', 'коричневый', 'серый', 'белый', 'зеленый', '', null]],
    [ONE_SIZE.values, ['универсальный', 'Универсальный', 'one size', '均码', 'у']],
    [NUMBERS, ['44', '50', 'XL', '9']],
    [[], ['бежевый']],
  ];
  for (const [list, inputs] of cases) {
    for (const input of inputs) assert.deepEqual(matchDictionaryValue(list, input), legacy(list, input), String(input));
  }
});

test('a size number goes to the nearest size, not to the first size that starts with the same digit', () => {
  // 旧面板把「首字相同」排在「数值最近」前面：116、122、128、134 首位都是 1，凡是 1 开头的尺码都落到排在最前的 116。
  // 它自己的注释写的是「字典里没有这个数就取最近的」。新顺序把数值最近提到首字、前两字前面。
  const legacy = legacyMatchDictionaryValue();
  const cases = [['130', 128], ['130cm', 128], ['120', 122], ['133', 134], ['125', 122]];
  for (const [input, expected] of cases) {
    assert.equal(matchDictionaryValue(NUMBERS, input).value, String(expected), input);
    assert.equal(legacy(NUMBERS, input).value, '116', `旧面板 ${input}`);
  }
  // 一样近时取字典里排在前面的那个（125 离 122、128 都是 3）
});

test('two leading letters in common beat one', () => {
  // 旧面板「首字相同」在「前两字相同」前面，而前两字相同的行首字一定相同，所以前两字那一级永远轮不到。
  // бордовый 是占位行（提交记录没有写下它的 ID），бежевый 是裙子字典里的真实值。
  const list = [COLOUR.values[0], { id: 1, value: 'бордовый' }];
  assert.equal(matchDictionaryValue(list, 'бордово-черный').value, 'бордовый');
  assert.equal(legacyMatchDictionaryValue()(list, 'бордово-черный').value, 'бежевый');
  // 前两字都对不上时仍按首字
  assert.equal(matchDictionaryValue(list, 'бирюзовый').value, 'бежевый');
});

test('the recorded skirt colours and the socks one-size value resolve to their recorded dictionary ids', () => {
  const ids = ['бежевый', 'темно-серый', 'черный', 'коричневый'].map((name) => matchDictionaryValue(COLOUR.values, name).id);
  assert.deepEqual(ids, [61573, 61600, 61574, 61575]);
  assert.equal(matchDictionaryValue(ONE_SIZE.values, 'универсальный').id, 35646);
  // 按名精确查（旧面板 lookupColourValue）：不分大小写、去掉首尾空白，差一个字就不算
  assert.equal(exactDictionaryValue(COLOUR.values, ' Коричневый ').id, 61575);
  assert.equal(exactDictionaryValue(COLOUR.values, 'темно серый'), null);
  assert.equal(exactDictionaryValue(COLOUR.values, ''), null);
});

/** direct-ozon-attribute-values 的假后台：pages 是每一页的行；fail 为真时每次都报错。 */
function fakeValues({ pages = [COLOUR.values], fail = false } = {}) {
  const calls = [];
  const send = async (type, payload) => {
    assert.equal(type, 'ss-erp:direct-ozon-attribute-values');
    calls.push(payload);
    if (fail) throw new Error('429 Too Many Requests');
    const index = payload.lastValueId ? pages.findIndex((page) => page.at(-1)?.id === payload.lastValueId) + 1 : 0;
    return { values: pages[index] || [], hasNext: index < pages.length - 1 };
  };
  return { send, calls };
}

test('a dictionary is read page by page with the category, type and attribute, then kept for the page', async () => {
  const first = COLOUR.values.slice(0, 2);
  const second = COLOUR.values.slice(2);
  const backend = fakeValues({ pages: [first, second] });
  const storage = memoryStorage();
  const { dictionaryFor } = createDictionaries({ send: backend.send, storage, now: () => 1000 });
  const [a, b] = await Promise.all([dictionaryFor(SKIRT, COLOUR.attributeId), dictionaryFor(SKIRT, COLOUR.attributeId)]);
  assert.deepEqual(a, { values: COLOUR.values, complete: true });
  assert.deepEqual(b, a);
  assert.deepEqual(backend.calls, [
    { categoryId: SKIRT.categoryId, typeId: SKIRT.typeId, attributeId: 10096, limit: 1000, lastValueId: 0, language: 'DEFAULT' },
    { categoryId: SKIRT.categoryId, typeId: SKIRT.typeId, attributeId: 10096, limit: 1000, lastValueId: 61600, language: 'DEFAULT' },
  ]);
  assert.deepEqual(await storage.get(dictionaryKey(SKIRT, 10096)), { at: 1000, values: COLOUR.values });
});

test('the same attribute in another category is a different dictionary', async () => {
  const backend = fakeValues();
  const { dictionaryFor } = createDictionaries({ send: backend.send, storage: memoryStorage() });
  await dictionaryFor(SKIRT, 10096);
  await dictionaryFor({ categoryId: SKIRT.categoryId, typeId: 93176 }, 10096);
  assert.deepEqual(backend.calls.map((call) => call.typeId), [93283, 93176]);
  assert.notEqual(dictionaryKey(SKIRT, 10096), dictionaryKey({ categoryId: SKIRT.categoryId, typeId: 93176 }, 10096));
});

test('a stored dictionary is used for 7 days, and an older one only when Ozon cannot be read', async () => {
  const storage = memoryStorage();
  await storage.set(dictionaryKey(SKIRT, 10096), { at: 0, values: COLOUR.values.slice(0, 1) });
  const fresh = fakeValues();
  const withinWeek = await createDictionaries({ send: fresh.send, storage, now: () => 7 * DAY - 1 }).dictionaryFor(SKIRT, 10096);
  assert.equal(withinWeek.values.length, 1);
  assert.equal(fresh.calls.length, 0);
  const limited = fakeValues({ fail: true });
  const stale = await createDictionaries({ send: limited.send, storage, now: () => 30 * DAY }).dictionaryFor(SKIRT, 10096);
  assert.deepEqual(stale, { values: COLOUR.values.slice(0, 1), complete: true });
  const refreshed = await createDictionaries({ send: fakeValues().send, storage, now: () => 30 * DAY }).dictionaryFor(SKIRT, 10096);
  assert.equal(refreshed.values.length, 4);
  assert.equal((await storage.get(dictionaryKey(SKIRT, 10096))).at, 30 * DAY);
});

test('without a stored copy a failed read is reported, not waited out, and the next call reads again', async () => {
  const backend = fakeValues({ fail: true });
  const { dictionaryFor } = createDictionaries({ send: backend.send, storage: memoryStorage() });
  await assert.rejects(dictionaryFor(SKIRT, 10096), /读不到属性 10096 的字典（429 Too Many Requests）/);
  await assert.rejects(dictionaryFor(SKIRT, 10096), /429/);
  assert.equal(backend.calls.length, 2);
  await assert.rejects(dictionaryFor({ categoryId: 0, typeId: 1 }, 10096), /需要类目、类型和属性 ID/);
  await assert.rejects(dictionaryFor(SKIRT, 'x'), /需要类目、类型和属性 ID/);
});

test('a dictionary longer than 5 pages is returned as incomplete and not stored; empty ones are not stored either', async () => {
  const pages = Array.from({ length: 6 }, (_, page) => [{ id: page * 10 + 1, value: `brand-${page}` }]);
  const storage = memoryStorage();
  const long = await createDictionaries({ send: fakeValues({ pages }).send, storage }).dictionaryFor(SKIRT, 85);
  assert.deepEqual([long.values.length, long.complete], [5, false]);
  assert.equal(await storage.get(dictionaryKey(SKIRT, 85)), undefined);
  const empty = await createDictionaries({ send: fakeValues({ pages: [[]] }).send, storage }).dictionaryFor(SKIRT, 9163);
  assert.deepEqual(empty, { values: [], complete: true });
  assert.equal(await storage.get(dictionaryKey(SKIRT, 9163)), undefined);
});
