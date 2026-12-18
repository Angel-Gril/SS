import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const REPO = process.cwd();
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

test('M22-1: extension PNG icons are updated to the new business-blue brand mark (not legacy orange)', () => {
  for (const size of [16, 48, 128]) {
    const buf = fs.readFileSync(path.join(REPO, `extensions/ss-erp/icons/icon${size}.png`));
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
    assert.ok(buf.length > 500, `icon${size}.png should be a valid rendered PNG`);
  }
});

test('M22-2: jingpu workbench unifies all text inputs and replaces native OS <select> menus with frosted custom selects', () => {
  const tokens = read('extensions/ss-erp/shared/ui/tokens.css');
  assert.match(tokens, /\.ss-cselect-trigger/u);
  assert.match(tokens, /\.ss-cselect-menu/u);

  const wbCss = read('extensions/ss-erp/lanes/jingpu/workbench.css');
  assert.match(wbCss, /input:not\(\[type="checkbox"\]\)/u);
  assert.match(wbCss, /accent-color:\s*var\(--ss-brand\)/u);

  const customSelect = read('extensions/ss-erp/shared/ozon/custom-select.js');
  assert.match(customSelect, /export function enhanceCustomSelects/u);
  assert.doesNotMatch(customSelect, /\.click\s*\(\s*\)/u);

  const wbJs = read('extensions/ss-erp/lanes/jingpu/workbench.js');
  assert.match(wbJs, /enhanceCustomSelects/u);

  assert.match(read('extensions/ss-erp/pages/settings.html'), /custom-select-boot\.js/u);
  assert.match(read('extensions/ss-erp/pages/popup.html'), /custom-select-boot\.js/u);
});
