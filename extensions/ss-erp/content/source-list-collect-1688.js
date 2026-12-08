// 1688 搜索页 / 列表页 / 店铺页批量勾选采入 ERP 内容脚本（排除 detail.1688.com 单品页）
(function () {
  'use strict';

  if (location.hostname === 'detail.1688.com') return;
  if (window.__ssErp1688ListCollectLoaded) return;
  window.__ssErp1688ListCollectLoaded = true;

  var STORAGE_KEY = 'ss-erp:source-batch-collect:v1';
  var BAR_ID = 'ss-erp-1688-batch-bar';
  var discovered = new Map(); // offerId -> { offerId, url, title, image, wrap, box }
  var selected = new Set();
  var scanScheduled = false;
  var lastNotice = '';
  var lastWarn = false;
  var latestQueue = null;

  function extractOfferId(href) {
    if (!href) return '';
    try {
      var u = new URL(href, location.origin);
      if (!u.hostname.toLowerCase().endsWith('1688.com')) return '';
      var m = u.pathname.match(/\/offer\/(\d{8,16})\.html/i);
      return m ? m[1] : '';
    } catch (_e) {
      return '';
    }
  }

  function findCardContainer(anchor) {
    var node = anchor;
    for (var depth = 0; depth < 6 && node && node.parentElement; depth += 1) {
      var rect = node.getBoundingClientRect();
      if (rect.width >= 140 && rect.height >= 140 && rect.width <= 520 && rect.height <= 680) {
        return node;
      }
      node = node.parentElement;
    }
    return anchor;
  }

  function extractTitle(card, anchor) {
    var raw = anchor.getAttribute('title')
      || anchor.textContent
      || (card.querySelector('img') && card.querySelector('img').getAttribute('alt'))
      || '';
    return String(raw).replace(/\s+/g, ' ').trim().slice(0, 120);
  }

  function extractImage(card) {
    var img = card.querySelector('img');
    var src = img ? (img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '') : '';
    if (src.indexOf('//') === 0) src = 'https:' + src;
    return /^https?:\/\//i.test(src) ? src : '';
  }

  function sendRuntime(type, payload) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage({ type: type, payload: payload || {} }, function (res) {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message || '扩展未响应' });
            return;
          }
          resolve(res || { ok: false, error: '无响应' });
        });
      } catch (err) {
        resolve({ ok: false, error: String(err && err.message || err) });
      }
    });
  }

  function submitOffers(items) {
    if (!items.length) return;
    lastNotice = '正在加入后台批量采集队列...';
    lastWarn = false;
    renderBar();
    sendRuntime('ss-erp:source-batch-collect-enqueue', { items: items }).then(function (res) {
      if (!res || !res.ok) {
        lastNotice = '入队失败：' + ((res && res.error) || '请确认已连接 ERP');
        lastWarn = true;
      } else {
        var d = res.data || {};
        latestQueue = d;
        lastNotice = '已加入 ' + (d.added || 0) + ' 件到后台队列'
          + (d.duplicatesSkipped ? '（去重 ' + d.duplicatesSkipped + ' 件）' : '')
          + '，后台将依次采入 ERP。';
        lastWarn = false;
        items.forEach(function (it) { selected.delete(it.offerId); });
        syncCheckboxes();
      }
      renderBar();
    });
  }

  function syncCheckboxes() {
    discovered.forEach(function (entry, id) {
      var on = selected.has(id);
      if (entry.box) entry.box.checked = on;
      if (entry.wrap) entry.wrap.classList.toggle('is-checked', on);
    });
  }

  function attachCardOverlay(card, offerId, title, image) {
    if (card.querySelector('.ss-batch-check-wrap[data-offer-id="' + offerId + '"]')) return;
    if (getComputedStyle(card).position === 'static') card.classList.add('ss-batch-card-host');

    var wrap = document.createElement('label');
    wrap.className = 'ss-batch-check-wrap';
    wrap.dataset.offerId = offerId;
    wrap.addEventListener('click', function (ev) { ev.stopPropagation(); });

    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = selected.has(offerId);
    box.addEventListener('change', function (ev) {
      ev.stopPropagation();
      if (box.checked) selected.add(offerId);
      else selected.delete(offerId);
      wrap.classList.toggle('is-checked', box.checked);
      renderBar();
    });

    var tag = document.createElement('span');
    tag.textContent = 'SS';

    var quickBtn = document.createElement('button');
    quickBtn.type = 'button';
    quickBtn.className = 'ss-batch-quick-btn';
    quickBtn.textContent = '采入ERP';
    quickBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      submitOffers([{
        offerId: offerId,
        url: 'https://detail.1688.com/offer/' + offerId + '.html',
        title: title,
        image: image,
      }]);
    });

    wrap.appendChild(box);
    wrap.appendChild(tag);
    wrap.appendChild(quickBtn);
    card.appendChild(wrap);
    discovered.set(offerId, {
      offerId: offerId,
      url: 'https://detail.1688.com/offer/' + offerId + '.html',
      title: title,
      image: image,
      wrap: wrap,
      box: box,
    });
  }

  function scanCards() {
    scanScheduled = false;
    var anchors = document.querySelectorAll('a[href*="detail.1688.com/offer/"], a[href*="/offer/"]');
    for (var i = 0; i < anchors.length; i += 1) {
      var a = anchors[i];
      var id = extractOfferId(a.getAttribute('href'));
      if (!id || discovered.has(id)) continue;
      var card = findCardContainer(a);
      if (!card || card === document.body) continue;
      var rect = card.getBoundingClientRect();
      if (rect.width < 90 || rect.height < 90) continue;
      attachCardOverlay(card, id, extractTitle(card, a), extractImage(card));
    }
    renderBar();
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(scanCards);
  }

  function renderBar() {
    var hasQueue = latestQueue && latestQueue.counts && latestQueue.counts.total > 0;
    var existing = document.getElementById(BAR_ID);
    if (!discovered.size && !hasQueue) {
      if (existing) existing.remove();
      return;
    }
    if (!existing) {
      existing = document.createElement('div');
      existing.id = BAR_ID;
      document.body.appendChild(existing);
    }
    existing.textContent = '';

    var title = document.createElement('span');
    title.className = 'ss-bar-title';
    title.textContent = 'SS ERP 批量采集';
    existing.appendChild(title);

    var stat = document.createElement('span');
    stat.className = 'ss-bar-stat';
    stat.textContent = '本页 ' + discovered.size + ' 件 · 已选 ' + selected.size + ' 件';
    existing.appendChild(stat);

    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.textContent = selected.size === discovered.size && discovered.size > 0 ? '取消全选' : '全选本页';
    allBtn.addEventListener('click', function () {
      if (selected.size === discovered.size) selected.clear();
      else discovered.forEach(function (_v, k) { selected.add(k); });
      syncCheckboxes();
      renderBar();
    });
    existing.appendChild(allBtn);

    var submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'ss-bar-primary';
    submitBtn.disabled = selected.size === 0;
    submitBtn.textContent = '批量采入 ERP (' + selected.size + ')';
    submitBtn.addEventListener('click', function () {
      var list = [];
      selected.forEach(function (id) {
        var e = discovered.get(id);
        if (e) list.push({ offerId: e.offerId, url: e.url, title: e.title, image: e.image });
      });
      submitOffers(list);
    });
    existing.appendChild(submitBtn);

    if (hasQueue) {
      var c = latestQueue.counts;
      var qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.textContent = latestQueue.paused ? '继续队列' : (c.queued + c.running > 0 ? '暂停队列' : '清理已完成');
      qBtn.addEventListener('click', function () {
        var act = latestQueue.paused ? 'resume' : (c.queued + c.running > 0 ? 'pause' : 'clear-done');
        sendRuntime('ss-erp:source-batch-collect-action', { action: act }).then(function (r) {
          if (r && r.ok && r.data) { latestQueue = r.data; renderBar(); }
        });
      });
      existing.appendChild(qBtn);
    }

    var msgText = lastNotice;
    var warn = lastWarn;
    if (hasQueue) {
      var q = latestQueue.counts;
      var qLine = '后台队列：已完成 ' + q.done + '/' + q.total
        + (q.running ? ' · 采集中 1' : '')
        + (q.queued ? ' · 待采 ' + q.queued : '')
        + (q.failed ? ' · 失败 ' + q.failed : '');
      if (latestQueue.paused && latestQueue.pauseReason) {
        qLine = '队列已暂停：' + latestQueue.pauseReason + '（' + qLine + '）';
        warn = true;
      }
      msgText = qLine;
    }
    if (msgText) {
      var msg = document.createElement('div');
      msg.className = 'ss-bar-msg' + (warn ? ' is-warn' : '');
      msg.textContent = msgText;
      existing.appendChild(msg);
    }
  }

  sendRuntime('ss-erp:source-batch-collect-status', {}).then(function (res) {
    if (res && res.ok && res.data) {
      latestQueue = res.data;
      renderBar();
    }
  });

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes[STORAGE_KEY]) return;
      sendRuntime('ss-erp:source-batch-collect-status', {}).then(function (res) {
        if (res && res.ok && res.data) {
          latestQueue = res.data;
          renderBar();
        }
      });
    });
  }

  var observer = new MutationObserver(scheduleScan);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    scheduleScan();
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      observer.observe(document.body, { childList: true, subtree: true });
      scheduleScan();
    }, { once: true });
  }
})();
