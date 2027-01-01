'use client';

import { useState } from 'react';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { CatalogPicker } from '@/components/catalog-workspace/catalog-picker';
import { Field, selectInput } from '@/components/catalog-workspace/fields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDate } from '@/lib/utils';
import { linkRights, managedLinkRequest, type ManagedLinkIntent, type ManagedRecord } from './managed-market-model';

type LinkDialogProps = {
  owner: string;
  record: ManagedRecord;
  rowKey: string;
  close(): void;
  accountChanged(): void;
  submit(selection: ManagedLinkIntent): void;
};

export function ManagedLinkDialog({ owner, record, rowKey, close, accountChanged, submit }: LinkDialogProps) {
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [variantKey, setVariantKey] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const { connection, latestRunId: runId, lastRead } = record;
  const { link, canLink, canUnlink } = linkRights(record, rowKey, false);
  if (!runId || !lastRead || (!canLink && !canUnlink)) return null;
  const variant = product?.variants.find(entry => entry.key === variantKey);
  const identity = { connectionId: connection.id, revision: connection.revision, runId, rowKey, confirmed: true as const };
  const choice: ManagedLinkIntent | null = link
    ? { ...identity, operation: 'unlink', linkId: link.id }
    : product && (product.variants.length === 0 || variant) ? {
      ...identity, operation: 'link',
      product: { id: product.id, revision: product.revision, variants: product.variants.map(({ key }) => ({ key })) },
      variantKey,
    } : null;
  const allowed = choice && confirmed && managedLinkRequest(record, choice);
  function select(item: CatalogProduct | null) {
    setProduct(item);
    setVariantKey(null);
    setConfirmed(false);
  }
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] min-w-0 max-w-xl overflow-y-auto rounded-lg bg-card p-4 sm:p-6">
      <DialogHeader className="min-w-0 pr-5">
        <DialogTitle>{link ? '解除商品库关联' : '关联商品库'}</DialogTitle>
        <DialogDescription className="text-left leading-6">
          {link ? '只解除当前快照行和商品的对应关系，保留商品资料与平台原记录。'
            : '手动选择对应的 ERP 商品及规格。关联不会复制售价和库存，也不会写入平台。'}
        </DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-1 rounded-md bg-muted p-3 text-sm [overflow-wrap:anywhere]">
        <p className="font-medium">{connection.name} · {rowKey}</p>
        <p className="text-muted-foreground">{connection.scope}</p>
        <p className="text-xs leading-5 text-muted-foreground">连接版本 {connection.revision} · 快照 {formatDate(lastRead.at)}</p>
      </div>
      {link ? <div className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
        <p className="font-medium">{link.productTitle}</p>
        <p className="text-muted-foreground">{link.variantLabel || (link.variantKey ? '原规格需核对' : '单规格')} · 关联版本 {link.productRevision}</p>
        {link.changed && <p className="text-destructive">关联的商品或规格已变化，请核对后再解除。</p>}
      </div> : product ? <div className="min-w-0 space-y-3 text-sm [overflow-wrap:anywhere]">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">{product.title}</p>
          <p className="text-xs text-muted-foreground">{[product.internalSku, '商品版本 ' + product.revision].filter(Boolean).join(' · ')}</p>
        </div>
        {product.variants.length ? <Field title="选择商品规格">
          <select className={selectInput} value={variantKey ?? ''} onChange={event => {
            setVariantKey(event.target.value || null);
            setConfirmed(false);
          }}>
            <option value="">请选择规格</option>
            {product.variants.map(item => <option key={item.key} value={item.key}>{item.label}{item.internalSku ? ' · ' + item.internalSku : ''}</option>)}
          </select>
        </Field> : <p className="text-muted-foreground">单规格商品</p>}
        {variant && <p className="text-xs text-muted-foreground">{variant.options.map(item => item.name + ' ' + item.value).join(' · ')}</p>}
        <Button type="button" variant="outline" size="sm" onClick={() => select(null)}>重新选择商品</Button>
      </div> : <CatalogPicker ownerId={owner} onAccountChange={accountChanged} choose={select} label="选择商品" />}
      {(link || product) && <label className="flex items-start gap-2 text-sm leading-6">
        <input type="checkbox" className="mt-1" disabled={!choice} checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        我已核对店铺、平台行标识与商品规格
      </label>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={close}>取消</Button>
        <Button type="button" variant={link ? 'destructive' : 'default'} disabled={!allowed} onClick={() => {
          if (choice && allowed) submit(choice);
        }}>{link ? '确认解除' : '确认关联'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
