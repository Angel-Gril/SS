// 精铺审核表与上架台账导出 Excel（UTF-8 BOM CSV，Windows Excel 双击直开不乱码 + 防 CSV 公式注入）。

const UTF8_BOM = '﻿';
const FORMULA_PREFIX = /^[=+\-@\t\r]/u;

/** RFC-4180 转义 + Excel 公式注入防护（= + - @ 开头自动加单引号前缀）。 */
export function escapeCsvCell(value) {
  let raw = String(value ?? '');
  if (FORMULA_PREFIX.test(raw)) raw = `'${raw}`;
  if (/[",\r\n]/u.test(raw)) return `"${raw.replaceAll('"', '""')}"`;
  return raw;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `${UTF8_BOM}${lines.join('\r\n')}`;
}

/** 导出第 7 阶段审核草稿表为 UTF-8 BOM CSV。 */
export function buildReviewCsv(prepared) {
  const headers = [
    '货号', '款式规格', '进价(CNY)', '售价(CNY)', '原价(CNY)',
    '毛重(g)', '宽(mm)', '高(mm)', '长(mm)', '标题', '状态', '首图链接',
  ];
  const stateLabel = { new: '待上架', exists: '已在Ozon上', done: '已上架过' };
  const rows = [];
  for (const card of prepared?.cards || []) {
    for (const item of card.items || []) {
      rows.push([
        item.offerId,
        item.label || '',
        item.costCny ?? '',
        item.price ?? '',
        item.oldPrice ?? '',
        item.weight ?? '',
        item.width ?? '',
        item.height ?? '',
        item.depth ?? '',
        item.name || '',
        stateLabel[item.state] || item.state || '',
        (item.images && item.images[0]) || '',
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** 导出精铺上架台账记录列表为 UTF-8 BOM CSV。 */
export function buildLedgerCsv(records) {
  const headers = ['货源平台', '货源商品号', '货号', '卡号', 'Ozon商品ID', '上架时间'];
  const rows = [];
  for (const rec of Array.isArray(records) ? records : []) {
    for (const [offerId, info] of Object.entries(rec?.offers || {})) {
      rows.push([
        rec.platform || '',
        rec.productId || '',
        offerId,
        info?.cardBase || '',
        info?.productId ?? '',
        info?.at || '',
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** 浏览器触发 CSV/Excel 文件下载。 */
export function triggerCsvDownload(csvText, filename = 'jingpu-export.csv') {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}
