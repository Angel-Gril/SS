'use client';

import { useEffect, useState } from 'react';
import { Megaphone, AlertCircle, Info, Loader2, CheckCheck, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { sanitizeHtml } from '@/lib/sanitize-html';

interface Announcement {
  id: string;
  title: string;
  content: string;
  type: 'NOTICE' | 'UPDATE' | 'ALERT';
  priority: 'NORMAL' | 'IMPORTANT' | 'CRITICAL';
  attachments?: { name: string; url: string; size?: number }[] | null;
  forcePopup: boolean;
  publishedAt: string;
  isRead: boolean;
}

const TYPE_LABEL = { NOTICE: '通知', UPDATE: '更新', ALERT: '警告' };
const TYPE_ICONS = { NOTICE: Info, UPDATE: Megaphone, ALERT: AlertCircle };
const PRIORITY_LABEL = { NORMAL: '普通', IMPORTANT: '重要', CRITICAL: '紧急' };
const PRIORITY_VARIANT: Record<string, 'default' | 'secondary' | 'destructive'> = {
  NORMAL: 'secondary',
  IMPORTANT: 'default',
  CRITICAL: 'destructive',
};

function notifyAnnouncementBadgeUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ss-erp:announcements-updated'));
  }
}

export default function AnnouncementsPage() {
  const [items, setItems] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => { fetchData(); }, []);

  async function fetchData() {
    setLoading(true);
    const res = await api.get<Announcement[]>('/api/announcements/list');
    if (res.code === 1 && res.data) {
      setItems(res.data);
      notifyAnnouncementBadgeUpdate();
    }
    setLoading(false);
  }

  async function handleExpand(id: string, isRead: boolean) {
    setExpanded(expanded === id ? null : id);
    if (!isRead) {
      await api.post(`/api/announcements/${id}/read`);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, isRead: true } : it)));
      notifyAnnouncementBadgeUpdate();
    }
  }

  async function handleReadAll() {
    const res = await api.post('/api/announcements/read-all', {});
    if (res.code === 1) {
      setItems((prev) => prev.map((it) => ({ ...it, isRead: true })));
      notifyAnnouncementBadgeUpdate();
    }
  }

  const unreadCount = items.filter((it) => !it.isRead).length;
  const visibleItems = filter === 'unread' ? items.filter((it) => !it.isRead) : items;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">系统公告</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {unreadCount > 0 ? `${unreadCount} 条未读公告` : '暂无未读公告'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={handleReadAll} disabled={unreadCount === 0}>
            <CheckCheck className="h-3.5 w-3.5" /> 全部已读
          </Button>
          <Button size="sm" variant="outline" onClick={fetchData}>
            <RefreshCw className="h-3.5 w-3.5" /> 刷新
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={filter === 'all' ? 'default' : 'outline'}
          className="rounded-full"
          onClick={() => setFilter('all')}
        >
          全部 ({items.length})
        </Button>
        <Button
          size="sm"
          variant={filter === 'unread' ? 'default' : 'outline'}
          className="rounded-full"
          onClick={() => setFilter('unread')}
        >
          未读 ({unreadCount})
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : visibleItems.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-muted-foreground">暂无公告</CardContent></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y">
            {visibleItems.map((item) => {
              const Icon = TYPE_ICONS[item.type];
              const isOpen = expanded === item.id;
              return (
                <div
                  key={item.id}
                  className={`transition-colors ${!item.isRead ? 'bg-primary/[0.03]' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => handleExpand(item.id, item.isRead)}
                    className="w-full text-left px-5 py-4 hover:bg-accent/50 flex items-start gap-3"
                  >
                    <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-sm ${!item.isRead ? 'font-semibold' : 'font-medium'} text-foreground`}>
                          {item.title}
                        </span>
                        {!item.isRead && <Badge variant="default" className="text-[10px]">未读</Badge>}
                        <Badge variant={PRIORITY_VARIANT[item.priority]} className="text-[10px]">
                          {PRIORITY_LABEL[item.priority]}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">{TYPE_LABEL[item.type]}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">{formatDate(item.publishedAt)}</div>
                    </div>
                    <div className="text-muted-foreground shrink-0 mt-1">
                      {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </div>
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 pl-16 space-y-3">
                      <div
                        className="prose prose-sm dark:prose-invert max-w-none"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.content) }}
                      />
                      {item.attachments && item.attachments.length > 0 && (
                        <div className="border-t pt-3 space-y-1.5">
                          <div className="text-xs font-medium text-muted-foreground">附件</div>
                          {item.attachments.map((att, i) => (
                            <a
                              key={i}
                              href={att.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block text-sm text-primary hover:underline truncate"
                            >
                              {att.name}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
