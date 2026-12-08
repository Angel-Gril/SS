'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';

interface SimpleConfigRow {
  key: string;
  value: string;
}

export function ExtensionSimpleQuotaControls() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [dailyLimit, setDailyLimit] = useState('500');
  const [latestVersion, setLatestVersion] = useState('');

  async function load() {
    setLoading(true);
    try {
      const [cfgRes, extRes] = await Promise.all([
        api.get<SimpleConfigRow[]>('/api/admin/system-config'),
        api.get<{ version?: string }>('/api/extensions/latest').catch(() => null),
      ]);
      if (cfgRes.code === 1 && Array.isArray(cfgRes.data)) {
        const map = Object.fromEntries(cfgRes.data.map((r) => [r.key, r.value]));
        setEnabled(map.extension_image_host_enabled !== 'false');
        setDailyLimit(map.extension_user_daily_image_host_limit ?? '500');
      }
      if (extRes && extRes.code === 1 && extRes.data?.version) {
        setLatestVersion(extRes.data.version);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function handleSave() {
    const num = Number(dailyLimit);
    if (!Number.isInteger(num) || num < 0 || num > 100000) {
      toast({ title: '每日图床上限需为 0～100000 的整数', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const res = await api.put('/api/admin/system-config', {
        items: [
          { key: 'extension_image_host_enabled', value: enabled ? 'true' : 'false' },
          { key: 'extension_user_daily_image_host_limit', value: String(num) },
        ],
      });
      if (res.code === 1) toast({ title: '扩展图床配额已保存并生效' });
      else toast({ title: res.msg || '保存失败', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-primary/25">
      <CardContent className="pt-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">扩展接入与图床配额（精铺通道）</h2>
            {latestVersion && <Badge variant="secondary">官网线上 v{latestVersion}</Badge>}
          </div>
          <Badge variant={enabled ? 'default' : 'destructive'}>
            {enabled ? '图床转存已开启' : '图床转存已关闭'}
          </Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          所有扩展图床请求（/api/extension-device/images）均强制绑定已登录 ERP 账号的设备令牌，非 ERP 用户无法调用或白嫖 R2/OSS 图床；在此可控制总开关和单账号每日上限。
        </p>

        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
            <Loader2 className="h-4 w-4 animate-spin" /> 正在读取扩展配额配置…
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-[1fr_240px_auto] items-end">
            <label className="flex items-start gap-2.5 rounded-md border p-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 accent-primary"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <div>
                <div className="text-sm font-medium">允许扩展使用 ERP 图床转存</div>
                <div className="text-xs text-muted-foreground">关闭后精铺通道将无法上传新图到你的 R2/OSS 存储</div>
              </div>
            </label>

            <div className="space-y-1.5">
              <Label className="text-xs">单账号每日图床上限（张，0 = 不限）</Label>
              <Input
                type="number"
                min={0}
                max={100000}
                step={1}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="h-10"
              />
            </div>

            <Button onClick={handleSave} disabled={saving} className="h-10">
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
              保存配额
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
