// 上架的单步执行器（在 service worker 里跑，每次只做一件事）
//
// 为什么要拆开：MV3 的 service worker 有生命周期限制，长时间持有一次消息容易在
// 中间的空档被回收 —— 端口一关，面板那边就永远等不到回调，表现为「点了没反应、
// 也不报错」。把流程拆成毫秒级单步，由面板逐步驱动，既不会被回收，也能显示进度。
//
// 步骤：pictures → import → poll(多次) → products(多次) → price → stock → verify
// 调用方：pages/donor/direct-lane-panel.js

// 经典脚本共享全局作用域：这里必须整段包起来，否则与 direct-publish.js 的
// 同名 const（PICTURE_IMPORT_PATH 等）冲突，importScripts 会直接抛错，
// 结果是「上架单步执行器未加载」。
(function () {
  'use strict';
  const PICTURE_IMPORT_PATH = '/v2/product/pictures/import';
  const PRODUCT_IMPORT_PATH = '/v3/product/import';
  const IMPORT_STATUS_PATH = '/v1/product/import/info';
  const PRODUCT_INFO_PATH = '/v3/product/info/list';
  const PRODUCT_ATTRIBUTES_PATH = '/v4/product/info/attributes';

  function ozon() {
    const client = globalThis.SSERP_DIRECT_OZON;
    if (!client || typeof client.ozonPost !== 'function') throw new Error('Ozon 直连客户端未加载');
    return client;
  }

  const asArray = (value) => (Array.isArray(value) ? value : []);

  async function run(payload, options) {
    const input = payload || {};
    const postOptions = options && typeof options === 'object' && options.credentials
      ? { credentials: options.credentials }
      : undefined;
    const post = (path, body) => (postOptions ? ozon().ozonPost(path, body, postOptions) : ozon().ozonPost(path, body));
    const action = String(input.action || '');
    const offers = asArray(input.offers).map(String);
    switch (action) {
      case 'pictures': {
        const entries = asArray(input.entries).map((one) => ({
          offerId: String((one && one.offerId) || ''),
          imageUrls: asArray(one && one.imageUrls).filter((url) => /^https:\/\//.test(String(url))),
        })).filter((one) => one.offerId && one.imageUrls.length);
        if (!entries.length) throw new Error('没有可提交的图片');
        const response = await post(PICTURE_IMPORT_PATH, {
          items: entries.map((one) => ({ offer_id: one.offerId, images: one.imageUrls })),
        });
        return { action, taskId: (response && response.task_id) || null, count: entries.length };
      }
      case 'import': {
        const items = asArray(input.items);
        if (!items.length) throw new Error('没有可导入的 item');
        // 面板给的是 camelCase（categoryId/typeId/oldPrice…），Ozon 要 snake_case；
        // 之前直接发面板对象，Ozon 回 400 invalid Request.Items.TypeId。
        const mapped = items.map((item) => ({
          offer_id: String(item.offerId || ''),
          name: String(item.name || ''),
          description: String(item.description || ''),
          description_category_id: Number(item.categoryId) || 0,
          type_id: Number(item.typeId) || 0,
          price: String(item.price || ''),
          old_price: String(item.oldPrice || ''),
          currency_code: String(item.currency || 'CNY'),
          vat: String(item.vat || '0'),
          weight: Number(item.weight) || 0,
          weight_unit: 'g',
          // Ozon 要扁平的 width/height/depth；嵌套 dimensions 会被接受但存成 0，
          // 而尺寸为 0 的卡片校验不过（is_created=false / 库存 PRODUCT_IS_NOT_CREATED）。
          width: Number((item.dimensions && item.dimensions.width) || 0),
          height: Number((item.dimensions && item.dimensions.height) || 0),
          depth: Number((item.dimensions && item.dimensions.depth) || 0),
          dimension_unit: 'mm',
          images: asArray(item.images),
          attributes: asArray(item.attributes),
        }));
        const response = await post(PRODUCT_IMPORT_PATH, { items: mapped });
        return { action, taskId: (response && response.result && response.result.task_id) || null, count: items.length };
      }
      case 'poll': {
        const taskId = Number(input.taskId) || 0;
        if (!taskId) throw new Error('缺少 taskId');
        const response = await post(IMPORT_STATUS_PATH, { task_id: taskId });
        const rows = asArray(response && response.result && response.result.items);
        const statuses = rows.map((row) => String((row && row.status) || ''));
        const done = rows.length > 0 && statuses.every((status) => ['imported', 'failed', 'partial_success'].includes(status));
        return {
          action, taskId, done,
          items: rows.map((row) => ({
            offerId: String((row && row.offer_id) || ''),
            status: String((row && row.status) || ''),
            errors: asArray(row && row.errors).map((e) => String((e && e.code) || '')).filter(Boolean),
          })),
        };
      }
      case 'products': {
        if (!offers.length) throw new Error('缺少 offers');
        const response = await post(PRODUCT_INFO_PATH, { offer_id: offers });
        const rows = asArray((response && (response.items || (response.result && response.result.items))));
        const ready = rows.filter((row) => Number(row && row.id) > 0).map((row) => String(row.offer_id));
        return {
          action,
          ready,
          pending: offers.filter((offer) => !ready.includes(offer)),
          rows: rows.map((row) => ({
            offerId: String(row.offer_id || ''),
            productId: Number(row.id) || 0,
            sku: Number(row.sku) || 0,
            status: String((row.statuses && row.statuses.status_name) || ''),
            modelCount: Number((row.model_info && row.model_info.count) || 0),
            images: asArray(row.images).length,
            errors: asArray(row && row.errors)
              .filter((e) => {
                if (!e) return false;
                if (!e.level || e.level === 'ERROR_LEVEL_ERROR') return true;
                // 全部图片被 Ozon 拒审（images=0 + warning_all_image_failed / 图含汉字 DESCRIPTION_DECLINE / 违规图被删）时，
                // Ozon 仅标成 WARNING 但永久卡死 PRODUCT_HAS_NOT_BEEN_TAGGED_YET；必须视为致命错误立刻止损。
                if (asArray(row.images).length === 0) {
                  const code = String(e.code || '').trim();
                  const msg = String((e.texts && (e.texts.message || e.texts.description)) || '');
                  if (code === 'warning_all_image_failed' || code === 'inappropriate_image_photo_rejected') return true;
                  if (code === 'DESCRIPTION_DECLINE' && (e.field === 'pictures' || Number(e.attribute_id) === 4194 || /иероглиф/iu.test(msg))) return true;
                }
                return false;
              })
              .map((e) => {
                const code = String(e.code || '').trim();
                const rawMsg = String((e.texts && (e.texts.message || e.texts.description)) || '').trim();
                if (code === 'SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT') {
                  let dupHint = '';
                  try {
                    const parsed = JSON.parse(rawMsg);
                    const dups = Array.isArray(parsed?.DUPLICATES) ? parsed.DUPLICATES : [];
                    dupHint = dups.map((d) => `店铺 ${d.COMPANYID} 货号 ${d.OFFERID}`).filter(Boolean).join('、');
                  } catch {
                    dupHint = String((e.texts && e.texts.description) || '').trim();
                  }
                  return `同款重复商品被 Ozon 拦截（${code}${dupHint ? `：已与 ${dupHint} 重复` : ''}）`;
                }
                if (code === 'inappropriate_image_photo_rejected') {
                  return `图片被 Ozon 审核判违规删除（${code}）：建议更换纯商品平铺/棚拍图，避免露肤模特或敏感特写`;
                }
                return code && rawMsg ? `${code}（${rawMsg}）` : (code || rawMsg);
              })
              .filter(Boolean),
          })),
        };
      }
      case 'price': {
        const prices = new Map();
        for (const row of asArray(input.prices)) {
          const offerId = String(row?.offerId || '').trim();
          const price = String(row?.price ?? '').trim();
          const oldPrice = String(row?.oldPrice ?? '').trim();
          const currency = String(row?.currency || 'CNY').trim().toUpperCase();
          const vat = String(row?.vat ?? '0').trim();
          if (!offerId || prices.has(offerId) || !/^\d+(?:\.\d+)?$/.test(price)
            || !Number.isFinite(Number(price)) || Number(price) <= 0 || !/^[A-Z]{3}$/.test(currency)
            || (oldPrice && (!/^\d+(?:\.\d+)?$/.test(oldPrice) || !Number.isFinite(Number(oldPrice))))
            || !/^\d+(?:\.\d+)?$/.test(vat)) {
            throw new Error('货号、价格、币种或税率无效');
          }
          prices.set(offerId, { offer_id: offerId, price, old_price: oldPrice, currency_code: currency, vat });
        }
        if (!prices.size) throw new Error('缺少逐货号 prices');
        const response = await post('/v1/product/import/prices', { prices: [...prices.values()] });
        const rows = new Map(asArray(response?.result).map(row => [String(row?.offer_id || ''), row]));
        const ok = [], failed = [], unknown = [];
        for (const offerId of prices.keys()) {
          const row = rows.get(offerId);
          if (row?.updated === true) ok.push(offerId);
          else if (row?.updated === false) {
            failed.push({ offerId, codes: asArray(row.errors).map(error => String(error?.code || '')).filter(Boolean) });
          } else unknown.push(offerId);
        }
        return { action, ok, failed, unknown };
      }
      case 'stock': {
        if (!offers.length) throw new Error('缺少 offers');
        const response = await post('/v2/products/stocks', {
          stocks: offers.map((offer_id) => ({
            offer_id, stock: Number(input.stock) || 0, warehouse_id: Number(input.warehouseId) || 0,
          })),
        });
        const rows = asArray(response && response.result);
        return {
          action,
          ok: rows.filter((row) => row && row.updated).map((row) => String(row.offer_id)),
          failed: rows.filter((row) => row && !row.updated).map((row) => ({
            offerId: String(row.offer_id || ''),
            codes: asArray(row.errors).map((e) => String((e && e.code) || '')).filter(Boolean),
          })),
        };
      }
      case 'verify': {
        if (!offers.length) throw new Error('缺少 offers');
        const out = [];
        for (const offer of offers) {
          const info = await post(PRODUCT_INFO_PATH, { offer_id: [offer] }).catch(() => null);
          const row = asArray(info && (info.items || (info.result && info.result.items)))[0] || {};
          const attrs = await post(PRODUCT_ATTRIBUTES_PATH, {
            filter: { offer_id: [offer], visibility: 'ALL' }, limit: 1,
          }).catch(() => null);
          const attrRow = asArray(attrs && attrs.result)[0] || {};
          const filled = asArray(attrRow.attributes).filter((a) => asArray(a && a.values)
            .some((v) => String((v && v.value) || '').trim() || Number(v && v.dictionary_value_id) > 0)).length;
          out.push({
            offerId: offer,
            status: String((row.statuses && row.statuses.status_name) || ''),
            modelCount: Number((row.model_info && row.model_info.count) || 0),
            images: asArray(row.images).length,
            attributesFilled: filled,
          });
        }
        return { action, items: out };
      }
      default:
        throw new Error('未知的单步动作：' + action);
    }
  }

  globalThis.SSERP_DIRECT_PUBLISH_STEPS = Object.freeze({ run });

}());
