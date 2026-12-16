'use client';

import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Flame, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export interface ProfitBoardRow {
  id: string;
  postingNumber: string | null;
  shopName: string;
  revenue: string;
  profit: string;
  margin: string;
  createdAt: string;
}

const PIE_COLORS = ['#6654f5', '#10b981', '#f59e0b', '#0ea5e9', '#ec4899', '#8b5cf6'];

export function ProfitRankingBoard({ rows }: { rows: ProfitBoardRow[] }) {
  const [rankMode, setRankMode] = useState<'winners' | 'losers'>('winners');

  const dailySeries = useMemo(() => {
    const byDay = new Map<string, { date: string; revenue: number; profit: number }>();
    for (const r of rows) {
      const date = String(r.createdAt || '').slice(5, 10) || '—';
      const cur = byDay.get(date) || { date, revenue: 0, profit: 0 };
      cur.revenue += Number(r.revenue) || 0;
      cur.profit += Number(r.profit) || 0;
      byDay.set(date, cur);
    }
    return [...byDay.values()]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        profit: Number(d.profit.toFixed(2)),
        marginPct: d.revenue > 0 ? Number(((d.profit / d.revenue) * 100).toFixed(1)) : 0,
      }));
  }, [rows]);

  const shopShare = useMemo(() => {
    const byShop = new Map<string, number>();
    for (const r of rows) {
      const name = r.shopName || '未命名店铺';
      byShop.set(name, (byShop.get(name) || 0) + Math.max(0, Number(r.profit) || 0));
    }
    return [...byShop.entries()]
      .map(([name, value]) => ({ name, value: Number(value.toFixed(2)) }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [rows]);

  const topList = useMemo(() => {
    const sorted = [...rows].sort((a, b) =>
      rankMode === 'winners'
        ? (Number(b.profit) || 0) - (Number(a.profit) || 0)
        : (Number(a.profit) || 0) - (Number(b.profit) || 0),
    );
    return sorted.slice(0, 20);
  }, [rows, rankMode]);

  if (!rows.length) return null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2 border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" /> 每日利润额与利润率双轴走势
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={dailySeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="right" orientation="right" unit="%" tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar yAxisId="left" dataKey="profit" name="日利润 (CNY)" fill="#6654f5" radius={[4, 4, 0, 0]} />
                <Area yAxisId="right" type="monotone" dataKey="marginPct" name="利润率 (%)" fill="#10b98122" stroke="none" />
                <Line yAxisId="right" type="monotone" dataKey="marginPct" name="利润率 (%)" stroke="#10b981" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">店铺盈利占比环图</CardTitle>
          </CardHeader>
          <CardContent className="h-[260px] flex flex-col items-center justify-center">
            {shopShare.length === 0 ? (
              <div className="text-xs text-muted-foreground">当前区间暂无正利润订单</div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie data={shopShare} dataKey="value" nameKey="name" innerRadius={48} outerRadius={76} paddingAngle={3}>
                      {shopShare.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: any) => `¥ ${v}`} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="mt-2 flex flex-wrap justify-center gap-2 text-[11px]">
                  {shopShare.map((s, idx) => (
                    <span key={s.name} className="inline-flex items-center gap-1 text-muted-foreground">
                      <span className="h-2 w-2 rounded-full" style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }} />
                      {s.name} (¥{s.value})
                    </span>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="border-border/60">
        <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            {rankMode === 'winners'
              ? <Flame className="h-4 w-4 text-emerald-500" />
              : <TrendingDown className="h-4 w-4 text-rose-500" />}
            订单利润排行 TOP 20
          </CardTitle>
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRankMode('winners')}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${rankMode === 'winners' ? 'bg-background text-emerald-600 shadow-xs' : 'text-muted-foreground'}`}
            >
              赚钱王 TOP20
            </button>
            <button
              type="button"
              onClick={() => setRankMode('losers')}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${rankMode === 'losers' ? 'bg-background text-rose-600 shadow-xs' : 'text-muted-foreground'}`}
            >
              亏钱王 TOP20
            </button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 md:grid-cols-2">
            {topList.map((row, idx) => {
              const p = Number(row.profit) || 0;
              return (
                <div key={row.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted font-semibold tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-mono truncate">{row.postingNumber || row.id}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{row.shopName} · 营收 ¥{row.revenue}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className={`font-semibold ${p >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {p >= 0 ? '+' : ''}¥{row.profit}
                    </span>
                    <Badge variant={Number(row.margin) >= 15 ? 'secondary' : 'destructive'} className="text-[10px]">
                      {row.margin}%
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
