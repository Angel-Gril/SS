import { useState } from 'react';
import type { NoonResults } from 'shared/noon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type QueryResult = {
  [K in keyof NoonResults]: { action: K; data: NoonResults[K] }
}[keyof NoonResults];

const regions: Record<string, string> = { ae: '阿联酋', sa: '沙特阿拉伯', eg: '埃及' };
const qc: Record<string, string> = {
  QC_STATUS_APPROVED: '审核通过', QC_STATUS_REJECTED: '审核驳回',
  QC_STATUS_PENDING: '待审核', QC_STATUS_NOT_ELIGIBLE: '尚未满足送审条件',
};

export function Categories({ codes, select }: { codes: string[]; select: (code: string) => void }) {
  const [search, setSearch] = useState('');
  const filtered = codes.filter(code => code.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="space-y-3">
    <Input type="search" aria-label="搜索目录" className="max-w-sm" value={search}
      onChange={e => setSearch(e.target.value)} placeholder="输入类目关键词" />
    <p className="text-xs text-muted-foreground">共 {filtered.length} 个匹配类目，最多列出前 50 个。点击代码填入查询条件。</p>
    <div className="grid gap-2 md:grid-cols-2">
      {filtered.slice(0, 50).map(code => <Button key={code} variant="outline" className="h-auto justify-start whitespace-normal text-left" onClick={() => select(code)}>{code}</Button>)}
    </div>
  </div>;
}

export function ReadResults({ result, chooseCategory }: { result: QueryResult; chooseCategory: (code: string) => void }) {
  const empty = <p className="text-muted-foreground">当前查询未返回记录。</p>;
  switch (result.action) {
    case 'test':
      return <p className="text-emerald-700 dark:text-emerald-300">连接成功，已核对服务账号身份。具体业务权限请分别查询。</p>;
    case 'offer': {
      const { title, brand, sku, partner_sku, offers } = result.data;
      return <>
        <div><h3 className="font-semibold">{title}</h3><p className="mt-1 text-xs text-muted-foreground">{brand} · 卖家 SKU {partner_sku} · Noon SKU {sku}</p></div>
        {offers.length === 0 && empty}
        <div className="grid gap-3 lg:grid-cols-2">
          {offers.map((offer, i) => <section key={i} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold">{regions[offer.country_code.toLowerCase()] ?? offer.country_code} · {offer.business_model}</h4>
              <Badge variant={offer.live_status ? 'success' : 'warning'}>{offer.live_status ? '在售' : '未在售'}</Badge>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><span className="text-xs text-muted-foreground">售价</span>
                <p className="mt-1 font-medium tabular-nums">{offer.price ? offer.price.currency + ' ' + offer.price.amount : '未设价'}</p></div>
              <div><span className="text-xs text-muted-foreground">可售净库存</span><p className="mt-1">{offer.active_net_stock}</p></div>
              <div><span className="text-xs text-muted-foreground">报价状态</span><p className="mt-1">{offer.is_active ? '已启用' : '未启用'}</p></div>
            </div>
            {offer.offer_issues.map((issue, k) => <p key={k} className="text-xs leading-5 text-amber-800 dark:text-amber-300">
              {[issue.reason, issue.subreason, issue.description].filter(Boolean).join(' · ')}</p>)}
          </section>)}
        </div>
      </>;
    }
    case 'transferPrice': {
      const price = result.data;
      return <div className="space-y-3">
        <h3 className="font-semibold">Global · {price.partner_sku}</h3>
        <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
          <div><p className="mb-1 text-xs text-muted-foreground">美元供货价</p>
            <strong>{price.transfer_price_usd == null ? '未返回' : 'USD ' + price.transfer_price_usd}</strong></div>
          <div><p className="mb-1 text-xs text-muted-foreground">建议零售价</p>
            {price.msrp_usd == null ? '未返回' : 'USD ' + price.msrp_usd}</div>
          <div><p className="mb-1 text-xs text-muted-foreground">定价状态</p>
            {price.is_active == null ? '未知' : price.is_active ? '已启用' : '未启用'}</div>
        </div>
      </div>;
    }
    case 'content':
      return <>
        <h3 className="font-semibold">父商品 {result.data.sku_parent}</h3>
        {!result.data.statuses.length && empty}
        {result.data.statuses.map((item, i) => <section className="space-y-2 rounded-md border p-3" key={i}>
          <div className="flex flex-wrap items-center gap-3">
            <strong>{item.language === 'LANGUAGE_EN' ? '英语' : item.language === 'LANGUAGE_AR' ? '阿拉伯语' : item.language}</strong>
            <Badge variant={item.qc.status === 'QC_STATUS_APPROVED' ? 'success' : 'warning'}>{qc[item.qc.status] ?? item.qc.status}</Badge>
            <span>完整度 {item.content.completeness || '未知'}</span>
          </div>
          {!!item.content.missing_attributes.length && <p>缺少属性 · {item.content.missing_attributes.join('、')}</p>}
          {!!item.content.invalid_attributes.length && <p>无效属性 · {item.content.invalid_attributes.join('、')}</p>}
          {!!item.qc.rejection_reasons.length && <p>驳回原因 · {item.qc.rejection_reasons.join('、')}</p>}
          {item.qc.comment && <p>{item.qc.comment}</p>}
          {item.errors.map((e, k) => <p key={k}>{e.code} · {e.message}</p>)}
        </section>)}
        <div className="space-y-1 text-xs text-muted-foreground">{result.data.images.map((img, i) =>
          <p key={i}>图片 {img.sort} · {img.review_status} · {img.visibility} {img.issues.map(e => e.message).join('、')}</p>)}</div>
      </>;
    case 'categories':
      return <Categories codes={result.data.categories} select={chooseCategory} />;
    case 'attributeSchema':
      return null;
    case 'requirements':
      return <>
        <p>{result.data.total} 项属性，{result.data.required.length} 项必填</p>
        {!result.data.total && empty}
        {result.data.required.map(a => <section key={a.attribute_code} className="space-y-1 border-t pt-3">
          <h3 className="font-medium">{a.attribute_code} · {a.attribute_type.replace('ATTRIBUTE_TYPE_', '')}</h3>
          <p className="text-xs text-muted-foreground">{a.is_localizable ? '按语言填写' : '跨语言共用'} · {a.is_multivalued ? '多值' : '单值'}
            {a.min_characters != null && ' · 最少 ' + a.min_characters + ' 字符'}
            {a.max_characters != null && ' · 最多 ' + a.max_characters + ' 字符'}</p>
          {!!a.attribute_metric_units.length && <p>单位 · {a.attribute_metric_units.join(' / ')}</p>}
          {!!a.attribute_options.length && <details><summary className="cursor-pointer">可选值（{a.attribute_options.length}）</summary>{a.attribute_options.join(' / ')}</details>}
        </section>)}
      </>;
    case 'stock':
      return <div><p className="text-muted-foreground">{result.data.warehouse_code} · {result.data.partner_sku}</p>
        <h3 className="mt-1 text-lg font-semibold">仓库库存 {result.data.qty}</h3>
        {result.data.stock_updated_at && <p className="mt-1 text-xs">平台更新时间 {result.data.stock_updated_at}</p>}</div>;
    case 'warehouses':
      return result.data.warehouses.length ? <ul className="divide-y">{result.data.warehouses.map((row, i) =>
        <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={i}>
          <div><strong>{row.display_name || row.warehouse_code}</strong>
            <p className="mt-1 text-xs text-muted-foreground">{row.warehouse_code} · {row.fulfillment_system_code}</p></div>
          <Badge variant={row.is_active ? 'success' : 'secondary'}>{row.is_active ? '已启用' : '未启用'}</Badge>
        </li>)}</ul> : empty;
    case 'orders':
      return result.data.orders.length ? <ul className="divide-y">{result.data.orders.map((order, i) =>
        <li className="space-y-2 py-3" key={i}>
          <h3 className="font-semibold">FBPI {order.fbpi_order_nr} · {order.mp_code} {order.mp_order_nr}</h3>
          <p className="text-xs text-muted-foreground">{order.warehouse_code} · {order.mp_country_code} · {order.order_created_at}</p>
          {order.items.map((row, j) => <div key={j} className="grid gap-2 rounded-md bg-muted/50 p-2 text-xs sm:grid-cols-4">
            <strong>{row.partner_sku}</strong>
            <span>平台 · {row.mp_status.replace('MP_ITEM_STATUS_', '')}</span>
            <span>履约 · {row.integration_status.replace('INTEGRATION_ITEM_STATUS_', '')}</span>
            <span>配送 · {row.delivery_status.replace('DELIVERY_STATUS_', '')}</span>
          </div>)}
        </li>)}</ul> : empty;
  }
}
