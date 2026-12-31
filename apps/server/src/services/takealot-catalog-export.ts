import type { TakealotCatalogOffer } from 'shared/takealot';

function cell(value: string | number | null | undefined, preserveDigits = false) {
  const text = String(value ?? '');
  // Spreadsheet programs can ignore whitespace or normalize full-width operators.
  const unsafe = /^[\s\u200b-\u200f\u202a-\u202e\u2060-\u206f]*[=+\-@＝＋－＠]/u.test(text)
    || /^[\t\r\n]/u.test(text)
    || (preserveDigits && /^\d+$/u.test(text));
  return '"' + (unsafe ? "'" : '') + text.replaceAll('"', '""') + '"';
}

export function exportTakealotCatalog(sellerId: number, items: TakealotCatalogOffer[]) {
  const headers = [
    'seller_id', 'offer_id', 'tsin_id', 'sku', 'barcode', 'title', 'status',
    'selling_price_zar', 'rrp_zar', 'updated_at', 'seller_warehouse_stock', 'takealot_warehouse_stock',
  ];
  const rows = items.map(row => [
    cell(sellerId), cell(row.offer_id), cell(row.tsin_id), cell(row.sku, true), cell(row.barcode, true),
    cell(row.title), cell(row.status), cell(row.selling_price), cell(row.rrp), cell(row.updated_at),
    cell(row.seller_warehouse_stock == null ? null : JSON.stringify(row.seller_warehouse_stock)),
    cell(row.takealot_warehouse_stock == null ? null : JSON.stringify(row.takealot_warehouse_stock)),
  ].join(','));
  return [headers.map(name => cell(name)).join(','), ...rows].join('\r\n');
}
