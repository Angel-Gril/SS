import Fastify from 'fastify';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: vi.fn(async (req: any) => { req.user = { userId: 'admin-1', role: 'SUPER_ADMIN', tokenUse: 'account_session' }; }),
  requireSuperAdmin: vi.fn(async () => undefined),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    systemConfig: {
      findMany: vi.fn(async () => [...state.rows.values()]),
    },
  },
}));

vi.mock('../lib/audit-log.js', () => ({
  logAudit: vi.fn(async () => undefined),
  extractRequestMeta: vi.fn(() => ({})),
}));

import { isInternalTenantDataConfigKey, systemConfigRoutes } from '../routes/system-config.js';

describe('M48: SystemConfig tenant-data isolation & clean AI settings grouping', () => {
  beforeEach(() => {
    state.rows.clear();
  });

  it('M48-1: GET / filters out tenant business-data keys from /admin/settings while keeping real system configs', async () => {
    expect(isInternalTenantDataConfigKey('buyer_blacklist_v1:user123')).toBe(true);
    expect(isInternalTenantDataConfigKey('competitor_shop_monitor_v1:user123')).toBe(true);
    expect(isInternalTenantDataConfigKey('follow_sale_patrol_v1:user123')).toBe(true);
    expect(isInternalTenantDataConfigKey('chat_auto_followup_log:shop1')).toBe(true);
    expect(isInternalTenantDataConfigKey('mcp_api_keys_v1:user123')).toBe(true);
    expect(isInternalTenantDataConfigKey('mcp_key_hash_v1:abc')).toBe(true);
    expect(isInternalTenantDataConfigKey('extension_telemetry_rollup_v1')).toBe(true);
    expect(isInternalTenantDataConfigKey('ai_provider')).toBe(false);
    expect(isInternalTenantDataConfigKey('randomize_enabled')).toBe(false);

    state.rows.set('ai_provider', { key: 'ai_provider', value: 'custom', group: 'ai', revision: 1 });
    state.rows.set('randomize_enabled', { key: 'randomize_enabled', value: 'false', group: 'randomize', revision: 0 });
    state.rows.set('buyer_blacklist_v1:u1', { key: 'buyer_blacklist_v1:u1', value: '[]', group: 'general', revision: 0 });
    state.rows.set('competitor_shop_monitor_v1:u1', { key: 'competitor_shop_monitor_v1:u1', value: '[]', group: 'general', revision: 0 });
    state.rows.set('follow_sale_patrol_v1:u1', { key: 'follow_sale_patrol_v1:u1', value: '[]', group: 'general', revision: 0 });
    state.rows.set('mcp_api_keys_v1:u1', { key: 'mcp_api_keys_v1:u1', value: '[]', group: 'general', revision: 0 });

    const app = Fastify();
    await app.register(systemConfigRoutes);
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const keys = (body.data || []).map((r: any) => r.key);
    expect(keys).toEqual(['ai_provider', 'randomize_enabled']);
    await app.close();
  });

  it('M48-2: ai-settings-panel moves hosted media quotas/costs into the collapsed advanced drawer', () => {
    const src = readFileSync(new URL('../../../../apps/web/src/components/admin/settings/ai-settings-panel.tsx', import.meta.url), 'utf8');
    const drawerStart = src.indexOf('高级：云端托管 AI 生图');
    const drawerEnd = src.indexOf('</details>', drawerStart);
    expect(drawerStart).toBeGreaterThan(0);
    expect(drawerEnd).toBeGreaterThan(drawerStart);
    const drawerBody = src.slice(drawerStart, drawerEnd);
    for (const key of [
      'ai_image_generation_enabled',
      'ai_user_daily_image_generation_limit',
      'ai_user_daily_image_translation_limit',
      'ai_image_generation_cost_cents',
      'ai_image_translation_cost_cents',
      'ai_daily_budget_cents',
    ]) {
      expect(drawerBody).toContain(key);
    }
  });
});
