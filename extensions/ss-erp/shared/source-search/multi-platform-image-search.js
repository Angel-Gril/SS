// M65 阶段 A：本地多平台以图搜同款解析与风控判定（零外部依赖，兼容 Service Worker 与 Node 单测）。
// 只做纯数据解析与分类：网络请求由 background/collect-background.js 在对应站点标签页里完成。
(function (root) {
  'use strict';

  var PLATFORM_ALIASES = {
    '1688': '1688',
    ali1688: '1688',
    taobao: 'taobao',
    tb: 'taobao',
    tmall: 'taobao',
    pdd: 'pdd',
    pinduoduo: 'pdd',
  };

  function normalizePlatform(value) {
    var text = String(value == null ? '' : value).trim().toLowerCase();
    return PLATFORM_ALIASES[text] || '';
  }

  function normalizeHttpUrl(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return '';
    if (text.indexOf('//') === 0) text = 'https:' + text;
    text = text.replace(/^http:\/\//i, 'https://');
    return /^https:\/\/\S+$/i.test(text) ? text : '';
  }

  function parsePrice(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') {
      return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
    }
    var match = String(value).replace(/[,，\s]/g, '').match(/(\d+(?:\.\d{1,2})?)/);
    if (!match) return null;
    var n = Number(match[1]);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  }

  function clampText(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function normalizeTaobaoCards(cards) {
    var list = Array.isArray(cards) ? cards : [];
    var out = [];
    var seen = {};
    for (var i = 0; i < list.length; i += 1) {
      var card = list[i] || {};
      var detailUrl = normalizeHttpUrl(card.href || card.detailUrl || card.url);
      var offerId = String(card.id || card.offerId || card.item_id || '').replace(/[^\d]/g, '');
      if (!offerId && detailUrl) offerId = (detailUrl.match(/[?&]id=(\d+)/) || [])[1] || '';
      if (!detailUrl && offerId) detailUrl = 'https://item.taobao.com/item.htm?id=' + offerId;
      // 只接受能识别出商品数字 ID 的卡片，过滤推荐词/活动等非商品链接
      if (!detailUrl || !offerId) continue;
      // 结果页链接带很长的追踪参数，统一收敛为商品详情短链（保留 skuId），保证长度稳定、去重准确
      var canonicalHost = /(?:^|\.)tmall\.com$/i.test((detailUrl.match(/^https:\/\/([^/]+)/) || [])[1] || '')
        ? 'https://detail.tmall.com/item.htm'
        : 'https://item.taobao.com/item.htm';
      var skuId = (detailUrl.match(/[?&]skuId=(\d+)/) || [])[1] || '';
      detailUrl = canonicalHost + '?id=' + offerId + (skuId ? '&skuId=' + skuId : '');
      var dedupeKey = offerId;
      if (seen[dedupeKey]) continue;
      seen[dedupeKey] = true;
      out.push({
        platform: 'taobao',
        offerId: offerId,
        title: clampText(card.title || card.name || '', 180) || ('淘宝同款 ' + offerId),
        priceCny: parsePrice(card.price != null ? card.price : card.priceText),
        minOrderQty: null,
        shopName: clampText(card.shop || card.shopName || card.nick || '', 100),
        salesText: clampText(card.sales || card.salesText || card.realSales || '', 60),
        imageUrl: normalizeHttpUrl(card.img || card.imageUrl || card.picUrl),
        detailUrl: detailUrl.slice(0, 500),
      });
      if (out.length >= 20) break;
    }
    return out;
  }

  function normalizePddGoods(payload) {
    if (!payload || typeof payload !== 'object') return [];
    var result = payload.result && typeof payload.result === 'object' ? payload.result : payload;
    var goodsList = Array.isArray(result.goodsList)
      ? result.goodsList
      : (Array.isArray(result.goods_list) ? result.goods_list : []);
    if (!goodsList.length) return [];
    var out = [];
    var seen = {};
    for (var i = 0; i < goodsList.length; i += 1) {
      var row = goodsList[i] || {};
      var goodsId = String(row.goodsId || row.goods_id || '').replace(/[^\d]/g, '');
      if (!goodsId || seen[goodsId]) continue;
      seen[goodsId] = true;
      var rawPrice = row.goodsWholeSalePrice != null ? row.goodsWholeSalePrice : row.goods_whole_sale_price;
      var priceNumber = Number(rawPrice);
      // 拼多多批发接口价格单位为分
      var priceCny = Number.isFinite(priceNumber) && priceNumber > 0 ? Math.round(priceNumber) / 100 : null;
      out.push({
        platform: 'pdd',
        offerId: goodsId,
        title: clampText(row.goodsName || row.goods_name || '', 180) || ('拼多多批发 ' + goodsId),
        priceCny: priceCny,
        minOrderQty: null,
        shopName: clampText(row.mallName || row.mall_name || '', 100),
        salesText: clampText(row.salesTipAmount || row.sales_tip || '', 60),
        imageUrl: normalizeHttpUrl(row.goodsImgUrl || row.goods_img_url || ''),
        detailUrl: 'https://pifa.pinduoduo.com/goods/detail/?gid=' + goodsId,
      });
      if (out.length >= 20) break;
    }
    return out;
  }

  function extractOzonMainImage(result) {
    var images = result && result.ok && result.data && Array.isArray(result.data.images) ? result.data.images : [];
    for (var i = 0; i < images.length; i += 1) {
      var entry = images[i];
      var raw = typeof entry === 'string' ? entry : (entry && (entry.src || entry.url || entry.originalUrl));
      var url = normalizeHttpUrl(raw);
      if (url) return url;
    }
    return '';
  }

  function classifyLocalSearchResult(result) {
    if (!result || typeof result !== 'object') {
      return { stop: true, reason: 'error', message: '本地图搜未返回结果' };
    }
    var error = String(result.error || '');
    if (result.loginRequired) {
      return { stop: true, reason: 'login_required', message: error || '站点未登录' };
    }
    if (result.captchaRequired) {
      return { stop: true, reason: 'captcha_required', message: error || '站点触发安全验证' };
    }
    if (result.rateLimited || /HTTP\s*(?:429|502)\b/i.test(error)) {
      return { stop: true, reason: 'rate_limited', message: error || '站点限流（429/502）' };
    }
    if (result.ok && Array.isArray(result.items) && result.items.length > 0) {
      return { stop: false, reason: 'ok', message: '' };
    }
    if (!result.ok && /未匹配到|未返回同款|无同款|没有找到|no result/i.test(error)) {
      return { stop: false, reason: 'no_result', message: error };
    }
    return { stop: true, reason: 'error', message: error || '本地图搜失败' };
  }

  function toMirrorOzonImageUrl(url) {
    try {
      var parsed = new URL(String(url || ''));
      if (!/^https:$/i.test(parsed.protocol)) return '';
      if (!/(?:^|\.)(?:ozone\.ru|ozon\.ru)$/i.test(parsed.hostname)) return '';
      return 'https://ir-20.ozonstatic.cn' + parsed.pathname + parsed.search;
    } catch (_e) {
      return '';
    }
  }

  function arrayBufferToBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var chunks = [];
    for (var i = 0; i < bytes.length; i += 8192) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
    }
    return btoa(chunks.join(''));
  }

  // 1688 图搜对 webp 返回空结果，实测同一张 Ozon 主图转 JPEG 后才有同款；Ozon 图片域名不可达时退回国内镜像域名。
  async function fetchImageAsJpegBase64(imageUrl, options) {
    var opts = options || {};
    var doFetch = typeof opts.fetcher === 'function' ? opts.fetcher : fetch;
    var candidates = [String(imageUrl || '').trim()];
    var mirror = toMirrorOzonImageUrl(imageUrl);
    if (mirror) candidates.push(mirror);
    var lastError = '下载商品主图失败';
    var timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000;
    for (var i = 0; i < candidates.length; i += 1) {
      if (!/^https?:\/\//i.test(candidates[i])) continue;
      try {
        var init = { credentials: 'omit' };
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
          init.signal = AbortSignal.timeout(timeoutMs);
        }
        var resp = await doFetch(candidates[i], init);
        if (!resp || !resp.ok) {
          lastError = '下载商品主图失败 HTTP ' + (resp ? resp.status : 0);
          continue;
        }
        var blob = await resp.blob();
        if (!blob || !blob.size) {
          lastError = '商品主图内容为空';
          continue;
        }
        var converted = await convertBlobToJpegBase64(blob, opts);
        if (converted) return { ok: true, imageBase64: converted, contentType: 'image/jpeg', sourceUrl: candidates[i] };
        var raw = arrayBufferToBase64(await blob.arrayBuffer());
        if (raw) return { ok: true, imageBase64: raw, contentType: blob.type || 'application/octet-stream', sourceUrl: candidates[i] };
      } catch (err) {
        lastError = String((err && err.message) || err);
      }
    }
    return { ok: false, error: lastError };
  }

  async function convertBlobToJpegBase64(blob, options) {
    var opts = options || {};
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return '';
    try {
      var bitmap = await createImageBitmap(blob);
      var maxSide = Number(opts.maxSide) > 0 ? Number(opts.maxSide) : 800;
      var scale = Math.min(1, maxSide / Math.max(bitmap.width || 1, bitmap.height || 1));
      var canvas = new OffscreenCanvas(
        Math.max(1, Math.round((bitmap.width || 1) * scale)),
        Math.max(1, Math.round((bitmap.height || 1) * scale)),
      );
      var ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (typeof bitmap.close === 'function') bitmap.close();
      var outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
      return arrayBufferToBase64(await outBlob.arrayBuffer());
    } catch (_e) {
      return '';
    }
  }

  var exported = {
    normalizePlatform: normalizePlatform,
    normalizeHttpUrl: normalizeHttpUrl,
    parsePrice: parsePrice,
    normalizeTaobaoCards: normalizeTaobaoCards,
    normalizePddGoods: normalizePddGoods,
    extractOzonMainImage: extractOzonMainImage,
    classifyLocalSearchResult: classifyLocalSearchResult,
    toMirrorOzonImageUrl: toMirrorOzonImageUrl,
    fetchImageAsJpegBase64: fetchImageAsJpegBase64,
  };

  if (root) root.SS_ERP_MULTI_PLATFORM_IMAGE_SEARCH = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
