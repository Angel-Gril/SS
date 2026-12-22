'use client';

import { useEffect, useState } from 'react';
import { Loader2, Activity, Bell, Database, Cpu, Server, HardDrive, ShieldCheck, Archive } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { AiCostReconciliationPanel } from '@/components/admin/ai-cost-reconciliation-panel';
import { AiProviderReconciliationPanel } from '@/components/admin/ai-provider-reconciliation-panel';

interface DbTableStat {
  name: string;
  totalSize: string;
  totalBytes: number;
  liveRows: number;
  deadRows: number;
}

interface OpsResponse {
  checks: Record<string, { status: string; detail?: string }>;
  version: string;
  nodeEnv: string;
  uptimeSeconds: number;
  dbTables?: DbTableStat[];
  retention?: {
    dryRun: boolean;
    syncSuccessDays: number;
    syncFailedDays: number;
  } | null;
  opsAlert?: {
    configured: boolean;
    host?: string;
  };
  hostTelemetry?: {
    disk: { status: string; usedPct: number; detail: string } | null;
    backup: { status: string; available: boolean; ageHours: number | null; detail: string };
    ssl: { status: string; host: string; daysRemaining: number | null; detail: string };
  } | null;
  telemetry?: {
    startedAt: string;
    http: {
      totalRequests: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
      slowRequests: number;
      errorRatePct: number;
      topSlowRoutes: Array<{ route: string; count: number; avgMs: number; p95Ms: number; maxMs: number; status5xx: number }>;
      topErrorRoutes: Array<{ route: string; count: number; status5xx: number; status4xx: number }>;
      recentIncidents: Array<{ at: string; kind: string; method: string; route: string; statusCode: number; durationMs: number; reqId: string }>;
    };
    client: {
      totalEvents: number;
      errorCount: number;
      topFeatures: Array<{ key: string; count: number }>;
      recentErrors: Array<{ at: string; type: string; route: string; action: string; message: string }>;
    };
  } | null;
}

export default function AdminOpsPage() {
  const [data, setData] = useState<OpsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [webhookInput, setWebhookInput] = useState('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000);
    return () => clearInterval(interval);
  }, []);

  async function load() {
    const res = await api.get<OpsResponse>('/api/admin/system-status/ops');
    if (res.code === 1 && res.data) setData(res.data);
    setLoading(false);
  }

  async function saveWebhook(clear = false) {
    setSavingWebhook(true);
    const res = await api.post('/api/admin/system-status/ops/alert-webhook', {
      webhookUrl: clear ? '' : webhookInput.trim(),
    });
    setSavingWebhook(false);
    if (res.code === 1) {
      toast({ title: res.msg || '已更新运维告警配置' });
      setWebhookInput('');
      void load();
    } else {
      toast({ title: res.msg || '保存失败', variant: 'destructive' });
    }
  }

  async function testWebhook() {
    setTestingWebhook(true);
    const res = await api.post('/api/admin/system-status/ops/test-alert', {});
    setTestingWebhook(false);
    if (res.code === 1) {
      toast({ title: res.msg || '测试告警已发送' });
    } else {
      toast({ title: res.msg || '测试发送失败', variant: 'destructive' });
    }
  }

  async function resetTelemetry() {
    const res = await api.post('/api/admin/system-status/ops/telemetry/reset', {});
    if (res.code === 1) {
      toast({ title: res.msg || '已清空统计' });
      void load();
    } else {
      toast({ title: res.msg || '操作失败', variant: 'destructive' });
    }
  }

  const checks = data?.checks || {};

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Activity className="h-6 w-6" /> 运维状态
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            数据库 / Redis / Worker / 运行模式状态（每 30s 自动刷新）
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load}>立即刷新</Button>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-6 w-6 animate-spin" />正在读取运行状态
        </div>
      ) : !data ? (
        <div className="border py-10 text-center text-sm text-muted-foreground">运行状态加载失败</div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <StatusCard
              icon={Database}
              title="PostgreSQL"
              status={checks.db?.status || 'unknown'}
              detail={checks.db?.detail}
            />
            <StatusCard
              icon={Cpu}
              title="Redis"
              status={checks.redis?.status || 'unknown'}
              detail={checks.redis?.detail}
            />
            <StatusCard
              icon={Server}
              title="Worker 模式"
              status={checks.workers?.status || 'unknown'}
              detail={checks.workers?.detail}
            />
            <StatusCard
              icon={Activity}
              title="Runtime Mode"
              status={checks.runtime?.status || 'unknown'}
              detail={checks.runtime?.status === 'cloud' ? '云端 SaaS 模式（OSS+Turnstile+SMS）' : '本地模式（cookie+CDN）'}
            />
            <StatusCard
              icon={Server}
              title="CORS"
              status={checks.cors?.status || 'unknown'}
              detail={checks.cors?.detail}
            />
            {data.hostTelemetry?.disk && (
              <StatusCard
                icon={HardDrive}
                title="服务器磁盘"
                status={data.hostTelemetry.disk.status}
                detail={data.hostTelemetry.disk.detail}
              />
            )}
            {data.hostTelemetry?.backup && (
              <StatusCard
                icon={Archive}
                title="最近自动备份"
                status={data.hostTelemetry.backup.status}
                detail={data.hostTelemetry.backup.detail}
              />
            )}
            {data.hostTelemetry?.ssl && (
              <StatusCard
                icon={ShieldCheck}
                title="SSL 证书"
                status={data.hostTelemetry.ssl.status}
                detail={data.hostTelemetry.ssl.detail}
              />
            )}
          </div>

          <Card>
            <CardHeader>
              <h2 className="font-medium">应用元信息</h2>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <KvRow label="版本" value={data.version} />
              <KvRow label="NODE_ENV" value={data.nodeEnv} />
              <KvRow label="进程已运行" value={formatUptime(data.uptimeSeconds)} />
              {data.retention && (
                <KvRow
                  label="定时数据留存清理"
                  value={
                    data.retention.dryRun
                      ? `演练模式（dry-run，不删除数据；成功同步 ${data.retention.syncSuccessDays} 天 / 失败 ${data.retention.syncFailedDays} 天）`
                      : `已正式开启（成功同步保留 ${data.retention.syncSuccessDays} 天 / 失败 ${data.retention.syncFailedDays} 天 / 类目旧快照自动清理）`
                  }
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <h2 className="font-medium flex items-center gap-2">
                  <Bell className="h-4 w-4 text-primary" /> 运维异常 Webhook 告警
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  支持企业微信 / 钉钉 / 飞书 / 通用 HTTPS Webhook，定时备份失败或租约异常时自动去重推送（加密存储，未配置零开销）
                </p>
              </div>
              <Badge variant={data.opsAlert?.configured ? 'default' : 'secondary'}>
                {data.opsAlert?.configured ? `已配置（${data.opsAlert.host || 'HTTPS'}）` : '未配置'}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="url"
                  value={webhookInput}
                  onChange={(e) => setWebhookInput(e.target.value)}
                  placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
                  className="flex-1 min-w-[260px] h-9 text-xs"
                />
                <Button size="sm" disabled={savingWebhook || !webhookInput.trim()} onClick={() => void saveWebhook(false)}>
                  {savingWebhook ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                  保存配置
                </Button>
                <Button size="sm" variant="outline" disabled={testingWebhook || !data.opsAlert?.configured} onClick={() => void testWebhook()}>
                  {testingWebhook ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                  测试告警推送
                </Button>
                {data.opsAlert?.configured && (
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={savingWebhook} onClick={() => void saveWebhook(true)}>
                    清空停用
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {data.telemetry && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <h2 className="font-medium">系统埋点与接口维护看板（内存零落库）</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    实时统计服务端接口 P95 延迟、慢请求（&gt;1.5s）、5xx 异常与前端页面访问/报错，便于日常排障与维护
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void resetTelemetry()}>
                  清空统计
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-md border bg-muted/20 p-3">
                    <div className="text-xs text-muted-foreground">累计 HTTP 请求</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">{data.telemetry.http.totalRequests.toLocaleString()}</div>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-3">
                    <div className="text-xs text-muted-foreground">5xx 异常数 / 错误率</div>
                    <div className={`mt-1 text-xl font-semibold tabular-nums ${data.telemetry.http.status5xx > 0 ? 'text-destructive' : ''}`}>
                      {data.telemetry.http.status5xx} ({data.telemetry.http.errorRatePct}%)
                    </div>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-3">
                    <div className="text-xs text-muted-foreground">慢接口 (&gt;1.5s)</div>
                    <div className={`mt-1 text-xl font-semibold tabular-nums ${data.telemetry.http.slowRequests > 0 ? 'text-amber-600' : ''}`}>
                      {data.telemetry.http.slowRequests}
                    </div>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-3">
                    <div className="text-xs text-muted-foreground">前端埋点 / 报错</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">
                      {data.telemetry.client.totalEvents} / <span className={data.telemetry.client.errorCount > 0 ? 'text-destructive' : ''}>{data.telemetry.client.errorCount}</span>
                    </div>
                  </div>
                </div>

                {data.telemetry.http.topSlowRoutes.length > 0 && (
                  <div className="overflow-x-auto">
                    <div className="mb-1.5 text-xs font-medium text-muted-foreground">接口 P95 延迟 Top 8</div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-1.5 pr-3 font-medium">路由</th>
                          <th className="py-1.5 pr-3 text-right font-medium">次数</th>
                          <th className="py-1.5 pr-3 text-right font-medium">均值</th>
                          <th className="py-1.5 pr-3 text-right font-medium">P95</th>
                          <th className="py-1.5 pr-3 text-right font-medium">最大</th>
                          <th className="py-1.5 text-right font-medium">5xx</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {data.telemetry.http.topSlowRoutes.map((r) => (
                          <tr key={r.route}>
                            <td className="py-1.5 pr-3 font-mono">{r.route}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums">{r.count}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums">{r.avgMs} ms</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums font-medium">{r.p95Ms} ms</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums text-muted-foreground">{r.maxMs} ms</td>
                            <td className={`py-1.5 text-right tabular-nums ${r.status5xx > 0 ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>{r.status5xx}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {data.telemetry.client.topFeatures.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-xs font-medium text-muted-foreground">高频页面与功能使用热力</div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.telemetry.client.topFeatures.map((f) => (
                        <Badge key={f.key} variant="secondary" className="font-normal">
                          {f.key} · {f.count}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {(data.telemetry.http.recentIncidents.length > 0 || data.telemetry.client.recentErrors.length > 0) && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">近期慢请求 / 5xx / 前端异常</div>
                    <div className="max-h-48 overflow-auto rounded-md border divide-y text-xs">
                      {data.telemetry.http.recentIncidents.slice(0, 8).map((inc, idx) => (
                        <div key={`http-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                          <span className="font-mono">
                            <Badge variant={inc.kind === 'error_5xx' ? 'destructive' : 'outline'} className="mr-1.5 text-[10px]">
                              {inc.statusCode}
                            </Badge>
                            {inc.method} {inc.route}
                          </span>
                          <span className="text-muted-foreground tabular-nums">{inc.durationMs} ms · {inc.at.slice(11, 19)}</span>
                        </div>
                      ))}
                      {data.telemetry.client.recentErrors.slice(0, 8).map((err, idx) => (
                        <div key={`fe-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                          <span className="truncate">
                            <Badge variant="destructive" className="mr-1.5 text-[10px]">前端</Badge>
                            <span className="font-mono">{err.route}</span> · {err.message}
                          </span>
                          <span className="text-muted-foreground tabular-nums">{err.at.slice(11, 19)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {Array.isArray(data.dbTables) && data.dbTables.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <h2 className="font-medium">核心数据库表体积 Top 8</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    实时监控大表膨胀与死元组数量，配合留存清理与 VACUUM 防止磁盘告警
                  </p>
                </div>
                {data.retention && (
                  <Badge variant={data.retention.dryRun ? 'secondary' : 'default'}>
                    {data.retention.dryRun ? '清理演练中' : '自动清理已开启'}
                  </Badge>
                )}
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-4 font-medium">表名</th>
                        <th className="py-2 pr-4 font-medium text-right">总占用</th>
                        <th className="py-2 pr-4 font-medium text-right">活跃行数</th>
                        <th className="py-2 font-medium text-right">死元组</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.dbTables.map((t) => (
                        <tr key={t.name} className="hover:bg-muted/30">
                          <td className="py-2 pr-4 font-mono text-xs">{t.name}</td>
                          <td className="py-2 pr-4 text-right font-medium tabular-nums">{t.totalSize}</td>
                          <td className="py-2 pr-4 text-right tabular-nums text-muted-foreground">{t.liveRows.toLocaleString()}</td>
                          <td className="py-2 text-right tabular-nums text-muted-foreground">{t.deadRows.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      <AiProviderReconciliationPanel />
      <AiCostReconciliationPanel />
    </div>
  );
}

function StatusCard({
  icon: Icon,
  title,
  status,
  detail,
}: {
  icon: React.ElementType;
  title: string;
  status: string;
  detail?: string;
}) {
  const variant = statusVariant(status);
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Icon className="h-4 w-4" />
            <span className="text-sm font-medium">{title}</span>
          </div>
          <Badge variant={variant}>{status}</Badge>
        </div>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">
        {detail || '—'}
      </CardContent>
    </Card>
  );
}

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'ok' || status === 'configured') return 'default';
  if (status === 'fail' || status === 'error' || status === 'unset') return 'destructive';
  if (status === 'warn') return 'outline';
  if (status === 'disabled' || status === 'separated' || status === 'in-process') return 'secondary';
  return 'outline';
}

function KvRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b last:border-b-0 py-1.5">
      <span className="text-muted-foreground">{label}</span>
      <code className="text-xs">{value}</code>
    </div>
  );
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}天 ${h}小时`;
  if (h > 0) return `${h}小时 ${m}分钟`;
  return `${m}分钟`;
}
