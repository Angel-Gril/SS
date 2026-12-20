import { describe, expect, it, vi, beforeEach } from 'vitest';

const findFirstMock = vi.fn();
const deleteManyMock = vi.fn();
const createMock = vi.fn();

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    ozonAnalyticsCache: {
      findFirst: (...args: unknown[]) => findFirstMock(...args),
      deleteMany: (...args: unknown[]) => deleteManyMock(...args),
      create: (...args: unknown[]) => createMock(...args),
    },
  },
}));

import {
  buildImageSearchCacheKey,
  normalizeSourceImageOffers,
  readCachedSourceImageSearch,
  writeCachedSourceImageSearch,
  queryPluggableCloudImageSearch,
} from '../services/source-image-search.js';

describe('M35 source-image-search hybrid backend (L1 shared cache + L2 pluggable cloud API)', () => {
  beforeEach(() => {
    findFirstMock.mockReset();
    deleteManyMock.mockReset();
    createMock.mockReset();
  });

  it('normalizes cache key consistently and reads/writes L1 24h shared cache via OzonAnalyticsCache', async () => {
    const k1 = buildImageSearchCacheKey('1688', 'https://cdn1.ozone.ru/s3/test.jpg');
    const k2 = buildImageSearchCacheKey('1688', 'https://cdn1.ozone.ru/s3/test.jpg ');
    expect(k1).toBe(k2);
    expect(k1.startsWith('imgsearch:1688:')).toBe(true);

    const offers = normalizeSourceImageOffers([
      { offerId: '758327979016', title: '宠物喂食器', priceCny: 10.88, minOrderQty: 2, shopName: '义乌厂', imageUrl: 'https://cbu01.alicdn.com/a.jpg', detailUrl: 'https://detail.1688.com/offer/758327979016.html' },
    ]);
    expect(offers).toHaveLength(1);

    await writeCachedSourceImageSearch({
      userId: 'u1',
      platform: '1688',
      imageUrl: 'https://cdn1.ozone.ru/s3/test.jpg',
      provider: 'local_mtop',
      items: offers,
    });
    expect(deleteManyMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledTimes(1);

    findFirstMock.mockResolvedValueOnce({
      capturedAt: new Date('2026-12-20T00:00:00.000Z'),
      metrics: { provider: 'local_mtop', items: offers },
    });
    const hit = await readCachedSourceImageSearch('1688', 'https://cdn1.ozone.ru/s3/test.jpg');
    expect(hit.hit).toBe(true);
    expect(hit.provider).toBe('cache');
    expect(hit.items).toHaveLength(1);
    expect(hit.items[0]?.priceCny).toBe(10.88);
  });

  it('returns cloudConfigured=false when no commercial API URL is configured, and calls pluggable upstream when configured', async () => {
    const unconfigured = await queryPluggableCloudImageSearch({
      platform: '1688',
      imageUrl: 'https://cdn1.ozone.ru/s3/test.jpg',
      apiUrl: '',
    });
    expect(unconfigured.cloudConfigured).toBe(false);
    expect(unconfigured.ok).toBe(false);

    const fakeFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        items: [{ offerId: '993705843994', title: '运动水壶', priceCny: 6.5, detailUrl: 'https://detail.1688.com/offer/993705843994.html' }],
      }),
    });
    const configured = await queryPluggableCloudImageSearch({
      platform: '1688',
      imageUrl: 'https://cdn1.ozone.ru/s3/test.jpg',
      apiUrl: 'https://api.example-commercial-search.com/v1/image-search',
      apiToken: 'test-token',
      fetcher: fakeFetch as unknown as typeof fetch,
    });
    expect(configured.cloudConfigured).toBe(true);
    expect(configured.ok).toBe(true);
    expect(configured.provider).toBe('cloud_api');
    expect(configured.items).toHaveLength(1);
    expect(configured.items[0]?.offerId).toBe('993705843994');
  });
});
