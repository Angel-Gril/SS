
'use client';

import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { quoteNoonPrice, type NoonCostingInput } from 'shared/noon-costing';
import { noonMarkets, type NoonMarket } from 'shared/noon-listing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, selectInput } from '@/components/catalog-workspace/fields';

const settings: Array<[keyof NoonCostingInput, string, string?]> = [
  ['costCny', '采购成本（CNY）', '商品每件的实际采购成本'],
  ['fulfilmentCny', '物流与包装（CNY）'],
  ['reserveCny', '其他预留成本（CNY）', '如人工、退件或另计关税。金额按每件填入'],
  ['exchangeCnyPerUnit', '汇率', '填写 1 单位目标币等于多少 CNY，最多六位小数'],
  ['fixedChannelFee', '固定渠道费（目标币）'],
  ['channelFeePercent', '渠道费率（%）', '填写合计的抽佣和同口径费率'],
  ['targetMarginPercent', '目标毛利率（%）', '按预计成交金额计'],
];
const initial: NoonCostingInput = {
  costCny: '', fulfilmentCny: '', reserveCny: '', exchangeCnyPerUnit: '',
  fixedChannelFee: '', channelFeePercent: '', targetMarginPercent: '',
};

export function NoonCostingCalculator({ market, mode, skus, apply }: {
  market: NoonMarket; mode: 'domestic' | 'global'; skus: string[]; apply: (sku: string, amount: string) => boolean;
}) {
  const [value, setValue] = useState(initial);
  const [selected, setSelected] = useState('');
  const [checked, setChecked] = useState(false);
  const estimate = quoteNoonPrice(market, mode, value);
  const currency = mode === 'global' ? 'USD' : noonMarkets[market].currency;
  const sku = skus.includes(selected) ? selected : skus[0] ?? '';
  return <details className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3 sm:p-4">
    <summary className="cursor-pointer text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">定价试算 · {currency}</summary>
    <p className="text-xs leading-5 text-muted-foreground">用于估算单件商品。请按目标项目的费率表填写，ERP 不自动推断佣金、汇率或税。空白的可选成本按 0 计。</p>
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {settings.map(([key, label, help]) => <Field key={key} title={label} help={key === 'exchangeCnyPerUnit' ? '1 ' + currency + ' = 多少 CNY。最多六位小数' : help}>
        <Input value={value[key]} inputMode="decimal" maxLength={16} placeholder={['costCny', 'exchangeCnyPerUnit'].includes(key) ? '必填' : '可选'}
          onChange={e => { setValue(prev => ({ ...prev, [key]: e.target.value })); setChecked(false); }} />
      </Field>)}
    </div>
    <div aria-live="polite">
      {estimate ? <dl className="grid grid-cols-1 gap-3 rounded-md bg-card p-3 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted-foreground">到仓成本</dt><dd className="font-semibold">{estimate.landedCostCny} CNY</dd></div>
        <div><dt className="text-xs text-muted-foreground">保本试算</dt><dd className="font-semibold">{estimate.breakEven} {currency}</dd></div>
        <div><dt className="text-xs text-muted-foreground">目标价</dt><dd className="font-semibold">{estimate.suggestedPrice} {currency}</dd></div>
      </dl> : <p className="text-xs text-muted-foreground">请输入正数采购价和汇率，费率与目标毛利率合计须低于 100%。</p>}
    </div>
    {estimate && <div className="flex flex-wrap items-end gap-3">
      <Field title="应用到变体">
        <select className={selectInput} value={sku} disabled={!skus.length} onChange={e => { setSelected(e.target.value); setChecked(false); }}>
          {!skus.length && <option value="">先填写卖家 SKU</option>}
          {skus.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </Field>
      <Button type="button" variant="outline" size="sm" disabled={!sku} onClick={() => { setChecked(apply(sku, estimate.suggestedPrice)); }}>
        <Calculator className="h-4 w-4" />{checked ? '已回填草稿' : '将目标价填入草稿'}
      </Button>
    </div>}
    {estimate && <p className="text-xs text-muted-foreground">核对汇率时间、税与折扣后再保存，试算输入不会随草稿或请求报文发送。</p>}
  </details>;
}
