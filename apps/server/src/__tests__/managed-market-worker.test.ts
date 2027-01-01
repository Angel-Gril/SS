import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { dispatchManagedRuns } from '../workers/managed-market.js';

const mock = vi.hoisted(() => ({ rows: vi.fn(), enabled: vi.fn(), pending: vi.fn(), recover: vi.fn() }));
vi.mock('../lib/prisma.js', () => ({ prisma: { managedMarketRun: { findMany: mock.rows } } }));
vi.mock('../services/managed-market-vault.js', () => ({ managedEnabled: mock.enabled }));
vi.mock('../services/managed-market.js', () => ({ dueManagedReads: mock.pending, recoverManagedReads: mock.recover }));
beforeEach(() => {
  mock.enabled.mockReturnValue(true);
  mock.recover.mockResolvedValue(undefined);
  mock.pending.mockResolvedValue(undefined);
});
afterEach(() => vi.resetAllMocks());

it('does not schedule or recover anything when explicitly disabled', async () => {
  mock.enabled.mockReturnValue(false);
  await dispatchManagedRuns({ add: vi.fn() });
  expect(mock.recover).not.toHaveBeenCalled();
  expect(mock.pending).not.toHaveBeenCalled();
  expect(mock.rows).not.toHaveBeenCalled();
});
it('dispatches only an internal ID, with a stable per-attempt key so an unacknowledged enqueue can be recovered', async () => {
  const id = randomUUID();
  const queue = { add: vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue(undefined) };
  mock.rows.mockResolvedValue([{ id, attempts: 1, source: 'private' }]);
  await expect(dispatchManagedRuns(queue)).rejects.toThrow();
  await dispatchManagedRuns(queue);
  expect(mock.recover).toHaveBeenCalledTimes(2);
  expect(mock.pending).toHaveBeenCalledTimes(2);
  expect(queue.add.mock.calls[0]).toEqual(queue.add.mock.calls[1]);
  expect(queue.add).toHaveBeenLastCalledWith('read', { runId: id },
    { jobId: 'managed-' + id + '-1', removeOnComplete: true, removeOnFail: true, attempts: 1 });
  expect(JSON.stringify(queue.add.mock.calls)).not.toContain('private');
  expect(mock.rows).toHaveBeenCalledWith(expect.objectContaining({ take: 50, select: { id: true, attempts: true } }));
});

it('stops sending later records after shutdown while awaiting an add', async () => {
  let stopping = false;
  const queue = { add: vi.fn().mockImplementation(async () => { stopping = true; }) };
  mock.rows.mockResolvedValue([{ id: randomUUID(), attempts: 0 }, { id: randomUUID(), attempts: 0 }]);
  await dispatchManagedRuns(queue, () => stopping);
  expect(queue.add).toHaveBeenCalledTimes(1);
});
it('bounds the wait for a missing queue acknowledgement without losing the durable pending record', async () => {
  vi.useFakeTimers();
  try {
    const queue = { add: vi.fn().mockReturnValue(new Promise(() => {})) };
    mock.rows.mockResolvedValue([{ id: randomUUID(), attempts: 0 }]);
    const pending = dispatchManagedRuns(queue);
    const check = expect(pending).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(10001);
    await check;
    expect(queue.add).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
}, 1500);
