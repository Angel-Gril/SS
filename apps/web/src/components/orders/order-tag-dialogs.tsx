'use client';

import { useEffect, useState } from 'react';
import { Loader2, Palette, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Order, ServiceTag, UserColorTag } from './order-types';

export function UserColorTagDialog({
  order,
  tags,
  onClose,
  onSuccess,
}: {
  order: Order | null;
  tags: UserColorTag[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSelectedTags(new Set(order?.userColorTags || []));
  }, [order?.id]);

  function toggleTag(tagId: string) {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }

  async function handleSubmit() {
    if (!order) return;
    setSubmitting(true);
    const res = await api.put(`/api/orders/${order.id}/user-color-tags`, {
      tagIds: Array.from(selectedTags),
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: '个人标记已保存' });
      onSuccess();
    } else {
      toast({ title: res.msg || '保存失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>设置个人标记</DialogTitle>
        </DialogHeader>
        {order && (
          <div className="space-y-4">
            <div className="text-sm">
              <span className="text-muted-foreground">订单号：</span>
              <span className="font-mono">{order.postingNumber || order.platformOrderId}</span>
            </div>
            {tags.length === 0 ? (
              <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                暂无个人颜色标签，可先到“我的颜色标签”创建。
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {tags.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.id)}
                    className={cn(
                      'flex items-center gap-2 rounded-md border p-2 text-left text-sm transition-colors',
                      selectedTags.has(tag.id) ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted',
                    )}
                  >
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                    <span className="min-w-0 truncate font-medium">{tag.name}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              个人标记只影响你自己的订单视图，不会进入仓库服务费和验视流程。
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Palette className="h-4 w-4" />}
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ServiceTagDialog({
  order,
  tags,
  onClose,
  onSuccess,
}: {
  order: Order | null;
  tags: ServiceTag[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (order?.serviceTags) {
      setSelectedTags(new Set(order.serviceTags));
    } else {
      setSelectedTags(new Set());
    }
  }, [order?.id]);

  function toggleTag(tagId: string) {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }

  const totalFee = tags
    .filter((t) => selectedTags.has(t.id))
    .reduce((sum, t) => sum + parseFloat(t.fee), 0);

  async function handleSubmit() {
    if (!order) return;
    setSubmitting(true);
    const res = await api.put(`/api/orders/${order.id}/service-tags`, {
      tagIds: Array.from(selectedTags),
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: '标签设置成功' });
      onSuccess();
    } else {
      toast({ title: res.msg || '设置失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>设置服务标签</DialogTitle>
        </DialogHeader>
        {order && (
          <div className="space-y-4">
            <div className="text-sm">
              <span className="text-muted-foreground">订单号：</span>
              <span className="font-mono">{order.postingNumber || order.platformOrderId}</span>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">选择标签</Label>
              <div className="grid grid-cols-2 gap-2">
                {tags.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.id)}
                    className={`flex items-center gap-2 p-2 rounded-md border text-left text-sm transition-colors ${
                      selectedTags.has(tag.id)
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950'
                        : 'border-input hover:bg-muted'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: tag.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{tag.name}</div>
                      <div className="text-xs text-muted-foreground">{tag.fee} 元</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
            {totalFee > 0 && (
              <div className="p-2 bg-muted/50 rounded-md text-sm">
                <span className="text-muted-foreground">服务费合计：</span>
                <span className="font-medium">{totalFee.toFixed(2)} 元</span>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
            确认
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BatchServiceTagDialog({
  open,
  orderIds,
  tags,
  onClose,
  onSuccess,
}: {
  open: boolean;
  orderIds: string[];
  tags: ServiceTag[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setSelectedTags(new Set());
  }, [open]);

  function toggleTag(tagId: string) {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }

  const totalFee = tags
    .filter((t) => selectedTags.has(t.id))
    .reduce((sum, t) => sum + parseFloat(t.fee), 0);

  async function handleSubmit() {
    if (selectedTags.size === 0) {
      toast({ title: '请至少选择一个标签', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    const res = await api.post('/api/orders/batch-service-tags', {
      orderIds,
      tagIds: Array.from(selectedTags),
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: res.msg || '批量打标签完成' });
      onSuccess();
    } else {
      toast({ title: res.msg || '操作失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>批量打标签</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">将为 {orderIds.length} 个订单设置标签</div>
          <div className="space-y-2">
            <Label className="text-xs">选择标签</Label>
            <div className="grid grid-cols-2 gap-2">
              {tags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`flex items-center gap-2 p-2 rounded-md border text-left text-sm transition-colors ${
                    selectedTags.has(tag.id)
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950'
                      : 'border-input hover:bg-muted'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: tag.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{tag.name}</div>
                    <div className="text-xs text-muted-foreground">{tag.fee} 元</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
          {totalFee > 0 && (
            <div className="p-2 bg-muted/50 rounded-md text-sm">
              <span className="text-muted-foreground">每单服务费：</span>
              <span className="font-medium">{totalFee.toFixed(2)} 元</span>
              <span className="text-muted-foreground ml-2">
                ({orderIds.length} 单共 {(totalFee * orderIds.length).toFixed(2)} 元)
              </span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={handleSubmit} disabled={submitting || selectedTags.size === 0}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
            确认打标签
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BatchUserColorTagDialog({
  open,
  orderIds,
  tags,
  onClose,
  onSuccess,
}: {
  open: boolean;
  orderIds: string[];
  tags: UserColorTag[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setSelectedTags(new Set());
  }, [open]);

  function toggleTag(tagId: string) {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }

  async function handleSubmit() {
    if (orderIds.length === 0) return;
    setSubmitting(true);
    const res = await api.post('/api/orders/batch-user-color-tags', {
      orderIds,
      tagIds: Array.from(selectedTags),
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: res.msg || '批量个人标记完成' });
      onSuccess();
    } else {
      toast({ title: res.msg || '操作失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>批量个人标记</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            将为 {orderIds.length} 个订单设置个人标记；不选择任何标签即清空个人标记。
          </div>
          {tags.length === 0 ? (
            <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              暂无个人颜色标签，可先到“我的颜色标签”创建。
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {tags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={cn(
                    'flex items-center gap-2 rounded-md border p-2 text-left text-sm transition-colors',
                    selectedTags.has(tag.id) ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted',
                  )}
                >
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                  <span className="min-w-0 truncate font-medium">{tag.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={handleSubmit} disabled={submitting || orderIds.length === 0}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Palette className="h-4 w-4" />}
            确认
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
