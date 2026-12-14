'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { convertToCny, formatCurrency } from '@/lib/utils';
import {
  ComposedChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

interface TrendPoint {
  date: string;
  orders: number;
  revenue: number;
  revenueCny?: number;
}

export function OrderChart() {
  const [data, setData] = useState<TrendPoint[]>([]);
  const [days, setDays] = useState<14 | 30>(30);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.get<TrendPoint[]>(`/api/dashboard/order-trend?days=${days}`).then((res) => {
      if (res.code === 1 && res.data) {
        setData(
          res.data.map((d) => ({
            ...d,
            revenueCny: typeof d.revenueCny === 'number' ? d.revenueCny : Math.round(convertToCny(d.revenue, 'RUB') * 100) / 100,
          })),
        );
      }
      setLoading(false);
    });
  }, [days]);

  const summary = useMemo(() => {
    const totalOrders = data.reduce((s, d) => s + d.orders, 0);
    const totalRevenueCny = data.reduce((s, d) => s + (d.revenueCny ?? 0), 0);
    const avgOrder = totalOrders > 0 ? totalRevenueCny / totalOrders : 0;
    return { totalOrders, totalRevenueCny, avgOrder };
  }, [data]);

  return (
    <Card className="border-border/60 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)]">
      <CardHeader className="pb-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold">销售与订单双轴趋势</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">蓝色曲线为折算人民币销售额，浅蓝柱为日订单量</p>
          </div>
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
            {([14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  days === d ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                近 {d} 天
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2">
            <div className="text-[11px] text-muted-foreground">{`近 ${days} 天销售额`}</div>
            <div className="text-base font-semibold tabular-nums text-foreground mt-0.5">
              {formatCurrency(summary.totalRevenueCny, 'CNY')}
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2">
            <div className="text-[11px] text-muted-foreground">{`近 ${days} 天订单`}</div>
            <div className="text-base font-semibold tabular-nums text-foreground mt-0.5">
              {summary.totalOrders.toLocaleString()} 单
            </div>
          </div>
          <div className="rounded-lg bg-slate-100/80 dark:bg-slate-800/40 px-3 py-2">
            <div className="text-[11px] text-muted-foreground">{`近 ${days} 天客单价`}</div>
            <div className="text-base font-semibold tabular-nums text-foreground mt-0.5">
              {formatCurrency(summary.avgOrder, 'CNY')}
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">加载趋势数据...</div>
        ) : data.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">暂无订单趋势数据</div>
        ) : (
          <ResponsiveContainer width="100%" height={256}>
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="colorRevenueCny" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border/70" />
              <XAxis
                dataKey="date"
                tickFormatter={(v) => String(v).slice(5)}
                className="text-xs"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
              />
              <YAxis
                yAxisId="rev"
                className="text-xs"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickFormatter={(v) => `¥${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
              />
              <YAxis
                yAxisId="ord"
                orientation="right"
                className="text-xs"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                allowDecimals={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'hsl(var(--card))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: '10px',
                  fontSize: '12px',
                }}
                labelFormatter={(v) => `日期: ${v}`}
                formatter={(value: number, name: string) => [
                  name === 'orders' ? `${value} 单` : formatCurrency(value, 'CNY'),
                  name === 'orders' ? '日订单量' : '日销售额 (CNY)',
                ]}
              />
              <Bar
                yAxisId="ord"
                dataKey="orders"
                fill="hsl(var(--primary))"
                fillOpacity={0.18}
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
              />
              <Area
                yAxisId="rev"
                type="monotone"
                dataKey="revenueCny"
                stroke="hsl(var(--primary))"
                fillOpacity={1}
                fill="url(#colorRevenueCny)"
                strokeWidth={2.2}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
