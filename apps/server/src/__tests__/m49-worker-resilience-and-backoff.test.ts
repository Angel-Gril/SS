import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { isPermanentShopCredentialError } from '../services/shop-auto-sync.js';
import { syncAllFinanceShopsWithIsolation } from '../workers/finance-sync.js';

describe('M49: Production worker resilience & permanent 403 credential backoff', () => {
  it('M49-1: isPermanentShopCredentialError recognizes Chinese Ozon company-blocked & deactivated-key messages', () => {
    expect(isPermanentShopCredentialError(
      'OZON API error 403 on /v4/posting/fbs/list: 当前 Ozon 店铺或公司已被平台限制，无法调用该接口。',
    )).toBe(true);
    expect(isPermanentShopCredentialError(
      'OZON API error 403 on /v1/finance/accrual/types: Api-key is deactivated, use another one or generate a new one',
    )).toBe(true);
    expect(isPermanentShopCredentialError('API 密钥已停用或凭据无效')).toBe(true);
    expect(isPermanentShopCredentialError('Network timeout after 15000ms')).toBe(false);
    expect(isPermanentShopCredentialError('OZON API error 502 Bad Gateway')).toBe(false);
  });

  it('M49-2: syncAllFinanceShopsWithIsolation isolates deactivated-key shop failures so remaining shops still sync & refresh stats', async () => {
    const synced: string[] = [];
    const refreshed: string[] = [];
    const result = await syncAllFinanceShopsWithIsolation({
      shops: [
        { id: 'shop-bad', userId: 'u-bad', name: '停用店' },
        { id: 'shop-ok-1', userId: 'u-1', name: '正常店1' },
        { id: 'shop-ok-2', userId: 'u-2', name: '正常店2' },
      ],
      syncOne: async (shopId) => {
        if (shopId === 'shop-bad') {
          throw new Error('OZON API error 403 on /v1/finance/accrual/types: Api-key is deactivated');
        }
        synced.push(shopId);
        return { totalStored: 12, userId: shopId === 'shop-ok-1' ? 'u-1' : 'u-2' };
      },
      refreshUsers: async (userIds) => {
        refreshed.push(...userIds);
      },
      delay: async () => undefined,
    });

    expect(synced).toEqual(['shop-ok-1', 'shop-ok-2']);
    expect(refreshed.sort()).toEqual(['u-1', 'u-2']);
    expect(result.shopsProcessed).toBe(3);
    expect(result.shopsSucceeded).toBe(2);
    expect(result.totalStored).toBe(24);
    expect(result.failedShops).toHaveLength(1);
    expect(result.failedShops[0]?.shopId).toBe('shop-bad');
  });

  it('M49-3: order-sync & product-sync convert permanent credential errors into BullMQ UnrecoverableError', () => {
    const orderSrc = readFileSync(new URL('../workers/order-sync.ts', import.meta.url), 'utf8');
    const productSrc = readFileSync(new URL('../workers/product-sync.ts', import.meta.url), 'utf8');
    for (const src of [orderSrc, productSrc]) {
      expect(src).toContain('UnrecoverableError');
      expect(src).toContain('isPermanentShopCredentialError');
    }
  });
});
