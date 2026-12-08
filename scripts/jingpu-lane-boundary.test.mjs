// 精铺上架通道（extensions/ss-erp/lanes/jingpu）的边界守卫，对应 dev-docs/jingpu-lane.md 的「边界」一节。
// 每次都跑，违反任何一条就失败：
//   ① 通道内的文件只能引用允许清单里的文件（import、export from、动态 import、HTML 的 src/href、
//      CSS 的 @import、chrome.runtime.getURL）；动态 import 与 getURL 只能写字面量路径；
//   ② 不出现 SS_ERP_BYOK_、SS_ERP_HOSTED_、globalThis.__SSERP_；
//   ③ 不用程序点击按钮（.click()）；
//   ④ 计时器（setTimeout、setInterval）只允许在 lanes/jingpu/retry.js；
//   ⑤ 单个文件不超过 600 行，workflow.js 不超过 400 行，整个目录不超过 8000 行；旧面板只许减少。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { EXTENSION_JINGPU_LANE_WEB_RESOURCE_MATCHES } from './extension-release-contract.mjs';

const EXTENSION_ROOT = 'extensions/ss-erp';
const LANE = 'lanes/jingpu';
const LEGACY_PANEL = 'pages/donor/direct-lane-panel.js';
// 2026-12-01 建立通道时 feat/local-category-ux-slim 上旧面板的行数；只许往下改
const LEGACY_PANEL_MAX_LINES = 3286;
const LIMITS = Object.freeze({ file: 600, workflow: 400, lane: 8000 });
// 允许引用的扩展内路径（相对 extensions/ss-erp）。扩大清单要先改方案和 dev-docs/jingpu-lane.md
const ALLOWED = [
  /^lanes\/jingpu\/.+$/u,
  /^shared\/ozon\/.+$/u,
  /^shared\/publish\/direct-lane\.js$/u,
  /^pages\/donor\/ui\/modules\/product-editor[^/]*\.js$/u,
  /^content\/donor\/adapter-1688\.js$/u,
  /^content\/page-bridge\.js$/u,
  /^pages\/donor\/ui\/modules\/sku-upload-selection\.js$/u,
  // 第 3 阶段的类目推荐（P2c 加入）；它自己再引用同目录的官方快照 ozon-categories-data.js
  /^pages\/donor\/ozon-category-search\.js$/u,
  /^shared\/ui\/tokens\.css$/u,
];
// 入口内容脚本组里除了通道文件只能有这些：设计变量，以及第 1 阶段在 1688 商品页上运行的采集器
const ENTRY_EXTRAS = new Set(['shared/ui/tokens.css', 'content/donor/adapter-1688.js']);
const FORBIDDEN_MARKERS = ['SS_ERP_BYOK_', 'SS_ERP_HOSTED_', 'globalThis.__SSERP_'];
const TIMER_FILE = `${LANE}/retry.js`;
// 相对当前文件解析的引用
const RELATIVE_REFERENCES = [
  // 紧跟在引号后面的 import 是字符串（例如上架步骤名 'import'），不是 import 语句
  /(?<!['"`])\bimport\b\s*(?:[^'";()]*?\bfrom\s*)?['"]([^'"]+)['"]/gu,
  /\bexport\b[^'";()]*?\bfrom\s*['"]([^'"]+)['"]/gu,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  /\b(?:src|href)\s*=\s*['"]([^'"]+)['"]/gu,
  /@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)/gu,
];
// 相对扩展根解析的引用
const ROOT_REFERENCES = [/\bgetURL\s*\(\s*['"]([^'"]+)['"]\s*\)/gu];
const NON_LITERAL_REFERENCES = [/\bimport\s*\((?!\s*['"])/u, /\bgetURL\s*\((?!\s*['"])/u];

function lineCount(text) {
  if (!text) return 0;
  const lines = text.split(/\r?\n/u).length;
  return /\r?\n$/u.test(text) ? lines - 1 : lines;
}

/** 引用 → 相对扩展根的路径；纯锚点返回 null，扩展外的地址返回 { remote }。 */
function resolveReference(file, value, fromRoot) {
  const ref = value.split(/[?#]/u)[0];
  if (!ref) return null;
  if (/^[a-z][a-z0-9+.-]*:/iu.test(ref) || ref.startsWith('//')) return { remote: value };
  const base = (fromRoot || ref.startsWith('/')) ? '' : path.posix.dirname(file);
  return { target: path.posix.normalize(path.posix.join(base, ref.replace(/^\//u, ''))) };
}

/** files: [{ file: 相对扩展根的路径, text }]；返回 [{ file, rule, detail }]，空数组表示通过。 */
function laneViolations(files) {
  const found = [];
  const report = (file, rule, detail) => found.push({ file, rule, detail });
  for (const { file, text } of files) {
    for (const [patterns, fromRoot] of [[RELATIVE_REFERENCES, false], [ROOT_REFERENCES, true]]) {
      for (const pattern of patterns) {
        for (const match of text.matchAll(pattern)) {
          const resolved = resolveReference(file, match[1], fromRoot);
          if (!resolved) continue;
          if (resolved.remote) report(file, 'reference', `扩展外的地址：${resolved.remote}`);
          else if (!ALLOWED.some((allowed) => allowed.test(resolved.target))) report(file, 'reference', `不在允许清单：${resolved.target}`);
        }
      }
    }
    if (NON_LITERAL_REFERENCES.some((pattern) => pattern.test(text))) report(file, 'reference', '动态 import 与 getURL 只能写字面量路径');
    for (const marker of FORBIDDEN_MARKERS) if (text.includes(marker)) report(file, 'marker', marker);
    if (/\.click\s*\(\s*\)/u.test(text)) report(file, 'click', '不用程序点击按钮');
    if (file !== TIMER_FILE && /\bset(?:Timeout|Interval)\b/u.test(text)) report(file, 'timer', '计时器只放在 retry.js');
    const lines = lineCount(text);
    const limit = file === `${LANE}/workflow.js` ? LIMITS.workflow : LIMITS.file;
    if (lines > limit) report(file, 'size', `${lines} 行，上限 ${limit}`);
  }
  const total = files.reduce((sum, { text }) => sum + lineCount(text), 0);
  if (total > LIMITS.lane) report(LANE, 'size', `目录共 ${total} 行，上限 ${LIMITS.lane}`);
  return found;
}

function readLane() {
  const root = path.join(EXTENSION_ROOT, LANE);
  return fs.readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:m?js|html|css|json)$/u.test(entry.name))
    .map((entry) => {
      const absolute = path.join(entry.parentPath, entry.name);
      return { file: path.relative(EXTENSION_ROOT, absolute).replaceAll(path.sep, '/'), text: fs.readFileSync(absolute, 'utf8') };
    });
}

test('the lane directory holds the lane page', () => {
  assert.ok(fs.existsSync(path.join(EXTENSION_ROOT, LANE, 'workbench.html')), `${LANE}/workbench.html 应存在`);
});

test('lane files stay inside the boundary and the size limits', () => {
  assert.deepEqual(laneViolations(readLane()), []);
});

test('the legacy listing panel only shrinks (and is removed in P6b)', () => {
  const full = path.join(EXTENSION_ROOT, LEGACY_PANEL);
  const lines = fs.existsSync(full) ? lineCount(fs.readFileSync(full, 'utf8')) : 0;
  assert.ok(lines <= LEGACY_PANEL_MAX_LINES, `${LEGACY_PANEL} 有 ${lines} 行，超过上限 ${LEGACY_PANEL_MAX_LINES}；旧面板冻结，只许删减`);
});

test('the manifest loads the lane entry with nothing but lane files, the design tokens and the collector', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXTENSION_ROOT, 'manifest.json'), 'utf8'));
  const loads = (script) => [...(script.js || []), ...(script.css || [])];
  const entries = (manifest.content_scripts || []).filter((script) => loads(script).some((file) => file.startsWith(`${LANE}/`)));
  assert.equal(entries.length, 1, '通道只有一个入口内容脚本，不混进其它内容脚本');
  assert.deepEqual(loads(entries[0]).filter((file) => !file.startsWith(`${LANE}/`) && !ENTRY_EXTRAS.has(file)), []);
  assert.deepEqual(entries[0].matches, [...EXTENSION_JINGPU_LANE_WEB_RESOURCE_MATCHES]);
});

test('the guard reports each kind of violation', () => {
  const rulesOf = (name, text) => laneViolations([{ file: `${LANE}/${name}`, text }]).map((item) => item.rule);
  // 允许的写法
  assert.deepEqual(rulesOf('ok.js', [
    "import { planDirectItems } from '../../shared/publish/direct-lane.js';",
    "import{buildRuTitle}from'../../shared/ozon/title-rules.js';",
    "export { createProductEditor } from '../../pages/donor/ui/modules/product-editor.js';",
    "const page = chrome.runtime.getURL('lanes/jingpu/workbench.html');",
    "script.src = chrome.runtime.getURL('content/page-bridge.js');",
    "import { filterUploadEnabledDrafts } from '../../pages/donor/ui/modules/sku-upload-selection.js';",
    "import { recommendCategories as scoreCategories } from '../../pages/donor/ozon-category-search.js';",
    "const workflow = await import('./workflow.js');",
    // 字符串里的 import（例如上架步骤名）不是引用
    "const imported = await step('import', { items: pending });",
    "if (!imported?.taskId) throw new Error('no task');",
  ].join('\n')), []);
  assert.deepEqual(rulesOf('ok.css', '@import url("../../shared/ui/tokens.css");'), []);
  assert.deepEqual(rulesOf('retry.js', 'setTimeout(resolve, delay);'), []);
  // ① 引用越界
  assert.deepEqual(rulesOf('a.js', "import '../../shared/byok/profile-schema.js';"), ['reference']);
  assert.deepEqual(rulesOf('b.html', '<script src="../../pages/donor/direct-lane-panel.js"></script>'), ['reference']);
  assert.deepEqual(rulesOf('c.js', "chrome.runtime.getURL('pages/precision-workbench.html');"), ['reference']);
  assert.deepEqual(rulesOf('d.js', 'const loaded = await import(name);'), ['reference']);
  assert.deepEqual(rulesOf('e.js', 'chrome.runtime.getURL(page);'), ['reference']);
  assert.deepEqual(rulesOf('f.html', '<script src="https://cdn.example/x.js"></script>'), ['reference']);
  // 允许的是类目推荐本身，不是旁边的快照和别的旧工作台模块
  assert.deepEqual(rulesOf('l.js', "import { OZON_CATEGORIES } from '../../pages/donor/ozon-categories-data.js';"), ['reference']);
  // ② ③ ④
  assert.deepEqual(rulesOf('g.js', 'globalThis.__SSERP_DEBUG = true;'), ['marker']);
  assert.deepEqual(rulesOf('h.js', 'button.click();'), ['click']);
  assert.deepEqual(rulesOf('i.js', 'setTimeout(run, 500);'), ['timer']);
  assert.deepEqual(rulesOf('j.js', 'setInterval(poll, 1000);'), ['timer']);
  // ⑤
  assert.deepEqual(rulesOf('workflow.js', 'x\n'.repeat(401)), ['size']);
  assert.deepEqual(rulesOf('k.js', 'x\n'.repeat(601)), ['size']);
});
