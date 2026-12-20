// 生成图、翻译图转存到 ERP 图床（在 service worker 里跑，service-worker.js 用 importScripts 加载）。
//
// 为什么需要：Ozon 只接受 https 图片链接，而生图服务给的要么是 base64，要么是会过期的临时链接（OpenAI 兼容的中转约 1 小时，
// 阿里云翻译结果 24 小时）。所以每张图出来后交给 ERP 的存储 owner（POST /api/extension-device/images，设备令牌），换一个长期可用的链接。
//
// 取自 feat/extension-direct-unified 的同名文件（2026-12，精铺上架通道 P4a），改了两处：
//   - 转存不成时只回 { url: '', hosted: false, reason }，不再回生图服务的链接或 dataUrl：通道页面自己存着原来的链接，
//     也不会拿没转存的图上架（dev-docs/jingpu-lane.md「图片转存和结果同步」）；
//   - 下载原图时 HTTP 报错带上 sourceStatus（例如临时链接过期后的 403），由调用方判断这张图还能不能再转存。
// 下载限时用 AbortSignal.timeout，不用计时器。
(function (global) {
  'use strict';

  var IMAGE_PATH = '/api/extension-device/images';
  var MAX_BYTES = 20 * 1024 * 1024;
  var DOWNLOAD_TIMEOUT_MS = 20000;
  var ALLOWED = ['image/png', 'image/jpeg', 'image/webp'];

  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var offset = 0; offset < bytes.length; offset += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
    }
    return btoa(binary);
  }

  function normalizeMime(value) {
    var mime = String(value || '').split(';')[0].trim().toLowerCase();
    return ALLOWED.indexOf(mime) >= 0 ? mime : '';
  }

  function sniffMime(base64) {
    if (base64.indexOf('iVBORw0KGgo') === 0) return 'image/png';
    if (base64.indexOf('/9j/') === 0) return 'image/jpeg';
    if (base64.indexOf('UklGR') === 0) return 'image/webp';
    return '';
  }

  function createImageHost(options) {
    var fetchImpl = options && options.fetchImpl;
    var postDevice = options && options.postDevice;
    if (typeof fetchImpl !== 'function' || typeof postDevice !== 'function') {
      throw new TypeError('image host dependencies are required');
    }

    async function toDataUrl(input) {
      var base64 = String(input.b64 || '');
      var mime = '';
      if (!base64) {
        var response = await fetchImpl(input.url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        if (!response.ok) throw Object.assign(new Error('下载图片失败：HTTP ' + response.status), { sourceStatus: response.status });
        var bytes = new Uint8Array(await response.arrayBuffer());
        if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('图片大小异常');
        mime = normalizeMime(response.headers && response.headers.get && response.headers.get('content-type'));
        base64 = bytesToBase64(bytes);
      }
      mime = mime || sniffMime(base64);
      if (!mime) throw new Error('图片格式不受支持');
      if (base64.length > Math.ceil(MAX_BYTES * 4 / 3) + 4) throw new Error('图片超过 20MB');
      return { dataUrl: 'data:' + mime + ';base64,' + base64, mime: mime };
    }

    return {
      /** @param {{url?: string, b64?: string, jobId?: string, shopId?: string}} input */
      async host(input) {
        var sourceUrl = /^https:\/\//.test(String(input && input.url || '')) ? String(input.url) : '';
        var b64 = String(input && input.b64 || '');
        if (!sourceUrl && !b64) return { url: '', hosted: false, reason: '没有可转存的图片（要 https 链接或 base64）' };
        var reason = '';
        var sourceStatus = 0;
        var safeJob = String(input && input.jobId || 'image').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'image';
        var shopPart = input && input.shopId ? { shopId: String(input.shopId) } : {};
        var browserDownloadFailed = false;
        var sourceHost = '';
        if (sourceUrl) {
          try { sourceHost = new URL(sourceUrl).host; } catch (_e) { sourceHost = ''; }
        }
        try {
          var data;
          try {
            data = await toDataUrl({ url: sourceUrl, b64: b64 });
          } catch (downloadErr) {
            // 浏览器 SW 拉取第三方生图 CDN 被 CORS/超时/网络拦截（非 HTTP 4xx/5xx 过期）时，改走 ERP 服务端 SSRF 安全代拉。
            if (!b64 && sourceUrl && !Number(downloadErr && downloadErr.sourceStatus) && /fetch|network|cors|abort|timed?\s*out|timeout/i.test(String(downloadErr && downloadErr.message || downloadErr))) {
              browserDownloadFailed = true;
              var remoteRes = await postDevice(IMAGE_PATH, Object.assign({
                sourceUrl: sourceUrl,
                filename: 'direct-' + safeJob + '-' + Date.now() + '.png',
              }, shopPart));
              var remoteHostedUrl = remoteRes && remoteRes.ok && remoteRes.data && String(remoteRes.data.url || '');
              if (remoteHostedUrl && /^https:\/\//.test(remoteHostedUrl)) return { url: remoteHostedUrl, hosted: true };
              var remoteErr = remoteRes && remoteRes.ok
                ? 'ERP 返回的图片链接不是 https，无法用于上架'
                : String(remoteRes && remoteRes.error || 'ERP 服务端代拉转存失败');
              throw Object.assign(
                new Error(sourceHost ? ('浏览器与服务端均无法拉取 ' + sourceHost + '：' + remoteErr) : remoteErr),
                { sourceStatus: 410 },
              );
            }
            throw downloadErr;
          }
          var ext = data.mime === 'image/jpeg' ? 'jpg' : data.mime.split('/')[1];
          var result = await postDevice(IMAGE_PATH, Object.assign({
            dataUrl: data.dataUrl,
            filename: 'direct-' + safeJob + '-' + Date.now() + '.' + ext,
          }, shopPart));
          var hostedUrl = result && result.ok && result.data && String(result.data.url || '');
          if (hostedUrl && /^https:\/\//.test(hostedUrl)) return { url: hostedUrl, hosted: true };
          reason = result && result.ok ? 'ERP 返回的图片链接不是 https，无法用于上架' : String(result && result.error || 'ERP 图片托管失败');
        } catch (error) {
          reason = String(error && error.message || error);
          if (!browserDownloadFailed && sourceHost && /^Failed to fetch$/i.test(reason)) {
            reason = '下载生成图失败（' + sourceHost + '）';
          }
          sourceStatus = Number(error && error.sourceStatus) || 0;
        }
        return { url: '', hosted: false, reason: reason.slice(0, 200), ...(sourceStatus ? { sourceStatus: sourceStatus } : {}) };
      },
    };
  }

  global.SSERP_DIRECT_IMAGE_HOST = Object.freeze({ createImageHost: createImageHost, IMAGE_PATH: IMAGE_PATH });
})(typeof globalThis !== 'undefined' ? globalThis : self);
