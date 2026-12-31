
'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, Database, Import, List, Plus } from 'lucide-react';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { CatalogEditor } from '@/components/catalog-workspace/catalog-editor';
import { CatalogImporter } from '@/components/catalog-workspace/catalog-importer';
import { CatalogPicker } from '@/components/catalog-workspace/catalog-picker';
import { Button } from '@/components/ui/button';
import { listingLink } from '@/components/takealot/listing-selection';
import { Card } from '@/components/ui/card';

type View = 'list' | 'manual' | 'import' | 'edit';
export default function ProductLibraryPage() {
  const [view, setView] = useState<View>('list');
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [notice, setNotice] = useState('');
  const open = (next: View) => { setNotice(''); setView(next); };
  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Database className="h-5 w-5 text-primary" />商品库</h1>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">一处维护商品事实。选择平台和销售站点，再准备刊登资料。</p>
      </div>
      <Button asChild variant="outline"><Link href="/takealot/products">Takealot 商品同步 <ArrowUpRight className="h-4 w-4" /></Link></Button>
    </header>
    <nav aria-label="商品库操作" className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
      <Button variant={view === 'list' ? 'secondary' : 'ghost'} aria-pressed={view === 'list'} size="sm" onClick={() => open('list')}><List className="h-4 w-4" />我的商品</Button>
      <Button variant={view === 'import' ? 'secondary' : 'ghost'} aria-pressed={view === 'import'} size="sm" onClick={() => open('import')}><Import className="h-4 w-4" />导入资料</Button>
      <Button variant={view === 'manual' ? 'secondary' : 'ghost'} aria-pressed={view === 'manual'} size="sm" onClick={() => open('manual')}><Plus className="h-4 w-4" />手工建档</Button>
    </nav>
    {notice && <div role="status" className="rounded-lg border bg-accent px-4 py-3 text-sm text-accent-foreground">{notice}</div>}
    {view === 'list' && <Card className="min-w-0 space-y-4 p-4 sm:p-6">
      <h2 className="font-semibold">我的商品</h2>
      <CatalogPicker label="编辑" choose={item => { setProduct(item); open('edit'); }}
        secondaryAction={item => {
          const href = listingLink(item);
          return href && <Button asChild variant="outline" size="sm">
            <Link href={href} prefetch={false} aria-label={'用于 Takealot 刊登 ' + item.title}>
              用于 Takealot 刊登<ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </Link>
          </Button>;
        }} />
    </Card>}
    {view === 'import' && <CatalogImporter imported={(value, message) => { setProduct(value); setView('edit'); setNotice(message); }} />}
    {(view === 'manual' || view === 'edit') && <CatalogEditor key={view === 'manual' ? 'manual' : product?.id}
      product={view === 'manual' ? null : product} cancel={() => open('list')}
      saved={item => { setProduct(item); setNotice('已保存 ' + item.title); setView('list'); }} />}
  </div>;
}
