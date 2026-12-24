'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Send,
  Upload,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { CollectWorkflowTabs } from '@/components/collect-workflow-tabs';
import { api } from '@/lib/api';
import {
  buildXlsxWorkbookBytes,
  parseCostingSpreadsheetRows,
  parseCsvOrTsvText,
  parseXlsxWorkbook,
  type NormalizedCostingSpreadsheetRow,
  type ParsedSheet,
} from 'shared/xlsx-codec';
import type { UnifiedCostingResult } from 'shared/ozon-costing-engine';

interface EvaluatedRow {
  rowIndex: number;
  ozonSku: string;
  ozonUrl: string;
  ozonTitle: string;
  ozonImage: string;
  weightGrams: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  commissionPct?: number | null;
  supplierQuotePricesCny?: number[];
  salesSchema: string;
  sellerOrigin: 'crossborder' | 'russia_local' | 'unknown';
  sourceUrl: string;
  sourcePlatform: string;
  supplierTitle: string;
  quoteSource: 'input' | 'l1_cache' | 'l2_cloud' | 'none';
  costing: UnifiedCostingResult;
}

const VAT_PRESETS = [
  { label: '0%（免税/对比）', value: 0 },
  { label: '5%（简易税率）', value: 5 },
  { label: '22%（俄跨境 VAT）', value: 22 },
] as const;

const BATCH_CHUNK_SIZE = 400;

function parseNonNegNumber(raw: string, fallback: number): number {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return fallback;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function downloadBytes(bytes: Uint8Array, filename: string, mimeType: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export default function BatchCostingWorkbenchPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const evalSeqRef = useRef(0);

  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [sourceFilename, setSourceFilename] = useState('');
  const [rawItems, setRawItems] = useState<NormalizedCostingSpreadsheetRow[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);

  // 全局核价参数（默认 22% VAT，20% 目标毛利）
  const [vatPct, setVatPct] = useState<number>(22);
  const [targetMarginPct, setTargetMarginPct] = useState('20');
  const [commissionPct, setCommissionPct] = useState('18');
  const [domesticFeeCny, setDomesticFeeCny] = useState('3');
  const [otherRatePct, setOtherRatePct] = useState('3');
  const [lookupCachedImageQuotes, setLookupCachedImageQuotes] = useState(true);
  const [allowCloudImageSearch, setAllowCloudImageSearch] = useState(false);

  const [evaluating, setEvaluating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [evaluatedRows, setEvaluatedRows] = useState<EvaluatedRow[]>([]);
  const [evaluatedVatPct, setEvaluatedVatPct] = useState<number>(22);
  const [resultsStale, setResultsStale] = useState(false);
  const [liveRate, setLiveRate] = useState<number | null>(null);
  const [rateSource, setRateSource] = useState<'explicit' | 'db' | 'fallback'>('fallback');
  const [cloudConfigured, setCloudConfigured] = useState(false);
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | 'RECOMMEND' | 'REVIEW' | 'REJECT'>('ALL');
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(new Set());

  const rowKey = (row: EvaluatedRow, idx: number) => `${row.rowIndex}-${row.ozonSku || idx}`;

  function invalidateEvaluatedResults() {
    if (evaluatedRows.length > 0) {
      setResultsStale(true);
      setSelectedRowKeys(new Set());
    }
  }

  function applySheetRows(rows: string[][], filenameLabel: string) {
    evalSeqRef.current += 1;
    const parsed = parseCostingSpreadsheetRows(rows);
    setRawItems(parsed.items);
    setEvaluatedRows([]);
    setResultsStale(false);
    setSelectedRowKeys(new Set());
    setSourceFilename(filenameLabel);
    if (!parsed.items.length) {
      toast({
        title: '未解析到有效商品行',
        description: '请确认表格至少包含 SKU / 详情页地址 / 售价 / 重量等列',
        variant: 'destructive',
      });
    } else {
      toast({
        title: `已加载 ${parsed.items.length} 条商品`,
        description: '确认顶部 VAT / 目标毛利率后，点击「开始批量核价」即可核算。',
      });
    }
  }

  async function handleFileChange(file: File | null) {
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const parsedSheets = await parseXlsxWorkbook(new Uint8Array(buffer));
        if (!parsedSheets.length) throw new Error('工作簿中没有任何工作表');
        setSheets(parsedSheets);
        setActiveSheetIdx(0);
        applySheetRows(parsedSheets[0]!.rows, file.name);
      } else {
        const text = await file.text();
        const rows = parseCsvOrTsvText(text);
        setSheets([{ name: file.name, rows }]);
        setActiveSheetIdx(0);
        applySheetRows(rows, file.name);
      }
    } catch (err) {
      toast({
        title: '解析表格失败',
        description: err instanceof Error ? err.message : '请确认文件为标准 .xlsx 或 UTF-8 .csv',
        variant: 'destructive',
      });
    }
  }

  function handleSwitchSheet(index: number) {
    const target = sheets[index];
    if (!target) return;
    setActiveSheetIdx(index);
    applySheetRows(target.rows, `${sourceFilename} / ${target.name}`);
  }

  function handleParsePaste() {
    if (!pasteText.trim()) return;
    const rows = parseCsvOrTsvText(pasteText);
    setSheets([{ name: '粘贴清单', rows }]);
    setActiveSheetIdx(0);
    applySheetRows(rows, '粘贴清单');
    setShowPasteBox(false);
  }

  function handleDownloadTemplate() {
    const bytes = buildXlsxWorkbookBytes([{
      name: '核价清单模板',
      headers: ['详情页地址', 'SKU', 'Ozon标题', 'Ozon售价(RUB)', '重量(g)', '采购成本(CNY)', '货源链接', '货源标题', '发货模式'],
      rows: [
        ['https://www.ozon.ru/product/3246701037/', '3246701037', 'Термос стальной 500 мл', 1700, 450, 22, 'https://detail.1688.com/offer/123456.html', '304不锈钢保温杯500ml', 'CROSSBORDER'],
        ['https://www.ozon.ru/product/1949732194/', '1949732194', 'Салфетки для уборки набор 5 шт', 680, 190, 9.5, '', '厨房抹布5条装', 'FBO'],
      ],
    }]);
    downloadBytes(
      bytes,
      'ss-erp-batch-costing-template.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  async function handleRunBatchCosting() {
    if (!rawItems.length) {
      toast({ title: '请先导入 .xlsx / .csv 或粘贴商品清单', variant: 'destructive' });
      return;
    }
    const seq = ++evalSeqRef.current;
    setEvaluating(true);
    setResultsStale(false);
    try {
      const config = {
        vatPct,
        targetMarginPct: parseNonNegNumber(targetMarginPct, 20),
        commissionPct: parseNonNegNumber(commissionPct, 18),
        domesticFeeCny: parseNonNegNumber(domesticFeeCny, 3),
        otherRatePct: parseNonNegNumber(otherRatePct, 3),
        lookupCachedImageQuotes,
        allowCloudImageSearch,
      };
      const mergedRows: EvaluatedRow[] = [];
      let detectedRate: number | null = null;
      let detectedRateSource: 'explicit' | 'db' | 'fallback' = 'fallback';
      let detectedCloud = false;

      for (let offset = 0; offset < rawItems.length; offset += BATCH_CHUNK_SIZE) {
        if (evalSeqRef.current !== seq) return;
        const chunk = rawItems.slice(offset, offset + BATCH_CHUNK_SIZE);
        const res = await api.post<{
          config: { cnyToRubRate: number; rateSource?: 'explicit' | 'db' | 'fallback'; cloudImageSearchConfigured: boolean };
          rows: EvaluatedRow[];
        }>('/api/source-candidates/batch-costing', { config, items: chunk });
        if (evalSeqRef.current !== seq) return;
        if (res.code !== 1 || !res.data) {
          throw new Error(res.msg || `第 ${offset + 1} 行起核价失败`);
        }
        detectedRate = res.data.config.cnyToRubRate;
        detectedRateSource = res.data.config.rateSource || 'fallback';
        detectedCloud = res.data.config.cloudImageSearchConfigured;
        mergedRows.push(...res.data.rows);
      }

      if (evalSeqRef.current !== seq) return;
      setLiveRate(detectedRate);
      setRateSource(detectedRateSource);
      setCloudConfigured(detectedCloud);
      setEvaluatedRows(mergedRows);
      setEvaluatedVatPct(vatPct);
      setResultsStale(false);

      // 默认自动勾选所有“允许上架”的行
      const autoSelected = new Set<string>();
      mergedRows.forEach((row, idx) => {
        if (row.costing.verdict === 'RECOMMEND') autoSelected.add(rowKey(row, idx));
      });
      setSelectedRowKeys(autoSelected);

      const rec = mergedRows.filter((r) => r.costing.verdict === 'RECOMMEND').length;
      const rev = mergedRows.filter((r) => r.costing.verdict === 'REVIEW').length;
      const rej = mergedRows.filter((r) => r.costing.verdict === 'REJECT').length;
      toast({
        title: `批量核价完成（共 ${mergedRows.length} 件）`,
        description: `允许上架 ${rec} 件 · 需人工复核 ${rev} 件 · 淘汰 ${rej} 件`,
      });
    } catch (err) {
      if (evalSeqRef.current !== seq) return;
      setEvaluatedRows([]);
      setSelectedRowKeys(new Set());
      toast({
        title: '批量核价失败',
        description: err instanceof Error ? err.message : '请求异常',
        variant: 'destructive',
      });
    } finally {
      if (evalSeqRef.current === seq) setEvaluating(false);
    }
  }

  function handleExportResultXlsx() {
    if (!evaluatedRows.length) return;
    try {
      const bytes = buildXlsxWorkbookBytes([{
        name: '合并信息以及利润计算',
        headers: [
          'SKU', '详情页地址', 'Ozon标题', '原Ozon售价(RUB)', '核算售价(CNY)',
          '重量(g)', '可信采购价(CNY)', '运费档位', '跨境运费(CNY)', '佣金率(%)',
          'VAT税率(%)', 'VAT税额(CNY)', '税后净利(CNY)', '税后毛利率(%)',
          '目标建议价(CNY)', '目标建议价(RUB)', '发货模式', '卖家来源', '是否允许上架',
          '风险标记', '判定与淘汰原因', '货源平台', '货源链接', '货源标题',
        ],
        rows: evaluatedRows.map((row) => [
          row.ozonSku,
          row.ozonUrl,
          row.ozonTitle,
          row.costing.ozonPriceRub,
          row.costing.sellPriceCny,
          row.weightGrams ?? '',
          row.costing.purchaseCostCny,
          row.costing.shipping.tierLabel,
          row.costing.shipping.shippingCny,
          row.costing.commissionPct,
          row.costing.vatPct,
          row.costing.vatAmountCny,
          row.costing.profitAfterVatCny,
          row.costing.marginAfterVatPct,
          row.costing.suggestedSellPriceCny ?? '',
          row.costing.suggestedSellPriceRub ?? '',
          row.salesSchema,
          row.sellerOrigin === 'russia_local' ? '俄本土卖家(建议独立建卡)' : row.sellerOrigin === 'crossborder' ? '跨境卖家' : '未知',
          row.costing.verdictLabel,
          row.costing.riskFlags.join(', '),
          row.costing.reason,
          row.sourcePlatform,
          row.sourceUrl,
          row.supplierTitle,
        ]),
      }]);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBytes(
        bytes,
        `ss-erp-costing-result-${dateStr}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      toast({ title: `已导出 ${evaluatedRows.length} 条核价结果 (.xlsx)` });
    } catch (err) {
      toast({
        title: '导出 Excel 失败',
        description: err instanceof Error ? err.message : '浏览器生成文件失败',
        variant: 'destructive',
      });
    }
  }

  async function handleImportApprovedToCollect() {
    if (resultsStale) {
      toast({ title: '核价参数已修改，请先重新点击「开始批量核价」', variant: 'destructive' });
      return;
    }
    const chosen = evaluatedRows.filter((row, idx) =>
      selectedRowKeys.has(rowKey(row, idx)) && row.costing.verdict !== 'REJECT',
    );
    if (!chosen.length) {
      toast({ title: '请先勾选至少一条非淘汰商品', variant: 'destructive' });
      return;
    }
    setImporting(true);
    let totalImported = 0;
    let finalRedirectUrl = '/collect';
    try {
      const config = {
        vatPct: evaluatedVatPct,
        targetMarginPct: parseNonNegNumber(targetMarginPct, 20),
        commissionPct: parseNonNegNumber(commissionPct, 18),
        domesticFeeCny: parseNonNegNumber(domesticFeeCny, 3),
        otherRatePct: parseNonNegNumber(otherRatePct, 3),
        ...(liveRate ? { cnyToRubRate: liveRate } : {}),
      };
      for (let offset = 0; offset < chosen.length; offset += 200) {
        const chunk = chosen.slice(offset, offset + 200).map((r) => ({
          ozonSku: r.ozonSku,
          ozonUrl: r.ozonUrl,
          ozonTitle: r.ozonTitle,
          ozonImage: r.ozonImage,
          ozonPriceRub: r.costing.ozonPriceRub,
          ozonPriceCny: r.costing.sellPriceCny,
          weightGrams: r.weightGrams,
          lengthMm: r.lengthMm ?? null,
          widthMm: r.widthMm ?? null,
          heightMm: r.heightMm ?? null,
          commissionPct: r.commissionPct ?? r.costing.commissionPct,
          purchaseCostCny: r.costing.purchaseCostCny,
          supplierQuotePricesCny: r.supplierQuotePricesCny,
          sourceUrl: r.sourceUrl,
          sourcePlatform: r.sourcePlatform,
          supplierTitle: r.supplierTitle,
          salesSchema: r.salesSchema,
        }));
        const res = await api.post<{ importedCount: number; redirectUrl?: string }>('/api/source-candidates/batch-import-to-collect', {
          config,
          items: chunk,
        });
        if (res.code !== 1) throw new Error(res.msg || `第 ${offset + 1} 条起导入待上架库失败`);
        totalImported += res.data?.importedCount ?? chunk.length;
        if (res.data?.redirectUrl === '/collect/source') finalRedirectUrl = '/collect/source';
      }
      toast({
        title: `已导入 ${totalImported} 件商品至待上架库`,
        description: `已附带货源链接、可信采购价、${evaluatedVatPct}% VAT 核价快照与建议定价，正在跳转对应商品库。`,
      });
      router.push(finalRedirectUrl);
    } catch (err) {
      toast({
        title: totalImported > 0 ? `部分导入成功（已入库 ${totalImported} 件，后续批次失败）` : '导入待上架库失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    } finally {
      setImporting(false);
    }
  }

  const summary = useMemo(() => {
    const rec = evaluatedRows.filter((r) => r.costing.verdict === 'RECOMMEND').length;
    const rev = evaluatedRows.filter((r) => r.costing.verdict === 'REVIEW').length;
    const rej = evaluatedRows.filter((r) => r.costing.verdict === 'REJECT').length;
    return { total: evaluatedRows.length, rec, rev, rej };
  }, [evaluatedRows]);

  const visibleRows = useMemo(() => {
    return evaluatedRows
      .map((row, idx) => ({ row, idx, key: rowKey(row, idx) }))
      .filter(({ row }) => verdictFilter === 'ALL' || row.costing.verdict === verdictFilter);
  }, [evaluatedRows, verdictFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">批量核价与导入上架工作台</h1>
          <p className="text-sm text-muted-foreground mt-1">
            导入扩展或本地工具导出的 .xlsx / .csv 清单，按统一含税引擎（去极值报价池 + 真实运费档 + 22% VAT + 多件装风控）秒级核算，导出二次核价表或一键送入待上架库。
          </p>
        </div>
        <CollectWorkflowTabs active="costing" />
      </div>

      {/* 第一步：导入表格 + 核价参数 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-1">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4" />
              1. 导入核价清单（.xlsx / .csv）
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-4 w-4 mr-1.5" />
                选择 .xlsx / .csv 文件
              </Button>
              <Button type="button" variant="outline" onClick={() => setShowPasteBox((v) => !v)}>
                {showPasteBox ? '收起粘贴框' : '粘贴表格文本'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleDownloadTemplate}>
                <Download className="h-3.5 w-3.5 mr-1" />
                示例模板
              </Button>
            </div>

            {showPasteBox && (
              <div className="space-y-2">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={5}
                  placeholder="可直接从 Excel 复制多行粘贴到这里（首行需含表头，如 SKU、售价、重量、采购成本）"
                  className="w-full rounded-md border bg-background p-2 text-xs font-mono"
                />
                <Button type="button" size="sm" onClick={handleParsePaste}>解析粘贴内容</Button>
              </div>
            )}

            {sheets.length > 1 && (
              <div className="space-y-1">
                <Label className="text-xs">选择工作表（检测到多 Sheet）</Label>
                <div className="flex flex-wrap gap-1.5">
                  {sheets.map((s, idx) => (
                    <Button
                      key={`${s.name}-${idx}`}
                      type="button"
                      size="sm"
                      variant={idx === activeSheetIdx ? 'default' : 'outline'}
                      className="h-7 text-xs"
                      onClick={() => handleSwitchSheet(idx)}
                    >
                      {s.name} ({Math.max(0, s.rows.length - 1)})
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground space-y-1">
              <div>当前文件：<span className="font-medium text-foreground">{sourceFilename || '未选择'}</span></div>
              <div>已解析商品：<span className="font-semibold text-foreground">{rawItems.length}</span> 条（自动识别中英文表头与重量单位 g/kg）</div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Calculator className="h-4 w-4" />
              2. 统一核价参数（默认 22% 俄跨境 VAT + 20% 目标毛利）
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">增值税 VAT（含税倒算）：</span>
              {VAT_PRESETS.map((p) => (
                <Button
                  key={p.value}
                  type="button"
                  size="sm"
                  variant={vatPct === p.value ? 'default' : 'outline'}
                  className="h-7 text-xs"
                  onClick={() => { setVatPct(p.value); invalidateEvaluatedResults(); }}
                >
                  {p.label}
                </Button>
              ))}
              {liveRate && (
                <Badge variant="outline" className="ml-auto text-xs">
                  {rateSource === 'db' ? '实时汇率' : rateSource === 'explicit' ? '指定汇率' : '默认兜底汇率'}：1 CNY = {liveRate} RUB
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">目标税后毛利率 (%)</Label>
                <Input type="number" value={targetMarginPct} onChange={(e) => { setTargetMarginPct(e.target.value); invalidateEvaluatedResults(); }} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">默认佣金率 (%)</Label>
                <Input type="number" value={commissionPct} onChange={(e) => { setCommissionPct(e.target.value); invalidateEvaluatedResults(); }} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">国内运费/贴单 (CNY)</Label>
                <Input type="number" value={domesticFeeCny} onChange={(e) => { setDomesticFeeCny(e.target.value); invalidateEvaluatedResults(); }} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">汇损/退货杂费 (%)</Label>
                <Input type="number" value={otherRatePct} onChange={(e) => { setOtherRatePct(e.target.value); invalidateEvaluatedResults(); }} className="h-8 text-sm" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lookupCachedImageQuotes}
                  onChange={(e) => setLookupCachedImageQuotes(e.target.checked)}
                />
                <span>缺采购价时自动查 L1 团队 24h 1688 缓存报价池（0 风控）</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowCloudImageSearch}
                  onChange={(e) => setAllowCloudImageSearch(e.target.checked)}
                />
                <span>L1 未命中时启用 L2 云端商用图搜{cloudConfigured ? '（已配置）' : '（需管理员配置接口）'}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" onClick={() => void handleRunBatchCosting()} disabled={evaluating || !rawItems.length}>
                {evaluating && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                开始批量核价（{rawItems.length} 件）
              </Button>
              <Button type="button" variant="outline" onClick={handleExportResultXlsx} disabled={!evaluatedRows.length}>
                <Download className="h-4 w-4 mr-1.5" />
                导出二次核价表 (.xlsx)
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleImportApprovedToCollect()}
                disabled={importing || resultsStale || selectedRowKeys.size === 0}
              >
                {importing ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}
                勾选导入待上架库（{selectedRowKeys.size}）
              </Button>
            </div>
            {resultsStale && (
              <div className="rounded-md border border-amber-300 bg-amber-50/80 px-3 py-1.5 text-xs text-amber-900">
                核价参数已变更，当前下方结果基于旧参数（VAT {evaluatedVatPct}%），请点击「开始批量核价」刷新后再导入。
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 第三步：汇总与结果明细 */}
      {evaluatedRows.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">3. 核价结果明细</CardTitle>
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['ALL', `全部 (${summary.total})`],
                  ['RECOMMEND', `允许上架 (${summary.rec})`],
                  ['REVIEW', `需复核 (${summary.rev})`],
                  ['REJECT', `淘汰 (${summary.rej})`],
                ] as const).map(([key, label]) => (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={verdictFilter === key ? 'default' : 'outline'}
                    className="h-7 text-xs"
                    onClick={() => setVerdictFilter(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 border-y">
                <tr>
                  <th className="px-3 py-2 text-left w-8">
                    <input
                      type="checkbox"
                      checked={visibleRows.some((r) => r.row.costing.verdict !== 'REJECT') && visibleRows.filter((r) => r.row.costing.verdict !== 'REJECT').every((r) => selectedRowKeys.has(r.key))}
                      onChange={(e) => {
                        const next = new Set(selectedRowKeys);
                        visibleRows.forEach((r) => {
                          if (r.row.costing.verdict === 'REJECT') return;
                          if (e.target.checked) next.add(r.key);
                          else next.delete(r.key);
                        });
                        setSelectedRowKeys(next);
                      }}
                    />
                  </th>
                  <th className="px-3 py-2 text-left">SKU / 商品</th>
                  <th className="px-3 py-2 text-right">Ozon 售价</th>
                  <th className="px-3 py-2 text-right">重量 / 运费</th>
                  <th className="px-3 py-2 text-right">可信采购价</th>
                  <th className="px-3 py-2 text-right">VAT ({evaluatedVatPct}%)</th>
                  <th className="px-3 py-2 text-right">税后净利 / 毛利率</th>
                  <th className="px-3 py-2 text-right">建议售价</th>
                  <th className="px-3 py-2 text-left">结论与风险诊断</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {visibleRows.slice(0, 300).map(({ row, key }) => {
                  const v = row.costing.verdict;
                  return (
                    <tr key={key} className="hover:bg-muted/20">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={v === 'REJECT'}
                          title={v === 'REJECT' ? '淘汰商品默认不可导入' : '勾选导入待上架库'}
                          checked={selectedRowKeys.has(key)}
                          onChange={(e) => {
                            const next = new Set(selectedRowKeys);
                            if (e.target.checked) next.add(key);
                            else next.delete(key);
                            setSelectedRowKeys(next);
                          }}
                        />
                      </td>
                      <td className="px-3 py-2 max-w-[240px]">
                        <div className="font-mono font-medium">
                          {row.ozonUrl ? (
                            <a href={row.ozonUrl} target="_blank" rel="noreferrer" className="hover:underline text-primary">
                              {row.ozonSku || `行 ${row.rowIndex}`}
                            </a>
                          ) : (row.ozonSku || `行 ${row.rowIndex}`)}
                        </div>
                        <div className="text-muted-foreground truncate" title={row.ozonTitle || row.supplierTitle}>
                          {row.ozonTitle || row.supplierTitle || '—'}
                        </div>
                        {row.sellerOrigin === 'russia_local' && (
                          <Badge variant="outline" className="mt-1 text-[10px] border-amber-300 text-amber-700">
                            俄本土源卡 · 须独立建卡
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div>₽{row.costing.ozonPriceRub}</div>
                        <div className="text-muted-foreground">≈ ¥{row.costing.sellPriceCny}</div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div>{row.weightGrams ? `${row.weightGrams}g` : '缺重'}</div>
                        <div className="text-muted-foreground">¥{row.costing.shipping.shippingCny} ({row.costing.shipping.tierLabel})</div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="font-medium">{row.costing.purchaseCostCny > 0 ? `¥${row.costing.purchaseCostCny}` : '缺失'}</div>
                        {row.quoteSource !== 'input' && row.quoteSource !== 'none' && (
                          <div className="text-[10px] text-blue-600">{row.quoteSource === 'l1_cache' ? '团队缓存池' : '云端图搜'}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        ¥{row.costing.vatAmountCny}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className={row.costing.profitAfterVatCny > 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-destructive'}>
                          ¥{row.costing.profitAfterVatCny}
                        </div>
                        <div className="text-muted-foreground">{row.costing.marginAfterVatPct}%</div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {row.costing.suggestedSellPriceCny ? (
                          <>
                            <div>¥{row.costing.suggestedSellPriceCny}</div>
                            <div className="text-muted-foreground">₽{row.costing.suggestedSellPriceRub}</div>
                          </>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2 max-w-[300px]">
                        <div className="flex items-center gap-1.5 mb-1">
                          {v === 'RECOMMEND' && <Badge className="bg-emerald-600 text-white text-[10px]"><CheckCircle2 className="h-3 w-3 mr-0.5" />允许上架</Badge>}
                          {v === 'REVIEW' && <Badge className="bg-amber-500 text-white text-[10px]"><AlertTriangle className="h-3 w-3 mr-0.5" />需复核</Badge>}
                          {v === 'REJECT' && <Badge variant="destructive" className="text-[10px]"><XCircle className="h-3 w-3 mr-0.5" />淘汰</Badge>}
                          {row.sourceUrl && (
                            <a href={row.sourceUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline text-[11px]">
                              查看货源
                            </a>
                          )}
                        </div>
                        <div className="text-muted-foreground break-words leading-snug">{row.costing.reason}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visibleRows.length > 300 && (
              <div className="p-3 text-center text-xs text-muted-foreground border-t">
                页面预览前 300 条；点击「导出二次核价表 (.xlsx)」可导出全部 {evaluatedRows.length} 条完整结果。
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
