import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sealSource, openSource, managedEnabled, parseManagedImport, snapshotValue } from '../services/managed-market-vault.js';

const ctx = { id: 'internal-id', ownerUserId: 'owner', platform: 'noon', identityKey: 'a', scopeKey: 'b', credentialRevision: 1 };
const content = { seller: 'private-seller', token: 'synthetic-access-only' };
beforeEach(() => {
  vi.stubEnv('MARKET_CONNECTIONS_ENABLED', '1');
  vi.stubEnv('RUNTIME_MODE', 'local');
  vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:56589/1');
  vi.stubEnv('REDIS_DISABLED', '0');
  vi.stubEnv('MARKET_CONNECTIONS_KEY', randomBytes(32).toString('base64'));
});
afterEach(() => vi.unstubAllEnvs());

describe('server-side marketplace connections', () => {
  it('requires the dedicated key and explicit local enablement, never a development fallback', () => {
    expect(managedEnabled()).toBe(true);
    vi.stubEnv('RUNTIME_MODE', 'cloud');
    expect(managedEnabled()).toBe(false);
    vi.stubEnv('RUNTIME_MODE', 'local');
    vi.stubEnv('MARKET_CONNECTIONS_ENABLED', '0');
    expect(managedEnabled()).toBe(false);
    vi.stubEnv('MARKET_CONNECTIONS_ENABLED', '1');
    vi.stubEnv('MARKET_CONNECTIONS_KEY', 'invalid');
    expect(managedEnabled()).toBe(false);
    expect(() => sealSource(ctx, content)).toThrow();
  });

  it('binds persisted credentials to the complete server scope and credential version', () => {
    const one = sealSource(ctx, content);
    expect(one).not.toContain(content.token);
    expect(one).not.toBe(sealSource(ctx, content));
    expect(openSource(ctx, one)).toEqual(content);
    for (const change of [{ id: 'other' }, { ownerUserId: 'other' }, { platform: 'takealot' },
      { scopeKey: 'c' }, { identityKey: 'd' }, { credentialRevision: 2 }]) {
      expect(() => openSource({ ...ctx, ...change }, one)).toThrow();
    }
    expect(() => openSource(ctx, one.slice(0, -5))).toThrow();
    vi.stubEnv('MARKET_CONNECTIONS_KEY', randomBytes(32).toString('base64'));
    expect(() => openSource(ctx, one)).toThrow();
  });

  it('bounds import files and requires an explicit target and revision to rotate', () => {
    const input = { ownerUserId: 'user-1', platform: 'noon', name: 'Shop A', source: content };
    expect(parseManagedImport(input, 'noon')).toMatchObject({ intervalMinutes: 60 });
    for (const change of [{ source: undefined }, { platform: 'other' }, { intervalMinutes: 0 }, { automatic: true },
      { revision: 1 }, { connectionId: 'not-bound' }, { name: 'bad\nname' }, { ownerUserId: '' }, { source: { text: 'z'.repeat(70000) } }]) {
      expect(() => parseManagedImport({ ...input, ...change }, 'noon')).toThrow();
    }
  });

  it('projects allowlisted data and preserves zero and unknown values across partial snapshots', () => {
    const result = snapshotValue({ hasMore: false, rows: [{ key: '001', stock: 0, token: 'never-save' }, { key: '002', stock: null }] });
    expect(result.coverage).toBe('partial');
    expect(result.rows).toEqual([{ key: '001', stock: 0 }, { key: '002', stock: null }]);
    for (const rows of [[{ key: 'a' }, { key: 'a' }], [{ key: 'a', stock: -1 }], [{ key: 'a', price: Infinity }]]) {
      expect(() => snapshotValue({ rows, hasMore: false })).toThrow();
    }
  });
});
