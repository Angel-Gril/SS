// M35 方案 C（L3 本地主力）：零成本 MV3 DNR 改头 + 1688 H5 MTOP 两步纯接口以图搜同款 + Ozon 实时净毛利测算
// 原则：仅用户显式点击触发单次查询；遇未登录/滑块风控/429/502 立刻停下并给出清晰指引，绝不自动重试刷接口。
(function (root) {
  'use strict';

  var MTOP_APP_KEY = '12574478';
  var DNR_RULE_ID_UPLOAD = 93501;
  var DNR_RULE_ID_SEARCH = 93502;
  var dnrInstalled = false;

  // 纯 JS RFC-1321 MD5（零外部依赖，兼容 Service Worker 与 Node 单测）
  function md5Hex(input) {
    var str = unescape(encodeURIComponent(String(input == null ? '' : input)));
    var n = str.length;
    var words = [];
    for (var i = 0; i < n; i += 1) {
      words[i >> 2] = (words[i >> 2] || 0) | ((str.charCodeAt(i) & 0xff) << ((i % 4) * 8));
    }
    words[n >> 2] = (words[n >> 2] || 0) | (0x80 << ((n % 4) * 8));
    var bitLen = n * 8;
    var paddedLen = (((n + 8) >> 6) + 1) * 16;
    while (words.length < paddedLen) words.push(0);
    words[paddedLen - 2] = bitLen & 0xffffffff;
    words[paddedLen - 1] = Math.floor(bitLen / 0x100000000);

    var a = 0x67452301;
    var b = 0xefcdab89;
    var c = 0x98badcfe;
    var d = 0x10325476;
    var K = [
      0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
      0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
      0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
      0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
      0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
      0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
      0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
      0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
    ];
    var S = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    function add32(x, y) { return (x + y) >>> 0; }
    function rotl(x, s) { return ((x << s) | (x >>> (32 - s))) >>> 0; }

    for (var offset = 0; offset < words.length; offset += 16) {
      var A = a, B = b, C = c, D = d;
      for (var j = 0; j < 64; j += 1) {
        var f, g;
        if (j < 16) { f = (B & C) | (~B & D); g = j; }
        else if (j < 32) { f = (D & B) | (~D & C); g = (5 * j + 1) % 16; }
        else if (j < 48) { f = B ^ C ^ D; g = (3 * j + 5) % 16; }
        else { f = C ^ (B | ~D); g = (7 * j) % 16; }
        var temp = D;
        D = C;
        C = B;
        var sum = add32(add32(A, f >>> 0), add32(K[j], words[offset + g] >>> 0));
        B = add32(B, rotl(sum, S[j]));
        A = temp;
      }
      a = add32(a, A);
      b = add32(b, B);
      c = add32(c, C);
      d = add32(d, D);
    }
    function toHexLe(val) {
      var hex = '';
      for (var k = 0; k < 4; k += 1) {
        hex += (((val >>> (k * 8)) & 0xff) + 0x100).toString(16).slice(1);
      }
      return hex;
    }
    return toHexLe(a) + toHexLe(b) + toHexLe(c) + toHexLe(d);
  }

  function signMtopRequest(mH5TkCookie, timestampMs, appKey, dataStr) {
    var raw = String(mH5TkCookie || '').trim();
    var token = raw.indexOf('_') >= 0 ? raw.split('_')[0] : raw;
    var t = String(timestampMs || Date.now());
    var key = String(appKey || MTOP_APP_KEY);
    var payload = String(dataStr || '{}');
    return {
      token: token,
      t: t,
      appKey: key,
      sign: md5Hex(token + '&' + t + '&' + key + '&' + payload),
    };
  }

  async function ensure1688ImageSearchDnrRules() {
    if (dnrInstalled) return true;
    var dnr = typeof chrome !== 'undefined' && chrome.declarativeNetRequest;
    var extId = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;
    if (!dnr || typeof dnr.updateDynamicRules !== 'function' || !extId) return false;
    var rules = [
      {
        id: DNR_RULE_ID_UPLOAD,
        priority: 1,
        condition: {
          regexFilter: 'https://h5api\\.m\\.1688\\.com/h5/mtop\\.1688\\.imageservice\\.putimage/.*',
          resourceTypes: ['xmlhttprequest'],
          initiatorDomains: [extId],
        },
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            { header: 'Referer', operation: 'set', value: 'https://s.1688.com/' },
            { header: 'Origin', operation: 'set', value: 'https://s.1688.com' },
          ],
        },
      },
      {
        id: DNR_RULE_ID_SEARCH,
        priority: 1,
        condition: {
          regexFilter: 'https://search\\.1688\\.com/service/imageSearchOfferResultViewService.*',
          resourceTypes: ['xmlhttprequest'],
          initiatorDomains: [extId],
        },
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            { header: 'Referer', operation: 'set', value: 'https://s.1688.com/' },
            { header: 'Origin', operation: 'set', value: 'https://s.1688.com' },
          ],
        },
      },
    ];
    await dnr.updateDynamicRules({
      removeRuleIds: [DNR_RULE_ID_UPLOAD, DNR_RULE_ID_SEARCH],
      addRules: rules,
    });
    dnrInstalled = true;
    return true;
  }

  async function read1688Mh5TkCookie() {
    if (typeof chrome === 'undefined' || !chrome.cookies || typeof chrome.cookies.getAll !== 'function') return '';
    var list = await chrome.cookies.getAll({ domain: '1688.com', name: '_m_h5_tk' }).catch(function () { return []; });
    for (var i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].value) return String(list[i].value);
    }
    return '';
  }

  function arrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var chunks = [];
    for (var i = 0; i < bytes.length; i += 8192) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
    }
    return btoa(chunks.join(''));
  }

  async function fetchImageBase64(imageUrl, doFetch) {
    var resp = await doFetch(imageUrl, { credentials: 'omit' });
    if (!resp || !resp.ok) throw new Error('下载商品主图失败 HTTP ' + (resp ? resp.status : 0));
    var buf = await resp.arrayBuffer();
    if (!buf || !buf.byteLength) throw new Error('商品主图内容为空');
    return arrayBufferToBase64(buf);
  }

  function parseNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : null;
    var m = String(val).replace(/[,，\s]/g, '').match(/(\d+(?:\.\d{1,2})?)/);
    if (!m) return null;
    var n = Number(m[1]);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  }

  function parse1688ImageSearchOffers(rawJson) {
    var data = (rawJson && rawJson.data) || rawJson || {};
    var offerList = Array.isArray(data.offerList)
      ? data.offerList
      : (Array.isArray(data.data && data.data.offerList)
        ? data.data.offerList
        : (Array.isArray(data.items) ? data.items : []));
    var out = [];
    var seen = new Set();
    for (var i = 0; i < offerList.length; i += 1) {
      var row = offerList[i] || {};
      var offerId = String(row.id || row.offerId || (row.information && row.information.id) || '').replace(/[^\d]/g, '');
      if (!offerId || seen.has(offerId)) continue;
      seen.add(offerId);

      var title = String(
        (row.information && (row.information.subject || row.information.title))
        || row.subject
        || row.title
        || ('1688 货源 ' + offerId)
      ).trim().slice(0, 180);
      var priceCny = parseNumber(
        (row.tradePrice && row.tradePrice.offerPrice && (row.tradePrice.offerPrice.valueString || row.tradePrice.offerPrice.originalValue && row.tradePrice.offerPrice.originalValue.integer))
        || (row.tradePrice && row.tradePrice.price)
        || row.priceCny
        || row.price
      );
      var moq = parseNumber((row.tradeQuantity && row.tradeQuantity.quantityBegin) || row.minOrderQty || row.moq);
      var gmv = row.tradeQuantity && row.tradeQuantity.gmvValue && row.tradeQuantity.gmvValue.integer;
      var salesText = String(row.salesText || (gmv ? '成交 ¥' + gmv : '') || (row.tradeQuantity && row.tradeQuantity.saleQuantityText) || '').trim();
      var shopName = String((row.company && row.company.name) || row.shopName || '').trim().slice(0, 100);
      var img = String((row.image && (row.image.imgUrl || row.image.imgUrlOf290x290)) || row.imgUrl || row.imageUrl || '').trim();
      if (img.indexOf('//') === 0) img = 'https:' + img;
      img = img.replace(/^http:\/\//i, 'https://');

      out.push({
        platform: '1688',
        offerId: offerId,
        title: title,
        priceCny: priceCny,
        minOrderQty: moq ? Math.trunc(moq) : null,
        shopName: shopName,
        salesText: salesText,
        imageUrl: img,
        detailUrl: 'https://detail.1688.com/offer/' + offerId + '.html',
      });
      if (out.length >= 20) break;
    }
    return out;
  }

  function estimateOzonQuickMargin(params) {
    var ozonPriceRub = Number(params && params.ozonPriceRub);
    var costCny = Number(params && params.costCny);
    var rubPerCny = Number(params && params.rubPerCny) || 12.5;
    var commissionRate = params && params.commissionRate != null ? Number(params.commissionRate) : 0.22;
    var logisticsCny = params && params.logisticsCny != null ? Number(params.logisticsCny) : 18;
    if (!(ozonPriceRub > 0) || !(costCny > 0) || !(rubPerCny > 0)) return null;
    var revenueCny = Math.round((ozonPriceRub / rubPerCny) * 100) / 100;
    var commissionCny = Math.round((revenueCny * commissionRate) * 100) / 100;
    var profitCny = Math.round((revenueCny - costCny - commissionCny - logisticsCny) * 100) / 100;
    var marginPct = Math.round((profitCny / revenueCny) * 1000) / 10;
    return {
      revenueCny: revenueCny,
      commissionCny: commissionCny,
      logisticsCny: logisticsCny,
      profitCny: profitCny,
      marginPct: marginPct,
    };
  }

  async function bootstrap1688Mh5TkCookie(doFetch) {
    try {
      var t = Date.now();
      var url = 'https://h5api.m.1688.com/h5/mtop.1688.imageservice.putimage/1.0/'
        + '?jsv=2.7.2&appKey=' + MTOP_APP_KEY
        + '&t=' + t
        + '&sign=00000000000000000000000000000000&api=mtop.1688.imageservice.putimage&v=1.0&type=originaljson&dataType=json&data=%7B%7D';
      await doFetch(url, { credentials: 'include' });
      return await read1688Mh5TkCookie();
    } catch (_e) {
      return '';
    }
  }

  async function search1688ByImageLocal(options) {
    var opts = options || {};
    var imageUrl = String(opts.imageUrl || '').trim();
    var doFetch = typeof opts.fetcher === 'function' ? opts.fetcher : fetch;
    var usingDefaultCookie = typeof opts.readCookieToken !== 'function';
    var readCookie = usingDefaultCookie ? read1688Mh5TkCookie : opts.readCookieToken;
    var ensureDnr = typeof opts.ensureDnrRules === 'function' ? opts.ensureDnrRules : ensure1688ImageSearchDnrRules;

    if (!imageUrl && !opts.imageBase64) {
      return { ok: false, provider: 'local_mtop', items: [], error: '缺少待搜索的商品主图链接' };
    }

    await ensureDnr();

    var cookieVal = await readCookie();
    if (!cookieVal && usingDefaultCookie) {
      // 浏览器已有 1688 基础态但尚未签发 _m_h5_tk 时，发 1 次轻量空请求触发服务端 Set-Cookie 签发令牌
      cookieVal = await bootstrap1688Mh5TkCookie(doFetch);
    }
    if (!cookieVal) {
      return {
        ok: false,
        provider: 'local_mtop',
        loginRequired: true,
        actionUrl: 'https://s.1688.com/',
        items: [],
        error: '浏览器未检测到 1688 登录态（_m_h5_tk），请先打开 1688 登录一次后再点搜同款',
      };
    }

    var imageBase64 = opts.imageBase64;
    if (!imageBase64) {
      try {
        imageBase64 = await fetchImageBase64(imageUrl, doFetch);
      } catch (err) {
        return { ok: false, provider: 'local_mtop', items: [], error: String((err && err.message) || err) };
      }
    }

    var uploadData = JSON.stringify({
      imageBase64: imageBase64,
      appName: 'searchImageUpload',
      appKey: 'pvvljh1grxcmaay2vgpe9nb68gg9ueg2',
    });
    var signed = signMtopRequest(cookieVal, Date.now(), MTOP_APP_KEY, uploadData);
    var uploadUrl = 'https://h5api.m.1688.com/h5/mtop.1688.imageservice.putimage/1.0/'
      + '?jsv=2.7.2&appKey=' + encodeURIComponent(signed.appKey)
      + '&t=' + encodeURIComponent(signed.t)
      + '&sign=' + encodeURIComponent(signed.sign)
      + '&api=mtop.1688.imageservice.putimage&v=1.0&type=originaljson&dataType=json';

    var upResp = await doFetch(uploadUrl, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: new URLSearchParams({ data: uploadData }).toString(),
    });
    if (!upResp || upResp.status === 429 || upResp.status === 502 || !upResp.ok) {
      return {
        ok: false,
        provider: 'local_mtop',
        captchaRequired: upResp && upResp.status === 429,
        actionUrl: 'https://s.1688.com/',
        items: [],
        error: '1688 传图受限（HTTP ' + (upResp ? upResp.status : 0) + '），已停止重试',
      };
    }
    var upJson = await upResp.json().catch(function () { return null; });
    var retStr = Array.isArray(upJson && upJson.ret) ? upJson.ret.join(' ') : '';
    if (/RGV587_ERROR|PUNISH|CAPTCHA|FAIL_SYS_USER_VALIDATE/i.test(retStr)) {
      return {
        ok: false,
        provider: 'local_mtop',
        captchaRequired: true,
        actionUrl: (upJson && upJson.data && upJson.data.url) || 'https://s.1688.com/',
        items: [],
        error: '1688 触发安全验证（滑块），请点击打开 1688 完成验证后再试',
      };
    }
    if (/FAIL_SYS_TOKEN/i.test(retStr)) {
      return {
        ok: false,
        provider: 'local_mtop',
        loginRequired: true,
        actionUrl: 'https://s.1688.com/',
        items: [],
        error: '1688 会话令牌已过期，请打开 1688 刷新登录态后再试',
      };
    }
    var imageId = upJson && upJson.data && upJson.data.imageId;
    if (!imageId) {
      return { ok: false, provider: 'local_mtop', items: [], error: '1688 图搜未返回 imageId：' + (retStr || '未知响应') };
    }

    var searchUrl = 'https://search.1688.com/service/imageSearchOfferResultViewService'
      + '?imageId=' + encodeURIComponent(imageId)
      + '&beginPage=1&pageSize=20';
    var searchResp = await doFetch(searchUrl, { credentials: 'include' });
    if (!searchResp || searchResp.status === 429 || searchResp.status === 502 || !searchResp.ok) {
      return {
        ok: false,
        provider: 'local_mtop',
        actionUrl: 'https://s.1688.com/youyuan/index.htm?imageId=' + encodeURIComponent(imageId),
        items: [],
        error: '1688 同款查询受限（HTTP ' + (searchResp ? searchResp.status : 0) + '）',
      };
    }
    var searchJson = await searchResp.json().catch(function () { return null; });
    var items = parse1688ImageSearchOffers(searchJson);
    return {
      ok: items.length > 0,
      provider: 'local_mtop',
      imageId: imageId,
      fallbackPageUrl: 'https://s.1688.com/youyuan/index.htm?imageId=' + encodeURIComponent(imageId),
      items: items,
      ...(items.length ? {} : { error: '未匹配到 1688 同款商品，可点击链接在 1688 页面微调选区' }),
    };
  }

  var ACCESSORY_NOISE_RE = /(?:表带|腕带|保护膜|钢化膜|贴膜|保护套|硅胶套|充电线|数据线|转接头|替换装|替换头|配件|零件|空盒|空盒子|喜糖盒|包装盒|礼品盒空|收纳盒空|袋子|包装袋|挂绳|说明书|防尘塞)/u;
  var OZON_IS_ACCESSORY_RE = /(?:ремешок|чехол|пленк|стекло|кабель|зарядк|насадк|коробк|пакет|аксессуар|表带|贴膜|保护套|空盒|配件)/iu;

  function evaluateSourceMatchVerdict(params) {
    var p = params && typeof params === 'object' ? params : {};
    var ozonTitle = String(p.ozonTitle || '').trim();
    var ozonPriceRub = Number(p.ozonPriceRub) || 0;
    var rubPerCny = Number(p.rubPerCny) || 12.5;
    var commissionRate = p.commissionRate != null ? Number(p.commissionRate) : 0.22;
    var logisticsCny = p.logisticsCny != null ? Number(p.logisticsCny) : 18;
    var rawItems = Array.isArray(p.items) ? p.items : [];
    var ozonIsAccessory = OZON_IS_ACCESSORY_RE.test(ozonTitle);
    var ozonRevenueCny = ozonPriceRub > 0 && rubPerCny > 0 ? ozonPriceRub / rubPerCny : 0;

    var valid = [];
    var filteredOutCount = 0;
    for (var i = 0; i < rawItems.length; i += 1) {
      var it = rawItems[i];
      if (!it || !(Number(it.priceCny) > 0)) continue;
      var t = String(it.title || '');
      var price = Number(it.priceCny);
      var looksAccessoryNoise = !ozonIsAccessory && ACCESSORY_NOISE_RE.test(t);
      var looksExtremeLowNoise = !ozonIsAccessory && ozonRevenueCny >= 80 && price < Math.max(3, ozonRevenueCny * 0.03);
      if (looksAccessoryNoise || looksExtremeLowNoise) {
        filteredOutCount += 1;
        continue;
      }
      valid.push(it);
    }

    if (!valid.length) {
      return {
        verdict: 'SKIP',
        label: '建议放弃',
        confidence: 'LOW',
        filteredOutCount: filteredOutCount,
        matchedCount: 0,
        reliableCostCny: null,
        margin: null,
        reason: filteredOutCount > 0
          ? '搜出结果疑似全为空盒/配件/极低价非同款（已剔除 ' + filteredOutCount + ' 条），请人工核实真实货源'
          : '未找到有效带价 1688 货源',
      };
    }

    var sortedPrices = valid.map(function (x) { return Number(x.priceCny); }).sort(function (a, b) { return a - b; });
    var qIdx = Math.min(sortedPrices.length - 1, Math.floor(sortedPrices.length * 0.25));
    var reliableCostCny = Math.round(sortedPrices[qIdx] * 100) / 100;
    var margin = estimateOzonQuickMargin({
      ozonPriceRub: ozonPriceRub,
      costCny: reliableCostCny,
      rubPerCny: rubPerCny,
      commissionRate: commissionRate,
      logisticsCny: logisticsCny,
    });
    var confidence = valid.length >= 3 ? 'HIGH' : (valid.length >= 2 ? 'MEDIUM' : 'LOW');
    var verdict = 'CAUTION';
    var label = '谨慎评估';
    var reason = '';

    if (margin) {
      if (margin.marginPct >= 20 && margin.profitCny >= 15 && confidence !== 'LOW') {
        verdict = 'RECOMMEND';
        label = '推荐上架';
        reason = '有效同款 ' + valid.length + ' 家，可信拿货价 ¥' + reliableCostCny + '，预估净利 ¥' + margin.profitCny + '（净利率 ' + margin.marginPct + '%）';
      } else if (margin.marginPct < 8 || margin.profitCny < 5) {
        verdict = 'SKIP';
        label = '建议放弃';
        reason = '可信拿货价 ¥' + reliableCostCny + '，扣佣金与头程后净利仅 ¥' + margin.profitCny + '（' + margin.marginPct + '%），利润空间不足';
      } else {
        verdict = 'CAUTION';
        label = '谨慎评估';
        reason = '可信拿货价 ¥' + reliableCostCny + '，预估净利 ¥' + margin.profitCny + '（' + margin.marginPct + '%），建议二次核对重量与佣金';
      }
    } else {
      reason = '有效同款 ' + valid.length + ' 家，可信拿货价 ¥' + reliableCostCny + '（缺少 Ozon 售价，暂未算净利率）';
    }
    if (filteredOutCount > 0) reason += '；已自动过滤 ' + filteredOutCount + ' 条配件/空盒干扰';

    return {
      verdict: verdict,
      label: label,
      confidence: confidence,
      filteredOutCount: filteredOutCount,
      matchedCount: valid.length,
      reliableCostCny: reliableCostCny,
      margin: margin,
      reason: reason,
    };
  }

  var exported = {
    md5Hex: md5Hex,
    signMtopRequest: signMtopRequest,
    ensure1688ImageSearchDnrRules: ensure1688ImageSearchDnrRules,
    parse1688ImageSearchOffers: parse1688ImageSearchOffers,
    estimateOzonQuickMargin: estimateOzonQuickMargin,
    evaluateSourceMatchVerdict: evaluateSourceMatchVerdict,
    search1688ByImageLocal: search1688ByImageLocal,
  };

  if (root) root.SS_ERP_MTOP_IMAGE_SEARCH = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
