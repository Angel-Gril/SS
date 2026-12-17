import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('M19: Ozon advertising batch sync (>10 campaigns), MCP hash isolation & drafts, and Ops Webhook alerts', () => {
  it('splits >10 Ozon Performance campaigns into batches of 10 and merges campaign + SKU metrics without truncation', async () => {
    const mod = await import('../services/ozon-advertising-sync.js');
    expect(typeof mod.fetchOzonPerformanceStatistics).toBe('function');

    const batchesSeen: string[][] = [];
    let reqIndex = 0;
    const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/api/client/statistics/json')) {
        const body = JSON.parse(String(init?.body || '{}'));
        batchesSeen.push(body.campaigns);
        reqIndex += 1;
        return new Response(JSON.stringify({ UUID: `uuid-batch-${reqIndex}` }), { status: 200 });
      }
      if (u.includes('/api/client/statistics/uuid-batch-')) {
        return new Response(JSON.stringify({ state: 'OK' }), { status: 200 });
      }
      if (u.includes('/api/client/statistics/report?UUID=uuid-batch-1')) {
        const payload: Record<string, any> = {};
        for (let i = 1; i <= 10; i += 1) {
          payload[`c-${i}`] = {
            report: {
              totals: { views: 100 * i, clicks: 10 * i, moneySpent: String(50 * i), orders: i, ordersMoney: String(200 * i) },
              rows: [{ sku: `sku-${i}`, title: `Item ${i}`, views: 100 * i, clicks: 10 * i, moneySpent: String(50 * i), orders: i, ordersMoney: String(200 * i) }],
            },
          };
        }
        return new Response(JSON.stringify(payload), { status: 200 });
      }
      if (u.includes('/api/client/statistics/report?UUID=uuid-batch-2')) {
        const payload: Record<string, any> = {};
        for (let i = 11; i <= 15; i += 1) {
          payload[`c-${i}`] = {
            report: {
              totals: { views: 100 * i, clicks: 10 * i, moneySpent: String(50 * i), orders: i, ordersMoney: String(200 * i) },
              rows: [{ sku: `sku-${i}`, title: `Item ${i}`, views: 100 * i, clicks: 10 * i, moneySpent: String(50 * i), orders: i, ordersMoney: String(200 * i) }],
            },
          };
        }
        return new Response(JSON.stringify(payload), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const ids = Array.from({ length: 15 }, (_, idx) => `c-${idx + 1}`);
    const result = await mod.fetchOzonPerformanceStatistics('tok-1', ids, '2026-11-17', '2026-12-17', {
      fetchImpl: mockFetch as any,
      pollDelayMs: 0,
    });

    expect(batchesSeen.length).toBe(2);
    expect(batchesSeen[0]).toHaveLength(10);
    expect(batchesSeen[1]).toHaveLength(5);
    expect(result.campaigns.size).toBe(15);
    expect(result.campaigns.get('c-15')?.spend).toBe(750);
    expect(result.skuRows.length).toBe(15);
    expect(result.skuRows.some((r: any) => r.sku === 'sku-15')).toBe(true);
  });

  it('routes/advertising.ts and workers/advertising-sync.ts share ozon-advertising-sync service without duplicated slice(0, 10)', () => {
    const serverSrc = path.resolve(process.cwd(), 'src');
    const routeText = fs.readFileSync(path.join(serverSrc, 'routes/advertising.ts'), 'utf8');
    const workerText = fs.readFileSync(path.join(serverSrc, 'workers/advertising-sync.ts'), 'utf8');
    expect(routeText).toContain('ozon-advertising-sync.js');
    expect(workerText).toContain('ozon-advertising-sync.js');
    expect(routeText).not.toContain('/api/client/statistics/json');
    expect(workerText).not.toContain('/api/client/statistics/json');
    expect(routeText).not.toMatch(/filter\s*\(\s*Boolean\s*\)\s*\.slice\s*\(\s*0\s*,\s*10\s*\)/);
    expect(workerText).not.toMatch(/filter\s*\(\s*Boolean\s*\)\s*\.slice\s*\(\s*0\s*,\s*10\s*\)/);
  });

  it('MCP uses per-hash SystemConfig keys instead of global single-key writes and exposes DELETE /drafts/:id', () => {
    const serverSrc = path.resolve(process.cwd(), 'src');
    const mcpText = fs.readFileSync(path.join(serverSrc, 'routes/mcp.ts'), 'utf8');
    expect(mcpText).toContain('mcp_api_key_hash_v1:');
    expect(mcpText).toMatch(/app\.delete\s*\(\s*['"]\/drafts\/:id['"]/);
  });

  it('ops-alert service formats provider payloads, deduplicates within cooldown, and skips cleanly when unconfigured', async () => {
    const alertMod = await import('../services/ops-alert.js');
    expect(typeof alertMod.buildOpsAlertPayload).toBe('function');
    expect(typeof alertMod.sendOpsAlert).toBe('function');

    // Unconfigured webhook -> safe noop
    const skipped = await alertMod.sendOpsAlert(
      { key: 'backup-fail', level: 'error', title: '备份失败', detail: 'pg_dump exit 1' },
      { webhookUrlOverride: '' },
    );
    expect(skipped.sent).toBe(false);
    expect(skipped.reason).toBe('unconfigured');

    // Provider formatting
    const wecom = alertMod.buildOpsAlertPayload('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', {
      key: 'test',
      level: 'warning',
      title: '测试告警',
      detail: '内容详情',
    });
    expect(wecom.msgtype).toBe('markdown');
    expect(String((wecom as any).markdown?.content || '')).toContain('测试告警');

    const feishu = alertMod.buildOpsAlertPayload('https://open.feishu.cn/open-apis/bot/v2/hook/xyz', {
      key: 'test',
      level: 'info',
      title: '飞书测试',
      detail: 'ok',
    });
    expect(feishu.msg_type).toBe('text');

    // Cooldown deduplication
    const calls: string[] = [];
    const mockFetch = vi.fn(async (url: string | URL) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ errcode: 0 }), { status: 200 });
    });
    const dedupKey = `dedup-test-${Date.now()}`;
    const first = await alertMod.sendOpsAlert(
      { key: dedupKey, level: 'error', title: '备份异常', detail: 'disk full' },
      { webhookUrlOverride: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test', fetchImpl: mockFetch as any, cooldownMs: 60_000 },
    );
    const second = await alertMod.sendOpsAlert(
      { key: dedupKey, level: 'error', title: '备份异常', detail: 'disk full' },
      { webhookUrlOverride: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test', fetchImpl: mockFetch as any, cooldownMs: 60_000 },
    );
    expect(first.sent).toBe(true);
    expect(second.sent).toBe(false);
    expect(second.reason).toBe('cooldown');
    expect(calls).toHaveLength(1);
  });
});
