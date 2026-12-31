import { afterEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ automatic: vi.fn(), read: vi.fn(), register: vi.fn() }));
vi.mock('../services/market-read-sync.js', () => ({
  marketReadAutomatic: mock.automatic, runScheduledMarketRead: mock.read,
}));
vi.mock('../lib/worker-registry.js', () => ({ registerTimer: mock.register }));
import { startMarketReadSyncWorker } from '../workers/market-read-sync.js';

afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

it('starts only when explicitly enabled, retries on the next poll, and stops without leaving a timer', async () => {
  vi.useFakeTimers();
  mock.automatic.mockReturnValue(false);
  startMarketReadSyncWorker();
  await vi.advanceTimersByTimeAsync(120000);
  expect(mock.register).not.toHaveBeenCalled();
  expect(mock.read).not.toHaveBeenCalled();

  mock.automatic.mockReturnValue(true);
  mock.read.mockRejectedValueOnce(new Error('temporary fixture error'));
  startMarketReadSyncWorker();
  expect(mock.register).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(9999);
  expect(mock.read).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mock.read).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60000);
  expect(mock.read).toHaveBeenCalledTimes(2);
  await mock.register.mock.calls[0]![0]();
  await vi.advanceTimersByTimeAsync(120000);
  expect(mock.read).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
