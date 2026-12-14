'use client';

import { useEffect, useState } from 'react';
import { Loader2, RotateCcw, Save, Sliders } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

export function ExtensionHotConfigCard() {
  const [jsonText, setJsonText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function loadConfig() {
    setLoading(true);
    const res = await api.get<Record<string, unknown>>('/api/admin/extension-hot-config');
    if (res.code === 1 && res.data) {
      setJsonText(JSON.stringify(res.data, null, 2));
    }
    setLoading(false);
  }

  useEffect(() => { void loadConfig(); }, []);

  async function saveConfig() {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      toast({ title: 'JSON 格式有误，请检查括号与引号', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const res = await api.put<Record<string, unknown>>('/api/admin/extension-hot-config', parsed);
    setSaving(false);
    if (res.code === 1 && res.data) {
      setJsonText(JSON.stringify(res.data, null, 2));
      toast({ title: res.msg || '扩展 6 大域热配置已保存' });
    } else {
      toast({ title: res.msg || '保存失败', variant: 'destructive' });
    }
  }

  async function resetToDefault() {
    setSaving(true);
    const res = await api.put<Record<string, unknown>>('/api/admin/extension-hot-config', { resetToDefault: true });
    setSaving(false);
    if (res.code === 1 && res.data) {
      setJsonText(JSON.stringify(res.data, null, 2));
      toast({ title: '已恢复默认 6 大域热配置' });
    } else {
      toast({ title: res.msg || '恢复失败', variant: 'destructive' });
    }
  }

  return (
    <Card className="border-border/60">
      <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Sliders className="h-4 w-4 text-primary" /> 扩展云端 6 大域热配置（纯 JSON · 零代码下发）
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            在线调整黑绿标算价系数、VAT 默认税率、Ozon 局部 CSP、风控识别正则、批采随机抖动间隔、兜底选择器与平台灰度开关（提交时自动做 Zod 与正则校验）
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button size="sm" variant="outline" onClick={() => void resetToDefault()} disabled={saving || loading}>
            <RotateCcw className="h-3.5 w-3.5 mr-1" /> 恢复默认
          </Button>
          <Button size="sm" onClick={() => void saveConfig()} disabled={saving || loading}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Save className="h-3.5 w-3.5 mr-1" />}
            保存并生效
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            spellCheck={false}
            className="w-full min-h-[280px] rounded-lg border bg-background p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </CardContent>
    </Card>
  );
}
