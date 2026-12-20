// M38：精铺直连通道货源主视频（1688 / 淘宝 / 天猫 / 拼多多 .mp4）直传 Ozon 官方媒体中心
// 流程：下载货源 MP4（≤50MB + 魔数校验）→ 在已登录 Ozon Seller 后台标签页上下文 POST /api/media-storage/upload-file →
//      拿到官方临时视频链接（https://cdn*.ozone.ru/s3/sc-temporary/*.mp4 或 https://ir-*.ozonstatic.cn/s3/sc-temporary/*.mp4），
//      供第 7 阶段写入属性 21841/21837 与 Rich Content raVideo；失败时优雅降级不阻断商品图片上架。
(function (root) {
  'use strict';

  var MAX_VIDEO_BYTES = 50 * 1024 * 1024;
  var DOWNLOAD_TIMEOUT_MS = 60000;

  function isOfficialOzonTempVideoUrl(rawUrl) {
    var s = String(rawUrl || '').trim();
    if (!s) return false;
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.search) return false;
      var hostOk = /^(?:cdn\d*\.ozone\.ru|ir(?:-\d+)?\.ozone\.ru|ir(?:-\d+)?\.ozonstatic\.cn)$/i.test(u.hostname);
      var pathOk = /^\/s3\/sc-temporary\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.mp4$/i.test(u.pathname);
      return hostOk && pathOk;
    } catch (_e) {
      return false;
    }
  }

  function normalizeSourceMp4Url(rawUrl) {
    var s = String(rawUrl || '').trim();
    if (!s) return '';
    if (s.indexOf('//') === 0) s = 'https:' + s;
    s = s.replace(/^http:\/\//i, 'https://');
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:') return '';
      if (!/\.mp4(?:$|[?#])/i.test(u.pathname + u.search)) return '';
      return u.href;
    } catch (_e) {
      return '';
    }
  }

  function pickPrimarySourceVideoUrl(product) {
    if (!product || typeof product !== 'object') return '';
    var candidates = [];
    var gd = product.global_data || {};
    if (Array.isArray(gd.video_urls)) candidates.push.apply(candidates, gd.video_urls);
    if (Array.isArray(product.video_urls)) candidates.push.apply(candidates, product.video_urls);
    if (Array.isArray(product.sourceVideos)) {
      for (var i = 0; i < product.sourceVideos.length; i += 1) {
        var entry = product.sourceVideos[i];
        candidates.push(typeof entry === 'string' ? entry : (entry && (entry.url || entry.videoUrl || entry.src)));
      }
    }
    for (var j = 0; j < candidates.length; j += 1) {
      var clean = normalizeSourceMp4Url(candidates[j]);
      if (clean) return clean;
    }
    return '';
  }

  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var offset = 0; offset < bytes.length; offset += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
    }
    return btoa(binary);
  }

  function looksLikeMp4(bytes, contentType) {
    if (!bytes || bytes.length < 12) return false;
    var ct = String(contentType || '').toLowerCase();
    if (ct.indexOf('video/mp4') >= 0) return true;
    // ISO Base Media File Format: bytes 4..7 == 'ftyp'
    return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  }

  async function defaultExecuteUploadInSellerTab(tabId, payload) {
    if (typeof chrome === 'undefined' || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') {
      return { status: 0, error: '当前运行环境不支持脚本注入上传视频' };
    }
    var results = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      world: 'MAIN',
      args: [payload],
      func: async function (p) {
        try {
          var binStr = atob(p.base64);
          var arr = new Uint8Array(binStr.length);
          for (var i = 0; i < binStr.length; i += 1) arr[i] = binStr.charCodeAt(i);
          var blob = new Blob([arr], { type: 'video/mp4' });
          var form = new FormData();
          form.append('file_name', p.filename);
          form.append('tmp', 'true');
          form.append('body', blob, p.filename);
          var headers = {
            'x-o3-app-name': 'seller-ui',
            'x-o3-language': 'zh-Hans',
            'x-o3-page-type': 'products-other',
          };
          var cid = String(p.companyId || '').trim();
          if (!cid) {
            var cm = String(document.cookie || '').match(/(?:^|;\s*)(?:sc_company_id|company_id)=(\d+)/i);
            if (cm && cm[1]) cid = cm[1];
          }
          if (cid) headers['x-o3-company-id'] = cid;
          var res = await fetch('/api/media-storage/upload-file', {
            method: 'POST',
            credentials: 'include',
            headers: headers,
            body: form,
          });
          var text = await res.text().catch(function () { return ''; });
          var json = null;
          try { json = JSON.parse(text); } catch (_e) {}
          return { status: res.status, json: json, text: text.slice(0, 240) };
        } catch (err) {
          return { status: 0, error: String((err && err.message) || err).slice(0, 180) };
        }
      },
    });
    return (results && results[0] && results[0].result) || { status: 0, error: '卖家后台视频上传无返回' };
  }

  async function uploadVideoToOzonMediaStorage(options) {
    var opts = options || {};
    var videoUrl = normalizeSourceMp4Url(opts.videoUrl);
    if (!videoUrl) {
      return { ok: false, reason: '未检测到可上传的 HTTPS MP4 商品视频链接' };
    }
    var sellerTabId = opts.sellerTabId;
    if (!sellerTabId) {
      return { ok: false, reason: '未检测到已登录的 Ozon 卖家后台标签页（seller.lotmi.cn / seller.ozon.ru），已跳过视频上传' };
    }
    var safeName = String(opts.filename || 'product-video.mp4').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80);
    if (!/\.mp4$/i.test(safeName)) safeName += '.mp4';
    var doFetch = typeof opts.fetcher === 'function' ? opts.fetcher : fetch;
    var execInTab = typeof opts.executeInTab === 'function' ? opts.executeInTab : defaultExecuteUploadInSellerTab;

    try {
      var dlRes = await doFetch(videoUrl, {
        credentials: 'omit',
        cache: 'no-store',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
          : undefined,
      });
      if (!dlRes || !dlRes.ok) {
        return { ok: false, reason: '下载货源视频失败（HTTP ' + (dlRes ? dlRes.status : 0) + '）' };
      }
      var buf = await dlRes.arrayBuffer();
      var bytes = new Uint8Array(buf || 0);
      if (!bytes.length) return { ok: false, reason: '货源视频内容为空' };
      if (bytes.length > MAX_VIDEO_BYTES) {
        return { ok: false, reason: '货源视频超过 50MB 上限（当前 ' + (bytes.length / 1024 / 1024).toFixed(1) + 'MB），已跳过' };
      }
      var ct = dlRes.headers && typeof dlRes.headers.get === 'function' ? dlRes.headers.get('content-type') : '';
      if (!looksLikeMp4(bytes, ct)) {
        return { ok: false, reason: '货源链接内容不是有效 MP4 视频格式，已跳过' };
      }

      var base64 = bytesToBase64(bytes);
      var upRes = await execInTab(sellerTabId, {
        base64: base64,
        filename: safeName,
        companyId: String(opts.companyId || '').trim(),
      });
      if (!upRes || upRes.status < 200 || upRes.status >= 300) {
        return {
          ok: false,
          reason: 'Ozon 媒体中心上传视频失败（HTTP ' + (upRes ? upRes.status : 0) + '：' + String((upRes && (upRes.error || upRes.text)) || '请确认卖家后台登录态有效').slice(0, 120) + '）',
        };
      }
      var rawUploaded = String((upRes.json && (upRes.json.url || (upRes.json.data && upRes.json.data.url))) || '').trim();
      var cleanUploaded = rawUploaded.split('?')[0].split('#')[0];
      if (!isOfficialOzonTempVideoUrl(cleanUploaded)) {
        return { ok: false, reason: 'Ozon 媒体中心返回的视频地址不是官方临时 MP4 链接，已跳过' };
      }
      return {
        ok: true,
        url: cleanUploaded,
        filename: safeName,
        bytes: bytes.length,
      };
    } catch (err) {
      return { ok: false, reason: '视频转存异常：' + String((err && err.message) || err).slice(0, 140) };
    }
  }

  function pickPrimaryOzonCompetitorVideoUrl(productData) {
    if (!productData || typeof productData !== 'object') return '';
    var list = Array.isArray(productData.sourceVideos) ? productData.sourceVideos : [];
    var candidates = [];
    for (var i = 0; i < list.length; i += 1) {
      var entry = list[i];
      var raw = typeof entry === 'string' ? entry : (entry && (entry.url || entry.videoUrl || entry.src || entry.link));
      if (isOfficialOzonTempVideoUrl(raw)) return '';
      var clean = normalizeSourceMp4Url(raw);
      if (clean) candidates.push(clean);
    }
    var ozonAttrs = Array.isArray(productData.ozonAttributes) ? productData.ozonAttributes : [];
    for (var j = 0; j < ozonAttrs.length; j += 1) {
      var attr = ozonAttrs[j];
      if (!attr || Number(attr.id || attr.attribute_id) !== 21841) continue;
      var vals = Array.isArray(attr.values) ? attr.values : [];
      for (var k = 0; k < vals.length; k += 1) {
        var vRaw = vals[k] && vals[k].value;
        if (isOfficialOzonTempVideoUrl(vRaw)) return '';
        var vClean = normalizeSourceMp4Url(vRaw);
        if (vClean) candidates.push(vClean);
      }
    }
    return candidates[0] || '';
  }

  async function resolveBestSellerTabId(explicitTabId) {
    if (explicitTabId !== undefined) return explicitTabId;
    if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.query !== 'function') return null;
    var tabs = await chrome.tabs.query({
      url: [
        'https://seller.lotmi.cn/*',
        'https://seller.ozon.ru/*',
        'https://seller.ozonru.cn/*',
        'https://seller.lotmi-market.com/*',
      ],
    }).catch(function () { return []; });
    var best = tabs.find(function (t) { return t && t.id && String(t.url || '').indexOf('/app/') >= 0; }) || tabs[0] || null;
    return best ? best.id : null;
  }

  async function reuploadOzonCompetitorVideo(productData, options) {
    var opts = options || {};
    var competitorUrl = pickPrimaryOzonCompetitorVideoUrl(productData);
    if (!competitorUrl) return { ok: false, skipped: true, reason: '无需转存竞品视频' };
    var tabId = await resolveBestSellerTabId(opts.sellerTabId);
    if (!tabId) {
      return { ok: false, reason: '未检测到已登录的 Ozon 卖家后台标签页，已留给 ERP 服务端兜底转存' };
    }
    var pid = String((productData && (productData.productId || productData.sku)) || 'video').replace(/[^A-Za-z0-9_-]+/g, '');
    var res = await uploadVideoToOzonMediaStorage({
      videoUrl: competitorUrl,
      filename: 'ozon-' + (pid || 'video') + '.mp4',
      companyId: String(opts.companyId || '').trim(),
      sellerTabId: tabId,
      fetcher: opts.fetcher,
      executeInTab: opts.executeInTab,
    });
    if (res && res.ok && isOfficialOzonTempVideoUrl(res.url)) {
      var existing = Array.isArray(productData.sourceVideos) ? productData.sourceVideos.slice() : [];
      var existingCover = '';
      for (var i = 0; i < existing.length; i += 1) {
        if (existing[i] && existing[i].coverUrl) { existingCover = String(existing[i].coverUrl); break; }
      }
      var uploadedEntry = {
        url: res.url,
        originalUrl: competitorUrl,
        title: res.filename || ('ozon-' + (pid || 'video') + '.mp4'),
        transferStatus: 'uploaded',
        transferReason: 'browser_seller_tab_reupload',
      };
      if (existingCover) uploadedEntry.coverUrl = existingCover;
      productData.sourceVideos = [uploadedEntry].concat(existing);
    }
    return res;
  }

  var exported = {
    isOfficialOzonTempVideoUrl: isOfficialOzonTempVideoUrl,
    normalizeSourceMp4Url: normalizeSourceMp4Url,
    pickPrimarySourceVideoUrl: pickPrimarySourceVideoUrl,
    pickPrimaryOzonCompetitorVideoUrl: pickPrimaryOzonCompetitorVideoUrl,
    uploadVideoToOzonMediaStorage: uploadVideoToOzonMediaStorage,
    reuploadOzonCompetitorVideo: reuploadOzonCompetitorVideo,
  };

  if (root) root.SS_ERP_DIRECT_VIDEO_UPLOAD = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
