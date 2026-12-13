import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const files = {
  tokens: 'extensions/ss-erp/shared/ui/tokens.css',
  dock: 'extensions/ss-erp/content/ss-dock.css',
  popup: 'extensions/ss-erp/pages/popup.html',
  settings: 'extensions/ss-erp/pages/settings.css',
  product: 'extensions/ss-erp/content/collect-content-script.js',
  list: 'extensions/ss-erp/content/ozon-list-overlay.js',
  calculator: 'extensions/ss-erp/content/ozon-panel.css',
  costing: 'extensions/ss-erp/content/source-costing-panel.css',
  importPage: 'extensions/ss-erp/pages/config-import.html',
  mediaEditor: 'extensions/ss-erp/pages/media-editor.css',
  mediaConfirm: 'extensions/ss-erp/pages/media-confirm.css',
};

const contents = Object.fromEntries(
  await Promise.all(Object.entries(files).map(async ([key, path]) => [key, await readFile(path, 'utf8')])),
);

assert.match(contents.tokens, /--ss-brand:\s*#18181b/i, 'tokens.css must define the shared minimalist obsidian-ink primary #18181b');

for (const [name, source] of Object.entries(contents)) {
  assert.match(source, /#18181b|--ss-brand/i, `${name} must use the shared minimalist obsidian-ink token/palette (#18181b / --ss-brand)`);
  assert.doesNotMatch(
    source,
    /#0f766e|#0b5d57|#115e59|#134e4a|#ea580c|#f97316|#9a3412|#c4511c|#d85f20|rgba\(234,\s*88,\s*12|rgba\(15,\s*118,\s*110/i,
    `${name} must not reintroduce the legacy teal or orange brand palettes`,
  );
  assert.doesNotMatch(source, /letter-spacing:\s*-[0-9.]+px/i, `${name} must not use negative letter spacing`);
}

assert.match(contents.settings, /@import\s+url\(["']\.\.\/shared\/ui\/tokens\.css["']\)/i, 'settings.css must import shared/ui/tokens.css');
assert.match(contents.popup, /shared\/ui\/tokens\.css/i, 'popup.html must load shared/ui/tokens.css');
assert.match(contents.importPage, /shared\/ui\/tokens\.css/i, 'config-import.html must load shared/ui/tokens.css');
assert.doesNotMatch(contents.settings, /radial-gradient|linear-gradient/i, 'settings should use flat operational surfaces');
assert.doesNotMatch(contents.list, /headerGradient:\s*['"]linear-gradient/i, 'list workbench header should stay flat');
assert.doesNotMatch(contents.product, /headerGradient:\s*['"]linear-gradient/i, 'product workbench header should stay flat');
assert.match(contents.costing, /linear-gradient\(90deg/, 'costing loading shimmer remains a functional gradient');

console.log('PASS unified extension UI theme contract');
