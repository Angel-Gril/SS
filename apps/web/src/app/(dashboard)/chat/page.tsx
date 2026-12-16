'use client';

import { useEffect, useState, useRef } from 'react';
import {
  Ban,
  BookOpen,
  Languages,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { PlatformShopFilter, type ShopPlatformFilter } from '@/components/shops/platform-shop-filter';

interface Shop { id: string; name: string; platform: string; }
interface Chat { chat_id: string; chat_type: string; created_at: string; unread_count: number; last_message_text?: string; }
interface Message { message_id: number; created_at: string; is_read: boolean; sender: string; data: { text?: string; image?: { url: string } }; }
interface ReplyTemplate { id: string; title: string; ru: string; zh: string; }
interface SendLog { id: string; chatId: string; text: string; sentAt: string; }

const TEMPLATE_KEY = 'ss-erp:chat:templates:v1';
const BLACKLIST_KEY = 'ss-erp:chat:blacklist:v1';
const SENDLOG_KEY = 'ss-erp:chat:sendlog:v1';

const DEFAULT_TEMPLATES: ReplyTemplate[] = [
  {
    id: 'ship-fast',
    title: '已安排发货安抚',
    zh: '您好！您的订单已优先打包安排发货，物流信息将在 24 小时内更新，请放心等待。',
    ru: 'Здравствуйте! Ваш заказ уже упакован и передан в отправку. Трек-номер обновится в течение 24 часов. Спасибо за покупку!',
  },
  {
    id: 'delay-apology',
    title: '跨境物流延迟解释',
    zh: '非常抱歉让您久等，当前跨境清关排队略慢，您的包裹状态正常正在派送途中，请再耐心等候几天。',
    ru: 'Приносим извинения за ожидание! Из-за загрузки на таможне доставка занимает немного больше времени, но посылка в пути и скоро прибудет.',
  },
  {
    id: 'size-guide',
    title: '尺码建议引导',
    zh: '您好，请告诉我您的身高体重，我为您推荐最合身的尺码！',
    ru: 'Здравствуйте! Подскажите, пожалуйста, ваш рост и вес — мы поможем подобрать идеальный размер.',
  },
  {
    id: 'after-sale',
    title: '售后挽回安抚',
    zh: '非常抱歉给您带来不便，请先别着急退货或差评，请拍照发给我们，我们第一时间为您妥善解决！',
    ru: 'Нам очень жаль, что возникло неудобство! Пожалуйста, пришлите фото — мы оперативно решим вопрос в вашу пользу.',
  },
  {
    id: 'review-invite',
    title: '五星好评引导',
    zh: '感谢您签收商品！如果觉得满意，恳请给我们一个五星好评，您的支持是我们最大的动力！',
    ru: 'Спасибо за заказ! Если товар вам понравился, будем очень благодарны за отзыв и оценку 5 звёзд!',
  },
];

export default function ChatPage() {
  const [shops, setShops] = useState<Shop[]>([]);
  const [platform, setPlatform] = useState<ShopPlatformFilter>('OZON');
  const [selectedShop, setSelectedShop] = useState('');
  const [chats, setChats] = useState<Chat[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [translatingDraft, setTranslatingDraft] = useState(false);
  const [translatedByMsgId, setTranslatedByMsgId] = useState<Record<number, string>>({});
  const [translatingMsgId, setTranslatingMsgId] = useState<number | null>(null);
  const [templates, setTemplates] = useState<ReplyTemplate[]>(DEFAULT_TEMPLATES);
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplRu, setNewTplRu] = useState('');
  const [blacklist, setBlacklist] = useState<string[]>([]);
  const [sendLogs, setSendLogs] = useState<SendLog[]>([]);
  const [sidePanel, setSidePanel] = useState<'templates' | 'logs' | 'blacklist' | 'auto'>('templates');
  const [autoRules, setAutoRules] = useState({
    enabled: false,
    passportReminder: true,
    pickupReminder: true,
    reviewInvite: true,
    maxDailyMessages: 30,
  });
  const [autoLogs, setAutoLogs] = useState<Array<{ postingNumber: string; ruleType: string; status: string; sentAt: string }>>([]);
  const [savingAuto, setSavingAuto] = useState(false);
  const [testingAuto, setTestingAuto] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeShop = useRef(selectedShop);
  activeShop.current = selectedShop;
  const historyRequest = useRef(0);

  useEffect(() => {
    loadShops();
    try {
      const savedTpl = window.localStorage.getItem(TEMPLATE_KEY);
      if (savedTpl) setTemplates(JSON.parse(savedTpl));
      const savedBl = window.localStorage.getItem(BLACKLIST_KEY);
      if (savedBl) setBlacklist(JSON.parse(savedBl));
      const savedLogs = window.localStorage.getItem(SENDLOG_KEY);
      if (savedLogs) setSendLogs(JSON.parse(savedLogs));
    } catch { /* ignore */ }
    void api.get<{ rows: Array<{ buyerId: string }> }>('/api/business-insights/blacklist', { noCache: true }).then((res) => {
      if (res.code === 1 && Array.isArray(res.data?.rows)) {
        const ids = res.data.rows.map((r) => r.buyerId);
        setBlacklist(ids);
        try { window.localStorage.setItem(BLACKLIST_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
      }
    });
  }, []);

  useEffect(() => {
    setSelectedChat(null); setChats([]); setMessages([]); setMessageText('');
    setLoadingChats(false); setLoadingMessages(false);
    historyRequest.current++;
    if (selectedShop) {
      loadChats();
      void api.get<{ rules: typeof autoRules; logs: typeof autoLogs }>(`/api/chat/auto-followups?shopId=${encodeURIComponent(selectedShop)}`).then((r) => {
        if (r.code === 1 && r.data) {
          setAutoRules({
            enabled: Boolean(r.data.rules.enabled),
            passportReminder: Boolean(r.data.rules.passportReminder),
            pickupReminder: Boolean(r.data.rules.pickupReminder),
            reviewInvite: Boolean(r.data.rules.reviewInvite),
            maxDailyMessages: Number(r.data.rules.maxDailyMessages || 30),
          });
          setAutoLogs(r.data.logs || []);
        }
      });
    }
  }, [selectedShop]);

  async function saveAutoRules() {
    if (!selectedShop) return;
    setSavingAuto(true);
    const res = await api.put('/api/chat/auto-followups', { shopId: selectedShop, ...autoRules });
    setSavingAuto(false);
    if (res.code === 1) toast({ title: res.msg || '自动催单规则已保存' });
    else toast({ title: res.msg || '保存失败', variant: 'destructive' });
  }

  async function runAutoFollowupDryRun() {
    if (!selectedShop) return;
    setTestingAuto(true);
    const res = await api.post<{ candidateCount: number }>('/api/chat/auto-followups/run', { shopId: selectedShop, dryRun: true });
    setTestingAuto(false);
    if (res.code === 1) toast({ title: res.msg || '演练检测完成' });
    else toast({ title: res.msg || '演练失败', variant: 'destructive' });
  }

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function loadShops() {
    const res = await api.get<Shop[]>('/api/shops');
    if (res.code === 1 && res.data) {
      const ozonShops = res.data.filter((s) => s.platform === 'OZON');
      setShops(ozonShops);
      if (ozonShops.length === 1) setSelectedShop(ozonShops[0]!.id);
    }
  }

  async function loadChats() {
    if (!selectedShop) return;
    const requestedShop = selectedShop;
    setLoadingChats(true);
    const res = await api.get<{ chats: Chat[]; total_unread_count: number }>(`/api/chat/list?shopId=${selectedShop}`);
    if (requestedShop !== activeShop.current) return;
    setLoadingChats(false);
    if (res.code === 1 && res.data) {
      setChats(res.data.chats || []);
    } else {
      toast({ title: '加载会话失败', description: res.msg, variant: 'destructive' });
    }
  }

  async function loadMessages(chatId: string) {
    const requestedShop = selectedShop;
    const requestId = ++historyRequest.current;
    setSelectedChat(chatId);
    setLoadingMessages(true);
    const res = await api.get<{ messages: Message[] }>(`/api/chat/history/${chatId}?shopId=${selectedShop}`);
    if (requestedShop !== activeShop.current || requestId !== historyRequest.current) return;
    setLoadingMessages(false);
    if (res.code === 1 && res.data) {
      setMessages((res.data.messages || []).reverse());
    }
  }

  async function handleSend() {
    if (!messageText.trim() || !selectedChat) return;
    setSending(true);
    const payloadText = messageText.trim();
    const res = await api.post('/api/chat/send', { shopId: selectedShop, chatId: selectedChat, text: payloadText });
    setSending(false);
    if (res.code === 1) {
      setMessageText('');
      const nextLogs = [{ id: String(Date.now()), chatId: selectedChat, text: payloadText, sentAt: new Date().toISOString() }, ...sendLogs].slice(0, 50);
      setSendLogs(nextLogs);
      try { window.localStorage.setItem(SENDLOG_KEY, JSON.stringify(nextLogs)); } catch { /* ignore */ }
      loadMessages(selectedChat);
    } else {
      toast({ title: '发送失败', description: res.msg, variant: 'destructive' });
    }
  }

  async function translateDraftToRu() {
    if (!messageText.trim()) return;
    setTranslatingDraft(true);
    const res = await api.post<{ translatedText: string }>('/api/chat/translate', { text: messageText.trim(), targetLang: 'ru' });
    setTranslatingDraft(false);
    if (res.code === 1 && res.data?.translatedText) {
      setMessageText(res.data.translatedText);
      toast({ title: '已译为地道俄文' });
    } else {
      toast({ title: res.msg || '翻译失败', variant: 'destructive' });
    }
  }

  async function translateBuyerMessage(msg: Message) {
    if (!msg.data?.text) return;
    setTranslatingMsgId(msg.message_id);
    const res = await api.post<{ translatedText: string }>('/api/chat/translate', { text: msg.data.text, targetLang: 'zh' });
    setTranslatingMsgId(null);
    if (res.code === 1 && res.data?.translatedText) {
      setTranslatedByMsgId((prev) => ({ ...prev, [msg.message_id]: res.data!.translatedText }));
    } else {
      toast({ title: res.msg || '翻译失败', variant: 'destructive' });
    }
  }

  function toggleBlacklist(chatId: string) {
    const exists = blacklist.includes(chatId);
    const next = exists ? blacklist.filter((id) => id !== chatId) : [chatId, ...blacklist];
    setBlacklist(next);
    try { window.localStorage.setItem(BLACKLIST_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    if (exists) {
      void api.delete('/api/business-insights/blacklist', { body: JSON.stringify({ buyerIds: [chatId] }) });
    } else {
      void api.post('/api/business-insights/blacklist', { buyerId: chatId, reason: '客服聊天标记黑名单' });
    }
    toast({ title: exists ? '已移出买家黑名单（全站同步）' : '已加入买家黑名单预警（全站同步）' });
  }

  function addCustomTemplate() {
    if (!newTplTitle.trim() || !newTplRu.trim()) return;
    const next = [{ id: `custom-${Date.now()}`, title: newTplTitle.trim(), ru: newTplRu.trim(), zh: '自定义话术' }, ...templates];
    setTemplates(next);
    setNewTplTitle('');
    setNewTplRu('');
    try { window.localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    toast({ title: '已保存快捷话术' });
  }

  function deleteTemplate(id: string) {
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    try { window.localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }

  const isSelectedBlacklisted = Boolean(selectedChat && blacklist.includes(selectedChat));

  return (
    <div className="flex h-[calc(100vh-120px)] gap-4">
      {/* 左列：会话列表 */}
      <div className="w-72 shrink-0 flex flex-col border rounded-xl bg-card overflow-hidden">
        <div className="p-3 border-b space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <MessageCircle className="h-4 w-4 text-primary" /> 消息中心
            </h2>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs gap-1" onClick={loadChats} disabled={loadingChats || !selectedShop}>
              <RefreshCw className={`h-3.5 w-3.5 ${loadingChats ? 'animate-spin' : ''}`} />
              同步
            </Button>
          </div>
          <PlatformShopFilter
            shops={shops}
            platform={platform}
            shopId={selectedShop}
            compact
            allowAllShops={false}
            onPlatformChange={(next) => { setPlatform(next); setSelectedShop(''); }}
            onShopChange={setSelectedShop}
            className="items-stretch"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {loadingChats ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : chats.length === 0 ? (
            <p className="text-center text-xs text-muted-foreground py-8">选择店铺后展示买家会话</p>
          ) : (
            chats.map((chat) => {
              const flagged = blacklist.includes(chat.chat_id);
              return (
                <button
                  key={chat.chat_id}
                  onClick={() => loadMessages(chat.chat_id)}
                  className={`w-full text-left px-3 py-2.5 border-b hover:bg-muted/50 transition-colors ${selectedChat === chat.chat_id ? 'bg-primary/5 border-l-2 border-l-primary' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-medium truncate flex items-center gap-1">
                      {flagged && <ShieldAlert className="h-3.5 w-3.5 text-rose-600 shrink-0" />}
                      {chat.chat_id.slice(0, 14)}
                    </span>
                    {chat.unread_count > 0 && <Badge variant="destructive" className="text-[10px] h-4 px-1">{chat.unread_count}</Badge>}
                  </div>
                  {chat.last_message_text && (
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{chat.last_message_text}</p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* 中列：聊天主窗口 */}
      <div className="flex-1 min-w-0 flex flex-col border rounded-xl bg-card overflow-hidden">
        {!selectedChat ? (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-1.5">
            <MessageCircle className="h-8 w-8 opacity-30" />
            <p className="text-sm">选择左侧买家会话开始沟通</p>
            <p className="text-xs">支持俄文快捷话术一键插入、中俄 1 秒互译与买家黑名单标记</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5 bg-muted/20">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate flex items-center gap-2">
                  <span>会话 {selectedChat.slice(0, 18)}</span>
                  {isSelectedBlacklisted && <Badge variant="destructive" className="text-[10px]">黑名单买家</Badge>}
                </div>
              </div>
              <Button
                size="sm"
                variant={isSelectedBlacklisted ? 'destructive' : 'outline'}
                className="h-7 text-xs gap-1"
                onClick={() => toggleBlacklist(selectedChat)}
              >
                <Ban className="h-3.5 w-3.5" />
                {isSelectedBlacklisted ? '移出黑名单' : '标记黑名单'}
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loadingMessages ? (
                <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
              ) : messages.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground">暂无消息</p>
              ) : (
                messages.map((msg) => (
                  <div key={msg.message_id} className={`flex ${msg.sender === 'Seller' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[75%] rounded-xl px-3.5 py-2.5 text-sm ${
                      msg.sender === 'Seller' ? 'bg-primary text-primary-foreground' :
                      msg.sender === 'System' ? 'bg-muted text-muted-foreground italic' :
                      'bg-muted'
                    }`}>
                      {msg.data.text && <p className="whitespace-pre-wrap break-words">{msg.data.text}</p>}
                      {translatedByMsgId[msg.message_id] && (
                        <p className="mt-1.5 pt-1.5 border-t border-foreground/15 text-xs opacity-90">
                          译文：{translatedByMsgId[msg.message_id]}
                        </p>
                      )}
                      {msg.data.image && <img src={msg.data.image.url} alt="" className="max-w-full rounded mt-1" />}
                      <div className={`flex items-center justify-between gap-3 text-[10px] mt-1 ${msg.sender === 'Seller' ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
                        <span>{new Date(msg.created_at).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
                        {msg.sender !== 'Seller' && msg.data.text && (
                          <button
                            type="button"
                            onClick={() => translateBuyerMessage(msg)}
                            disabled={translatingMsgId === msg.message_id}
                            className="inline-flex items-center gap-0.5 hover:underline text-primary"
                          >
                            <Languages className="h-3 w-3" />
                            {translatingMsgId === msg.message_id ? '翻译中...' : '译中文'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
            <div className="border-t p-3 flex items-center gap-2 bg-muted/10">
              <Input
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="输入中文或俄文回复（点右侧「中→俄」一键翻译）..."
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                className="flex-1"
              />
              <Button size="sm" variant="outline" onClick={translateDraftToRu} disabled={translatingDraft || !messageText.trim()} title="将输入框中文一键翻译为地道俄文">
                {translatingDraft ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4 mr-1" />}
                中→俄
              </Button>
              <Button onClick={handleSend} disabled={sending || !messageText.trim()}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </>
        )}
      </div>

      {/* 右列：快捷话术 / 自动催单 / 发送记录 / 买家黑名单 */}
      <div className="hidden xl:flex w-80 shrink-0 flex-col border rounded-xl bg-card overflow-hidden">
        <div className="grid grid-cols-4 border-b bg-muted/30 p-1 gap-1 text-[11px]">
          {([
            ['templates', '话术'],
            ['auto', '自动催单'],
            ['logs', '记录'],
            ['blacklist', `黑名单(${blacklist.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSidePanel(key)}
              className={`rounded-lg py-1.5 font-medium transition-colors ${sidePanel === key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {sidePanel === 'templates' && (
            <>
              <div className="rounded-lg border bg-muted/20 p-2.5 space-y-1.5">
                <div className="font-medium flex items-center gap-1 text-foreground">
                  <BookOpen className="h-3.5 w-3.5 text-primary" /> 新增快捷话术
                </div>
                <Input value={newTplTitle} onChange={(e) => setNewTplTitle(e.target.value)} placeholder="标题，如：补发提醒" className="h-7 text-xs bg-card" />
                <Input value={newTplRu} onChange={(e) => setNewTplRu(e.target.value)} placeholder="俄文回复内容..." className="h-7 text-xs bg-card" />
                <Button size="sm" variant="outline" className="w-full h-7 text-xs gap-1" onClick={addCustomTemplate} disabled={!newTplTitle.trim() || !newTplRu.trim()}>
                  <Plus className="h-3 w-3" /> 保存模板
                </Button>
              </div>
              {templates.map((tpl) => (
                <div key={tpl.id} className="rounded-lg border p-2.5 space-y-1 hover:border-primary/40 transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{tpl.title}</span>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setMessageText(tpl.ru)} className="text-primary hover:underline font-medium">
                        插入
                      </button>
                      {tpl.id.startsWith('custom-') && (
                        <button type="button" onClick={() => deleteTemplate(tpl.id)} className="text-muted-foreground hover:text-destructive">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">{tpl.ru}</p>
                  <p className="text-[10px] text-muted-foreground/80">{tpl.zh}</p>
                </div>
              ))}
            </>
          )}

          {sidePanel === 'auto' && (
            <div className="space-y-3">
              <div className="rounded-lg border bg-muted/20 p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">店铺级自动催单总开关</span>
                  <input
                    type="checkbox"
                    checked={autoRules.enabled}
                    onChange={(e) => setAutoRules((prev) => ({ ...prev, enabled: e.target.checked }))}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  严格执行「单单限发 1 次」幂等日志与每日上限风控，后台每 2 小时自动巡检。
                </p>
                <label className="flex items-center justify-between py-0.5 cursor-pointer">
                  <span>清关催填护照信息</span>
                  <input type="checkbox" checked={autoRules.passportReminder} onChange={(e) => setAutoRules((p) => ({ ...p, passportReminder: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between py-0.5 cursor-pointer">
                  <span>到达取件点自动催取件</span>
                  <input type="checkbox" checked={autoRules.pickupReminder} onChange={(e) => setAutoRules((p) => ({ ...p, pickupReminder: e.target.checked }))} />
                </label>
                <label className="flex items-center justify-between py-0.5 cursor-pointer">
                  <span>签收后自动邀五星好评</span>
                  <input type="checkbox" checked={autoRules.reviewInvite} onChange={(e) => setAutoRules((p) => ({ ...p, reviewInvite: e.target.checked }))} />
                </label>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-muted-foreground">每日发送上限</span>
                  <Input
                    type="number"
                    min={1}
                    max={200}
                    value={autoRules.maxDailyMessages}
                    onChange={(e) => setAutoRules((p) => ({ ...p, maxDailyMessages: Number(e.target.value) || 30 }))}
                    className="h-7 w-20 text-xs bg-card"
                  />
                </div>
                <div className="flex gap-1.5 pt-1">
                  <Button size="sm" className="flex-1 h-7 text-xs" onClick={() => void saveAutoRules()} disabled={savingAuto || !selectedShop}>
                    {savingAuto ? <Loader2 className="h-3 w-3 animate-spin" /> : '保存规则'}
                  </Button>
                  <Button size="sm" variant="outline" className="flex-1 h-7 text-xs" onClick={() => void runAutoFollowupDryRun()} disabled={testingAuto || !selectedShop}>
                    {testingAuto ? <Loader2 className="h-3 w-3 animate-spin" /> : '演练检测'}
                  </Button>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="font-medium text-foreground">幂等发送日志 ({autoLogs.length})</div>
                {autoLogs.length === 0 ? (
                  <p className="text-center text-muted-foreground py-4">暂无自动催单记录</p>
                ) : (
                  autoLogs.slice(0, 15).map((l, idx) => (
                    <div key={`${l.postingNumber}-${idx}`} className="rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono truncate">{l.postingNumber}</div>
                        <div className="text-[10px] text-muted-foreground">{l.ruleType}</div>
                      </div>
                      <Badge variant="outline" className="text-[10px] shrink-0">{l.status}</Badge>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {sidePanel === 'logs' && (
            sendLogs.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">暂无本地发送记录</p>
            ) : (
              sendLogs.map((log) => (
                <div key={log.id} className="rounded-lg border p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span className="font-mono">{log.chatId.slice(0, 12)}</span>
                    <span>{new Date(log.sentAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="text-foreground break-words">{log.text}</p>
                </div>
              ))
            )
          )}

          {sidePanel === 'blacklist' && (
            blacklist.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">暂无黑名单买家</p>
            ) : (
              blacklist.map((chatId) => (
                <div key={chatId} className="flex items-center justify-between rounded-lg border border-rose-200/70 bg-rose-50/40 px-2.5 py-2">
                  <span className="font-mono text-foreground">{chatId.slice(0, 18)}</span>
                  <button type="button" onClick={() => toggleBlacklist(chatId)} className="text-rose-600 hover:underline">
                    移出
                  </button>
                </div>
              ))
            )
          )}
        </div>
      </div>
    </div>
  );
}
