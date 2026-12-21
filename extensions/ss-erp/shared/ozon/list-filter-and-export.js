// Ozon 列表/商品页即时筛选、排序、店铺分页解析与 Excel (UTF-8 BOM CSV) 导出纯逻辑模块
// 兼容浏览器 content script (globalThis.SS_ERP_OZON_LIST_TOOLS)、Service Worker 后台加载与 Node CommonJS 单测。
(function (root) {
  'use strict';

  var UTF8_BOM = '﻿';
  var FORMULA_PREFIX = /^[=+\-@\t\r]/u;

  function resolveRiskClassifier() {
    if (root && root.SS_ERP_PROHIBITED_GOODS && typeof root.SS_ERP_PROHIBITED_GOODS.classifyOzonProductRisk === 'function') {
      return root.SS_ERP_PROHIBITED_GOODS.classifyOzonProductRisk;
    }
    if (typeof require === 'function') {
      try {
        var mod = require('./prohibited-goods.js');
        if (mod && typeof mod.classifyOzonProductRisk === 'function') return mod.classifyOzonProductRisk;
      } catch (_e) {}
    }
    return null;
  }

  function assessItemRisk(item) {
    if (item && item.riskAssessment && item.riskAssessment.level) return item.riskAssessment;
    var fn = resolveRiskClassifier();
    if (!fn) return { level: 'SAFE', label: '正常', reason: '' };
    return fn(item);
  }

  function toFinite(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    var cleaned = String(value).replace(/[\s ,]/g, '').replace(/[^\d.\-]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '.') return null;
    var n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function pickFirstFinite() {
    for (var i = 0; i < arguments.length; i += 1) {
      var n = toFinite(arguments[i]);
      if (n !== null) return n;
    }
    return null;
  }

  function pickFirstText() {
    for (var i = 0; i < arguments.length; i += 1) {
      var v = arguments[i];
      if (v !== null && v !== undefined) {
        var s = String(v).trim();
        if (s) return s;
      }
    }
    return '';
  }

  function parseKeywords(raw) {
    return String(raw || '')
      .toLowerCase()
      .split(/[\s,，;；|]+/u)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function isOzonSellerShopUrl(rawUrl) {
    try {
      var u = new URL(String(rawUrl || ''));
      if (!/ozon\.(ru|kz|by)$/i.test(u.hostname)) return false;
      return /^\/(?:seller|brand|highlight)\/[^/]+/i.test(u.pathname);
    } catch (_e) {
      return false;
    }
  }

  function extractShopSlug(rawUrl) {
    try {
      var u = new URL(String(rawUrl || ''));
      var m = u.pathname.match(/^\/(?:seller|brand|highlight)\/([^/?#]+)/i);
      return m ? decodeURIComponent(m[1]).replace(/[^\w\-一-龥а-яА-ЯёЁ]/gu, '_').slice(0, 64) : '';
    } catch (_e) {
      return '';
    }
  }

  function createDefaultFilterState() {
    return {
      minPriceRub: null,
      maxPriceRub: null,
      minRating: null,
      minReviews: null,
      minSoldCount: null,
      maxSellerCount: null,
      includeKeyword: '',
      excludeKeyword: '',
      onlyMatchedRules: false,
      hideCollected: false,
      hideProhibited: false,
      ruleMode: 'all', // 'all' | 'unmatched' | 'rules'
      ruleIds: new Set(),
      sortBy: 'default',
    };
  }

  function normalizeListItem(sku, dom, premium, meta) {
    var d = dom && typeof dom === 'object' ? dom : {};
    var p = premium && typeof premium === 'object' ? premium : {};
    var m = meta && typeof meta === 'object' ? meta : {};
    var skuStr = String(sku || d.sku || p.sku || '').replace(/[^\d]/g, '');
    var priceRub = pickFirstFinite(d.priceRub, p.priceRub, p.pagePrice, p.avgPrice, d.price, p.price);
    var oldPriceRub = pickFirstFinite(d.oldPriceRub, p.oldPriceRub, d.oldPrice, p.oldPrice);
    var discountPct = pickFirstFinite(d.discountPct, d.discount, p.discountPercent);
    if (discountPct === null && priceRub > 0 && oldPriceRub > priceRub) {
      discountPct = Math.round((1 - priceRub / oldPriceRub) * 100);
    }
    return {
      sku: skuStr,
      title: pickFirstText(d.title, p.title, p.name, skuStr ? 'Ozon SKU ' + skuStr : ''),
      url: pickFirstText(d.url, p.url, p.sourceUrl, skuStr ? 'https://www.ozon.ru/product/' + skuStr + '/' : ''),
      image: pickFirstText(d.image, p.image, p.coverImage, Array.isArray(p.images) ? p.images[0] : ''),
      priceRub: priceRub,
      oldPriceRub: oldPriceRub,
      discountPct: discountPct,
      rating: pickFirstFinite(d.rating, p.rating),
      reviews: pickFirstFinite(d.reviews, p.reviews, p.reviewCount),
      soldCount: pickFirstFinite(p.soldCount, p.monthlySales, p.orderedUnits),
      soldSum: pickFirstFinite(p.soldSum, p.gmvSum, p.gmv),
      sellerCount: pickFirstFinite(p.sellerCount, p.followSellerCount),
      minFollowPriceRub: pickFirstFinite(p.minFollowPriceRub, p.followMinPriceRub, p.minPrice),
      brand: pickFirstText(p.brand, d.brand),
      category: pickFirstText(p.category, p.categoryName, p.category1, d.category),
      salesSchema: pickFirstText(p.salesSchema, d.salesSchema),
      weightGrams: pickFirstFinite(p.weightGrams, p.grossWeightGrams, p.weightG, d.weightGrams),
      matchedRuleIds: Array.isArray(m.matchedRuleIds) ? m.matchedRuleIds.map(String).filter(Boolean) : [],
      matchedRuleTags: Array.isArray(m.matchedRuleTags) ? m.matchedRuleTags.map(String).filter(Boolean) : [],
      inPool: Boolean(m.inPool),
      collected: Boolean(m.collected),
    };
  }

  function hasActiveQuickFilter(state) {
    var f = state || {};
    if (f.minPriceRub != null || f.maxPriceRub != null) return true;
    if (f.minRating != null || f.minReviews != null || f.minSoldCount != null || f.maxSellerCount != null) return true;
    if (String(f.includeKeyword || '').trim() || String(f.excludeKeyword || '').trim()) return true;
    if (f.onlyMatchedRules || f.hideCollected || f.hideProhibited) return true;
    if (f.ruleMode === 'unmatched') return true;
    if (f.ruleMode === 'rules' && f.ruleIds && f.ruleIds.size > 0) return true;
    return false;
  }

  function matchesQuickFilter(item, state) {
    if (!item || !state) return true;
    var matchedIds = Array.isArray(item.matchedRuleIds) ? item.matchedRuleIds : [];

    // 1. 原「规则筛选」弹窗模式
    if (state.ruleMode === 'unmatched' && matchedIds.length > 0) return false;
    if (state.ruleMode === 'rules' && state.ruleIds && state.ruleIds.size > 0) {
      var anyRule = matchedIds.some(function (id) { return state.ruleIds.has(id); });
      if (!anyRule) return false;
    }

    // 2. 顶栏即时勾选开关
    if (state.onlyMatchedRules && matchedIds.length === 0) return false;
    if (state.hideCollected && (item.collected || item.inPool)) return false;
    if (state.hideProhibited && assessItemRisk(item).level === 'BLOCK') return false;

    // 3. 数值区间过滤（设了条件但商品缺该指标时，不命中）
    if (state.minPriceRub != null && (item.priceRub == null || item.priceRub < state.minPriceRub)) return false;
    if (state.maxPriceRub != null && (item.priceRub == null || item.priceRub > state.maxPriceRub)) return false;
    if (state.minRating != null && (item.rating == null || item.rating < state.minRating)) return false;
    if (state.minReviews != null && (item.reviews == null || item.reviews < state.minReviews)) return false;
    if (state.minSoldCount != null && (item.soldCount == null || item.soldCount < state.minSoldCount)) return false;
    if (state.maxSellerCount != null && (item.sellerCount == null || item.sellerCount > state.maxSellerCount)) return false;

    // 4. 关键词包含/排除（匹配标题 + 品牌 + 类目 + SKU）
    var incWords = parseKeywords(state.includeKeyword);
    var excWords = parseKeywords(state.excludeKeyword);
    if (incWords.length || excWords.length) {
      var haystack = [item.title, item.brand, item.category, item.sku].join(' ').toLowerCase();
      for (var i = 0; i < incWords.length; i += 1) {
        if (haystack.indexOf(incWords[i]) === -1) return false;
      }
      for (var j = 0; j < excWords.length; j += 1) {
        if (haystack.indexOf(excWords[j]) !== -1) return false;
      }
    }
    return true;
  }

  function sortListItems(items, sortBy) {
    var list = Array.isArray(items) ? items.slice() : [];
    if (!sortBy || sortBy === 'default') return list;

    var keyMap = {
      price_asc: { field: 'priceRub', dir: 1 },
      price_desc: { field: 'priceRub', dir: -1 },
      sold_desc: { field: 'soldCount', dir: -1 },
      gmv_desc: { field: 'soldSum', dir: -1 },
      reviews_desc: { field: 'reviews', dir: -1 },
      rating_desc: { field: 'rating', dir: -1 },
      seller_asc: { field: 'sellerCount', dir: 1 },
    };
    var cfg = keyMap[sortBy];
    if (!cfg) return list;

    return list.sort(function (a, b) {
      var av = a && a[cfg.field] != null && Number.isFinite(Number(a[cfg.field])) ? Number(a[cfg.field]) : null;
      var bv = b && b[cfg.field] != null && Number.isFinite(Number(b[cfg.field])) ? Number(b[cfg.field]) : null;
      if (av === null && bv === null) return 0;
      if (av === null) return 1; // 缺值永远沉底
      if (bv === null) return -1;
      return (av - bv) * cfg.dir;
    });
  }

  function escapeCsvCell(value) {
    var raw = String(value == null ? '' : value);
    if (FORMULA_PREFIX.test(raw)) raw = "'" + raw;
    if (/[",\r\n]/u.test(raw)) return '"' + raw.replace(/"/g, '""') + '"';
    return raw;
  }

  function buildOzonListCsv(items, options) {
    var opts = options && typeof options === 'object' ? options : {};
    var sourcePage = String(opts.sourcePage || '');
    var headers = [
      'SKU',
      '俄文标题',
      '当前价(RUB)',
      '原价(RUB)',
      '折扣(%)',
      '评分',
      '评论数',
      '月销量',
      '月销售额(RUB)',
      '跟卖卖家数',
      '跟卖最低价(RUB)',
      '品牌',
      '类目',
      '发货模式',
      '重量(g)',
      '命中选品规则',
      '风险分级',
      '风险原因',
      '是否已入池',
      '商品链接',
      '主图链接',
      '来源页',
    ];
    var lines = [headers.map(escapeCsvCell).join(',')];
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i += 1) {
      var it = list[i] || {};
      var risk = assessItemRisk(it);
      var row = [
        it.sku || '',
        it.title || '',
        it.priceRub != null ? it.priceRub : '',
        it.oldPriceRub != null ? it.oldPriceRub : '',
        it.discountPct != null ? it.discountPct : '',
        it.rating != null ? it.rating : '',
        it.reviews != null ? it.reviews : '',
        it.soldCount != null ? it.soldCount : '',
        it.soldSum != null ? it.soldSum : '',
        it.sellerCount != null ? it.sellerCount : '',
        it.minFollowPriceRub != null ? it.minFollowPriceRub : '',
        it.brand || '',
        it.category || '',
        it.salesSchema || '',
        it.weightGrams != null ? it.weightGrams : '',
        Array.isArray(it.matchedRuleTags) ? it.matchedRuleTags.join(' / ') : '',
        risk.label || '正常',
        risk.reason || '',
        it.inPool ? '是' : '否',
        it.url || '',
        it.image || '',
        sourcePage,
      ];
      lines.push(row.map(escapeCsvCell).join(','));
    }
    return UTF8_BOM + lines.join('\r\n');
  }

  function extractSkuFromLink(link) {
    var s = String(link || '');
    var m = s.match(/\/product\/[^/?#]*-(\d{5,15})(?:[/?#]|$)/i) || s.match(/\/product\/(\d{5,15})(?:[/?#]|$)/i);
    return m ? m[1] : '';
  }

  function parseRubNumber(text) {
    var m = String(text || '').match(/(\d[\d\s ]{0,9})\s*₽/u);
    if (!m) return null;
    var n = Number(m[1].replace(/[^\d]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function extractShopTilesFromWidgetStates(widgetStates) {
    var ws = widgetStates && typeof widgetStates === 'object' ? widgetStates : {};
    var items = [];
    var seen = new Set();
    var nextPage = '';
    var totalFound = 0;

    var entries = Object.entries(ws);
    for (var i = 0; i < entries.length; i += 1) {
      var key = entries[i][0];
      var raw = entries[i][1];
      var parsed = null;
      if (typeof raw === 'string') {
        try { parsed = JSON.parse(raw); } catch (_e) { parsed = null; }
      } else if (raw && typeof raw === 'object') {
        parsed = raw;
      }

      if (parsed && typeof parsed === 'object') {
        if (!nextPage && typeof parsed.nextPage === 'string' && parsed.nextPage.trim()) {
          nextPage = parsed.nextPage.trim();
        }
        if (parsed.totalFound != null && Number.isFinite(Number(parsed.totalFound))) {
          totalFound = Math.max(totalFound, Number(parsed.totalFound));
        }
      }

      if (!/searchResultsV2|tileGrid/i.test(key) || !parsed || !Array.isArray(parsed.items)) continue;
      for (var t = 0; t < parsed.items.length; t += 1) {
        var tile = parsed.items[t] || {};
        var link = (tile.action && tile.action.link) || tile.link || '';
        var sku = String(tile.sku || tile.id || extractSkuFromLink(link) || '').replace(/[^\d]/g, '');
        if (!sku || seen.has(sku)) continue;
        seen.add(sku);

        var title = '';
        var priceRub = null;
        var oldPriceRub = null;
        var rating = null;
        var reviews = null;
        var mainState = Array.isArray(tile.mainState) ? tile.mainState : [];
        for (var s = 0; s < mainState.length; s += 1) {
          var atomWrap = mainState[s] && mainState[s].atom ? mainState[s].atom : mainState[s];
          if (!atomWrap || typeof atomWrap !== 'object') continue;
          if (atomWrap.priceV2 && Array.isArray(atomWrap.priceV2.price)) {
            var prices = atomWrap.priceV2.price.map(function (p) { return parseRubNumber(p && p.text); }).filter(Boolean);
            if (prices.length && priceRub == null) priceRub = prices[0];
            if (prices.length > 1 && oldPriceRub == null) oldPriceRub = prices[1];
          }
          if (atomWrap.textAtom && atomWrap.textAtom.text) {
            var candTitle = String(atomWrap.textAtom.text).trim();
            if (candTitle.length > title.length && !/^\d[\d\s]*₽$/u.test(candTitle)) {
              title = candTitle;
            }
          }
          if (atomWrap.labelList && Array.isArray(atomWrap.labelList.items)) {
            for (var li = 0; li < atomWrap.labelList.items.length; li += 1) {
              var lbl = String((atomWrap.labelList.items[li] && atomWrap.labelList.items[li].title) || '').trim();
              if (rating == null && /^[0-5][.,]\d$/u.test(lbl)) {
                rating = Number(lbl.replace(',', '.'));
              } else if (reviews == null && /(\d[\d\s ]*)\s*(?:отзыв|review)/iu.test(lbl)) {
                var rm = lbl.match(/(\d[\d\s ]*)/u);
                if (rm) reviews = Number(rm[1].replace(/[^\d]/g, ''));
              }
            }
          }
        }
        if (priceRub == null) {
          priceRub = parseRubNumber(JSON.stringify(tile.mainState || tile.price || ''));
        }
        var image = '';
        if (tile.tileImage && Array.isArray(tile.tileImage.items) && tile.tileImage.items[0]) {
          var imgObj = tile.tileImage.items[0].image || tile.tileImage.items[0];
          image = String(imgObj.link || imgObj.url || '');
        }
        var fullUrl = link
          ? (link.startsWith('http') ? link : 'https://www.ozon.ru' + link)
          : 'https://www.ozon.ru/product/' + sku + '/';
        var discountPct = priceRub > 0 && oldPriceRub > priceRub
          ? Math.round((1 - priceRub / oldPriceRub) * 100)
          : null;

        items.push(normalizeListItem(sku, {
          sku: sku,
          title: title || 'Ozon SKU ' + sku,
          url: fullUrl,
          image: image,
          priceRub: priceRub,
          oldPriceRub: oldPriceRub,
          discountPct: discountPct,
          rating: rating,
          reviews: reviews,
        }, null, null));
      }
    }

    return {
      items: items,
      nextPage: nextPage,
      totalFound: Math.max(totalFound, items.length),
    };
  }

  var exported = {
    createDefaultFilterState: createDefaultFilterState,
    normalizeListItem: normalizeListItem,
    hasActiveQuickFilter: hasActiveQuickFilter,
    matchesQuickFilter: matchesQuickFilter,
    sortListItems: sortListItems,
    escapeCsvCell: escapeCsvCell,
    buildOzonListCsv: buildOzonListCsv,
    isOzonSellerShopUrl: isOzonSellerShopUrl,
    extractShopSlug: extractShopSlug,
    extractShopTilesFromWidgetStates: extractShopTilesFromWidgetStates,
  };

  if (root) root.SS_ERP_OZON_LIST_TOOLS = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
