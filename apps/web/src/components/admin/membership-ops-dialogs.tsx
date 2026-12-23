'use client';

import { useEffect, useState } from 'react';
import { Copy, Loader2, Ban, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface FeatureMeta {
  key: string;
  label: string;
  description: string;
}

interface PlanDraft {
  tier: 'FREE' | 'PRO' | 'ENTERPRISE';
  label: string;
  badge: string;
  monthlyPriceCny: number;
  maxShops: number;
  maxSubAccounts: number;
  dailyImageHostLimit: number;
  features: string[];
}

export function MembershipPlansDialog({ onClose }: { onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enforced, setEnforced] = useState(false);
  const [trialDays, setTrialDays] = useState(7);
  const [trialTier, setTrialTier] = useState<'PRO' | 'ENTERPRISE'>('PRO');
  const [plans, setPlans] = useState<PlanDraft[]>([]);
  const [catalog, setCatalog] = useState<FeatureMeta[]>([]);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      const res = await api.get<{
        enforced: boolean;
        signupTrial?: { days: number; tier: 'PRO' | 'ENTERPRISE' };
        plans: PlanDraft[];
        featureCatalog: FeatureMeta[];
      }>('/api/admin/membership/plans');
      setLoading(false);
      if (res.code === 1 && res.data) {
        setEnforced(Boolean(res.data.enforced));
        if (res.data.signupTrial) {
          setTrialDays(res.data.signupTrial.days ?? 7);
          setTrialTier(res.data.signupTrial.tier === 'ENTERPRISE' ? 'ENTERPRISE' : 'PRO');
        }
        setPlans(res.data.plans);
        setCatalog(res.data.featureCatalog || []);
      } else {
        toast({ title: res.msg || '加载套餐配置失败', variant: 'destructive' });
      }
    })();
  }, []);

  function updatePlan(tier: PlanDraft['tier'], patch: Partial<PlanDraft>) {
    setPlans((prev) => prev.map((p) => (p.tier === tier ? { ...p, ...patch } : p)));
  }

  function toggleFeature(tier: PlanDraft['tier'], featureKey: string) {
    setPlans((prev) =>
      prev.map((p) => {
        if (p.tier !== tier) return p;
        const exists = p.features.includes(featureKey);
        return {
          ...p,
          features: exists ? p.features.filter((k) => k !== featureKey) : [...p.features, featureKey],
        };
      }),
    );
  }

  async function handleSave() {
    setSaving(true);
    const res = await api.put('/api/admin/membership/plans', {
      enforced,
      signupTrial: { days: Math.min(365, Math.max(0, Number(trialDays) || 0)), tier: trialTier },
      plans,
    });
    setSaving(false);
    if (res.code === 1) {
      toast({ title: res.msg || '套餐与功能配置已保存' });
      onClose();
    } else {
      toast({ title: res.msg || '保存失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>会员套餐与 ERP 功能权限配置</DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="py-12 text-center">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4">
            <label className="flex items-start gap-2.5 rounded-lg border bg-muted/30 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={enforced}
                onChange={(e) => setEnforced(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded"
              />
              <div className="text-xs space-y-0.5">
                <div className="font-medium text-sm text-foreground">
                  启用会员功能与店铺配额硬拦截（当前：{enforced ? '已开启' : '关闭 · 仅展示与续费'}）
                </div>
                <p className="text-muted-foreground">
                  关闭时不影响存量用户使用任何 ERP 功能；开启后将按下方三档套餐的店铺上限与勾选的 ERP 模块进行校验（管理员始终豁免）。
                </p>
              </div>
            </label>

            <div className="rounded-lg border bg-muted/20 p-3 flex flex-wrap items-end justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <div className="font-medium text-sm text-foreground">新用户注册自动赠送免费试用</div>
                <p className="text-muted-foreground">设为 0 天即关闭注册赠送；开启后官网首页与注册页会自动同步展示对应试用天数。</p>
              </div>
              <div className="flex items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">赠送天数</Label>
                  <Input
                    type="number"
                    min="0"
                    max="365"
                    value={trialDays}
                    onChange={(e) => setTrialDays(Math.max(0, Number(e.target.value) || 0))}
                    className="h-8 w-24 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">试用档位</Label>
                  <select
                    value={trialTier}
                    onChange={(e) => setTrialTier(e.target.value as 'PRO' | 'ENTERPRISE')}
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                  >
                    <option value="PRO">专业版 VIP (PRO)</option>
                    <option value="ENTERPRISE">旗舰版 SVIP (ENTERPRISE)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {plans.map((plan) => (
                <div key={plan.tier} className="rounded-lg border p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">{plan.tier}</span>
                    <Badge variant={plan.tier === 'FREE' ? 'outline' : 'default'}>{plan.badge}</Badge>
                  </div>
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <Label className="text-xs">展示名称</Label>
                      <Input
                        value={plan.label}
                        onChange={(e) => updatePlan(plan.tier, { label: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">月价 (¥)</Label>
                        <Input
                          type="number"
                          min="0"
                          disabled={plan.tier === 'FREE'}
                          value={plan.monthlyPriceCny}
                          onChange={(e) => updatePlan(plan.tier, { monthlyPriceCny: Number(e.target.value) || 0 })}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">店铺上限</Label>
                        <Input
                          type="number"
                          min="1"
                          value={plan.maxShops}
                          onChange={(e) => updatePlan(plan.tier, { maxShops: Number(e.target.value) || 1 })}
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">子账号上限</Label>
                      <Input
                        type="number"
                        min="0"
                        value={plan.maxSubAccounts}
                        onChange={(e) => updatePlan(plan.tier, { maxSubAccounts: Number(e.target.value) || 0 })}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5 pt-2 border-t">
                    <div className="text-xs font-medium text-muted-foreground">开放 ERP 功能</div>
                    {catalog.map((feat) => (
                      <label key={feat.key} className="flex items-center gap-2 text-xs cursor-pointer" title={feat.description}>
                        <input
                          type="checkbox"
                          checked={plan.features.includes(feat.key)}
                          onChange={() => toggleFeature(plan.tier, feat.key)}
                          className="h-3.5 w-3.5 rounded"
                        />
                        <span>{feat.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>取消</Button>
          <Button type="button" disabled={loading || saving} onClick={() => void handleSave()}>
            {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            保存配置
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface RedeemCodeRow {
  id: string;
  code: string;
  tier: string;
  days: number;
  status: 'UNUSED' | 'USED' | 'REVOKED';
  batchNote: string | null;
  redeemedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  redeemer?: { id: string; phone: string; nickname: string | null; accountCode: string | null } | null;
}

export function MembershipCodesDialog({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<RedeemCodeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [tier, setTier] = useState<'PRO' | 'ENTERPRISE'>('PRO');
  const [days, setDays] = useState(30);
  const [count, setCount] = useState(5);
  const [batchNote, setBatchNote] = useState('');
  const [latestCodes, setLatestCodes] = useState<string[]>([]);

  async function loadCodes(filter = statusFilter) {
    setLoading(true);
    const qs = filter && filter !== 'ALL' ? `?status=${filter}&limit=100` : '?limit=100';
    const res = await api.get<{ rows: RedeemCodeRow[] }>(`/api/admin/membership/codes${qs}`);
    setLoading(false);
    if (res.code === 1 && res.data) {
      setRows(res.data.rows || []);
    }
  }

  useEffect(() => {
    void loadCodes('ALL');
  }, []);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    const res = await api.post<{ codes: string[] }>('/api/admin/membership/codes/generate', {
      tier,
      days,
      count,
      batchNote: batchNote.trim() || undefined,
    });
    setGenerating(false);
    if (res.code === 1 && res.data) {
      setLatestCodes(res.data.codes || []);
      toast({ title: res.msg || '兑换码生成成功' });
      void loadCodes(statusFilter);
    } else {
      toast({ title: res.msg || '生成失败', variant: 'destructive' });
    }
  }

  async function handleRevoke(id: string) {
    const res = await api.post(`/api/admin/membership/codes/${id}/revoke`, {});
    if (res.code === 1) {
      toast({ title: '已作废该兑换码' });
      void loadCodes(statusFilter);
    } else {
      toast({ title: res.msg || '操作失败', variant: 'destructive' });
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `已复制${label}` });
    } catch {
      toast({ title: '复制失败，请手动选中复制', variant: 'destructive' });
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>会员时长兑换码（卡密）管理</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleGenerate} className="rounded-lg border bg-muted/20 p-3.5 space-y-3">
          <div className="text-xs font-medium text-muted-foreground">批量生成新卡密（用户可在「财务管理 → 余额与会员」输入兑换叠加时长）</div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
            <div className="space-y-1">
              <Label className="text-xs">目标套餐</Label>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as 'PRO' | 'ENTERPRISE')}
                className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="PRO">专业版 VIP</option>
                <option value="ENTERPRISE">旗舰版 SVIP</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">使用时长 (天)</Label>
              <Input type="number" min="1" max="3650" value={days} onChange={(e) => setDays(Number(e.target.value) || 30)} className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">生成数量 (1-50)</Label>
              <Input type="number" min="1" max="50" value={count} onChange={(e) => setCount(Number(e.target.value) || 1)} className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">批次备注（可选）</Label>
              <Input value={batchNote} onChange={(e) => setBatchNote(e.target.value)} placeholder="如：试用卡 / 线下月卡" className="h-9 text-xs" />
            </div>
            <Button type="submit" size="sm" className="h-9" disabled={generating}>
              {generating ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
              生成卡密
            </Button>
          </div>
          {latestCodes.length > 0 && (
            <div className="rounded border bg-background p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-emerald-700 dark:text-emerald-400">本次新生成 {latestCodes.length} 个卡密：</span>
                <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => void copyText(latestCodes.join('\n'), '全部新卡密')}>
                  <Copy className="mr-1 h-3 w-3" />复制全部
                </Button>
              </div>
              <div className="font-mono text-xs break-all select-all text-muted-foreground">
                {latestCodes.join('  ')}
              </div>
            </div>
          )}
        </form>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {(['ALL', 'UNUSED', 'USED', 'REVOKED'] as const).map((st) => (
              <Button
                key={st}
                type="button"
                size="sm"
                variant={statusFilter === st ? 'default' : 'outline'}
                className="h-7 px-2.5 text-xs"
                onClick={() => { setStatusFilter(st); void loadCodes(st); }}
              >
                {st === 'ALL' ? '全部' : st === 'UNUSED' ? '未使用' : st === 'USED' ? '已核销' : '已作废'}
              </Button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">共显示 {rows.length} 条</span>
        </div>

        <div className="rounded-md border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>兑换码</TableHead>
                <TableHead>套餐 / 时长</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>核销用户</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-32 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-xs text-muted-foreground">暂无兑换码记录</TableCell>
                </TableRow>
              ) : (
                rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.code}</TableCell>
                    <TableCell className="text-xs">
                      <Badge variant={r.tier === 'ENTERPRISE' ? 'default' : 'secondary'}>
                        {r.tier === 'ENTERPRISE' ? 'SVIP' : 'VIP'} +{r.days}天
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.status === 'UNUSED' ? 'outline' : r.status === 'USED' ? 'default' : 'destructive'}>
                        {r.status === 'UNUSED' ? '未使用' : r.status === 'USED' ? '已核销' : '已作废'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.batchNote || '-'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.redeemer ? `${r.redeemer.nickname || r.redeemer.phone}${r.redeemedAt ? ` (${r.redeemedAt.slice(0, 10)})` : ''}` : '-'}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {r.status === 'UNUSED' && (
                          <>
                            <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => void copyText(r.code, '卡密')} title="复制卡密">
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => void handleRevoke(r.id)} title="作废">
                              <Ban className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
