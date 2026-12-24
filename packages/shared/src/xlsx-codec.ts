/**
 * 零外部依赖标准 OOXML (.xlsx) + CSV/TSV 编解码与核价表智能表头映射模块。
 * 同时兼容 Node 20+ 与现代浏览器（使用标准 Web DecompressionStream('deflate-raw')）。
 * 兼容用户既有《Ozon上架核价模板.xlsx》《Ozon商品价格重量清单.xlsx2.xlsx》及扩展导出的任意表头。
 */

const FORMULA_INJECTION_PREFIX = /^[=+\-@\t\r]/u;
const MAX_XLSX_BYTES = 25 * 1024 * 1024;
const MAX_XLSX_ENTRIES = 128;
const MAX_XLSX_EXPANDED_BYTES = 64 * 1024 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, code: string) => {
    const lower = code.toLowerCase();
    if (lower[0] === '#') {
      const cp = lower[1] === 'x' ? parseInt(lower.slice(2), 16) : Number(lower.slice(1));
      if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
        return String.fromCodePoint(cp);
      }
      return '';
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[lower] ?? '';
  });
}

function columnLettersToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

function indexToColumnLetters(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function sanitizeCellString(raw: unknown): string {
  const text = raw === null || raw === undefined ? '' : String(raw);
  if (!text) return '';
  // 保留合法负数，拦截潜在 Excel 公式注入
  if (/^-\d+(?:\.\d+)?$/.test(text.trim())) return text.trim();
  return FORMULA_INJECTION_PREFIX.test(text) ? `'${text}` : text;
}

async function inflateRawBytes(data: Uint8Array, expectedLen: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前运行环境不支持 deflate-raw 解压');
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > Math.max(expectedLen, MAX_XLSX_EXPANDED_BYTES)) {
        throw new Error('XLSX 解压体积超出安全上限');
      }
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export interface ParsedSheet {
  name: string;
  rows: string[][];
}

export async function parseXlsxWorkbook(bytes: Uint8Array): Promise<ParsedSheet[]> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 22 || bytes.byteLength > MAX_XLSX_BYTES) {
    throw new Error('XLSX 文件大小无效或超出 10MB 限制');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.byteLength - 22;
  const minEocd = Math.max(0, bytes.byteLength - 65557);
  for (; eocd >= minEocd; eocd -= 1) {
    if (view.getUint32(eocd, true) === 0x06054b50) break;
  }
  if (eocd < minEocd || view.getUint32(eocd, true) !== 0x06054b50) {
    throw new Error('不是有效的 XLSX (ZIP) 文件');
  }
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const cdSize = view.getUint32(eocd + 12, true);
  if (count <= 0 || count > MAX_XLSX_ENTRIES || cdOffset + cdSize > eocd) {
    throw new Error('XLSX 目录结构异常');
  }

  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, { method: number; compressed: number; expanded: number; offset: number }>();
  let pos = cdOffset;
  let totalExpanded = 0;
  for (let i = 0; i < count; i += 1) {
    if (pos + 46 > cdOffset + cdSize || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error('XLSX ZIP 条目损坏');
    }
    const method = view.getUint16(pos + 10, true);
    const compressed = view.getUint32(pos + 20, true);
    const expanded = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      throw new Error('XLSX 包含非法路径');
    }
    totalExpanded += expanded;
    if (totalExpanded > MAX_XLSX_EXPANDED_BYTES) {
      throw new Error('XLSX 总解压体积超出安全上限');
    }
    entries.set(name, { method, compressed, expanded, offset: localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }

  async function readEntryText(name: string, optional = false): Promise<string> {
    const entry = entries.get(name);
    if (!entry) {
      if (optional) return '';
      throw new Error(`XLSX 缺少文件: ${name}`);
    }
    if (entry.method !== 0 && entry.method !== 8) {
      throw new Error(`不支持的 ZIP 压缩方式: ${entry.method}`);
    }
    if (entry.offset + 30 > bytes.byteLength || view.getUint32(entry.offset, true) !== 0x04034b50) {
      throw new Error('XLSX 本地文件头损坏');
    }
    const nLen = view.getUint16(entry.offset + 26, true);
    const eLen = view.getUint16(entry.offset + 28, true);
    const start = entry.offset + 30 + nLen + eLen;
    const raw = bytes.subarray(start, start + entry.compressed);
    const data = entry.method === 8 ? await inflateRawBytes(raw, entry.expanded) : raw;
    const xml = decoder.decode(data);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
      throw new Error('XLSX XML 包含不安全实体声明');
    }
    return xml;
  }

  const sharedStringsXml = await readEntryText('xl/sharedStrings.xml', true);
  const sharedStrings: string[] = [];
  if (sharedStringsXml) {
    for (const siMatch of sharedStringsXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const inner = siMatch[1] || '';
      const parts = Array.from(inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (m) => decodeXmlEntities(m[1] || ''));
      sharedStrings.push(parts.join(''));
    }
  }

  const workbookXml = await readEntryText('xl/workbook.xml', true);
  const workbookRelsXml = await readEntryText('xl/_rels/workbook.xml.rels', true);
  const relTargets = new Map<string, string>();
  for (const rMatch of workbookRelsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attrs = rMatch[1] || '';
    const id = attrs.match(/\bId="([^"]*)"/)?.[1];
    const target = attrs.match(/\bTarget="([^"]*)"/)?.[1];
    if (id && target) {
      const normalizedTarget = target.replace(/^\/+/, '').startsWith('xl/')
        ? target.replace(/^\/+/, '')
        : `xl/${target.replace(/^\/+/, '')}`;
      relTargets.set(id, normalizedTarget);
    }
  }

  const resolvedSheets: Array<{ name: string; path: string }> = [];
  for (const sMatch of workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const attrs = sMatch[1] || '';
    const nameMatch = attrs.match(/\bname="([^"]*)"/);
    const ridMatch = attrs.match(/\br:id="([^"]*)"/);
    const pathFromRel = ridMatch?.[1] ? relTargets.get(ridMatch[1]) : undefined;
    if (pathFromRel && entries.has(pathFromRel)) {
      resolvedSheets.push({
        name: nameMatch?.[1] ? decodeXmlEntities(nameMatch[1]) : `Sheet${resolvedSheets.length + 1}`,
        path: pathFromRel,
      });
    }
  }

  if (resolvedSheets.length === 0) {
    const fallbackPaths = [...entries.keys()]
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => Number(a.match(/sheet(\d+)\.xml$/i)?.[1] || 0) - Number(b.match(/sheet(\d+)\.xml$/i)?.[1] || 0));
    fallbackPaths.forEach((p, idx) => resolvedSheets.push({ name: `Sheet${idx + 1}`, path: p }));
  }

  const sheets: ParsedSheet[] = [];
  for (const sheetMeta of resolvedSheets) {
    const xml = await readEntryText(sheetMeta.path);
    const rows: string[][] = [];
    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const rowXml = rowMatch[1] || '';
      const cells: string[] = [];
      // 注意 [^/>]* 禁止跨越自闭合空单元格 <c r="B2" s="1"/> 吞并下一列数据
      for (const cellMatch of rowXml.matchAll(/<c\b([^/>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const cAttrs = cellMatch[1] || '';
        const cBody = cellMatch[2] || '';
        const refMatch = cAttrs.match(/\br="([A-Z]+\d+)"/i);
        const typeMatch = cAttrs.match(/\bt="([^"]*)"/);
        const colIdx = refMatch?.[1] ? columnLettersToIndex(refMatch[1]) : cells.length;
        const cellType = typeMatch?.[1] || '';

        let val = '';
        if (cellType === 'inlineStr') {
          val = Array.from(cBody.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (m) => decodeXmlEntities(m[1] || '')).join('');
        } else {
          const vMatch = cBody.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          const rawV = vMatch?.[1] ?? '';
          if (cellType === 's') {
            const idx = Number(rawV);
            val = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx]! : '';
          } else {
            val = decodeXmlEntities(rawV);
          }
        }
        while (cells.length <= colIdx) cells.push('');
        cells[colIdx] = val.trim();
      }
      if (cells.some((c) => c !== '')) rows.push(cells);
    }
    sheets.push({
      name: sheetMeta.name,
      rows,
    });
  }
  return sheets;
}

export function parseCsvOrTsvText(text: string): string[][] {
  const clean = String(text || '').replace(/^﻿/, '');
  if (!clean.trim()) return [];
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/**
 * 零外部依赖生成标准 OOXML `.xlsx` 二进制 Uint8Array（ZIP STORE 方式，Excel / WPS / Numbers 直接打开）。
 */
export function buildXlsxWorkbookBytes(
  sheets: ReadonlyArray<{ name: string; headers: ReadonlyArray<string>; rows: ReadonlyArray<ReadonlyArray<unknown>> }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const normalizedSheets = sheets.length > 0
    ? sheets
    : [{ name: 'Sheet1', headers: ['数据'], rows: [] }];

  const files: Array<{ name: string; data: Uint8Array }> = [];

  const sheetXml = (headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<unknown>>): string => {
    const allRows: ReadonlyArray<ReadonlyArray<unknown>> = [headers, ...rows];
    const body = allRows.map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = row.map((cell, cIdx) => {
        const ref = `${indexToColumnLetters(cIdx)}${rowNum}`;
        if (typeof cell === 'number' && Number.isFinite(cell) && rIdx > 0) {
          return `<c r="${ref}"><v>${cell}</v></c>`;
        }
        const safe = sanitizeCellString(cell);
        return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(safe)}</t></is></c>`;
      }).join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
  };

  const contentTypesOverrides = normalizedSheets
    .map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');

  files.push({
    name: '[Content_Types].xml',
    data: encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + `${contentTypesOverrides}</Types>`,
    ),
  });

  files.push({
    name: '_rels/.rels',
    data: encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
      + `</Relationships>`,
    ),
  });

  const wbSheetsXml = normalizedSheets.map((s, idx) => {
    const safeName = escapeXml(String(s.name || `Sheet${idx + 1}`).replace(/[\\/*?:[\]]/g, '').slice(0, 31) || `Sheet${idx + 1}`);
    return `<sheet name="${safeName}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`;
  }).join('');

  files.push({
    name: 'xl/workbook.xml',
    data: encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      + `<sheets>${wbSheetsXml}</sheets></workbook>`,
    ),
  });

  const wbRelsXml = normalizedSheets
    .map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`)
    .join('');

  files.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRelsXml}</Relationships>`,
    ),
  });

  normalizedSheets.forEach((s, idx) => {
    files.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: encoder.encode(sheetXml(s.headers, s.rows)),
    });
  });

  // Pack ZIP (method 0 STORE)
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.byteLength;

    const lh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, file.data);

    const ch = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.byteLength + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + 22;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out;
}

export interface NormalizedCostingSpreadsheetRow {
  rowIndex: number;
  ozonUrl: string;
  ozonSku: string;
  ozonTitle: string;
  ozonImage: string;
  ozonPriceRub: number | null;
  ozonPriceCny: number | null;
  weightGrams: number | null;
  commissionPct: number | null;
  purchaseCostCny: number | null;
  supplierQuotePricesCny: number[];
  sourceUrl: string;
  sourcePlatform: string;
  supplierTitle: string;
  salesSchema: string;
}

function parseFlexibleNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const text = String(raw).replace(/[  \s']/g, '');
  const m = text.match(/-?\d[\d.,]*/);
  if (!m) return null;
  let cleaned = m[0]!;
  const comma = cleaned.lastIndexOf(',');
  const dot = cleaned.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    cleaned = comma > dot ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (comma >= 0) {
    const decimals = cleaned.length - comma - 1;
    cleaned = decimals > 0 && decimals <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseWeightToGrams(raw: unknown, headerHint = ''): number | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const n = parseFlexibleNumber(s);
  if (!(n && n > 0)) return null;
  const lowerVal = s.toLowerCase();
  const lowerHdr = headerHint.toLowerCase();
  if (/(?:kg|кг|公斤|千克)/.test(lowerVal) || (!/(?:^|\W)(?:g|克|гр)(?:\W|$)/.test(lowerVal) && /(?:kg|公斤|千克)/.test(lowerHdr))) {
    return Math.round(n * 1000);
  }
  return Math.round(n);
}

function extractSkuFromUrlOrText(url: string, sku: string): string {
  const cleanSku = String(sku || '').replace(/[^\d]/g, '');
  if (cleanSku.length >= 6) return cleanSku;
  const m = String(url || '').match(/(?:-|\/)(\d{6,})\/?(?:[?#]|$)/);
  return m?.[1] || '';
}

function detectPriceCurrency(raw: unknown, header: string): 'RUB' | 'CNY' {
  const s = String(raw ?? '');
  const h = header.toLowerCase();
  if (/[¥￥]|cny|rmb|人民币/.test(s.toLowerCase()) || /cny|rmb|人民币/.test(h)) return 'CNY';
  return 'RUB';
}

function matchHeaderColumn(headers: string[], patterns: RegExp[]): number {
  for (const re of patterns) {
    const idx = headers.findIndex((h) => re.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * 智能表头映射：将任意 .xlsx / .csv 核价表（包括 Ozon上架核价模板、Ozon商品价格重量清单、扩展导出表）
 * 统一解析为标准批量核价输入行。
 */
export function parseCostingSpreadsheetRows(rows: string[][]): {
  headers: string[];
  items: NormalizedCostingSpreadsheetRow[];
} {
  if (!rows.length) return { headers: [], items: [] };
  const headers = rows[0]!.map((h) => String(h || '').trim());

  const colUrl = matchHeaderColumn(headers, [/详情页地址|ozon\s*链接|商品链接|产品地址|ozonUrl|^url$/i]);
  const colSku = matchHeaderColumn(headers, [/^sku$|sku号|ozon\s*sku/i]);
  const colTitle = matchHeaderColumn(headers, [/ozon\s*标题|俄文标题|商品标题|^标题$|title/i]);
  const colImage = matchHeaderColumn(headers, [/缩略图|主图|ozon\s*图|^image/i]);
  const colPriceRub = matchHeaderColumn(headers, [/原ozon价格|ozon\s*售价|当前价\(rub\)|售价\(rub\)|^售价$|ozonPriceRub/i]);
  const colPriceCny = matchHeaderColumn(headers, [/核算售价\(cny\)|售价\(cny\)|ozonPriceCny|估算售价/i]);
  const colWeight1 = matchHeaderColumn(headers, [/爬虫重量|实际重量|重量\(g\)|重量\(kg\)|^重量$|weight/i]);
  const colWeight2 = matchHeaderColumn(headers, [/获取的重量|备用重量/i]);
  const colCommission = matchHeaderColumn(headers, [/佣金比例|佣金率|commission/i]);
  const colPurchase = matchHeaderColumn(headers, [/ai\s*采购价|识别采购价格|可信采购价|采购成本|货源价格|实际价格|purchase|costCny/i]);
  const colSourceUrl = matchHeaderColumn(headers, [/货源链接|1688链接|sourceUrl/i]);
  const colSourcePlatform = matchHeaderColumn(headers, [/货源平台|sourcePlatform/i]);
  const colSourceTitle = matchHeaderColumn(headers, [/货源标题|supplierTitle|sourceTitle/i]);
  const colSalesSchema = matchHeaderColumn(headers, [/发货模式|salesSchema/i]);

  const items: NormalizedCostingSpreadsheetRow[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const ozonUrl = colUrl >= 0 ? String(row[colUrl] || '').trim() : '';
    const rawSku = colSku >= 0 ? String(row[colSku] || '').trim() : '';
    const ozonSku = extractSkuFromUrlOrText(ozonUrl, rawSku);
    const ozonTitle = colTitle >= 0 ? String(row[colTitle] || '').trim() : '';
    const ozonImage = colImage >= 0 ? String(row[colImage] || '').trim() : '';

    // 跳过明显的模板说明行或空行
    if (!ozonUrl && !ozonSku && !ozonTitle) continue;
    if (/模板必填规则|红色表头为必须填写/.test(row.join(' '))) continue;

    let ozonPriceRub: number | null = null;
    let ozonPriceCny: number | null = null;
    if (colPriceRub >= 0 && row[colPriceRub]) {
      const val = parseFlexibleNumber(row[colPriceRub]);
      if (val && val > 0) {
        if (detectPriceCurrency(row[colPriceRub], headers[colPriceRub] || '') === 'CNY') {
          ozonPriceCny = val;
        } else {
          ozonPriceRub = val;
        }
      }
    }
    if (colPriceCny >= 0 && row[colPriceCny]) {
      const val = parseFlexibleNumber(row[colPriceCny]);
      if (val && val > 0) ozonPriceCny = val;
    }

    const weightFrom1 = colWeight1 >= 0 ? parseWeightToGrams(row[colWeight1], headers[colWeight1] || '') : null;
    const weightFrom2 = colWeight2 >= 0 ? parseWeightToGrams(row[colWeight2], headers[colWeight2] || '') : null;
    const weightGrams = weightFrom1 ?? weightFrom2;

    let commissionPct: number | null = null;
    if (colCommission >= 0 && row[colCommission] !== undefined && String(row[colCommission]).trim() !== '') {
      const rawText = String(row[colCommission]).trim();
      const rawComm = parseFlexibleNumber(rawText);
      if (rawComm !== null && rawComm >= 0) {
        const hasPercentSign = rawText.includes('%') || (headers[colCommission] || '').includes('%');
        commissionPct = !hasPercentSign && rawComm > 0 && rawComm < 1
          ? Math.round(rawComm * 1000) / 10
          : Math.round(rawComm * 10) / 10;
      }
    }

    const purchaseCostCny = colPurchase >= 0 ? parseFlexibleNumber(row[colPurchase]) : null;
    const sourceUrl = colSourceUrl >= 0 ? String(row[colSourceUrl] || '').trim() : '';
    const sourcePlatform = colSourcePlatform >= 0 ? String(row[colSourcePlatform] || '').trim().toLowerCase() : (
      /1688\.com/i.test(sourceUrl) ? '1688'
        : /pinduoduo|yangkeduo/i.test(sourceUrl) ? 'pinduoduo'
          : /taobao|tmall/i.test(sourceUrl) ? 'taobao'
            : ''
    );
    const supplierTitle = colSourceTitle >= 0 ? String(row[colSourceTitle] || '').trim() : '';
    const salesSchema = colSalesSchema >= 0 ? String(row[colSalesSchema] || '').trim() : '';

    items.push({
      rowIndex: r + 1,
      ozonUrl: ozonUrl || (ozonSku ? `https://www.ozon.ru/product/${ozonSku}/` : ''),
      ozonSku,
      ozonTitle,
      ozonImage,
      ozonPriceRub,
      ozonPriceCny,
      weightGrams,
      commissionPct,
      purchaseCostCny: purchaseCostCny && purchaseCostCny > 0 ? purchaseCostCny : null,
      supplierQuotePricesCny: [],
      sourceUrl,
      sourcePlatform,
      supplierTitle,
      salesSchema,
    });
  }
  return { headers, items };
}
