'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileDown, Loader2, PackageCheck, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface LabelOrder {
  id: string;
  postingNumber?: string | null;
}

export function LabelPreviewDialog({
  order,
  onClose,
  onOrderUpdated,
}: {
  order: LabelOrder | null;
  onClose: () => void;
  onOrderUpdated?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filename, setFilename] = useState('label.pdf');
  const [reloadKey, setReloadKey] = useState(0);
  const [confirmingStock, setConfirmingStock] = useState(false);
  const [stockConfirmed, setStockConfirmed] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const orderId = order?.id;

  useEffect(() => {
    setStockConfirmed(false);
    setConfirmingStock(false);
    setReloadKey(0);
  }, [orderId]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setPdfUrl(null);
    setError(null);
    setFilename('label.pdf');
    setLoading(!!orderId);
    if (!orderId) return;
    api.get(`/api/orders/${encodeURIComponent(orderId)}/label?format=base64`).then((res: any) => {
      if (!active) return;
      if (res.code === 1 && res.data?.base64) {
        const binary = atob(res.data.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: res.data.contentType || 'application/pdf' }));
        setPdfUrl(objectUrl);
        setFilename(res.data.filename || 'label.pdf');
      } else {
        setError(res.msg || '获取面单失败');
      }
      setLoading(false);
    }).catch(() => {
      if (active) {
        setError('获取面单失败，请检查网络后点击重新获取。');
        setLoading(false);
      }
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [orderId, reloadKey]);

  const isAwaitingPackaging = Boolean(error && /待打包|awaiting_packaging/i.test(error));

  async function handleConfirmStockReady() {
    if (!orderId || confirmingStock) return;
    setConfirmingStock(true);
    try {
      const res = await api.put<{ pending?: boolean }>(`/api/orders/${encodeURIComponent(orderId)}/stock-ready`, {
        prepared: true,
      });
      if (res.code !== 1) {
        toast({ title: '确认备货失败', description: res.msg || '请稍后重试', variant: 'destructive' });
        return;
      }
      setStockConfirmed(true);
      onOrderUpdated?.();
      toast({
        title: `已提交备货确认（${order?.postingNumber || orderId}）`,
        description: 'Ozon 生成面单通常需要 30–60 秒，请点击「重新获取面单」拉取',
      });
    } catch (e: any) {
      toast({ title: '确认备货失败', description: e?.message || '网络异常', variant: 'destructive' });
    } finally {
      setConfirmingStock(false);
    }
  }

  function handleRetry() {
    if (!orderId || loading) return;
    setReloadKey((k) => k + 1);
  }

  function handlePrint() {
    iframeRef.current?.contentWindow?.focus();
    iframeRef.current?.contentWindow?.print();
  }

  function handleDownload() {
    if (!pdfUrl) return;
    const link = document.createElement('a');
    link.href = pdfUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const dialogClass = pdfUrl
    ? 'flex h-[88dvh] w-[calc(100%-2rem)] max-w-4xl flex-col overflow-hidden p-4 sm:p-6'
    : 'flex w-[calc(100%-2rem)] max-w-lg flex-col overflow-hidden p-5 sm:p-6';

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={dialogClass}>
        <DialogHeader className="shrink-0 space-y-1.5 pr-10 text-left">
          <DialogTitle className="break-words leading-normal">面单预览 — {order?.postingNumber}</DialogTitle>
          <DialogDescription>优先获取小面单；平台仅提供普通面单时使用普通面单。</DialogDescription>
        </DialogHeader>

        {pdfUrl && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2" aria-label="面单操作">
            <Button size="sm" variant="ghost" onClick={handleRetry} disabled={loading}>
              <RefreshCw className="h-3.5 w-3.5" /> 重新获取
            </Button>
            <Button size="sm" variant="outline" onClick={handleDownload} disabled={!pdfUrl || loading}>
              <FileDown className="h-4 w-4" /> 下载
            </Button>
            <Button size="sm" onClick={handlePrint} disabled={!pdfUrl || loading}>
              <Printer className="h-4 w-4" /> 打印
            </Button>
          </div>
        )}

        <div
          className={pdfUrl ? 'min-h-0 flex-1 overflow-hidden rounded-md border bg-muted' : 'rounded-lg border bg-muted/40 p-6'}
          aria-busy={loading}
        >
          {loading ? (
            <div className="flex min-h-[180px] items-center justify-center p-2" role="status">
              <div className="space-y-2.5 text-center">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">正在从 Ozon 获取面单…</p>
                <p className="text-xs text-muted-foreground">首次生成可能需要等待，请勿重复提交。</p>
              </div>
            </div>
          ) : error ? (
            <div className="space-y-4 text-center">
              {stockConfirmed ? (
                <div className="space-y-2">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                  <p className="text-sm font-semibold text-foreground" role="status">
                    已向 Ozon 提交确认备货
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Ozon 生成物流面单通常需要 30–60 秒，稍等片刻后点击下方按钮重新拉取即可。
                  </p>
                </div>
              ) : isAwaitingPackaging ? (
                <div className="space-y-2">
                  <PackageCheck className="mx-auto h-8 w-8 text-amber-600" />
                  <p className="text-sm font-semibold text-foreground" role="alert">
                    当前 Ozon 状态为「待打包」，尚未生成面单
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    面单仅在「待发货 / 配送中」状态可用。您可以直接点击下方按钮一键向 Ozon 确认备货，无需退出此窗口。
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
                  <p className="text-sm font-medium text-destructive break-words" role="alert">{error}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    如刚在 Ozon 确认备货，建议等待 45–60 秒后点击下方「重新获取面单」。
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {isAwaitingPackaging && !stockConfirmed && (
                  <Button size="sm" onClick={handleConfirmStockReady} disabled={confirmingStock}>
                    {confirmingStock ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />}
                    一键确认备货
                  </Button>
                )}
                <Button size="sm" variant={isAwaitingPackaging && !stockConfirmed ? 'outline' : 'default'} onClick={handleRetry} disabled={loading || confirmingStock}>
                  <RefreshCw className="h-3.5 w-3.5" /> 重新获取面单
                </Button>
                <Button size="sm" variant="ghost" onClick={onClose}>关闭</Button>
              </div>
            </div>
          ) : pdfUrl ? (
            <iframe ref={iframeRef} src={pdfUrl} className="h-full w-full border-0" title="面单预览" />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
