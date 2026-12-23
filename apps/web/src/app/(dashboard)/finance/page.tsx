'use client';

import { useEffect, useState } from 'react';
import {
  CreditCard,
  ExternalLink,
  FileDown,
  Loader2,
  QrCode,
  Snowflake,
  Upload,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { trackFeatureUse } from '@/lib/telemetry';
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { api, uploadDirect } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';

interface AccountInfo {
  id: string;
  userId: string;
  balance: string;
  creditLimit: string;
  billingMode: string;
  frozenAmount: string;
}

interface Transaction {
  id: string;
  type: string;
  amount: string;
  balanceAfter: string;
  orderId: string | null;
  description: string | null;
  operator: string | null;
  createdAt: string;
}

interface PaymentProvider {
  id: string;
  name: string;
  supportedMethods: string[];
  minAmount: string;
  maxAmount: string;
  feeRate: string | null;
  feeFixed: string | null;
  feePayer: string;
}

interface ManualQr {
  id: string;
  method: string;
  name: string;
  accountName: string | null;
  qrcodeImage: string;
  minAmount: string;
  maxAmount: string;
}

interface PaymentMethods {
  auto: PaymentProvider[];
  manual: ManualQr[];
}

interface RechargeOrder {
  id: string;
  orderNo: string;
  amount: string;
  fee: string;
  actualAmount: string;
  paymentMethod: string;
  paymentType: string;
  status: string;
  payUrl: string | null;
  qrcodeUrl: string | null;
  proofImage: string | null;
  proofNote: string | null;
  createdAt: string;
  expireAt: string;
  manualQrCode?: ManualQr | null;
}

interface MembershipPlan {
  tier: 'FREE' | 'PRO' | 'ENTERPRISE';
  label: string;
  badge: string;
  monthlyPriceCny: number;
  maxShops: number;
  maxSubAccounts: number;
  dailyImageHostLimit: number;
  promoAutoGuard: boolean;
  features?: string[];
  highlights: string[];
}

interface MembershipInfo {
  tier: 'FREE' | 'PRO' | 'ENTERPRISE';
  rawTier: string;
  label: string;
  badge: string;
  expiresAt: string | null;
  daysRemaining: number | null;
  expired: boolean;
  enforced?: boolean;
  features?: string[];
  limits: { maxShops: number; maxSubAccounts: number; dailyImageHostLimit: number; promoAutoGuard: boolean };
  usage?: { shops: number };
  plans?: MembershipPlan[];
  featureCatalog?: Array<{ key: string; label: string; description: string }>;
}

export default function FinancePage() {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [membership, setMembership] = useState<MembershipInfo | null>(null);
  const [upgradingTier, setUpgradingTier] = useState<string | null>(null);
  const [upgradeMonths, setUpgradeMonths] = useState<1 | 3 | 12>(1);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recharges, setRecharges] = useState<RechargeOrder[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethods>({ auto: [], manual: [] });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const limit = 20;

  async function loadAccount() {
    try {
      const [accRes, meRes] = await Promise.all([
        api.get<AccountInfo>('/api/account'),
        api.get<{ membership?: MembershipInfo }>('/api/user/me'),
      ]);
      if (accRes.code === 1 && accRes.data) setAccount(accRes.data);
      if (meRes.code === 1 && meRes.data?.membership) setMembership(meRes.data.membership);
    } catch {
      toast({ title: '账户信息加载失败，请刷新重试', variant: 'destructive' });
    }
  }

  async function handleUpgradeMembership(tier: 'PRO' | 'ENTERPRISE') {
    trackFeatureUse(`membership_upgrade_${tier.toLowerCase()}`, '/finance');
    setUpgradingTier(tier);
    try {
      const res = await api.post('/api/account/membership/upgrade', { tier, months: upgradeMonths });
      if (res.code === 1) {
        toast({ title: res.msg || '会员开通成功' });
        void loadAccount();
        void loadTransactions();
      } else {
        toast({ title: res.msg || '开通失败', variant: 'destructive' });
      }
    } catch {
      toast({ title: '未能确认开通结果，请刷新核对会员权益和交易流水', variant: 'destructive' });
    } finally {
      setUpgradingTier(null);
    }
  }

  async function handleRedeemCode(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = redeemCode.trim();
    if (!trimmed) {
      toast({ title: '请输入会员兑换码', variant: 'destructive' });
      return;
    }
    trackFeatureUse('membership_code_redeem', '/finance');
    setRedeeming(true);
    try {
      const res = await api.post('/api/account/membership/redeem', { code: trimmed });
      if (res.code === 1) {
        setRedeemCode('');
        toast({ title: res.msg || '兑换码激活成功' });
        void loadAccount();
      } else {
        toast({ title: res.msg || '兑换失败', variant: 'destructive' });
      }
    } catch {
      toast({ title: '未能确认兑换结果，请刷新核对会员权益', variant: 'destructive' });
    } finally {
      setRedeeming(false);
    }
  }

  async function loadTransactions() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ offset: String(page * limit), limit: String(limit) });
      if (typeFilter && typeFilter !== 'all') params.set('type', typeFilter);
      const res = await api.get<{ total: number; rows: Transaction[] }>(`/api/account/transactions?${params}`);
      if (res.code === 1 && res.data) {
        setTransactions(res.data.rows);
        setTotal(res.data.total);
      } else {
        toast({ title: res.msg || '交易流水加载失败', variant: 'destructive' });
      }
    } catch {
      toast({ title: '交易流水加载失败，请刷新重试', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  async function loadRecharges() {
    try {
      const res = await api.get<{ total: number; rows: RechargeOrder[] }>('/api/recharges?limit=8');
      if (res.code === 1 && res.data) setRecharges(res.data.rows);
    } catch {
      toast({ title: '充值订单加载失败，请刷新重试', variant: 'destructive' });
    }
  }

  async function loadPaymentMethods() {
    try {
      const res = await api.get<PaymentMethods>('/api/recharges/payment-methods');
      if (res.code === 1 && res.data) setPaymentMethods(res.data);
    } catch {
      toast({ title: '充值方式加载失败，请刷新重试', variant: 'destructive' });
    }
  }

  useEffect(() => {
    loadAccount();
    loadPaymentMethods();
    loadRecharges();
  }, []);
  useEffect(() => { loadTransactions(); }, [page, typeFilter]);

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">财务管理</h1>
          <p className="text-muted-foreground mt-1">账户余额与交易流水</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setRechargeOpen(true)}>
            <CreditCard className="h-4 w-4" /> 充值
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              api.download(`/api/export/transactions`, `transactions_${new Date().toISOString().slice(0, 10)}.csv`);
            }}
          >
            <FileDown className="h-4 w-4" /> 导出流水
          </Button>
        </div>
      </div>

      {account && (
        <div className="grid gap-4 md:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                <Wallet className="h-4 w-4" /> 账户余额
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-primary">{formatCurrency(account.balance)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                <Snowflake className="h-4 w-4" /> 冻结金额
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-amber-600">{formatCurrency(account.frozenAmount)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                <CreditCard className="h-4 w-4" /> 账户模式
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Badge variant={account.billingMode === 'monthly' ? 'warning' : 'secondary'}>
                {account.billingMode === 'monthly' ? '月结' : '预充值'}
              </Badge>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">月结额度</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-muted-foreground">
                {account.billingMode === 'monthly' ? formatCurrency(account.creditLimit) : '-'}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {membership && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                会员权益与套餐
                <Badge variant={membership.tier === 'FREE' ? 'secondary' : 'default'}>
                  {membership.label}
                </Badge>
                {membership.expired && <Badge variant="destructive">已到期</Badge>}
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                已绑定店铺 {membership.usage?.shops ?? 0} / {membership.limits.maxShops} · 支持子账号 {membership.limits.maxSubAccounts} 个 · 每日精铺图床 {membership.limits.dailyImageHostLimit} 张
                {membership.expiresAt ? ` · 有效期至 ${membership.expiresAt.slice(0, 10)}${membership.daysRemaining != null ? `（剩 ${membership.daysRemaining} 天）` : ''}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">续费周期：</span>
              {([1, 3, 12] as const).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={upgradeMonths === m ? 'default' : 'outline'}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setUpgradeMonths(m)}
                >
                  {m}个月
                </Button>
              ))}
            </div>
          </CardHeader>
          {Array.isArray(membership.plans) && membership.plans.length > 0 && (
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                {membership.plans.map((plan) => {
                  const isCurrent = membership.tier === plan.tier;
                  const totalFee = plan.monthlyPriceCny * upgradeMonths;
                  const featureLabelMap = new Map((membership.featureCatalog || []).map((f) => [f.key, f.label]));
                  return (
                    <div
                      key={plan.tier}
                      className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${isCurrent ? 'border-primary bg-primary/5' : 'bg-background'}`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-sm">{plan.label}</span>
                          <Badge variant={isCurrent ? 'default' : 'outline'}>{isCurrent ? '当前套餐' : plan.badge}</Badge>
                        </div>
                        <div className="text-xl font-bold tabular-nums">
                          {plan.monthlyPriceCny > 0 ? `¥${plan.monthlyPriceCny}/月` : '免费'}
                        </div>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {plan.highlights.map((h) => (
                            <li key={h}>· {h}</li>
                          ))}
                        </ul>
                        {Array.isArray(plan.features) && plan.features.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {plan.features.map((fk) => (
                              <span
                                key={fk}
                                className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                              >
                                {featureLabelMap.get(fk) || fk}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {plan.tier !== 'FREE' ? (
                        <Button
                          size="sm"
                          variant={isCurrent ? 'outline' : 'default'}
                          disabled={upgradingTier !== null}
                          onClick={() => void handleUpgradeMembership(plan.tier as 'PRO' | 'ENTERPRISE')}
                        >
                          {upgradingTier === plan.tier ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                          {isCurrent ? `余额续费 ¥${totalFee}` : `余额升级 ¥${totalFee}`}
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" disabled>默认基础权益</Button>
                      )}
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleRedeemCode} className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 px-3.5 py-2.5">
                <span className="text-xs font-medium text-muted-foreground shrink-0">兑换码 / 卡密激活：</span>
                <Input
                  value={redeemCode}
                  onChange={(e) => setRedeemCode(e.target.value)}
                  placeholder="输入卡密，如 SS-XXXX-XXXX-XXXX"
                  className="h-8 max-w-xs font-mono text-xs uppercase"
                />
                <Button type="submit" size="sm" variant="outline" className="h-8 text-xs" disabled={redeeming}>
                  {redeeming && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                  立即兑换时长
                </Button>
              </form>
            </CardContent>
          )}
        </Card>
      )}

      <RechargeOrdersCard rows={recharges} onRefresh={() => { loadRecharges(); loadAccount(); loadTransactions(); }} />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">交易流水</CardTitle>
          <SelectMenu
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setPage(0); }}
            className="w-36"
            options={[
              { value: 'all', label: '全部类型' },
              { value: 'recharge', label: '充值' },
              { value: 'deduct_service', label: '服务费' },
              { value: 'deduct_shipping', label: '快递费' },
              { value: 'refund', label: '退款' },
              { value: 'adjustment', label: '调整' },
            ]}
          />
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>类型</TableHead>
                <TableHead className="text-right">金额</TableHead>
                <TableHead className="text-right">余额</TableHead>
                <TableHead>关联订单</TableHead>
                <TableHead>说明</TableHead>
                <TableHead>时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && transactions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-48 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : transactions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-48 text-center text-muted-foreground">
                    暂无记录
                  </TableCell>
                </TableRow>
              ) : (
                transactions.map((txn) => (
                  <TableRow key={txn.id}>
                    <TableCell><TxnTypeBadge type={txn.type} /></TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      <span className={Number(txn.amount) < 0 ? 'text-destructive' : 'text-emerald-600'}>
                        {Number(txn.amount) > 0 ? '+' : ''}{txn.amount}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{txn.balanceAfter}</TableCell>
                    <TableCell className="text-muted-foreground text-xs font-mono">{txn.orderId || '-'}</TableCell>
                    <TableCell className="text-muted-foreground">{txn.description || '-'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDate(txn.createdAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          {totalPages > 1 && (
            <div className="flex items-center justify-between p-4 border-t">
              <span className="text-sm text-muted-foreground">第 {page + 1} / {totalPages} 页</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0}>上一页</Button>
                <Button size="sm" variant="outline" onClick={() => setPage(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1}>下一页</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {rechargeOpen && (
        <RechargeDialog
          methods={paymentMethods}
          onClose={() => setRechargeOpen(false)}
          onSuccess={() => {
            setRechargeOpen(false);
            loadRecharges();
            loadAccount();
            loadTransactions();
          }}
        />
      )}
    </div>
  );
}

function RechargeOrdersCard({ rows, onRefresh }: { rows: RechargeOrder[]; onRefresh: () => void }) {
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">最近充值订单</CardTitle>
        <Button size="sm" variant="outline" onClick={onRefresh}>刷新</Button>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>订单号</TableHead>
              <TableHead>方式</TableHead>
              <TableHead className="text-right">金额</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>时间</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((order) => (
              <TableRow key={order.id}>
                <TableCell className="font-mono text-xs">{order.orderNo}</TableCell>
                <TableCell>{order.paymentType === 'manual' ? '人工充值' : methodLabel(order.paymentMethod)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCurrency(order.actualAmount)}</TableCell>
                <TableCell><RechargeStatusBadge status={order.status} /></TableCell>
                <TableCell className="text-xs text-muted-foreground">{formatDate(order.createdAt)}</TableCell>
                <TableCell>
                  {order.payUrl && order.status === 'pending' ? (
                    <Button size="sm" variant="outline" asChild>
                      <a href={order.payUrl} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" /> 支付
                      </a>
                    </Button>
                  ) : '-'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function RechargeDialog({
  methods,
  onClose,
  onSuccess,
}: {
  methods: PaymentMethods;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [preferredType, setPaymentType] = useState<'auto' | 'manual'>('auto');
  const [amount, setAmount] = useState('100');
  const [preferredMethod, setPaymentMethod] = useState('');
  const [preferredProviderId, setProviderId] = useState('');
  const [createdOrder, setCreatedOrder] = useState<RechargeOrder | null>(null);
  const [proofNote, setProofNote] = useState('');
  const [proofImage, setProofImage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);

  // 显示与提交共用当前可用的渠道，兼容弹窗打开后才返回的支付配置。
  const providers = methods.auto.filter((provider) => provider.supportedMethods.length > 0);
  const provider = providers.find((item) => item.id === preferredProviderId) ?? providers[0];
  const manualMethods = [...new Set(methods.manual.map((item) => item.method))];
  const paymentType = provider && (preferredType === 'auto' || manualMethods.length === 0) ? 'auto' : 'manual';
  const availableMethods = paymentType === 'auto' && provider ? provider.supportedMethods : manualMethods;
  const paymentMethod = availableMethods.includes(preferredMethod) ? preferredMethod : availableMethods[0] || '';

  async function createOrder(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !paymentMethod) return;
    if (!amount || Number(amount) <= 0) {
      toast({ title: '请输入有效金额', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<RechargeOrder>('/api/recharges', {
        amount: Number(amount),
        paymentMethod,
        paymentType,
        providerId: paymentType === 'auto' ? provider?.id : undefined,
      });
      if (res.code !== 1 || !res.data) {
        toast({ title: res.msg || '创建充值订单失败', variant: 'destructive' });
        return;
      }
      setCreatedOrder(res.data);
      if (res.data.payUrl) window.open(res.data.payUrl, '_blank', 'noopener,noreferrer');
      toast({ title: '充值订单已创建' });
    } catch {
      toast({ title: '未能确认创建结果，请刷新核对充值订单', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  }

  async function uploadProofFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    setProofImage('');
    if (!file) return;
    setUploading(true);
    try {
      const result = await uploadDirect(file);
      if (!result.ok) {
        input.value = '';
        toast({ title: result.msg, variant: 'destructive' });
        return;
      }
      setProofImage(result.url);
      toast({ title: '凭证图片已上传' });
    } catch {
      input.value = '';
      toast({ title: '凭证图片上传失败，请重新上传', variant: 'destructive' });
    } finally {
      setUploading(false);
    }
  }

  async function submitProof() {
    if (!createdOrder || uploading || submitting) return;
    if (!proofImage && !proofNote.trim()) {
      toast({ title: '请上传截图或填写付款备注', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post(`/api/recharges/${createdOrder.id}/upload-proof`, {
        proofImage: proofImage || undefined,
        proofNote: proofNote || undefined,
      });
      if (res.code === 1) {
        toast({ title: '付款凭证已提交' });
        onSuccess();
      } else {
        toast({ title: res.msg || '提交失败', variant: 'destructive' });
      }
    } catch {
      toast({ title: '未能确认凭证提交结果，请刷新核对订单状态', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>账户充值</DialogTitle>
        </DialogHeader>
        {!createdOrder ? (
          <form onSubmit={createOrder} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <Label>充值金额</Label>
                <Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>充值方式</Label>
                <SelectMenu
                  value={paymentType}
                  onChange={(v) => setPaymentType(v as 'auto' | 'manual')}
                  options={[
                    { value: 'auto', label: '在线支付', disabled: providers.length === 0 },
                    { value: 'manual', label: '人工转账', disabled: manualMethods.length === 0 },
                  ]}
                />
              </div>
            </div>

            {paymentType === 'auto' ? (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>支付网关</Label>
                  <SelectMenu
                    value={provider?.id || ''}
                    onChange={setProviderId}
                    placeholder="选择支付网关"
                    options={providers.map((item) => ({ value: item.id, label: item.name }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>支付渠道</Label>
                  <SelectMenu
                    value={paymentMethod}
                    onChange={setPaymentMethod}
                    options={availableMethods.map((method) => ({
                      value: method,
                      label: methodLabel(method),
                    }))}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>收款渠道</Label>
                <SelectMenu
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  placeholder="选择收款渠道"
                  options={availableMethods.map((method) => ({
                    value: method,
                    label: methodLabel(method),
                  }))}
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>取消</Button>
              <Button type="submit" disabled={submitting || !paymentMethod}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                创建订单
              </Button>
            </DialogFooter>
          </form>
        ) : createdOrder.paymentType === 'manual' ? (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[180px_1fr]">
              <div className="rounded-md border bg-white p-2">
                {createdOrder.qrcodeUrl ? (
                  <img src={createdOrder.qrcodeUrl} alt="收款码" className="h-40 w-40 object-contain" />
                ) : (
                  <div className="flex h-40 w-40 items-center justify-center text-muted-foreground">
                    <QrCode className="h-12 w-12" />
                  </div>
                )}
              </div>
              <div className="space-y-2 text-sm">
                <div className="font-mono">{createdOrder.orderNo}</div>
                <div>金额：<span className="font-semibold">{formatCurrency(createdOrder.amount)}</span></div>
                <div>渠道：{methodLabel(createdOrder.paymentMethod)}</div>
                <div>状态：<RechargeStatusBadge status={createdOrder.status} /></div>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <Label>付款截图</Label>
                <Input
                  type="file"
                  accept="image/*"
                  disabled={uploading || submitting}
                  onChange={(e) => uploadProofFile(e.target)}
                />
                {proofImage && <div className="truncate text-xs text-muted-foreground">{proofImage}</div>}
              </div>
              <div className="space-y-2">
                <Label>付款备注</Label>
                <Input value={proofNote} onChange={(e) => setProofNote(e.target.value)} placeholder="订单号后6位或转账备注" />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>关闭</Button>
              <Button onClick={submitProof} disabled={submitting || uploading}>
                {submitting || uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                提交凭证
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border p-4">
              <div className="font-mono text-sm">{createdOrder.orderNo}</div>
              <div className="mt-2 text-2xl font-semibold">{formatCurrency(createdOrder.amount)}</div>
              <div className="mt-2"><RechargeStatusBadge status={createdOrder.status} /></div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>关闭</Button>
              {createdOrder.payUrl && (
                <Button asChild>
                  <a href={createdOrder.payUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" /> 打开支付页
                  </a>
                </Button>
              )}
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TxnTypeBadge({ type }: { type: string }) {
  const map: Record<string, { label: string; variant: 'success' | 'destructive' | 'secondary' | 'warning' }> = {
    recharge: { label: '充值', variant: 'success' },
    deduct_service: { label: '服务费', variant: 'destructive' },
    deduct_shipping: { label: '快递费', variant: 'destructive' },
    refund: { label: '退款', variant: 'warning' },
    adjustment: { label: '调整', variant: 'secondary' },
  };
  const info = map[type] || { label: type, variant: 'secondary' as const };
  return <Badge variant={info.variant}>{info.label}</Badge>;
}

function RechargeStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; variant: 'success' | 'destructive' | 'secondary' | 'warning' }> = {
    pending: { label: '待支付', variant: 'warning' },
    proof_submitted: { label: '待审核', variant: 'warning' },
    paid: { label: '已到账', variant: 'success' },
    rejected: { label: '已拒绝', variant: 'destructive' },
    cancelled: { label: '已取消', variant: 'secondary' },
    timeout: { label: '已超时', variant: 'secondary' },
    failed: { label: '失败', variant: 'destructive' },
  };
  const info = map[status] || { label: status, variant: 'secondary' as const };
  return <Badge variant={info.variant}>{info.label}</Badge>;
}

function methodLabel(method: string) {
  const map: Record<string, string> = {
    alipay: '支付宝',
    wxpay: '微信支付',
    qqpay: 'QQ 钱包',
    manual: '人工转账',
  };
  return map[method] || method;
}
