'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';

interface RankedSku {
  sku: string;
  title: string;
  units: number;
  revenueCny: number;
  costCny: number;
  profitCny: number;
  marginPct: number;
}

interface ProfitRankingPayload {
  earners: RankedSku[];
  losers: RankedSku[];
}

export function ProfitRankingCard() {
  const [tab, setTab] = useState<'earners' | 'losers'>('earners');
  const [data, setData] = useState<ProfitRankingPayload>({ earners: [], losers: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<ProfitRankingPayload>('/api/dashboard/profit-ranking').then((res) => {
      if (res.code === 1 && res.data) setData(res.data);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const rows = tab === 'earners' ? data.earners : data.losers;

  return (
    <Card className="border-border/60 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold">近 30 天商品盈亏排行</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">基于实际订单折算 CNY 与采购成本自动核算</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('earners')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                  tab === 'earners' ? 'bg-card text-emerald-700 shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                赚钱王 TOP 5
              </button>
              <button
                type="button"
                onClick={() => setTab('losers')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                  tab === 'losers' ? 'bg-card text-rose-700 shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <TrendingDown className="h-3.5 w-3.5" />
                亏钱王 TOP 5
              </button>
            </div>
            <Link href="/finance/profit" className="text-xs text-primary hover:underline inline-flex items-center gap-0.5">
              明细 <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="py-10 text-center text-xs text-muted-foreground">正在核算近 30 天商品毛利...</div>
        ) : rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground">
            {tab === 'earners' ? '近 30 天暂无已成交订单数据' : '太棒了，近 30 天暂无负毛利或低毛利商品'}
          </div>
        ) : (
          <div className="divide-y">
            {rows.map((row, idx) => (
              <div key={row.sku} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      idx === 0
                        ? tab === 'earners'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-rose-100 text-rose-700'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{row.title}</div>
                    <div className="text-[11px] text-muted-foreground font-mono">
                      {row.sku} · 售 {row.units} 件 · 营收 {formatCurrency(row.revenueCny, 'CNY')}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className={`text-sm font-semibold tabular-nums ${row.profitCny >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {row.profitCny >= 0 ? '+' : ''}{formatCurrency(row.profitCny, 'CNY')}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    毛利率 {row.marginPct.toFixed(1)}%
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
