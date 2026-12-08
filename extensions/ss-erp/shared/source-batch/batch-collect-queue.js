// 1688 搜索页/列表页批量勾选 & 多链接批量采入 ERP 后台持久队列（经典脚本，由 service-worker.js 经 importScripts 加载）
// 原则：严格串行 1 条/次，不并发刷 1688；遇登录/滑块验证或 429/502 立刻暂停队列并保留未采项；零 setTimeout 固定等待。
(function (root) {
  'use strict';

  var STORAGE_KEY = 'ss-erp:source-batch-collect:v1';
  var MAX_BATCH_SIZE = 50;
  var MAX_STORED_ITEMS = 120;
  var PAUSE_ERROR_RE = /HTTP\s*(429|502|503)|429|502|登录|滑块|验证|captcha|punish|login|verify|sec\.1688/i;

  function text(v) {
    return String(v == null ? '' : v).trim();
  }

  function canonical1688Url(offerId) {
    return 'https://detail.1688.com/offer/' + offerId + '.html';
  }

  function extractOfferIdFromUrl(rawUrl) {
    var s = text(rawUrl);
    if (!s) return '';
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      var host = u.hostname.toLowerCase();
      if (host !== '1688.com' && !host.endsWith('.1688.com')) return '';
      var m = u.pathname.match(/\/offer\/(\d{8,16})\.html/i);
      return m ? m[1] : '';
    } catch (_e) {
      return '';
    }
  }

  /**
   * 从多行粘贴文本或对象数组解析去重后的 1688 商品列表（单批上限 50 条）。
   */
  function parse1688BatchInputs(rawInput) {
    var seen = new Set();
    var items = [];
    var duplicatesSkipped = 0;
    var truncated = 0;

    function pushCandidate(offerId, title, image) {
      var id = text(offerId);
      if (!/^\d{8,16}$/.test(id)) return;
      if (seen.has(id)) {
        duplicatesSkipped += 1;
        return;
      }
      seen.add(id);
      if (items.length >= MAX_BATCH_SIZE) {
        truncated += 1;
        return;
      }
      items.push({
        offerId: id,
        url: canonical1688Url(id),
        title: text(title).slice(0, 140),
        image: /^https?:\/\//i.test(text(image)) ? text(image).slice(0, 500) : '',
      });
    }

    if (Array.isArray(rawInput)) {
      for (var i = 0; i < rawInput.length; i += 1) {
        var entry = rawInput[i];
        if (typeof entry === 'string') {
          var idFromStr = extractOfferIdFromUrl(entry) || (/^\d{10,16}$/.test(text(entry)) ? text(entry) : '');
          pushCandidate(idFromStr, '', '');
        } else if (entry && typeof entry === 'object') {
          var idFromObj = text(entry.offerId) || extractOfferIdFromUrl(entry.url);
          pushCandidate(idFromObj, entry.title, entry.image);
        }
      }
    } else if (typeof rawInput === 'string') {
      var lines = rawInput.split(/[\r\n]+/);
      for (var li = 0; li < lines.length; li += 1) {
        var line = text(lines[li]);
        if (!line) continue;
        var urlMatches = line.match(/https?:\/\/[^\s"'<>]+/gi) || [];
        if (urlMatches.length) {
          for (var ui = 0; ui < urlMatches.length; ui += 1) {
            var oid = extractOfferIdFromUrl(urlMatches[ui]);
            if (oid) pushCandidate(oid, '', '');
          }
        } else if (/^\d{10,16}$/.test(line)) {
          pushCandidate(line, '', '');
        }
      }
    }

    return { items: items, duplicatesSkipped: duplicatesSkipped, truncated: truncated };
  }

  function emptyState() {
    return { paused: false, pauseReason: '', running: false, updatedAt: 0, items: [] };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return emptyState();
    var items = Array.isArray(raw.items) ? raw.items.slice(-MAX_STORED_ITEMS) : [];
    return {
      paused: Boolean(raw.paused),
      pauseReason: text(raw.pauseReason).slice(0, 240),
      running: Boolean(raw.running),
      updatedAt: Number(raw.updatedAt) || 0,
      items: items.map(function (it) {
        return {
          offerId: text(it && it.offerId),
          url: canonical1688Url(text(it && it.offerId)),
          title: text(it && it.title).slice(0, 140),
          image: text(it && it.image).slice(0, 500),
          status: ['queued', 'running', 'done', 'failed'].indexOf(it && it.status) >= 0 ? it.status : 'queued',
          error: text(it && it.error).slice(0, 240),
          savedAt: Number(it && it.savedAt) || 0,
        };
      }).filter(function (it) { return /^\d{8,16}$/.test(it.offerId); }),
    };
  }

  function summarize(state) {
    var counts = { total: state.items.length, queued: 0, running: 0, done: 0, failed: 0 };
    for (var i = 0; i < state.items.length; i += 1) {
      var st = state.items[i].status;
      if (st in counts) counts[st] += 1;
    }
    return {
      paused: state.paused,
      pauseReason: state.pauseReason,
      running: state.running,
      updatedAt: state.updatedAt,
      counts: counts,
      items: state.items.slice(),
    };
  }

  function createQueue(options) {
    var storage = options && options.storage;
    var collectOfferUrl = options && options.collectOfferUrl;
    var submitToErp = options && options.submitToErp;
    if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') {
      throw new TypeError('batch collect queue requires storage');
    }
    var drainPromise = null;

    async function readState() {
      var rows = await storage.get([STORAGE_KEY]);
      return normalizeState(rows && rows[STORAGE_KEY]);
    }

    async function writeState(state) {
      state.updatedAt = Date.now();
      if (state.items.length > MAX_STORED_ITEMS) {
        state.items = state.items.slice(-MAX_STORED_ITEMS);
      }
      var patch = {};
      patch[STORAGE_KEY] = state;
      await storage.set(patch);
      return summarize(state);
    }

    async function getSnapshot() {
      return summarize(await readState());
    }

    async function enqueue(rawInput) {
      var parsed = parse1688BatchInputs(rawInput);
      var state = await readState();
      var activeIds = new Set(
        state.items
          .filter(function (x) { return x.status === 'queued' || x.status === 'running'; })
          .map(function (x) { return x.offerId; }),
      );
      var added = 0;
      var skipped = parsed.duplicatesSkipped;
      for (var i = 0; i < parsed.items.length; i += 1) {
        var one = parsed.items[i];
        if (activeIds.has(one.offerId)) {
          skipped += 1;
          continue;
        }
        activeIds.add(one.offerId);
        state.items.push({
          offerId: one.offerId,
          url: one.url,
          title: one.title,
          image: one.image,
          status: 'queued',
          error: '',
          savedAt: 0,
        });
        added += 1;
      }
      if (added > 0 && state.paused) {
        state.paused = false;
        state.pauseReason = '';
      }
      var snapshot = await writeState(state);
      return Object.assign({}, snapshot, {
        added: added,
        duplicatesSkipped: skipped,
        truncated: parsed.truncated,
      });
    }

    async function action(kind) {
      var state = await readState();
      if (kind === 'pause') {
        state.paused = true;
        state.pauseReason = '已手动暂停';
      } else if (kind === 'resume') {
        state.paused = false;
        state.pauseReason = '';
        for (var i = 0; i < state.items.length; i += 1) {
          if (state.items[i].status === 'running') state.items[i].status = 'queued';
        }
      } else if (kind === 'cancel') {
        state.paused = false;
        state.pauseReason = '';
        state.running = false;
        state.items = state.items.filter(function (x) { return x.status !== 'queued' && x.status !== 'running'; });
      } else if (kind === 'clear-done') {
        state.items = state.items.filter(function (x) { return x.status !== 'done' && x.status !== 'failed'; });
      }
      return writeState(state);
    }

    async function drainLoop() {
      while (true) {
        var state = await readState();
        if (state.paused) {
          if (state.running) {
            state.running = false;
            await writeState(state);
          }
          break;
        }
        var next = null;
        for (var i = 0; i < state.items.length; i += 1) {
          if (state.items[i].status === 'queued') {
            next = state.items[i];
            break;
          }
        }
        if (!next) {
          if (state.running) {
            state.running = false;
            await writeState(state);
          }
          break;
        }
        state.running = true;
        next.status = 'running';
        next.error = '';
        await writeState(state);

        try {
          var product = await collectOfferUrl(next.url, next);
          await submitToErp(product, next);
          var afterOk = await readState();
          var targetOk = afterOk.items.find(function (x) { return x.offerId === next.offerId && x.status === 'running'; });
          if (targetOk) {
            targetOk.status = 'done';
            targetOk.error = '';
            targetOk.savedAt = Date.now();
            if (!targetOk.title && product && product.title) targetOk.title = text(product.title).slice(0, 140);
          }
          await writeState(afterOk);
        } catch (err) {
          var msg = text(err && err.message ? err.message : err).slice(0, 220) || '采集失败';
          var shouldPause = Boolean(err && err.pauseQueue) || PAUSE_ERROR_RE.test(msg);
          var afterErr = await readState();
          var targetErr = afterErr.items.find(function (x) { return x.offerId === next.offerId && x.status === 'running'; });
          if (shouldPause) {
            if (targetErr) {
              targetErr.status = 'queued';
              targetErr.error = msg;
            }
            afterErr.paused = true;
            afterErr.pauseReason = msg;
            afterErr.running = false;
            await writeState(afterErr);
            break;
          }
          if (targetErr) {
            targetErr.status = 'failed';
            targetErr.error = msg;
          }
          await writeState(afterErr);
        }
      }
    }

    function drain() {
      if (drainPromise) return drainPromise;
      drainPromise = drainLoop().finally(function () { drainPromise = null; });
      return drainPromise;
    }

    return Object.freeze({
      STORAGE_KEY: STORAGE_KEY,
      enqueue: enqueue,
      drain: drain,
      action: action,
      getSnapshot: getSnapshot,
    });
  }

  root.SS_ERP_SOURCE_BATCH_COLLECT = Object.freeze({
    STORAGE_KEY: STORAGE_KEY,
    MAX_BATCH_SIZE: MAX_BATCH_SIZE,
    parse1688BatchInputs: parse1688BatchInputs,
    createQueue: createQueue,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
