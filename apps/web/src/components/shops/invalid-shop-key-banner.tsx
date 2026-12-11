'use client';

import Link from 'next/link';
import { AlertTriangle, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface ShopHealthSummary {
  id: string;
  name: string;
  platform?: string;
  status?: string;
  errorMessage?: string | null;
}

const INVALID_KEY_PATTERN = /401|403|api-?key|expired|deactivated|invalid.*key|unauthenticated|密钥|凭据|失效|过期/i;

export function detectInvalidKeyShops<T extends ShopHealthSummary>(shops: T[]): T[] {
  return (shops || []).filter((shop) => {
    if (!shop || shop.status === 'DISABLED') return false;
    if (shop.platform && shop.platform !== 'OZON') return false;
    if (shop.status === 'ERROR') return true;
    return Boolean(shop.errorMessage && INVALID_KEY_PATTERN.test(shop.errorMessage));
  });
}

export function InvalidShopKeyBanner({
  shops,
  onEditShop,
}: {
  shops: ShopHealthSummary[];
  onEditShop?: (shopId: string) => void;
}) {
  const broken = detectInvalidKeyShops(shops);
  if (!broken.length) return null;

  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs space-y-1 min-w-0">
          <div className="font-semibold text-amber-900 dark:text-amber-200">
            检测到 {broken.length} 家 Ozon 店铺凭据异常或 API Key 已失效，可能导致订单/商品同步失败
          </div>
          <div className="text-amber-800/90 dark:text-amber-300/90 truncate">
            异常店铺：{broken.map((s) => `${s.name}${s.errorMessage ? `（${s.errorMessage.slice(0, 48)}）` : ''}`).join('；')}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {onEditShop && broken.length === 1 && broken[0] ? (
          <Button size="sm" variant="outline" onClick={() => onEditShop(broken[0]!.id)}>
            <KeyRound className="h-3.5 w-3.5 mr-1" /> 修复凭证
          </Button>
        ) : (
          <Button size="sm" variant="outline" asChild>
            <Link href="/shops/ozon">
              <KeyRound className="h-3.5 w-3.5 mr-1" /> 前往修复凭证
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
