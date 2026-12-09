'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ImageIcon,
  ImageOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { api, apiUrl } from '@/lib/api';
import { getOzonAttrName } from '@/lib/ozon-attr-names';
import { formatOrderAmount } from '@/lib/utils';
import { StatusBadge } from './product-badges';
import { getDisplaySku, type OzonWarehouse } from './product-types';

export function ProductPreviewDialog({
  productId,
  onClose,
  onEdit,
}: {
  productId: string | null;
  onClose: () => void;
  onEdit: (id: string) => void;
}) {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!productId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    api.get(`/api/products/${productId}/detail`).then((res: any) => {
      if (res.code === 1 && res.data) setDetail(res.data);
      setLoading(false);
    });
  }, [productId]);

  return (
    <Dialog open={!!productId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="sr-only">商品预览</DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : detail ? (
          <div className="space-y-4">
            <div className="flex gap-4 items-start">
              {detail.images?.[0] ? (
                <img
                  src={detail.images[0]}
                  alt=""
                  className="h-24 w-24 rounded-md border object-cover shrink-0"
                />
              ) : (
                <div className="h-24 w-24 rounded-md border bg-muted flex items-center justify-center shrink-0">
                  <ImageOff className="h-8 w-8 text-muted-foreground" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h3 className="font-medium text-base leading-tight">{detail.title}</h3>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary">{detail.platform}</Badge>
                  <span>{detail.shopName}</span>
                  <StatusBadge status={detail.status} visibility={detail.visibility} />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm border rounded-md p-3 bg-muted/30">
              <div>
                <span className="text-muted-foreground text-xs">价格</span>
                <p className="font-medium">{detail.price ? `${detail.price} ${detail.currency}` : '—'}</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">库存</span>
                <p className="font-medium">{detail.stock ?? 0}</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">SKU</span>
                <p className="font-mono text-xs">{getDisplaySku(detail) || '待生成'}</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Offer ID</span>
                <p className="font-mono text-xs">{detail.offerId || '—'}</p>
              </div>
            </div>

            {detail.platformData && (
              <div className="border rounded-md p-3 bg-muted/20 space-y-2">
                <span className="text-xs font-medium text-muted-foreground">平台实时数据</span>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                  <div>
                    <span className="text-muted-foreground text-xs">实时价格</span>
                    <p className="font-medium">
                      {detail.platformData.price} {detail.platformData.currency_code}
                    </p>
                    {detail.platformData.old_price && detail.platformData.old_price !== '0.000000' && (
                      <p className="text-xs text-muted-foreground line-through">
                        {detail.platformData.old_price}
                      </p>
                    )}
                  </div>
                  <div>
                    <span className="text-muted-foreground text-xs">平台状态</span>
                    <p className="font-medium">
                      {detail.platformData.statuses?.status_name || detail.platformData.statuses?.status || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground text-xs">审核状态</span>
                    <p className="font-medium">{detail.platformData.statuses?.moderate_status || '—'}</p>
                  </div>
                  {detail.platformData.stocks?.stocks && detail.platformData.stocks.stocks.length > 0 && (
                    <div className="col-span-full">
                      <span className="text-muted-foreground text-xs">库存明细</span>
                      <div className="flex flex-wrap gap-3 mt-1">
                        {detail.platformData.stocks.stocks.map((s: any, i: number) => (
                          <span key={i} className="text-xs border rounded px-2 py-0.5">
                            {s.source === 'fbo' ? 'FBO' : s.source === 'fbs' ? 'FBS' : s.source}: 现有{' '}
                            {s.present} / 预留 {s.reserved}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground text-xs">创建时间</span>
                    <p className="text-xs">
                      {detail.platformData.created_at
                        ? new Date(detail.platformData.created_at).toLocaleDateString('zh-CN')
                        : '—'}
                    </p>
                  </div>
                  {detail.platformData.updated_at && (
                    <div>
                      <span className="text-muted-foreground text-xs">更新时间</span>
                      <p className="text-xs">
                        {new Date(detail.platformData.updated_at).toLocaleDateString('zh-CN')}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {detail.images && detail.images.length > 1 && (
              <div>
                <span className="text-xs text-muted-foreground">图片 ({detail.images.length})</span>
                <div className="flex gap-2 mt-1.5 overflow-x-auto pb-2">
                  {detail.images.map((img: string, i: number) => (
                    <img key={i} src={img} alt="" className="h-16 w-16 rounded border object-cover shrink-0" />
                  ))}
                </div>
              </div>
            )}

            {detail.relatedOrders && detail.relatedOrders.length > 0 && (
              <div>
                <span className="text-xs text-muted-foreground">
                  近期订单 ({detail.relatedOrders.length})
                </span>
                <div className="mt-1.5 space-y-1">
                  {detail.relatedOrders.slice(0, 5).map((o: any) => (
                    <div
                      key={o.id}
                      className="flex items-center justify-between text-xs border rounded px-2 py-1.5"
                    >
                      <span className="font-mono">{o.postingNumber || o.platformOrderId}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {o.status}
                      </Badge>
                      <span>
                        {(() => {
                          const f = formatOrderAmount(o.totalAmount, o.currency, o.totalAmountCny);
                          return (
                            <span title={`原币 ${f.original}${f.isApprox ? '（估算汇率）' : ''}`}>
                              {f.display}
                            </span>
                          );
                        })()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
          {productId && (
            <Button onClick={() => onEdit(productId)}>
              <Pencil className="h-4 w-4" /> 编辑
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type EditTabKey = 'basic' | 'attributes' | 'description' | 'media';
const EDIT_TABS: { key: EditTabKey; label: string }[] = [
  { key: 'basic', label: '基本设置' },
  { key: 'attributes', label: '产品属性' },
  { key: 'description', label: '描述信息' },
  { key: 'media', label: '多媒体' },
];

export function ProductDetailDialog({
  productId,
  onClose,
  onUpdated,
  warehouses: parentWarehouses,
}: {
  productId: string | null;
  onClose: () => void;
  onUpdated: () => void;
  warehouses: OzonWarehouse[];
}) {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activeTab, setActiveTab] = useState<EditTabKey>('basic');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editImages, setEditImages] = useState<string[]>([]);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [editAttributes, setEditAttributes] = useState<
    { id: number; name?: string; values: { value: string }[] }[]
  >([]);
  const [productWarehouses, setProductWarehouses] = useState<OzonWarehouse[]>([]);
  const [wmTemplates, setWmTemplates] = useState<
    {
      id: string;
      name: string;
      type: string;
      text: string | null;
      imageUrl: string | null;
      position: string;
      opacity: number;
      fontSize: number | null;
      fontColor: string | null;
      scale: number | null;
      isDefault: boolean;
    }[]
  >([]);
  const [wmSelectedTemplate, setWmSelectedTemplate] = useState('');
  const [wmProcessing, setWmProcessing] = useState(false);

  useEffect(() => {
    api.get<any[]>('/api/watermark-templates').then((res) => {
      if (res.code === 1 && res.data) {
        setWmTemplates(res.data);
        const def = res.data.find((t: any) => t.isDefault);
        if (def) setWmSelectedTemplate(def.id);
      }
    });
  }, []);

  useEffect(() => {
    if (!productId) {
      setDetail(null);
      setProductWarehouses([]);
      setActiveTab('basic');
      return;
    }
    setLoading(true);
    api.get(`/api/products/${productId}/detail`).then((res: any) => {
      if (res.code === 1 && res.data) {
        const d = res.data;
        setDetail(d);
        setEditTitle(d.title || '');
        setEditPrice(d.price || '');
        setEditStock(String(d.stock ?? 0));
        setEditDescription(d.description || '');
        setEditImages(Array.isArray(d.images) ? d.images : []);
        setEditAttributes(Array.isArray(d.attributes) ? d.attributes : []);
        if (d.shop?.id || d.shopId) {
          api.get<OzonWarehouse[]>(`/api/products/warehouses/${d.shop?.id || d.shopId}`).then((whRes: any) => {
            if (whRes.code === 1 && whRes.data) setProductWarehouses(whRes.data);
          });
        }
      }
      setLoading(false);
    });
  }, [productId]);

  useEffect(() => {
    const missingNames = editAttributes.length > 0 && editAttributes.every((a) => !a.name);
    if (
      detail &&
      (!editAttributes || editAttributes.length === 0 || missingNames) &&
      detail.platformProductId &&
      !refreshing
    ) {
      refreshFromOzon(true);
    }
  }, [detail?.id]);

  async function refreshFromOzon(silent = false) {
    if (!detail?.platformProductId || !productId) return;
    setRefreshing(true);
    const res = await api.post<{
      attributes: any[];
      images: string[];
      title?: string;
      description?: string;
    }>(`/api/products/${productId}/refresh-attributes`);
    setRefreshing(false);
    if (res.code === 1 && res.data) {
      if (Array.isArray(res.data.attributes)) setEditAttributes(res.data.attributes);
      if (Array.isArray(res.data.images) && res.data.images.length) setEditImages(res.data.images);
      if (res.data.title) setEditTitle(res.data.title);
      if (res.data.description) setEditDescription(res.data.description);
      if (!silent) toast({ title: '已从 OZON 拉取最新数据' });
    } else if (!silent) {
      toast({ title: '刷新失败', description: res.msg, variant: 'destructive' });
    }
  }

  async function handleSave() {
    if (!productId) return;
    setSaving(true);
    const promises: Promise<any>[] = [];

    if (activeTab === 'basic') {
      if (editPrice !== detail?.price) {
        promises.push(api.put(`/api/products/${productId}/price`, { price: editPrice }));
      }
      if (editStock !== String(detail?.stock ?? 0)) {
        const val = parseInt(editStock);
        if (!isNaN(val) && val >= 0) {
          const wh = productWarehouses[0] || parentWarehouses[0];
          const body: { stock: number; warehouseId?: number } = { stock: val };
          if (wh) body.warehouseId = wh.warehouse_id;
          promises.push(api.put(`/api/products/${productId}/stock`, body));
        }
      }
      if (editTitle !== detail?.title) {
        promises.push(api.put(`/api/products/${productId}/attributes`, { title: editTitle }));
      }
    }
    if (activeTab === 'description') {
      promises.push(
        api.put(`/api/products/${productId}/attributes`, {
          title: editTitle,
          description: editDescription,
        }),
      );
    }
    if (activeTab === 'attributes' && editAttributes.length) {
      promises.push(api.put(`/api/products/${productId}/attributes`, { attributes: editAttributes }));
    }
    if (activeTab === 'media') {
      promises.push(api.post(`/api/products/${productId}/images`, { images: editImages }));
    }

    if (promises.length === 0) {
      setSaving(false);
      return;
    }
    const results = await Promise.all(promises);
    setSaving(false);
    const failed = results.find((r) => r.code !== 1);
    if (failed) {
      toast({ title: '保存失败', description: failed.msg, variant: 'destructive' });
    } else {
      toast({ title: '已保存' });
      onUpdated();
    }
  }

  function addImage() {
    if (!newImageUrl.trim()) return;
    setEditImages([...editImages, newImageUrl.trim()]);
    setNewImageUrl('');
  }
  function removeImage(index: number) {
    setEditImages(editImages.filter((_, i) => i !== index));
  }
  function moveImage(index: number, direction: -1 | 1) {
    const arr = [...editImages];
    const target = index + direction;
    if (target < 0 || target >= arr.length) return;
    [arr[index], arr[target]] = [arr[target]!, arr[index]!];
    setEditImages(arr);
  }
  async function handleWatermarkAndReplace() {
    if (!productId) return;
    if (!wmSelectedTemplate) {
      toast({ title: '请选择水印模板', variant: 'destructive' });
      return;
    }
    const tpl = wmTemplates.find((t) => t.id === wmSelectedTemplate);
    if (!tpl) {
      toast({ title: '模板不存在', variant: 'destructive' });
      return;
    }
    const config = {
      type: tpl.type,
      text: tpl.text,
      imageUrl: tpl.imageUrl,
      position: tpl.position,
      opacity: tpl.opacity,
      fontSize: tpl.fontSize,
      fontColor: tpl.fontColor,
      scale: tpl.scale,
    };
    setWmProcessing(true);
    const res = await api.post<{ failed: number }>(`/api/products/${productId}/watermark-and-replace`, {
      config,
    });
    setWmProcessing(false);
    if (res.code === 1) {
      toast({ title: res.msg || '已提交 OZON 替换' });
      api.get(`/api/products/${productId}/detail`).then((r: any) => {
        if (r.code === 1 && r.data) setEditImages(Array.isArray(r.data.images) ? r.data.images : []);
      });
    } else {
      toast({ title: res.msg || '水印替换失败', variant: 'destructive' });
    }
  }
  async function handleLocalFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    const uploaded: string[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 20 * 1024 * 1024) {
        toast({ title: `${file.name} 超过 20MB`, variant: 'destructive' });
        continue;
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await api.post<{ url: string }>('/api/products/upload-file', {
        file: base64,
        filename: file.name,
        shopId: detail?.shopId,
      });
      if (res.code === 1 && res.data?.url) uploaded.push(res.data.url);
      else toast({ title: `${file.name} 上传失败`, description: res.msg, variant: 'destructive' });
    }
    setUploading(false);
    if (uploaded.length) {
      setEditImages([...editImages, ...uploaded]);
      toast({ title: `已上传 ${uploaded.length} 张图片` });
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  return (
    <Dialog open={!!productId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-0 shrink-0">
          <DialogTitle className="sr-only">编辑商品</DialogTitle>
          {detail && (
            <div className="flex gap-4 items-start">
              {detail.images?.[0] ? (
                <img
                  src={detail.images[0]}
                  alt=""
                  className="h-14 w-14 rounded-md border object-cover shrink-0"
                />
              ) : (
                <div className="h-14 w-14 rounded-md border bg-muted flex items-center justify-center shrink-0">
                  <ImageOff className="h-5 w-5 text-muted-foreground" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h3 className="font-medium text-base leading-tight truncate">{detail.title}</h3>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="text-[10px]">
                    {detail.platform}
                  </Badge>
                  <span>{detail.shopName}</span>
                  {getDisplaySku(detail) ? (
                    <span>SKU: {getDisplaySku(detail)}</span>
                  ) : (
                    <span>Ozon SKU 待生成</span>
                  )}
                  {detail.offerId && <span>Offer: {detail.offerId}</span>}
                  <StatusBadge status={detail.status} visibility={detail.visibility} />
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => refreshFromOzon(false)}
                disabled={refreshing}
                className="shrink-0"
              >
                {refreshing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                从 OZON 刷新
              </Button>
            </div>
          )}
        </DialogHeader>

        {loading ? (
          <div className="flex-1 flex justify-center items-center py-20">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : detail ? (
          <>
            <div className="flex items-center gap-1 px-6 pt-4 pb-2 border-b shrink-0">
              {EDIT_TABS.map((t) => (
                <Button
                  key={t.key}
                  size="sm"
                  variant={activeTab === t.key ? 'default' : 'ghost'}
                  onClick={() => setActiveTab(t.key)}
                >
                  {t.label}
                </Button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {activeTab === 'basic' && (
                <div className="space-y-5">
                  <div>
                    <Label className="text-sm">商品标题</Label>
                    <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="mt-1.5" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label className="text-sm">价格 ({detail.currency})</Label>
                      <Input value={editPrice} onChange={(e) => setEditPrice(e.target.value)} />
                      {detail.oldPrice && (
                        <p className="text-xs text-muted-foreground">原价: {detail.oldPrice}</p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">库存数量</Label>
                      <Input type="number" value={editStock} onChange={(e) => setEditStock(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm pt-2 border-t">
                    <div>
                      <Label className="text-muted-foreground text-xs">Product ID</Label>
                      <p className="mt-1 font-mono text-xs">{detail.platformProductId || '—'}</p>
                    </div>
                    <div>
                      <Label className="text-muted-foreground text-xs">可见性</Label>
                      <p className="mt-1">{detail.visibility || '—'}</p>
                    </div>
                    <div>
                      <Label className="text-muted-foreground text-xs">佣金率</Label>
                      <p className="mt-1">{detail.commissionRate ? `${detail.commissionRate}%` : '—'}</p>
                    </div>
                    <div>
                      <Label className="text-muted-foreground text-xs">最近同步</Label>
                      <p className="mt-1 text-xs">{new Date(detail.updatedAt).toLocaleString('zh-CN')}</p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'attributes' && (
                <div>
                  {refreshing && editAttributes.length === 0 ? (
                    <div className="text-sm text-muted-foreground flex items-center gap-2 py-12 justify-center">
                      <Loader2 className="h-4 w-4 animate-spin" /> 正在从 OZON 拉取属性...
                    </div>
                  ) : editAttributes.length === 0 ? (
                    <div className="text-sm text-muted-foreground py-12 text-center space-y-3">
                      <p>暂无属性数据</p>
                      <Button size="sm" variant="outline" onClick={() => refreshFromOzon(false)} disabled={refreshing}>
                        <RefreshCw className="h-3.5 w-3.5" /> 从 OZON 拉取
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-sm font-medium">商品属性</span>
                        <Badge variant="secondary">{editAttributes.length} 项</Badge>
                      </div>
                      {editAttributes.map((attr, i) => (
                        <div key={i} className="flex items-start gap-3 pb-3 border-b last:border-b-0">
                          <div className="w-40 shrink-0">
                            <span className="text-sm">{getOzonAttrName(attr)}</span>
                            <p className="text-[10px] text-muted-foreground">ID: {attr.id}</p>
                          </div>
                          <Input
                            value={attr.values?.[0]?.value || ''}
                            onChange={(e) => {
                              const newAttrs = [...editAttributes];
                              newAttrs[i] = { ...attr, values: [{ value: e.target.value }] };
                              setEditAttributes(newAttrs);
                            }}
                            className="flex-1"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'description' && (
                <div>
                  <Label className="text-sm">商品描述</Label>
                  <textarea
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full min-h-[350px] mt-1.5 rounded-md border border-input bg-background p-3 text-sm font-mono"
                    placeholder="商品详情描述（支持 HTML）"
                  />
                  <p className="text-xs text-muted-foreground mt-2">
                    支持 HTML 标签，提交后由 OZON 渲染展示
                  </p>
                </div>
              )}

              {activeTab === 'media' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="h-4 w-4" />
                      <span className="text-sm font-medium">图片管理</span>
                      <Badge variant="secondary">{editImages.length} 张</Badge>
                    </div>
                  </div>
                  <div className="rounded-md border bg-muted/40 p-3 space-y-2">
                    <div className="text-xs font-medium">打水印并替换 OZON 图片</div>
                    <div className="flex items-center gap-2">
                      <select
                        value={wmSelectedTemplate}
                        onChange={(e) => setWmSelectedTemplate(e.target.value)}
                        className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">— 请选择水印模板 —</option>
                        {wmTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.isDefault ? ' (默认)' : ''}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        onClick={handleWatermarkAndReplace}
                        disabled={wmProcessing || !wmSelectedTemplate}
                      >
                        {wmProcessing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="h-3.5 w-3.5" />
                        )}
                        打水印并替换
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      处理后的水印图会自动上传到 OZON CDN 并替换源商品图片，OZON 端审核通过后即生效（通常 1-10 分钟）。
                    </p>
                  </div>
                  <div className="grid grid-cols-3 md:grid-cols-5 gap-3">
                    {editImages.map((img, i) => (
                      <div key={i} className="relative group border rounded-md overflow-hidden aspect-square bg-muted">
                        <img
                          src={img.startsWith('/') ? apiUrl(img) : img}
                          alt={`图${i + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                          {i > 0 && (
                            <button
                              onClick={() => moveImage(i, -1)}
                              className="text-white bg-white/20 rounded p-1 text-xs hover:bg-white/40"
                            >
                              前移
                            </button>
                          )}
                          {i < editImages.length - 1 && (
                            <button
                              onClick={() => moveImage(i, 1)}
                              className="text-white bg-white/20 rounded p-1 text-xs hover:bg-white/40"
                            >
                              后移
                            </button>
                          )}
                          <button
                            onClick={() => removeImage(i)}
                            className="text-red-300 bg-white/20 rounded p-1 hover:bg-red-500/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {i === 0 && <Badge className="absolute top-1 left-1 text-[10px]">主图</Badge>}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => handleLocalFileUpload(e.target.files)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                    >
                      {uploading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      本地上传
                    </Button>
                    <Input
                      value={newImageUrl}
                      onChange={(e) => setNewImageUrl(e.target.value)}
                      placeholder="或输入图片 URL"
                      className="flex-1"
                      onKeyDown={(e) => e.key === 'Enter' && addImage()}
                    />
                    <Button size="sm" variant="outline" onClick={addImage}>
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">支持多选本地文件，单张不超过 20MB</p>
                </div>
              )}
            </div>

            <div className="shrink-0 border-t px-6 py-3 flex items-center justify-end gap-2">
              <Button variant="outline" onClick={onClose}>
                关闭
              </Button>
              <Button onClick={handleSave} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                保存
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
