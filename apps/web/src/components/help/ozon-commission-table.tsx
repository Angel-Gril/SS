'use client';

import { useMemo, useState } from 'react';
import { Calculator, Search } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface CommissionEntry {
  categoryZh: string;
  categoryRu: string;
  subZh: string;
  tierLow: number;   // <= 135 CNY (~1500 RUB)
  tierMid: number;   // 136 ~ 448 CNY (~1501 ~ 5000 RUB)
  tierHigh: number;  // > 449 CNY (> 5000 RUB)
}

const OZON_COMMISSION_ROWS: CommissionEntry[] = [
  { categoryZh: '服装与配饰', categoryRu: 'Одежда и аксессуары', subZh: '男女装 / 卫衣 / 外套 / 裤装', tierLow: 13, tierMid: 18, tierHigh: 20 },
  { categoryZh: '内衣与袜品', categoryRu: 'Белье и чулочно-носочные изделия', subZh: '保暖内衣 / 文胸 / 袜子 / 打底', tierLow: 13, tierMid: 19, tierHigh: 21 },
  { categoryZh: '鞋类', categoryRu: 'Обувь', subZh: '运动鞋 / 休闲鞋 / 拖鞋 / 靴子', tierLow: 13, tierMid: 17, tierHigh: 19 },
  { categoryZh: '箱包与配饰', categoryRu: 'Сумки, рюкзаки и аксессуары', subZh: '女包 / 背包 / 钱包 / 发夹抓夹', tierLow: 14, tierMid: 19, tierHigh: 21 },
  { categoryZh: '家居日用', categoryRu: 'Дом и сад', subZh: '收纳 / 厨具 / 清洁用品 / 卫浴', tierLow: 14, tierMid: 18, tierHigh: 20 },
  { categoryZh: '美妆与个护', categoryRu: 'Красота и здоровье', subZh: '护肤 / 彩妆 / 化妆刷 / 美发工具', tierLow: 14, tierMid: 19, tierHigh: 21 },
  { categoryZh: '3C 电子配件', categoryRu: 'Аксессуары для электроники', subZh: '手机壳 / 充电线 / 支架 / 耳机壳', tierLow: 14, tierMid: 18, tierHigh: 20 },
  { categoryZh: '音频与数码设备', categoryRu: 'Аудиотехника и гаджеты', subZh: '蓝牙耳机 / 音箱 / 智能手表手环', tierLow: 10, tierMid: 13, tierHigh: 15 },
  { categoryZh: '手机与平板', categoryRu: 'Смартфоны и планшеты', subZh: '智能手机 / 平板电脑', tierLow: 8, tierMid: 10, tierHigh: 12 },
  { categoryZh: '电脑与外设', categoryRu: 'Компьютеры и периферия', subZh: '键盘 / 鼠标 / 拓展坞 / 散热器', tierLow: 10, tierMid: 13, tierHigh: 15 },
  { categoryZh: '小家电', categoryRu: 'Мелкая бытовая техника', subZh: '吹风机 / 挂烫机 / 咖啡机 / 加湿器', tierLow: 11, tierMid: 14, tierHigh: 16 },
  { categoryZh: '运动与户外', categoryRu: 'Спорт и отдых', subZh: '健身器材 / 骑行配件 / 露营装备', tierLow: 13, tierMid: 17, tierHigh: 19 },
  { categoryZh: '汽车用品', categoryRu: 'Автотовары', subZh: '车载支架 / 脚垫 / 清洁工具 / 灯具', tierLow: 13, tierMid: 17, tierHigh: 19 },
  { categoryZh: '母婴与玩具', categoryRu: 'Детские товары и игрушки', subZh: '益智玩具 / 毛绒 / 婴儿用品', tierLow: 13, tierMid: 17, tierHigh: 19 },
  { categoryZh: '宠物用品', categoryRu: 'Товары для животных', subZh: '猫砂盆 / 牵引绳 / 宠物玩具 / 窝垫', tierLow: 13, tierMid: 17, tierHigh: 19 },
  { categoryZh: '五金与工具', categoryRu: 'Строительство и ремонт', subZh: '手动工具 / 测量仪器 / 灯具配件', tierLow: 12, tierMid: 16, tierHigh: 18 },
  { categoryZh: '文具与办公', categoryRu: 'Канцелярские товары', subZh: '笔记本 / 笔类 / 桌面收纳', tierLow: 14, tierMid: 19, tierHigh: 21 },
  { categoryZh: '珠宝与饰品', categoryRu: 'Ювелирные изделия и бижутерия', subZh: '耳饰 / 项链 / 手链 / 戒指', tierLow: 14, tierMid: 20, tierHigh: 22 },
];

export function OzonCommissionTable() {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<CommissionEntry>(OZON_COMMISSION_ROWS[0]!);
  const [costCny, setCostCny] = useState('35');
  const [shippingCny, setShippingCny] = useState('18');
  const [sellCny, setSellCny] = useState('98');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return OZON_COMMISSION_ROWS;
    return OZON_COMMISSION_ROWS.filter(
      (r) =>
        r.categoryZh.toLowerCase().includes(q)
        || r.categoryRu.toLowerCase().includes(q)
        || r.subZh.toLowerCase().includes(q),
    );
  }, [query]);

  const sellNum = Math.max(0, Number(sellCny) || 0);
  const costNum = Math.max(0, Number(costCny) || 0);
  const shipNum = Math.max(0, Number(shippingCny) || 0);
  const activeRate = sellNum <= 135 ? picked.tierLow : sellNum <= 448 ? picked.tierMid : picked.tierHigh;
  const commissionCny = (sellNum * activeRate) / 100;
  const netProfitCny = sellNum - costNum - shipNum - commissionCny;
  const marginPct = sellNum > 0 ? (netProfitCny / sellNum) * 100 : 0;

  return (
    <Card className="border-border/60 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)]">
      <CardHeader className="pb-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold">Ozon 跨境类目佣金检索表（三档阶梯）</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              支持中/俄文检索类目，点选任意类目自动带入下方利润试算器（费率按 Ozon Global 跨境阶梯参考）
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索类目中文 / 俄文，如：内衣 / Белье"
              className="h-9 pl-8 text-xs"
            />
          </div>
        </div>

        {/* 快速定价利润试算条 */}
        <div className="rounded-xl border bg-blue-50/50 dark:bg-blue-950/20 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
              <Calculator className="h-3.5 w-3.5 text-primary" />
              当前试算类目：{picked.categoryZh}（{picked.categoryRu}）
            </span>
            <Badge variant="secondary" className="text-[11px]">
              适用佣金档位：{activeRate}%（{sellNum <= 135 ? '≤ 135 元' : sellNum <= 448 ? '136 ~ 448 元' : '> 449 元'}）
            </Badge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end text-xs">
            <div>
              <label className="text-[11px] text-muted-foreground">采购价 (¥)</label>
              <Input type="number" value={costCny} onChange={(e) => setCostCny(e.target.value)} className="h-8 text-xs bg-card mt-0.5" />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">跨境运费 (¥)</label>
              <Input type="number" value={shippingCny} onChange={(e) => setShippingCny(e.target.value)} className="h-8 text-xs bg-card mt-0.5" />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">目标售价 (¥)</label>
              <Input type="number" value={sellCny} onChange={(e) => setSellCny(e.target.value)} className="h-8 text-xs bg-card mt-0.5" />
            </div>
            <div className="rounded-lg bg-card border px-2.5 py-1.5">
              <div className="text-[10px] text-muted-foreground">平台佣金</div>
              <div className="font-semibold tabular-nums">¥{commissionCny.toFixed(2)}</div>
            </div>
            <div className="rounded-lg bg-card border px-2.5 py-1.5">
              <div className="text-[10px] text-muted-foreground">预估净利 / 毛利率</div>
              <div className={`font-semibold tabular-nums ${netProfitCny >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                ¥{netProfitCny.toFixed(2)} ({marginPct.toFixed(1)}%)
              </div>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">一级类目（中文 / 俄文）</th>
                <th className="px-3 py-2 text-left font-medium">覆盖子类目</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">≤ 135 元</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">136 ～ 448 元</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">&gt; 449 元</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">试算</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((row) => {
                const isSelected = row.categoryZh === picked.categoryZh;
                return (
                  <tr
                    key={row.categoryZh}
                    onClick={() => setPicked(row)}
                    className={`cursor-pointer transition-colors hover:bg-muted/40 ${isSelected ? 'bg-primary/5' : ''}`}
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-foreground">{row.categoryZh}</div>
                      <div className="text-[11px] text-muted-foreground">{row.categoryRu}</div>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">{row.subZh}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-700">{row.tierLow}%</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-blue-700">{row.tierMid}%</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-amber-700">{row.tierHigh}%</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className="text-[11px] text-primary font-medium">
                        {isSelected ? '已选中' : '带入'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    未找到匹配「{query}」的类目
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
