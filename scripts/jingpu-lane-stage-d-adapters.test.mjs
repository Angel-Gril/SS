import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMarketplaceCapture } from '../extensions/ss-erp/shared/ozon/source-adapters.js';

test('D1-1: PDD capture prefers groupPrice / handles CNY string ranges & cents, and parses spec arrays', () => {
  const product = normalizeMarketplaceCapture({
    goodsName: '加厚收纳盒 透明防尘',
    minGroupPrice: '¥18.50 - 29.90',
    normalPrice: '39.90',
    gallery: [
      '//img.alicdn.com/imgextra/i1/12345/O1CN01abc.jpg_60x60q90.jpg',
      'https://img.pddpic.com/mms-material-img/main-1.jpg',
    ],
    variants: [
      {
        sku_id: 'pdd-1',
        groupPrice: '¥19.80',
        normalPrice: '35.00',
        stock: 42,
        specs: [
          { spec_key: '颜色分类', spec_value: '透明白' },
          { spec_key: '规格尺寸', spec_value: '特大号 40L' },
        ],
        thumbUrl: 'https://img.alicdn.com/imgextra/i1/12345/O1CN01sku.jpg_50x50.jpg',
      },
      {
        sku_id: 'pdd-2',
        groupPriceInCents: 2450,
        stock: 10,
        properties: [
          { name: '主色', value: '奶杏色' },
          { name: '容量', value: '50L' },
        ],
      },
    ],
  }, {
    platform: 'pdd',
    productId: '88990011',
    pageUrl: 'https://mobile.yangkeduo.com/goods.html?goods_id=88990011',
  });

  assert.equal(product.global_data.price_range, '18.5');
  assert.equal(product.global_data.images[0], 'https://img.alicdn.com/imgextra/i1/12345/O1CN01abc.jpg');
  assert.equal(product.sku_matrix.length, 2);
  assert.deepEqual(product.sku_matrix[0].specs, { color_name_cn: '透明白', size_name_cn: '特大号 40L' });
  assert.equal(product.sku_matrix[0].price.amount, 19.8);
  assert.equal(product.sku_matrix[0].sku_image_url, 'https://img.alicdn.com/imgextra/i1/12345/O1CN01sku.jpg');
  assert.deepEqual(product.sku_matrix[1].specs, { color_name_cn: '奶杏色', size_name_cn: '50L' });
  assert.equal(product.sku_matrix[1].price.amount, 24.5);
});

test('D1-2: Taobao/Tmall capture extracts packaging weight (kg/g/斤) and dimensions (cm/mm) from props/attributes', () => {
  const product = normalizeMarketplaceCapture({
    title: '桌面折叠台灯 USB充电护眼灯',
    price: '￥45.00',
    images: ['https://img.alicdn.com/bao/uploaded/i1/lamp.jpg_100x100.jpg'],
    attributes: [
      { name: '毛重', value: '0.65kg' },
      { name: '包装尺寸', value: '24*14*9cm' },
      { name: '材质', value: 'ABS塑料' },
    ],
    variants: [
      { id: 'tb-1', attrs: { 颜色分类: '象牙白【充插两用】', 套餐类型: '官方标配' }, price: '45.00', stock: 100 },
    ],
  }, {
    platform: 'tmall',
    productId: '77665544',
    pageUrl: 'https://detail.tmall.com/item.htm?id=77665544',
  });

  assert.deepEqual(product.global_data.packaging.dimensions, {
    weight_g: 650,
    length_mm: 240,
    width_mm: 140,
    height_mm: 90,
  });
  assert.equal(product.global_data.images[0], 'https://img.alicdn.com/bao/uploaded/i1/lamp.jpg');
});
