// Ozon 列表/商品页即时筛选、排序、店铺分页解析与 Excel (XLSX / UTF-8 BOM CSV) 导出纯逻辑模块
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
      includeInsufficientData: false,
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
      sellerType: pickFirstText(p.sellerType, d.sellerType),
      isCrossBorder: p.isCrossBorder ?? d.isCrossBorder,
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

  var QUICK_FILTER_BOUNDS = [
    ['priceRub', 'minPriceRub', 'maxPriceRub'],
    ['rating', 'minRating'],
    ['reviews', 'minReviews'],
    ['soldCount', 'minSoldCount'],
    ['sellerCount', null, 'maxSellerCount'],
  ];

  function evaluateItemFilterStatus(item, state) {
    if (!state) return 'match';
    if (!item) return 'insufficient';
    var matchedIds = Array.isArray(item.matchedRuleIds) ? item.matchedRuleIds : [];

    // 1. 原「规则筛选」弹窗模式
    if (state.ruleMode === 'unmatched' && matchedIds.length > 0) return 'mismatch';
    if (state.ruleMode === 'rules' && state.ruleIds && state.ruleIds.size > 0) {
      var anyRule = matchedIds.some(function (id) { return state.ruleIds.has(id); });
      if (!anyRule) return 'mismatch';
    }

    // 2. 顶栏即时勾选开关
    if (state.onlyMatchedRules && matchedIds.length === 0) return 'mismatch';
    if (state.hideCollected && (item.collected || item.inPool)) return 'mismatch';
    if (state.hideProhibited && assessItemRisk(item).level === 'BLOCK') return 'mismatch';

    // 3. 先标记缺值，继续检查其他条件。明确不符的商品在宽松模式下仍须过滤。
    var insufficient = false;
    for (var [field, minKey, maxKey] of QUICK_FILTER_BOUNDS) {
      var min = minKey ? state[minKey] : null;
      var max = maxKey ? state[maxKey] : null;
      if (min == null && max == null) continue;
      var value = toFinite(item[field]);
      if (value == null) insufficient = true;
      else if ((min != null && value < min) || (max != null && value > max)) return 'mismatch';
    }

    // 4. 关键词包含/排除（匹配标题 + 品牌 + 类目 + SKU）
    var incWords = parseKeywords(state.includeKeyword);
    var excWords = parseKeywords(state.excludeKeyword);
    if (incWords.length || excWords.length) {
      var haystack = [item.title, item.brand, item.category, item.sku].join(' ').toLowerCase();
      for (var i = 0; i < incWords.length; i += 1) {
        if (haystack.indexOf(incWords[i]) === -1) return 'mismatch';
      }
      for (var j = 0; j < excWords.length; j += 1) {
        if (haystack.indexOf(excWords[j]) !== -1) return 'mismatch';
      }
    }
    return insufficient ? 'insufficient' : 'match';
  }

  function matchesQuickFilter(item, state) {
    var status = evaluateItemFilterStatus(item, state);
    return status === 'match' || (status === 'insufficient' && state.includeInsufficientData === true);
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

  function sellerTypeLabel(item) {
    var type = String(item.sellerType || '').trim();
    if (/^(跨境|cross[_ -]?border|global)$/i.test(type)) return '跨境';
    if (/^(俄本土|俄罗斯本土|本土|local|ru[_ -]?local|domestic)$/i.test(type)) return '俄本土';
    // FBS 等是发货模式，单独出现时不能判定店铺所在地。
    return item.isCrossBorder === true ? '跨境' : item.isCrossBorder === false ? '俄本土' : '未知';
  }

  function quantityClue(title) {
    var text = String(title || '').slice(0, 2048);
    var count = text.match(/(\d+)\s*(?:штук[аи]?|шт\.?|个装|件套|套装|片装|只|枚|包)/iu);
    if (count && Number(count[1]) > 1) return count[0];
    return text.match(/набор|комплект|套装/iu)?.[0] || '';
  }

  function xlsxItemValues(item, options) {
    var costing = item.costing || item;
    var margin = costing.margin || costing;
    var risk = assessItemRisk(item);
    var rubPerCny = [item.rubPerCny, options.rubPerCny].map(Number).find(function (v) { return Number.isFinite(v) && v > 0; }) || 12.5;
    var priceRub = toFinite(item.priceRub);
    var cny = priceRub == null ? null : Math.round(priceRub / rubPerCny * 100) / 100;
    var url = item.url || (/^\d+$/.test(item.sku) ? 'https://www.ozon.ru/product/' + item.sku + '/' : '');
    return [
      String(item.sku ?? ''), url, item.title, priceRub, margin.revenueCny ?? item.priceCny ?? cny,
      item.weightGrams, item.soldCount, item.soldSum, item.sellerCount, item.salesSchema, sellerTypeLabel(item),
      risk.label || risk.level, costing.quantityRisk?.reason || quantityClue(item.title), costing.reliableCostCny,
      margin.profitAfterVatCny, margin.marginAfterVatPct, costing.label || costing.verdict, item.image || '',
    ];
  }

  function xlsxRow(values, row) {
    var cells = values.map(function (value, index) {
      if (value == null || value === '') return '';
      var ref = String.fromCharCode(65 + index) + row;
      if (Number.isFinite(value)) return '<c r="' + ref + '"><v>' + value + '</v></c>';
      // 只允许文本节点，避免公式、外链或 XML 元素进入文件。保留以 0 开头的 SKU。
      var text = String(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/gu, '');
      if (FORMULA_PREFIX.test(text.trimStart())) text = "'" + text;
      text = text.slice(0, 32767).replace(/_x[0-9a-f]{4}_/gi, '_x005F$&')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + text + '</t></is></c>';
    });
    return '<row r="' + row + '">' + cells.join('') + '</row>';
  }

  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var byte of bytes) {
      crc ^= byte;
      for (var bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  // 固定的 OOXML 部件使用 ZIP STORE，所有长度、偏移和 CRC 均以 UTF-8 字节计。
  function zipStore(files) {
    var encoder = new TextEncoder();
    var entries = Object.entries(files).map(function ([path, xml]) {
      var data = encoder.encode(xml);
      return { name: encoder.encode(path), data: data, crc: crc32(data) };
    });
    var size = 22; // EOCD
    for (var entry of entries) size += 30 + 46 + 2 * entry.name.length + entry.data.length;
    var result = new Uint8Array(size);
    var view = new DataView(result.buffer);
    var pos = 0;
    function u16(n) { view.setUint16(pos, n, true); pos += 2; }
    function u32(n) { view.setUint32(pos, n, true); pos += 4; }
    function append(bytes) { result.set(bytes, pos); pos += bytes.length; }
    function fileHeader(file) {
      u16(20); u16(0x0800); u16(0); // version, UTF-8, STORE
      u16(0); u16(0x0021); // 1980-01-01
      u32(file.crc); u32(file.data.length); u32(file.data.length);
      u16(file.name.length); u16(0);
    }
    for (var local of entries) {
      local.offset = pos;
      u32(0x04034b50); fileHeader(local);
      append(local.name); append(local.data);
    }
    var directoryOffset = pos;
    for (var file of entries) {
      u32(0x02014b50); u16(20); fileHeader(file);
      u16(0); u16(0); u16(0); u32(0); u32(file.offset);
      append(file.name);
    }
    var directorySize = pos - directoryOffset;
    u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length);
    u32(directorySize); u32(directoryOffset); u16(0);
    return result;
  }

  function buildOzonListXlsxBytes(items, options) {
    var list = Array.isArray(items) ? items : [];
    if (list.length > 1048575) throw new RangeError('超出 Excel 工作表最大行数');
    var rows = [xlsxRow([
      'SKU', '详情页地址', 'Ozon 标题', '售价(RUB)', '估算售价(CNY)', '重量(g)', '月销量', '月销售额(RUB)',
      '跟卖数', '发货模式', '卖家类型', '风险等级', '多件装线索', '可信采购价(CNY)', '含税净利(CNY)', '毛利率(%)', '核价建议', '主图链接',
    ], 1)];
    list.forEach(function (item, index) { rows.push(xlsxRow(xlsxItemValues(item || {}, options || {}), index + 2)); });
    var sheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    var relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    var pkgNs = 'http://schemas.openxmlformats.org/package/2006';
    var mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    function relationship(type, target) {
      return '<Relationships xmlns="' + pkgNs + '/relationships"><Relationship Id="rId1" Type="' +
        relNs + '/' + type + '" Target="' + target + '"/></Relationships>';
    }
    return zipStore({
      '[Content_Types].xml': '<Types xmlns="' + pkgNs + '/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="' + mime + 'sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + mime + 'worksheet+xml"/></Types>',
      '_rels/.rels': relationship('officeDocument', 'xl/workbook.xml'),
      'xl/workbook.xml': '<workbook xmlns="' + sheetNs + '" xmlns:r="' + relNs + '">' +
        '<bookViews><workbookView/></bookViews>' +
        '<sheets><sheet name="Ozon" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': relationship('worksheet', 'worksheets/sheet1.xml'),
      'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + sheetNs + '">' +
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
        '<sheetFormatPr defaultColWidth="18" defaultRowHeight="16"/>' +
        '<cols><col min="2" max="3" width="48" customWidth="1"/><col min="13" max="13" width="32" customWidth="1"/><col min="18" max="18" width="48" customWidth="1"/></cols>' +
        '<sheetData>' + rows.join('') + '</sheetData><autoFilter ref="A1:R' + rows.length + '"/></worksheet>',
    });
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
    evaluateItemFilterStatus: evaluateItemFilterStatus,
    matchesQuickFilter: matchesQuickFilter,
    sortListItems: sortListItems,
    escapeCsvCell: escapeCsvCell,
    buildOzonListCsv: buildOzonListCsv,
    buildOzonListXlsxBytes: buildOzonListXlsxBytes,
    isOzonSellerShopUrl: isOzonSellerShopUrl,
    extractShopSlug: extractShopSlug,
    extractShopTilesFromWidgetStates: extractShopTilesFromWidgetStates,
  };

  if (root) root.SS_ERP_OZON_LIST_TOOLS = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
