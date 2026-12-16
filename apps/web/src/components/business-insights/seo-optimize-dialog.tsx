'use client';

import { useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface SeoOptimizePreview {
  productId: string;
  shopName: string;
  sku: string;
  oldTitle: string;
  newTitle: string;
  oldHashtags: string;
  newHashtags: string;
  adoptedKeywords: string[];
  missingKeywords: string[];
  keywordSource: string;
}

export function SeoOptimizeDialog({
  productId,
  onClose,
  onApplied,
}: {
  productId: string | null;
  onClose: () => void;
  onApplied?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<SeoOptimizePreview | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editHashtags, setEditHashtags] = useState('');
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (!productId) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void api.post<SeoOptimizePreview>('/api/business-insights/seo-optimize/preview', { productId }).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.code === 1 && res.data) {
        setPreview(res.data);
        setEditTitle(res.data.newTitle);
        setEditHashtags(res.data.newHashtags);
      } else {
        toast({ title: res.msg || '生成真词优化预览失败', variant: 'destructive' });
        onClose();
      }
    });
    return () => { cancelled = true; };
  }, [productId, onClose]);

  async function handleApply() {
    if (!preview) return;
    setApplying(true);
    const res = await api.post<{ taskId: number | null }>('/api/business-insights/seo-optimize/apply', {
      productId: preview.productId,
      title: editTitle.trim(),
      hashtags: editHashtags.trim(),
    });
    setApplying(false);
    if (res.code === 1) {
      toast({ title: res.msg || '已提交 Ozon 更新标题与 23171 #Хештеги' });
      onApplied?.();
      onClose();
    } else {
      toast({ title: res.msg || '回写 Ozon 失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={Boolean(productId)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> Ozon 真实热词优化预览（确认后回写）
          </DialogTitle>
          <DialogDescription>
            {preview ? `${preview.shopName} · 货号 ${preview.sku} · 词库来源：${preview.keywordSource}` : '正在拉取类目 7 天真词池并生成对比…'}
          </DialogDescription>
        </DialogHeader>
        {loading || !preview ? (
          <div className="py-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground">原标题</div>
              <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{preview.oldTitle}</div>
              <label className="block text-xs font-medium mt-2">优化后新标题（可手动微调，≤140 字符）</label>
              <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={200} className="text-xs" />
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground">原 23171 #Хештеги</div>
              <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground break-words">
                {preview.oldHashtags || '（当前未填写）'}
              </div>
              <label className="block text-xs font-medium mt-2">优化后 23171 #Хештеги（最多 20 个真实俄文长尾词）</label>
              <textarea
                value={editHashtags}
                onChange={(e) => setEditHashtags(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
            {preview.adoptedKeywords.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <span className="text-muted-foreground">本次采纳的真实热搜词：</span>
                {preview.adoptedKeywords.slice(0, 12).map((kw) => (
                  <Badge key={kw} variant="secondary" className="text-[11px] font-normal">{kw}</Badge>
                ))}
              </div>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={applying}>取消</Button>
          <Button onClick={() => void handleApply()} disabled={applying || loading || !preview || !editTitle.trim()}>
            {applying ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
            确认回写 Ozon
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
