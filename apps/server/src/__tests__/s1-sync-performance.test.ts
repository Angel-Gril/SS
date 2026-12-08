import { describe, expect, it, vi } from 'vitest';
import {
  extractWebhookPostingNumber,
  mapWithConcurrency,
  resolveOrderSyncSince,
} from '../services/ozon-sync-performance.js';
import { iterateOzonPostingPages } from '../services/ozon-order-sync-contract.js';

describe('S1: Ozon order & product sync 10x performance primitives', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');

  it('resolveOrderSyncSince uses incremental overlap window for scheduled/webhook syncs instead of 90d full pull', () => {
    // Explicit since always wins
    expect(resolveOrderSyncSince({
      requestedSince: '2026-11-01T00:00:00.000Z',
      trigger: 'manual',
      lastSyncAt: new Date('2026-12-09T11:30:00.000Z'),
      now,
    })).toBe('2026-11-01T00:00:00.000Z');

    // Scheduled with recent lastSyncAt -> lastSyncAt - 2 hours
    expect(resolveOrderSyncSince({
      trigger: 'scheduled',
      lastSyncAt: new Date('2026-12-09T11:30:00.000Z'),
      now,
    })).toBe('2026-12-09T09:30:00.000Z');

    // Scheduled with very old lastSyncAt -> capped at 7 days
    expect(resolveOrderSyncSince({
      trigger: 'scheduled',
      lastSyncAt: new Date('2026-10-01T00:00:00.000Z'),
      now,
    })).toBe('2026-12-02T12:00:00.000Z');

    // Webhook with old lastSyncAt -> capped at 24 hours
    expect(resolveOrderSyncSince({
      trigger: 'ozon_notification',
      lastSyncAt: new Date('2026-11-01T00:00:00.000Z'),
      now,
    })).toBe('2026-12-08T12:00:00.000Z');

    // Never synced before -> 90-day initial backfill
    expect(resolveOrderSyncSince({
      trigger: 'scheduled',
      lastSyncAt: null,
      now,
    })).toBe(new Date(now.getTime() - 90 * 24 * 3600 * 1000).toISOString());
  });

  it('extractWebhookPostingNumber recognizes valid Ozon posting numbers for <200ms single-order fast path', () => {
    expect(extractWebhookPostingNumber({ posting_number: '12345678-0001-1' }, undefined)).toBe('12345678-0001-1');
    expect(extractWebhookPostingNumber({}, '98765432-0042-2')).toBe('98765432-0042-2');
    expect(extractWebhookPostingNumber({ posting_number: 'invalid' }, 'offer-123')).toBeNull();
    expect(extractWebhookPostingNumber(undefined, undefined)).toBeNull();
  });

  it('mapWithConcurrency bounds parallel execution while preserving output order', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50, 60, 70, 80]);
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThanOrEqual(2);
  });

  it('iterateOzonPostingPages uses Ozon v4 max page size (100) to halve API round-trips', async () => {
    const getPostingsList = vi.fn().mockResolvedValueOnce({ cursor: '', has_next: false, postings: [] });
    for await (const _p of iterateOzonPostingPages({ getPostingsList } as any, '2026-12-08T00:00:00Z', '2026-12-09T00:00:00Z')) {
      // consume
    }
    expect(getPostingsList).toHaveBeenCalledWith(expect.objectContaining({ limit: 100 }));
  });
});
