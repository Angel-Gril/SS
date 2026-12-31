
'use client';

import { Plus, Trash2 } from 'lucide-react';
import { emptyPackage, type CatalogVariant } from 'shared/catalog-workspace';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, MeasureFields } from './fields';

export function CatalogVariantEditor({ variants, change, importedCount = 0 }: {
  variants: CatalogVariant[]; change: (variants: CatalogVariant[]) => void; importedCount?: number;
}) {
  const edit = (index: number, value: CatalogVariant) => change(variants.map((row, i) => i === index ? value : row));
  return <div className="min-w-0 space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="text-sm font-semibold">商品规格</h3>
      <Badge variant="secondary">{variants.length} / 20</Badge>
    </div>
    <p className="text-xs leading-5 text-muted-foreground">
      编辑原始颜色、尺码或材质等事实，并分别给规格分配内部 SKU。未确认的尺寸和重量可留空。平台卖家货号另行维护。
    </p>
    {importedCount > 0 && <p className="text-xs text-muted-foreground">来源显示 {importedCount} 个规格。页面最多导入 20 个具备规格值的候选，请对照原资料核对。</p>}
    {variants.map((row, index) => <details key={row.key} className="min-w-0 space-y-3 rounded-md border bg-muted/30 p-3">
      <summary className="cursor-pointer break-words text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">
        规格 {index + 1} · {row.label || '未命名'}
      </summary>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field title={'规格名称 ' + (index + 1)}><Input required maxLength={200} value={row.label} onChange={e => edit(index, { ...row, label: e.target.value })}/></Field>
        <Field title={'规格内部 SKU ' + (index + 1)}><Input maxLength={120} value={row.internalSku} onChange={e => edit(index, { ...row, internalSku: e.target.value })}/></Field>
      </div>
      {row.options.map((option, oi) => {
        const patchOption = (next: typeof option) => edit(index, { ...row, options: row.options.map((entry, i) => i === oi ? next : entry) });
        return <div key={oi} className="grid min-w-0 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Field title={'属性名称 ' + (oi + 1)}><Input required maxLength={50} value={option.name} onChange={e => patchOption({ ...option, name: e.target.value })}/></Field>
          <Field title={'属性值 ' + (oi + 1)}><Input required maxLength={100} value={option.value} onChange={e => patchOption({ ...option, value: e.target.value })}/></Field>
          <Button type="button" variant="ghost" size="icon" aria-label={'移除属性 ' + (oi + 1)}
            onClick={() => edit(index, { ...row, options: row.options.filter((_, i) => i !== oi) })}><Trash2 className="h-4 w-4" /></Button>
        </div>;
      })}
      <MeasureFields group={'规格 ' + (index + 1)} value={row.packaging} change={packaging => edit(index, { ...row, packaging })}/>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={row.options.length >= 12} onClick={() => edit(index, { ...row, options: [...row.options, { name: '', value: '' }] })}>
          <Plus className="h-4 w-4" />添加规格属性
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => change(variants.filter((_, i) => i !== index))}>移除规格</Button>
      </div>
    </details>)}
    <Button variant="outline" size="sm" type="button" disabled={variants.length >= 20} onClick={() => {
      const key = 'local-' + (globalThis.crypto.randomUUID?.() || Date.now() + '-' + String(Math.random()).slice(2));
      change([...variants, { key, label: '规格 ' + (variants.length + 1), internalSku: '', options: [], packaging: emptyPackage }]);
    }}><Plus className="h-4 w-4" />添加商品规格</Button>
  </div>;
}
