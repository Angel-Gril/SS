'use client';

import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, Edit2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { useSystemDialog } from '@/components/system-dialog-provider';
import { api } from '@/lib/api';
import { AdminCatalogFulfillmentTab } from '@/components/catalog/admin-fulfillment-tab';

interface AdminCatalogItem {
  id: string;
  skuCode: string;
  titleZh: string;
  titleRu: string;
  descriptionRu: string | null;
  categoryLabel: string;
  images: string[];
  supplyPriceCny: number;
  suggestedPriceCny: number;
  stockAvailable: number;
  dispatchWarehouse: string | null;
  ozonCategoryId: number;
  ozonTypeId: number;
  weightG: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  status: 'active' | 'draft' | 'archived';
  publishedCount: number;
}

const EMPTY_FORM = {
  skuCode: '',
  titleZh: '',
  titleRu: '',
  descriptionRu: '',
  categoryLabel: '精选货盘',
  imagesText: '',
  supplyPriceCny: '25',
  suggestedPriceCny: '79',
  stockAvailable: '999',
  dispatchWarehouse: '义乌官方仓 24h 直发',
  ozonCategoryId: '17028922',
  ozonTypeId: '93080',
  weightG: '350',
  widthMm: '180',
  heightMm: '80',
  depthMm: '240',
  status: 'active' as 'active' | 'draft' | 'archived',
};

export default function AdminCatalogPage() {
  const systemDialog = useSystemDialog();
  const [activeTab, setActiveTab] = useState<'items' | 'fulfillment'>('items');
  const [items, setItems] = useState<AdminCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadItems(); }, []);

  async function loadItems() {
    setLoading(true);
    const res = await api.get<AdminCatalogItem[]>('/api/catalog/admin/items?status=all');
    if (res.code === 1 && res.data) setItems(res.data);
    setLoading(false);
  }

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(item: AdminCatalogItem) {
    setEditingId(item.id);
    setForm({
      skuCode: item.skuCode,
      titleZh: item.titleZh,
      titleRu: item.titleRu,
      descriptionRu: item.descriptionRu || '',
      categoryLabel: item.categoryLabel,
      imagesText: item.images.join('\n'),
      supplyPriceCny: String(item.supplyPriceCny),
      suggestedPriceCny: String(item.suggestedPriceCny),
      stockAvailable: String(item.stockAvailable),
      dispatchWarehouse: item.dispatchWarehouse || '',
      ozonCategoryId: String(item.ozonCategoryId),
      ozonTypeId: String(item.ozonTypeId),
      weightG: String(item.weightG),
      widthMm: String(item.widthMm),
      heightMm: String(item.heightMm),
      depthMm: String(item.depthMm),
      status: item.status,
    });
    setDialogOpen(true);
  }

  async function handleSave() {
    const images = form.imagesText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!images.length) {
      toast({ title: '请至少填写一张公网主图 URL', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const payload = {
      skuCode: form.skuCode.trim(),
      titleZh: form.titleZh.trim(),
      titleRu: form.titleRu.trim(),
      descriptionRu: form.descriptionRu.trim() || null,
      categoryLabel: form.categoryLabel.trim() || '精选货盘',
      images,
      supplyPriceCny: Number(form.supplyPriceCny),
      suggestedPriceCny: Number(form.suggestedPriceCny),
      stockAvailable: Number(form.stockAvailable) || 999,
      dispatchWarehouse: form.dispatchWarehouse.trim() || null,
      ozonCategoryId: Number(form.ozonCategoryId),
      ozonTypeId: Number(form.ozonTypeId),
      weightG: Number(form.weightG) || 300,
      widthMm: Number(form.widthMm) || 180,
      heightMm: Number(form.heightMm) || 60,
      depthMm: Number(form.depthMm) || 240,
      status: form.status,
    };
    const res = editingId
      ? await api.put(`/api/catalog/admin/items/${editingId}`, payload)
      : await api.post('/api/catalog/admin/items', payload);
    setSaving(false);
    if (res.code === 1) {
      toast({ title: editingId ? '官方货盘已更新' : '官方货盘已创建' });
      setDialogOpen(false);
      loadItems();
    } else {
      toast({ title: '保存失败', description: res.msg, variant: 'destructive' });
    }
  }

  async function handleDelete(item: AdminCatalogItem) {
    const confirmed = await systemDialog.confirm({
      title: '删除官方货盘',
      message: `确定删除官方货盘「${item.titleZh}」？已发布至店铺的分销记录不会从 Ozon 下架。`,
      confirmText: '删除',
      tone: 'destructive',
    });
    if (!confirmed) return;
    const res = await api.delete(`/api/catalog/admin/items/${item.id}`);
    if (res.code === 1) {
      toast({ title: '已删除' });
      loadItems();
    } else {
      toast({ title: '删除失败', description: res.msg, variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">平台货盘管理</h1>
          <p className="text-muted-foreground text-sm mt-1">维护官方精选货盘并统一处理全平台卖家的货盘代发订单与结算</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant={activeTab === 'items' ? 'default' : 'outline'} onClick={() => setActiveTab('items')}>
            官方货盘列表
          </Button>
          <Button size="sm" variant={activeTab === 'fulfillment' ? 'default' : 'outline'} onClick={() => setActiveTab('fulfillment')}>
            代发履约与结算
          </Button>
          {activeTab === 'items' && (
            <Button onClick={openCreate} size="sm">
              <Plus className="h-4 w-4 mr-1" /> 新增官方货盘
            </Button>
          )}
        </div>
      </div>

      {activeTab === 'fulfillment' ? (
        <AdminCatalogFulfillmentTab />
      ) : (
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="py-16 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>编号</TableHead>
                  <TableHead>商品标题（中/俄）</TableHead>
                  <TableHead>类目</TableHead>
                  <TableHead className="text-right">供货价</TableHead>
                  <TableHead className="text-right">建议价</TableHead>
                  <TableHead className="text-right">已铺货</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-12 text-muted-foreground">暂无官方货盘</TableCell></TableRow>
                ) : items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs">{item.skuCode}</TableCell>
                    <TableCell className="max-w-[300px]">
                      <div className="font-medium text-sm truncate">{item.titleZh}</div>
                      <div className="text-xs text-muted-foreground truncate">{item.titleRu}</div>
                    </TableCell>
                    <TableCell><Badge variant="outline">{item.categoryLabel}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">¥{item.supplyPriceCny.toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums">¥{item.suggestedPriceCny.toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{item.publishedCount}</TableCell>
                    <TableCell>
                      <Badge variant={item.status === 'active' ? 'success' : 'secondary'}>
                        {item.status === 'active' ? '在架' : item.status === 'draft' ? '草稿' : '下架'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(item)}><Edit2 className="h-3.5 w-3.5" /></Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDelete(item)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? '编辑官方货盘' : '新增官方货盘'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><Label className="text-xs">货盘编号 *</Label><Input value={form.skuCode} onChange={(e) => setForm({ ...form, skuCode: e.target.value })} placeholder="CAT-001" /></div>
            <div><Label className="text-xs">类目标签</Label><Input value={form.categoryLabel} onChange={(e) => setForm({ ...form, categoryLabel: e.target.value })} /></div>
            <div className="col-span-2"><Label className="text-xs">中文标题 *</Label><Input value={form.titleZh} onChange={(e) => setForm({ ...form, titleZh: e.target.value })} /></div>
            <div className="col-span-2"><Label className="text-xs">俄文上架标题 *</Label><Input value={form.titleRu} onChange={(e) => setForm({ ...form, titleRu: e.target.value })} /></div>
            <div><Label className="text-xs">供货价 (CNY) *</Label><Input type="number" step="0.01" value={form.supplyPriceCny} onChange={(e) => setForm({ ...form, supplyPriceCny: e.target.value })} /></div>
            <div><Label className="text-xs">建议 Ozon 售价 (CNY) *</Label><Input type="number" step="0.01" value={form.suggestedPriceCny} onChange={(e) => setForm({ ...form, suggestedPriceCny: e.target.value })} /></div>
            <div><Label className="text-xs">Ozon Category ID *</Label><Input type="number" value={form.ozonCategoryId} onChange={(e) => setForm({ ...form, ozonCategoryId: e.target.value })} /></div>
            <div><Label className="text-xs">Ozon Type ID *</Label><Input type="number" value={form.ozonTypeId} onChange={(e) => setForm({ ...form, ozonTypeId: e.target.value })} /></div>
            <div><Label className="text-xs">重量 (g)</Label><Input type="number" value={form.weightG} onChange={(e) => setForm({ ...form, weightG: e.target.value })} /></div>
            <div><Label className="text-xs">发货仓说明</Label><Input value={form.dispatchWarehouse} onChange={(e) => setForm({ ...form, dispatchWarehouse: e.target.value })} /></div>
            <div className="col-span-2 grid grid-cols-3 gap-2">
              <div><Label className="text-xs">长 (mm)</Label><Input type="number" value={form.depthMm} onChange={(e) => setForm({ ...form, depthMm: e.target.value })} /></div>
              <div><Label className="text-xs">宽 (mm)</Label><Input type="number" value={form.widthMm} onChange={(e) => setForm({ ...form, widthMm: e.target.value })} /></div>
              <div><Label className="text-xs">高 (mm)</Label><Input type="number" value={form.heightMm} onChange={(e) => setForm({ ...form, heightMm: e.target.value })} /></div>
            </div>
            <div>
              <Label className="text-xs">上架状态</Label>
              <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })}>
                <option value="active">在架（对卖家可见）</option>
                <option value="draft">草稿</option>
                <option value="archived">已下架</option>
              </select>
            </div>
            <div><Label className="text-xs">可用供货库存</Label><Input type="number" value={form.stockAvailable} onChange={(e) => setForm({ ...form, stockAvailable: e.target.value })} /></div>
            <div className="col-span-2">
              <Label className="text-xs">公网主图 URL（每行一张，最多 15 张）*</Label>
              <textarea className="w-full min-h-[84px] rounded-md border bg-background p-2 text-xs font-mono" value={form.imagesText} onChange={(e) => setForm({ ...form, imagesText: e.target.value })} placeholder="https://..." />
            </div>
            <div className="col-span-2">
              <Label className="text-xs">俄文商品描述（可选）</Label>
              <textarea className="w-full min-h-[68px] rounded-md border bg-background p-2 text-xs" value={form.descriptionRu} onChange={(e) => setForm({ ...form, descriptionRu: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>取消</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
