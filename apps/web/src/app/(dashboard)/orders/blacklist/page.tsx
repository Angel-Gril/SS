'use client';

import { useEffect, useState } from 'react';
import { Loader2, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface BlacklistRow {
  buyerId: string;
  reason: string;
  note: string;
  orderNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export default function BuyerBlacklistPage() {
  const [rows, setRows] = useState<BlacklistRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [buyerId, setBuyerId] = useState('');
  const [reason, setReason] = useState('恶意退货 / 差评敲诈');
  const [note, setNote] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const res = await api.get<{ rows: BlacklistRow[] }>('/api/business-insights/blacklist', { noCache: true });
    if (res.code === 1 && res.data) {
      setRows(res.data.rows || []);
      // 同步镜像到本地缓存供 /orders 实时标红
      try {
        localStorage.setItem('ss-erp:chat:blacklist:v1', JSON.stringify((res.data.rows || []).map((r) => r.buyerId)));
      } catch { /* ignore */ }
    }
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!buyerId.trim()) return;
    setSaving(true);
    const res = await api.post<{ rows: BlacklistRow[] }>('/api/business-insights/blacklist', {
      buyerId: buyerId.trim(),
      reason: reason.trim(),
      note: note.trim(),
      orderNumber: orderNumber.trim(),
    });
    setSaving(false);
    if (res.code === 1) {
      toast({ title: res.msg || '已加入买家黑名单' });
      setBuyerId('');
      setNote('');
      setOrderNumber('');
      void load();
    } else {
      toast({ title: res.msg || '添加失败', variant: 'destructive' });
    }
  }

  async function handleRemove(targetBuyerId: string) {
    const res = await api.delete('/api/business-insights/blacklist', { body: JSON.stringify({ buyerIds: [targetBuyerId] }) });
    if (res.code === 1) {
      toast({ title: '已移出黑名单' });
      void load();
    } else {
      toast({ title: res.msg || '移除失败', variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <ShieldAlert className="h-6 w-6 text-rose-600" /> 买家黑名单管理
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          服务端持久化保存高风险买家 ID 与备注，跨设备同步并在订单页与消息中心自动标红预警
        </p>
      </div>

      <Card className="border-border/60">
        <CardHeader className="pb-3"><CardTitle className="text-base">新增黑名单买家</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleAdd(e)} className="grid gap-3 md:grid-cols-5 items-end">
            <div>
              <label className="text-xs text-muted-foreground">买家 ID / 账号 *</label>
              <Input value={buyerId} onChange={(e) => setBuyerId(e.target.value)} placeholder="Ozon 买家 ID 或昵称" className="mt-1 h-9 text-xs" required />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">标记原因</label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="恶意退货 / 差评敲诈" className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">关联订单号（选填）</label>
              <Input value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="12345678-0001-1" className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">备注说明</label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：掉包退货" className="mt-1 h-9 text-xs" />
            </div>
            <Button type="submit" disabled={saving || !buyerId.trim()} className="h-9 gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              加入黑名单
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border/60">
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <CardTitle className="text-base">已标记高风险买家（{rows.length}）</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">暂无黑名单买家</div>
          ) : (
            <div className="space-y-2">
              {rows.map((row) => (
                <div key={row.buyerId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold">{row.buyerId}</span>
                      <Badge variant="destructive" className="text-[11px]">{row.reason}</Badge>
                      {row.orderNumber ? <span className="font-mono text-xs text-muted-foreground">订单：{row.orderNumber}</span> : null}
                    </div>
                    {row.note ? <div className="text-xs text-muted-foreground">{row.note}</div> : null}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground">{new Date(row.updatedAt).toLocaleString('zh-CN')}</span>
                    <Button size="sm" variant="ghost" className="text-destructive h-8" onClick={() => void handleRemove(row.buyerId)}>
                      <Trash2 className="h-3.5 w-3.5 mr-1" /> 移除
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
