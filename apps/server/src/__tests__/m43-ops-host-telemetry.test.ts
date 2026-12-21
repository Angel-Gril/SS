import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  formatBytesHuman,
  summarizeBackupStatusPayload,
  summarizeDiskStatfs,
  summarizeSslExpiry,
} from '../services/ops-host-telemetry.js';

describe('M43: Admin Ops Host Telemetry (Disk + Backup + SSL)', () => {
  it('M43-1: summarizeDiskStatfs computes usedPct and health status accurately', () => {
    const ok = summarizeDiskStatfs({ blocks: 1000, bfree: 600, bavail: 550, bsize: 1024 * 1024 }, '/');
    expect(ok.status).toBe('ok');
    expect(ok.usedPct).toBe(45);
    expect(formatBytesHuman(ok.freeBytes)).toContain('MB');

    const warn = summarizeDiskStatfs({ blocks: 1000, bfree: 220, bavail: 200, bsize: 1024 * 1024 }, '/');
    expect(warn.status).toBe('warn');
    expect(warn.usedPct).toBe(80);

    const crit = summarizeDiskStatfs({ blocks: 1000, bfree: 100, bavail: 100, bsize: 1024 * 1024 }, '/');
    expect(crit.status).toBe('error');
    expect(crit.usedPct).toBe(90);
  });

  it('M43-2: summarizeBackupStatusPayload evaluates freshness and failure state', () => {
    const now = new Date('2026-12-22T06:00:00.000Z').getTime();
    const fresh = summarizeBackupStatusPayload({
      status: 'ok',
      timestamp: '2026-12-22T03:00:00.000Z',
      lastLocalFile: 'ss_erp_20261222_030000.sql.gz',
      sizeBytes: 63 * 1024 * 1024,
    }, now);
    expect(fresh.status).toBe('ok');
    expect(fresh.ageHours).toBe(3);
    expect(fresh.sizeHuman).toContain('63');

    const stale = summarizeBackupStatusPayload({
      status: 'ok',
      timestamp: '2026-12-20T03:00:00.000Z',
      lastLocalFile: 'old.sql.gz',
      sizeBytes: 50 * 1024 * 1024,
    }, now);
    expect(stale.status).toBe('error');
    expect(stale.ageHours).toBe(51);

    const schemaV3 = summarizeBackupStatusPayload({
      schemaVersion: 3,
      lastBackupAt: '2026-12-21T20:00:00.000Z',
      lastLocalFile: 'ss_erp_20261221_200000.sql.gz',
      lastLocalSize: '60M',
      lastLocalBytes: 62707370,
    }, now);
    expect(schemaV3.status).toBe('ok');
    expect(schemaV3.ageHours).toBe(10);
    expect(schemaV3.sizeHuman).toContain('59.8 MB');
    expect(schemaV3.detail).not.toContain('时间未知');
  });

  it('M43-3: summarizeSslExpiry flags <=21d as warn and <=7d as error', () => {
    const now = new Date('2026-12-22T00:00:00.000Z').getTime();
    expect(summarizeSslExpiry('2027-06-01T00:00:00.000Z', 'ss-erp.com', now).status).toBe('ok');
    const warn = summarizeSslExpiry('2027-01-04T23:59:59.000Z', 'ss-erp.cn', now);
    expect(warn.status).toBe('warn');
    expect(warn.daysRemaining).toBe(14);
    const crit = summarizeSslExpiry('2026-12-26T00:00:00.000Z', 'ss-erp.cn', now);
    expect(crit.status).toBe('error');
    expect(crit.daysRemaining).toBe(4);
  });

  it('M43-4: system-status.ts and admin/ops/page.tsx wire hostTelemetry cleanly', () => {
    const routeSrc = readFileSync(new URL('../routes/system-status.ts', import.meta.url), 'utf8');
    const uiSrc = readFileSync(new URL('../../../../apps/web/src/app/(dashboard)/admin/ops/page.tsx', import.meta.url), 'utf8');
    expect(routeSrc).toContain('hostTelemetry');
    expect(uiSrc).toContain('服务器磁盘');
    expect(uiSrc).toContain('最近自动备份');
    expect(uiSrc).toContain('SSL 证书');
  });
});
