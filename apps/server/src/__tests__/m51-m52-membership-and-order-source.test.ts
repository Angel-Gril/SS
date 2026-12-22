import { describe, expect, it } from 'vitest';
import {
  MEMBERSHIP_PLANS,
  checkShopCreationQuota,
  computeMembershipRenewal,
  resolveEffectiveMembership,
} from '../services/membership.js';
import { buildOrderSourceLinkLookup, enrichOrderItemsWithSourceLinks } from '../services/order-source-lookup.js';

describe('M51 & M52: Lightweight Membership Entitlements + Orders One-Click Source Purchase Lookup', () => {
  it('M51-1: resolveEffectiveMembership handles active VIP, expired downgrade, and admin exemption', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    const free = resolveEffectiveMembership({ rawTier: 'FREE', expiresAt: null, role: 'USER', isSuperAdmin: false, now });
    expect(free.tier).toBe('FREE');
    expect(free.expired).toBe(false);
    expect(free.limits.maxShops).toBe(MEMBERSHIP_PLANS.FREE.maxShops);

    const activePro = resolveEffectiveMembership({
      rawTier: 'PRO',
      expiresAt: new Date('2027-01-22T00:00:00.000Z'),
      role: 'USER',
      isSuperAdmin: false,
      now,
    });
    expect(activePro.tier).toBe('PRO');
    expect(activePro.daysRemaining).toBe(30);
    expect(activePro.expired).toBe(false);
    expect(activePro.limits.maxShops).toBe(MEMBERSHIP_PLANS.PRO.maxShops);

    const expiredPro = resolveEffectiveMembership({
      rawTier: 'PRO',
      expiresAt: new Date('2026-12-20T00:00:00.000Z'),
      role: 'USER',
      isSuperAdmin: false,
      now,
    });
    expect(expiredPro.tier).toBe('FREE');
    expect(expiredPro.rawTier).toBe('PRO');
    expect(expiredPro.expired).toBe(true);

    const admin = resolveEffectiveMembership({ rawTier: 'FREE', expiresAt: null, role: 'ADMIN', isSuperAdmin: true, now });
    expect(admin.tier).toBe('ENTERPRISE');
  });

  it('M51-2: checkShopCreationQuota allows softly when enforcement is off and enforces cleanly when on', () => {
    const free = resolveEffectiveMembership({ rawTier: 'FREE', expiresAt: null, role: 'USER', isSuperAdmin: false });
    const soft = checkShopCreationQuota({ membership: free, currentShopCount: 3, enforced: false });
    expect(soft.allowed).toBe(true);
    expect(soft.warning).toContain('上限');

    const hard = checkShopCreationQuota({ membership: free, currentShopCount: 3, enforced: true });
    expect(hard.allowed).toBe(false);
    expect(hard.reason).toContain('升级');
  });

  it('M51-3: computeMembershipRenewal extends from current future expiry on same-tier renewal', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    const currentExpiry = new Date('2027-01-10T00:00:00.000Z');
    const renewal = computeMembershipRenewal({
      currentTier: 'PRO',
      currentExpiresAt: currentExpiry,
      targetTier: 'PRO',
      months: 3,
      now,
    });
    expect(renewal.totalCny).toBe(MEMBERSHIP_PLANS.PRO.monthlyPriceCny * 3);
    expect(renewal.newExpiresAt.getTime()).toBe(currentExpiry.getTime() + 90 * 86400000);
  });

  it('M52-1: buildOrderSourceLinkLookup resolves Jingpu directListing offerId/productId & reconstructs canonical sourceUrl', () => {
    const lookup = buildOrderSourceLinkLookup([
      {
        sku: '1103976724621',
        sourcePlatform: 'taobao',
        sourceUrl: null,
        purchasePrice: 34.59,
        metadata: {
          sourceProductId: '1103976724621',
          directListing: {
            items: [
              { offerId: '1103976724621-1', productId: '7447400521' },
            ],
          },
        },
      },
      {
        sku: '607099717266',
        sourcePlatform: '1688',
        sourceUrl: 'https://detail.1688.com/offer/607099717266.html',
        purchasePrice: 6,
        metadata: null,
      },
    ]);

    const enriched = enrichOrderItemsWithSourceLinks([
      { offer_id: '1103976724621-1', sku: 6754194195, name: 'Стул складной', quantity: 1, price: '103.77' },
      { offer_id: '607099717266', sku: 12345, name: 'Расческа', quantity: 2, price: '18.00' },
      { offer_id: 'UNMAPPED', sku: 99999, name: 'Other', quantity: 1, price: '50.00' },
    ], lookup);

    expect(enriched[0]?.sourcePlatform).toBe('taobao');
    expect(enriched[0]?.sourcePurchaseUrl).toBe('https://item.taobao.com/item.htm?id=1103976724621');
    expect(enriched[0]?.sourceCostCny).toBe(34.59);

    expect(enriched[1]?.sourcePlatform).toBe('1688');
    expect(enriched[1]?.sourcePurchaseUrl).toBe('https://detail.1688.com/offer/607099717266.html');
    expect(enriched[1]?.sourceCostCny).toBe(6);

    expect(enriched[2]?.sourcePurchaseUrl).toBeNull();
  });
});
