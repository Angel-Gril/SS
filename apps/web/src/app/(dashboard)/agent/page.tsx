'use client';

import { useEffect, useState } from 'react';
import { Bot, Check, Copy, Key, Loader2, Plus, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api, getApiBase } from '@/lib/api';

interface McpKeyItem {
  id: string;
  label: string;
  prefix: string;
  shopIds: string[];
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  requestCount: number;
  lastUsedAt: string | null;
}

interface McpTool {
  name: string;
  description: string;
}

export default function AgentMcpPage() {
  const [keys, setKeys] = useState<McpKeyItem[]>([]);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('90');
  const [creating, setCreating] = useState(false);
  const [freshToken, setFreshToken] = useState('');
  const [copiedId, setCopiedId] = useState('');

  const mcpEndpoint = typeof window !== 'undefined' ? `${getApiBase()}/api/mcp` : 'https://app.ss-erp.com/api/mcp';

  async function loadKeys() {
    setLoading(true);
    const res = await api.get<{ keys: McpKeyItem[]; tools: McpTool[] }>('/api/mcp/keys');
    if (res.code === 1 && res.data) {
      setKeys(res.data.keys || []);
      setTools(res.data.tools || []);
    }
    setLoading(false);
  }

  useEffect(() => { void loadKeys(); }, []);

  async function createKey() {
    if (!label.trim()) return;
    setCreating(true);
    const res = await api.post<{ key: McpKeyItem; plaintextToken: string }>('/api/mcp/keys', {
      label: label.trim(),
      expiresInDays: Number(expiresInDays) || 90,
    });
    setCreating(false);
    if (res.code === 1 && res.data) {
      setFreshToken(res.data.plaintextToken);
      setLabel('');
      toast({ title: 'MCP 密钥已生成（明文仅显示一次）' });
      void loadKeys();
    } else {
      toast({ title: res.msg || '创建失败', variant: 'destructive' });
    }
  }

  async function revokeKey(keyId: string) {
    const res = await api.delete(`/api/mcp/keys/${encodeURIComponent(keyId)}`);
    if (res.code === 1) {
      toast({ title: '密钥已吊销' });
      void loadKeys();
    } else {
      toast({ title: res.msg || '吊销失败', variant: 'destructive' });
    }
  }

  function copyText(id: string, value: string) {
    navigator.clipboard.writeText(value).then(() => {
      setCopiedId(id);
      toast({ title: '已复制到剪贴板' });
      setTimeout(() => setCopiedId(''), 1500);
    }).catch(() => {});
  }

  const configSnippet = JSON.stringify({
    mcpServers: {
      'ss-erp': {
        type: 'streamableHttp',
        url: mcpEndpoint,
        headers: {
          Authorization: `Bearer ${freshToken || 'YOUR_SS_MCP_API_KEY'}`,
        },
      },
    },
  }, null, 2);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Bot className="h-6 w-6 text-primary" /> Agent 开放平台（远端 MCP Server）
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          标准 Streamable HTTP MCP 接口，签发受限密钥后即可在 Claude Code / Cursor / Codex 中直接查询经营数据与诊断异常
        </p>
      </div>

      {/* 签发密钥 */}
      <Card className="border-border/60">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" /> 签发新 MCP Bearer API Key
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3 text-xs">
            <div className="flex-1 min-w-[200px]">
              <label className="text-muted-foreground">密钥名称（如：Claude Code 运营助手）</label>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="输入备注名..." className="mt-1 h-9 text-xs" />
            </div>
            <div className="w-32">
              <label className="text-muted-foreground">有效期（天）</label>
              <Input type="number" value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
            <Button size="sm" className="h-9 gap-1" onClick={() => void createKey()} disabled={creating || !label.trim()}>
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              签发密钥
            </Button>
          </div>

          {freshToken && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-1.5 text-xs">
              <div className="font-semibold text-amber-900">明文仅显示一次，离开此页后无法再次查看：</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-white px-2.5 py-1.5 font-mono text-xs border break-all">{freshToken}</code>
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => copyText('token', freshToken)}>
                  {copiedId === 'token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  复制
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 已签发密钥列表 */}
        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">已签发密钥 ({keys.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : keys.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">尚未签发任何 MCP 密钥</div>
            ) : (
              <div className="space-y-2.5">
                {keys.map((k) => (
                  <div key={k.id} className="rounded-xl border p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{k.label}</span>
                        <Badge variant={k.revokedAt ? 'destructive' : 'secondary'} className="text-[10px]">
                          {k.revokedAt ? '已吊销' : '生效中'}
                        </Badge>
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {k.prefix} · 已调用 {k.requestCount} 次
                      </div>
                    </div>
                    {!k.revokedAt && (
                      <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" onClick={() => void revokeKey(k.id)}>
                        <Trash2 className="h-3.5 w-3.5 mr-1" /> 吊销
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Claude / Cursor 标准配置 */}
        <Card className="border-border/60">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base">一键接入 Claude / Cursor / Codex</CardTitle>
            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => copyText('snippet', configSnippet)}>
              {copiedId === 'snippet' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              复制配置
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <pre className="rounded-xl bg-slate-950 text-slate-100 p-3.5 text-[11px] overflow-x-auto leading-relaxed">
              {configSnippet}
            </pre>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-foreground">开放工具清单 ({tools.length})</div>
              <div className="grid grid-cols-1 gap-1.5">
                {tools.map((t) => (
                  <div key={t.name} className="rounded-lg border bg-muted/20 px-2.5 py-1.5 text-xs">
                    <span className="font-mono font-medium text-primary">{t.name}</span>
                    <span className="text-muted-foreground ml-2">{t.description}</span>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
