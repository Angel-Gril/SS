'use client';

import { useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const VAT_PRESETS = [
  { label: '0% 免税', value: '0' },
  { label: '10% 低税', value: '10' },
  { label: '20% 原俄税', value: '20' },
  { label: '22% 俄新VAT', value: '22' },
];

function rateError(label: string, input: string, max: number) {
  const value = Number(input);
  if (!input.trim() || !Number.isFinite(value) || value < 0 || value > max) {
    return `${label}请输入 0% 至 ${max}% 之间的数值`;
  }
}

export function VatProfitEstimator() {
  const [open, setOpen] = useState(false);
  const [purchaseCny, setPurchaseCny] = useState('28');
  const [shippingCny, setShippingCny] = useState('16');
  const [domesticCny, setDomesticCny] = useState('3');
  const [commissionPct, setCommissionPct] = useState('18');
  const [vatPct, setVatPct] = useState('22');
  const [otherPct, setOtherPct] = useState('3');
  const [targetMarginPct, setTargetMarginPct] = useState('20');
  const [sellPriceCny, setSellPriceCny] = useState('120');

  const calc = useMemo(() => {
    const error = rateError('平台佣金', commissionPct, 60)
      || rateError('增值税 VAT', vatPct, 50)
      || rateError('汇损/杂费', otherPct, 40)
      || rateError('目标净利率', targetMarginPct, 70);
    if (error) return { error };

    const fixed = Math.max(0, Number(purchaseCny) || 0)
      + Math.max(0, Number(shippingCny) || 0)
      + Math.max(0, Number(domesticCny) || 0);
    const comm = Number(commissionPct) / 100;
    const vat = Number(vatPct) / 100;
    const vatEffective = vat > 0 ? vat / (1 + vat) : 0;
    const other = Number(otherPct) / 100;
    const targetMargin = Number(targetMarginPct) / 100;
    const sell = Math.max(0, Number(sellPriceCny) || 0);

    const varRate = comm + vatEffective + other;
    const keep = 1 - varRate;
    const breakEvenPrice = keep > 0.05 ? fixed / keep : null;
    const targetKeep = 1 - varRate - targetMargin;
    const suggestedPrice = targetKeep > 0.05 ? fixed / targetKeep : null;

    const commissionAmt = sell * comm;
    const vatAmt = sell * vatEffective;
    const otherAmt = sell * other;
    const netProfit = sell - fixed - commissionAmt - vatAmt - otherAmt;
    const netMarginPct = sell > 0 ? (netProfit / sell) * 100 : 0;

    return {
      fixed,
      vatEffectivePct: vatEffective * 100,
      commissionAmt,
      vatAmt,
      otherAmt,
      netProfit,
      netMarginPct,
      breakEvenPrice,
      suggestedPrice,
    };
  }, [purchaseCny, shippingCny, domesticCny, commissionPct, vatPct, otherPct, targetMarginPct, sellPriceCny]);

  return (
    <Card>
      <CardHeader className="py-3 flex flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          <CardTitle className="text-sm font-semibold">
            单品含税利润与售价速算器（支持俄罗斯跨境 22% VAT）
          </CardTitle>
          <Badge variant="outline" className="text-[10px]">
            按含税价剥离：售价 × VAT / (1 + VAT)
          </Badge>
        </div>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setOpen((v) => !v)}>
          {open ? (
            <>收起 <ChevronUp className="ml-1 h-3.5 w-3.5" /></>
          ) : (
            <>展开速算 <ChevronDown className="ml-1 h-3.5 w-3.5" /></>
          )}
        </Button>
      </CardHeader>
      {open && (
        <CardContent className="pt-0 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 items-end">
            <div className="space-y-1">
              <Label className="text-xs">采购进价 (¥)</Label>
              <Input type="number" step="0.5" value={purchaseCny} onChange={(e) => setPurchaseCny(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">跨境物流 (¥)</Label>
              <Input type="number" step="0.5" value={shippingCny} onChange={(e) => setShippingCny(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">国内贴单 (¥)</Label>
              <Input type="number" step="0.5" value={domesticCny} onChange={(e) => setDomesticCny(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">平台佣金 (%)</Label>
              <Input type="number" step="0.5" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">增值税 VAT (%)</Label>
              <Input type="number" step="1" value={vatPct} onChange={(e) => setVatPct(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">汇损/杂费 (%)</Label>
              <Input type="number" step="0.5" value={otherPct} onChange={(e) => setOtherPct(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">目标净利率 (%)</Label>
              <Input type="number" step="1" value={targetMarginPct} onChange={(e) => setTargetMarginPct(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">试算售价 (¥)</Label>
              <Input type="number" step="1" value={sellPriceCny} onChange={(e) => setSellPriceCny(e.target.value)} className="h-8 text-xs font-semibold" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">增值税快捷切换：</span>
            {VAT_PRESETS.map((p) => (
              <Button
                key={p.value}
                type="button"
                size="sm"
                variant={vatPct === p.value ? 'default' : 'outline'}
                className="h-6 px-2 text-[11px]"
                onClick={() => setVatPct(p.value)}
              >
                {p.label}
              </Button>
            ))}
            {calc.error === undefined && (
              <span className="ml-2 text-muted-foreground">
                当前含税价实际税负占比：<strong className="text-foreground">{calc.vatEffectivePct.toFixed(2)}%</strong>
              </span>
            )}
          </div>

          {calc.error !== undefined ? (
            <p role="alert" className="text-sm text-destructive">{calc.error}</p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="text-xs text-muted-foreground">税后预估净利（按 ¥{sellPriceCny || '0'} 售价）</div>
                <div className={`text-lg font-bold tabular-nums mt-0.5 ${calc.netProfit >= 0 ? 'text-emerald-600' : 'text-destructive'}`}>
                  ¥ {calc.netProfit.toFixed(2)}（{calc.netMarginPct.toFixed(1)}%）
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  VAT ¥{calc.vatAmt.toFixed(2)} · 佣金 ¥{calc.commissionAmt.toFixed(2)} · 杂费 ¥{calc.otherAmt.toFixed(2)}
                </div>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="text-xs text-muted-foreground">保本最低售价（0% 净利）</div>
                <div className="text-lg font-bold tabular-nums mt-0.5">
                  {calc.breakEvenPrice !== null ? `¥ ${calc.breakEvenPrice.toFixed(2)}` : '扣点超限'}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">低于此价每单必亏（含固定成本 ¥{calc.fixed.toFixed(2)}）</div>
              </div>
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
                <div className="text-xs text-muted-foreground">建议含税售价（达成 {targetMarginPct}% 净利）</div>
                <div className="text-lg font-bold tabular-nums text-primary mt-0.5">
                  {calc.suggestedPrice !== null ? `¥ ${calc.suggestedPrice.toFixed(2)}` : '目标+扣点 ≥ 95%'}
                </div>
                {calc.suggestedPrice !== null && (
                  <button
                    type="button"
                    className="text-[11px] text-primary underline mt-0.5"
                    onClick={() => setSellPriceCny(calc.suggestedPrice!.toFixed(2))}
                  >
                    一键填入试算售价
                  </button>
                )}
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="text-xs text-muted-foreground">固定成本小计</div>
                <div className="text-lg font-bold tabular-nums mt-0.5">¥ {calc.fixed.toFixed(2)}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">采购 + 跨境物流 + 国内贴单</div>
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
