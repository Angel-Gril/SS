'use client';

import { useEffect, useState } from 'react';
import {
  Download,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Save,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { runEnrichItemsFromOzon } from './collect-actions';
import type { CollectedItem, EditItemFormData, Shop } from './collect-types';

export function CollectEditImagesDialog({
  item,
  onClose,
  onSaved,
}: {
  item: CollectedItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [text, setText] = useState((item.images || []).join('\n'));
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    const images = text.split('\n').map((u) => u.trim()).filter((u) => u.startsWith('http'));
    const res = await api.put(`/api/collect/${item.id}`, { images });
    setSaving(false);
    if (res.code === 1) {
      toast({ title: '图片已更新' });
      onClose();
      onSaved();
    } else {
      toast({ title: '更新失败', description: res.msg, variant: 'destructive' });
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>编辑商品图片</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">每行一个图片URL，支持 http/https 链接</p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'https://example.com/image1.jpg\nhttps://example.com/image2.jpg'}
            className="w-full h-32 rounded-md border border-input bg-background px-3 py-2 text-sm resize-none font-mono"
          />
          {text.trim() && (
            <div className="flex gap-2 flex-wrap">
              {text.split('\n').filter((u) => u.trim().startsWith('http')).slice(0, 5).map((url, i) => (
                <img
                  key={i}
                  src={url.trim()}
                  alt=""
                  className="h-12 w-12 rounded border object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>取消</Button>
            <Button disabled={saving} onClick={handleSave}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              保存
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectExtFetchDialog({
  open,
  input,
  fetching,
  status,
  results,
  errors,
  onInputChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  input: string;
  fetching: boolean;
  status: string;
  results: any[] | null;
  errors: string[];
  onInputChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>扩展采集（任意商品）</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            通过浏览器扩展采集任意 OZON 商品的完整数据（标题/图片/价格/属性），无需店铺凭证。需要：1) 已安装 SS ERP 扩展 2) 浏览器已打开 ozon.ru 页面
          </p>
          <div className="space-y-2">
            <Label>商品链接 / Product ID（每行一个）</Label>
            <textarea
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder={'https://www.ozon.ru/product/xxx-2515213005/\n2515213005\n每行一个链接或纯数字ID'}
              className="w-full h-32 rounded-md border border-input bg-background px-3 py-2 text-sm font-mono resize-y"
            />
          </div>
          {status && (
            <div className="rounded border bg-slate-50 px-3 py-2 text-xs text-slate-700">
              {status}
            </div>
          )}
          {results && (
            <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm">
              已成功采集 {results.length} 件商品并保存到采集列表
            </div>
          )}
          {errors.length > 0 && (
            <div className="p-3 rounded border bg-red-50 text-red-700 text-xs space-y-1">
              {errors.map((e, i) => <p key={i}>{e}</p>)}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              {results ? '关闭' : '取消'}
            </Button>
            {!results && (
              <Button onClick={onSubmit} disabled={fetching || !input.trim()}>
                {fetching ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Download className="h-4 w-4 mr-1" />}
                {fetching ? '采集中...' : '开始采集'}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectOzonFetchDialog({
  shops,
  input,
  onInputChange,
  onClose,
  onFetched,
}: {
  shops: Shop[];
  input: string;
  onInputChange: (value: string) => void;
  onClose: () => void;
  onFetched: () => void;
}) {
  const [shopId, setShopId] = useState('');
  const [fetching, setFetching] = useState(false);
  const [results, setResults] = useState<any[] | null>(null);

  async function handleSubmit() {
    if (!shopId) { toast({ title: '请选择店铺', variant: 'destructive' }); return; }
    if (!input.trim()) { toast({ title: '请输入商品链接或SKU', variant: 'destructive' }); return; }
    setFetching(true);
    setResults(null);
    const res = await api.post<{ products: any[]; saved: number }>('/api/collect/ozon-fetch', {
      shopId,
      input,
      saveToCollect: true,
    });
    setFetching(false);
    if (res.code === 1 && res.data) {
      setResults(res.data.products);
      toast({ title: res.msg });
      onFetched();
    } else {
      toast({ title: res.msg || '采集失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>OZON 商品采集</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>选择店铺 *</Label>
            <select
              value={shopId}
              onChange={(e) => setShopId(e.target.value)}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">选择OZON店铺</option>
              {shops.filter((s) => s.platform === 'OZON').map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label>商品链接 / SKU / Product ID / Offer ID</Label>
            <textarea
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder={'https://www.ozon.ru/product/xxx-123456\n1502334613\noffer-id-001\n每行一个，支持混合输入'}
              className="w-full h-28 rounded-md border border-input bg-background px-3 py-2 text-sm font-mono resize-y"
            />
            <p className="text-xs text-muted-foreground">支持 OZON 商品链接、纯数字(product_id)、或 offer_id，每行一个</p>
          </div>

          {results && results.length > 0 && (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              <p className="text-sm font-medium text-emerald-700">已采集 {results.length} 件商品:</p>
              {results.map((p) => (
                <div key={p.id} className="flex items-center gap-3 p-2 rounded border bg-muted/30">
                  {p.images?.[0] ? (
                    <img src={p.images[0]} alt="" className="h-10 w-10 rounded border object-cover shrink-0" />
                  ) : (
                    <div className="h-10 w-10 rounded border bg-muted flex items-center justify-center shrink-0">
                      <ShoppingCart className="h-4 w-4 opacity-30" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium line-clamp-1">{p.name}</p>
                    <p className="text-xs text-muted-foreground">ID: {p.id} | {p.currency_code} {p.price}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {results && results.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-2">未找到商品数据</p>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              {results ? '关闭' : '取消'}
            </Button>
            {!results && (
              <Button onClick={handleSubmit} disabled={fetching || !shopId || !input.trim()}>
                {fetching ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Download className="h-4 w-4 mr-1" />}
                采集
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectEnrichDialog({
  shops,
  selectedItems,
  onClose,
  onCompleted,
}: {
  shops: Shop[];
  selectedItems: CollectedItem[];
  onClose: () => void;
  onCompleted: () => void;
}) {
  const [shopId, setShopId] = useState('');
  const [enriching, setEnriching] = useState(false);

  async function handleSubmit() {
    if (!selectedItems.length) { toast({ title: '请先选择商品', variant: 'destructive' }); return; }
    setEnriching(true);
    const result = await runEnrichItemsFromOzon(selectedItems);
    setEnriching(false);
    if (!result.ok) {
      toast({ title: result.error || '扩展补全失败', variant: 'destructive' });
      return;
    }
    toast({ title: `已通过扩展补全 ${result.enriched} 件商品` });
    onClose();
    onCompleted();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" />从OZON补全商品信息
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            选择来源 OZON 店铺，系统将自动调用 OZON API 拉取选中商品的图片、名称、价格等完整信息。
          </p>
          <div className="space-y-2">
            <Label>来源店铺 *</Label>
            <select
              value={shopId}
              onChange={(e) => setShopId(e.target.value)}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">选择OZON店铺</option>
              {shops.filter((s) => s.platform === 'OZON').map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <p className="text-xs text-muted-foreground">
            将补全 {selectedItems.length} 件商品（仅对 SKU 为纯数字 product_id 的商品有效）
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>取消</Button>
            <Button onClick={handleSubmit} disabled={enriching || !shopId}>
              {enriching ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Sparkles className="h-4 w-4 mr-1" />}
              开始补全
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectEditItemDialog({
  item,
  onClose,
  onSaved,
}: {
  item: CollectedItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<EditItemFormData>({
    title: item.title,
    publishTitle: item.metadata?.publishTitleRu || '',
    publishOfferId: item.metadata?.publishOfferId || '',
    sku: item.sku || '',
    purchasePrice: item.purchasePrice || '',
    currency: item.currency || 'CNY',
    sourceUrl: item.sourceUrl || '',
    notes: item.notes || '',
  });
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    const body: Record<string, unknown> = {
      title: data.title,
      publishTitle: data.publishTitle,
      publishOfferId: data.publishOfferId,
      sku: data.sku,
      currency: data.currency,
      sourceUrl: data.sourceUrl,
      notes: data.notes,
    };
    if (data.purchasePrice && !isNaN(parseFloat(data.purchasePrice))) {
      body.purchasePrice = parseFloat(data.purchasePrice);
    }
    const res = await api.put(`/api/collect/${item.id}`, body);
    setSaving(false);
    if (res.code === 1) {
      toast({ title: '已保存' });
      onClose();
      onSaved();
    } else {
      toast({ title: res.msg || '保存失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>编辑商品信息</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">商品标题</Label>
            <Input value={data.title} onChange={(e) => setData({ ...data, title: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">上架标题（俄文，发送给 OZON）</Label>
            <Input
              value={data.publishTitle}
              onChange={(e) => setData({ ...data, publishTitle: e.target.value })}
              placeholder="Оригинальное русское название товара"
            />
            <p className="text-[11px] text-muted-foreground">商品标题可中文展示；上架标题不能含中文，否则后端会阻止上架。</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">SKU</Label>
              <Input value={data.sku} onChange={(e) => setData({ ...data, sku: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">货币</Label>
              <Input value="CNY（人民币）" disabled className="bg-muted text-muted-foreground" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs flex items-center gap-1">
              <KeyRound className="h-3.5 w-3.5" />
              上架货号 offer_id
            </Label>
            <Input
              value={data.publishOfferId}
              onChange={(e) => setData({ ...data, publishOfferId: e.target.value })}
              placeholder="留空则上架时自动随机或追加后缀"
              className="font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              源 SKU 用于采集定位；offer_id 是发布到 OZON 的货号，可手动覆盖。
            </p>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">采购价</Label>
            <Input
              type="number"
              value={data.purchasePrice}
              onChange={(e) => setData({ ...data, purchasePrice: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">商品链接</Label>
            <Input
              value={data.sourceUrl}
              onChange={(e) => setData({ ...data, sourceUrl: e.target.value })}
              placeholder="https://..."
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">备注</Label>
            <textarea
              value={data.notes}
              onChange={(e) => setData({ ...data, notes: e.target.value })}
              className="w-full min-h-[80px] rounded-md border border-input bg-background px-3 py-2 text-sm resize-y"
              maxLength={2000}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>取消</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Save className="h-4 w-4 mr-1" />}
              保存
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectWatermarkDialog({
  selectedIds,
  shops,
  onClose,
  onCompleted,
}: {
  selectedIds: string[];
  shops: Shop[];
  onClose: () => void;
  onCompleted: () => void;
}) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [wmType, setWmType] = useState<'text' | 'image'>('text');
  const [wmText, setWmText] = useState('SS ERP');
  const [wmImageUrl, setWmImageUrl] = useState('');
  const [wmPosition, setWmPosition] = useState<'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'center' | 'tile'>('bottom-right');
  const [wmOpacity, setWmOpacity] = useState('50');
  const [wmFontColor, setWmFontColor] = useState('#ffffff');
  const [wmFontSize, setWmFontSize] = useState('');
  const [wmScale, setWmScale] = useState('25');
  const [watermarking, setWatermarking] = useState(false);

  useEffect(() => {
    api.get<any[]>('/api/watermark-templates').then((res) => {
      if (res.code === 1 && res.data) setTemplates(res.data);
    });
  }, []);

  function applyTemplate(templateId: string) {
    setSelectedTemplate(templateId);
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setWmType(tpl.type);
    setWmText(tpl.text || '');
    setWmImageUrl(tpl.imageUrl || '');
    setWmPosition(tpl.position);
    setWmOpacity(String(tpl.opacity));
    if (tpl.fontColor) setWmFontColor(tpl.fontColor);
    if (tpl.fontSize) setWmFontSize(String(tpl.fontSize));
    if (tpl.scale) setWmScale(String(tpl.scale));
  }

  async function handleSubmit() {
    if (!selectedIds.length) { toast({ title: '请先选择商品', variant: 'destructive' }); return; }
    setWatermarking(true);
    const res = await api.post('/api/collect/watermark', {
      ids: selectedIds,
      type: wmType,
      text: wmText,
      imageUrl: wmImageUrl || undefined,
      position: wmPosition,
      opacity: Number(wmOpacity) || 50,
      fontColor: wmFontColor,
      fontSize: wmFontSize ? Number(wmFontSize) : undefined,
      scale: wmScale ? Number(wmScale) : undefined,
    });
    setWatermarking(false);
    if (res.code === 1) {
      toast({ title: res.msg });
      onClose();
      onCompleted();
    } else {
      toast({ title: res.msg || '水印处理失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>批量打水印</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="text-xs text-muted-foreground">将对已选 {selectedIds.length} 件商品的图片添加水印</div>
          {templates.length > 0 && (
            <div>
              <Label>从模板选择</Label>
              <select
                value={selectedTemplate}
                onChange={(e) => applyTemplate(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm mt-1"
              >
                <option value="">— 自定义配置 —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}{t.isDefault ? ' (默认)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground mt-1">
                在 <a href="/image-processing" className="text-primary underline" target="_blank" rel="noreferrer">图片处理</a> 页面管理模板
              </p>
            </div>
          )}
          <div>
            <Label>水印类型</Label>
            <select
              value={wmType}
              onChange={(e) => setWmType(e.target.value as 'text' | 'image')}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm mt-1"
            >
              <option value="text">文字水印</option>
              <option value="image">图片水印</option>
            </select>
          </div>
          {wmType === 'text' && (
            <div>
              <Label>水印文字</Label>
              <Input value={wmText} onChange={(e) => setWmText(e.target.value)} placeholder="输入水印文字（支持中俄文）" className="mt-1" />
              <button
                type="button"
                onClick={() => { const shop = shops[0]; if (shop) setWmText(shop.name); }}
                className="text-[11px] text-primary mt-1 hover:underline"
              >
                使用店铺名作为水印
              </button>
            </div>
          )}
          {wmType === 'image' && (
            <div>
              <Label>水印图片 URL</Label>
              <Input value={wmImageUrl} onChange={(e) => setWmImageUrl(e.target.value)} placeholder="https://..." className="mt-1" />
            </div>
          )}
          <div>
            <Label>位置</Label>
            <select
              value={wmPosition}
              onChange={(e) => setWmPosition(e.target.value as any)}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm mt-1"
            >
              <option value="bottom-right">右下角</option>
              <option value="bottom-left">左下角</option>
              <option value="top-right">右上角</option>
              <option value="top-left">左上角</option>
              <option value="center">居中</option>
              <option value="tile">平铺</option>
            </select>
          </div>
          {wmType === 'text' && (
            <>
              <div>
                <Label>字体颜色</Label>
                <div className="flex gap-2 mt-1">
                  <input type="color" value={wmFontColor} onChange={(e) => setWmFontColor(e.target.value)} className="h-9 w-14 rounded border border-input" />
                  <Input value={wmFontColor} onChange={(e) => setWmFontColor(e.target.value)} className="flex-1" />
                </div>
              </div>
              <div>
                <Label>字号 (留空自动)</Label>
                <Input type="number" value={wmFontSize} onChange={(e) => setWmFontSize(e.target.value)} placeholder="自动" className="mt-1" />
              </div>
            </>
          )}
          {wmType === 'image' && (
            <div>
              <Label>水印图占比 ({wmScale}%)</Label>
              <input type="range" min="5" max="80" value={wmScale} onChange={(e) => setWmScale(e.target.value)} className="w-full mt-1" />
            </div>
          )}
          <div>
            <Label>透明度 ({wmOpacity}%)</Label>
            <input type="range" min="10" max="100" value={wmOpacity} onChange={(e) => setWmOpacity(e.target.value)} className="w-full mt-1" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>取消</Button>
            <Button onClick={handleSubmit} disabled={watermarking}>
              {watermarking ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <ImageIcon className="h-4 w-4 mr-1" />}
              开始处理
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
