import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const REPO = process.cwd();
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

function loadSourceProductCore() {
  const ctx = vm.createContext({ console, URL, Set, Map, Array, Object, Number, String, Boolean, RegExp, Math, Date, JSON });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(read('extensions/ss-erp/shared/collectors/source-product-core.js'), ctx, {
    filename: 'source-product-core.js',
  });
  return ctx.SS_ERP_SOURCE_PRODUCT_CORE;
}

test('M23-1 (RED->GREEN): extract1688ProductFromSources does not overflow call stack when URLs contain url=/src= query params', () => {
  const core = loadSourceProductCore();
  assert.ok(core && typeof core.extract1688ProductFromSources === 'function');

  const cyclicImages = ['https://cbu01.alicdn.com/img/ibank/O1CN01demo123456_!!220000000.jpg?src=1688_detail&url=https://detail.1688.com/offer/1009286364587.html'];
  cyclicImages.push('https://img.alicdn.com/tfs/O1CN01test987654.jpg?data-src=foo&bar=1');

  const result = core.extract1688ProductFromSources({
    url: 'https://detail.1688.com/offer/1009286364587.html',
    pageText: '展润跨境BR11 LS01无痕蕾丝无钢圈中腰三角裤内衣套装后扣 ¥6.60 ~ ¥15.40',
    sources: [{
      offerId: '1009286364587',
      subject: '展润跨境BR11 LS01无痕蕾丝无钢圈中腰三角裤内衣套装后扣',
      price: '15.40',
      images: cyclicImages,
      detailImages: [
        '<p><img src="https://cbu01.alicdn.com/img/ibank/O1CN01detail1.jpg?src=desc" /></p>',
      ],
    }],
  });

  assert.equal(result.productId, '1009286364587');
  assert.ok(Array.isArray(result.images) && result.images.length >= 1, 'should retain valid 1688 main image');
});

test('M23-2: source-costing-panel is compact, uses default logistics fallback, and allows manual costing without Ozon link', () => {
  const css = read('extensions/ss-erp/content/source-costing-panel.css');
  assert.doesNotMatch(css, /width:\s*min\(460px/u, 'panel should be slimmer than 460px');
  assert.doesNotMatch(css, /height:\s*calc\(100vh\s*-\s*80px\)/u, 'panel should auto-fit height instead of stretching full viewport');
  assert.doesNotMatch(css, /\.ss-erp-source-input input\s*\{[\s\S]{0,120}height:\s*44px/u, 'inputs should be compact, not 44px');

  const manifest = read('extensions/ss-erp/manifest.json');
  assert.match(manifest, /default-logistics-snapshot\.js"[\s\S]{0,400}source-costing-panel\.js"/u);

  const panel = read('extensions/ss-erp/content/source-costing-panel.js');
  assert.match(panel, /OZON_CALC_DEFAULT_LOGISTICS/u);
  assert.match(panel, /pickFallbackDomMainImage/u);
});
