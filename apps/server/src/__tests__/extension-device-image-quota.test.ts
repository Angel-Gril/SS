import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { SystemConfigSchema } from '../config/system-config-schema.js';
import { extensionDeviceRoutes } from '../routes/extension-device.js';
import { createExtensionImageHostQuotaGuard } from '../services/extension-image-host-quota.js';

describe('Phase 1A: extension image host quota guard & system-config schema', () => {
  it('registers extension_image_host_enabled and extension_user_daily_image_host_limit defaults in SystemConfigSchema', () => {
    expect(SystemConfigSchema.extension_image_host_enabled.parse(undefined)).toBe(true);
    expect(SystemConfigSchema.extension_user_daily_image_host_limit.parse(undefined)).toBe(500);
  });

  it('enforces disabled switch and per-user daily upload quota cleanly', async () => {
    const counters = new Map<string, number>();
    let enabled = true;
    let limit = 2;
    const guard = createExtensionImageHostQuotaGuard({
      isEnabled: async () => enabled,
      getDailyLimit: async () => limit,
      incrementDailyCount: async (key) => {
        const next = (counters.get(key) || 0) + 1;
        counters.set(key, next);
        return next;
      },
      now: () => new Date('2026-12-09T08:00:00.000Z'),
    });

    expect(await guard.check('user-1')).toEqual({ allowed: true, used: 1, limit: 2 });
    expect(await guard.check('user-1')).toEqual({ allowed: true, used: 2, limit: 2 });
    expect(await guard.check('user-1')).toEqual({ allowed: false, reason: 'quota_exceeded', used: 3, limit: 2 });
    // 不同账号独立计数
    expect(await guard.check('user-2')).toEqual({ allowed: true, used: 1, limit: 2 });

    // limit = 0 表示不限制
    limit = 0;
    expect(await guard.check('user-1')).toEqual({ allowed: true, used: 0, limit: 0 });

    // 总开关关闭立即拒绝
    enabled = false;
    expect(await guard.check('user-1')).toEqual({ allowed: false, reason: 'disabled', used: 0, limit: 0 });
  });

  it('rejects /api/extension-device/images with 403 when disabled and 429 when daily quota exceeded before calling storeImage', async () => {
    const storeImage = vi.fn().mockResolvedValue({ ok: true, data: { url: 'https://app.ss-erp.com/api/cdn/ok.png' } });
    const checkImageHostQuota = vi.fn();
    const app = Fastify();
    await app.register(extensionDeviceRoutes, {
      prefix: '/api/extension-device',
      sessionService: { createPairingCode: vi.fn(), claimPairingCode: vi.fn(), refresh: vi.fn() },
      managementRepository: { listSessionsForOwner: vi.fn(), revokeSessionForOwner: vi.fn() } as any,
      authenticateCollectDevice: async (request) => {
        (request as any).device = {
          ownerUserId: 'owner-1',
          actorUserId: 'owner-1',
          scopes: ['capture:write'],
          allowedShopIds: ['shop-1'],
        };
      },
      storeImage,
      checkImageHostQuota,
    });

    const body = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' };

    checkImageHostQuota.mockResolvedValueOnce({ allowed: false, reason: 'disabled', used: 0, limit: 500 });
    const res403 = await app.inject({ method: 'POST', url: '/api/extension-device/images', payload: body });
    expect(res403.statusCode).toBe(403);
    expect(res403.json().errorCode).toBe('extension_image_host_disabled');
    expect(storeImage).not.toHaveBeenCalled();

    checkImageHostQuota.mockResolvedValueOnce({ allowed: false, reason: 'quota_exceeded', used: 501, limit: 500 });
    const res429 = await app.inject({ method: 'POST', url: '/api/extension-device/images', payload: body });
    expect(res429.statusCode).toBe(429);
    expect(res429.json().errorCode).toBe('extension_image_host_quota_exceeded');
    expect(storeImage).not.toHaveBeenCalled();

    checkImageHostQuota.mockResolvedValueOnce({ allowed: true, used: 1, limit: 500 });
    const res200 = await app.inject({ method: 'POST', url: '/api/extension-device/images', payload: body });
    expect(res200.statusCode).toBe(200);
    expect(storeImage).toHaveBeenCalledTimes(1);
    await app.close();
  });
});
