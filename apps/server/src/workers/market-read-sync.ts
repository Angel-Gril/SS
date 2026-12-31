import { registerTimer } from '../lib/worker-registry.js';
import { marketReadAutomatic, runScheduledMarketRead } from '../services/market-read-sync.js';

// A local worker polls a single bounded profile. The Redis lease also covers
// manual refreshes and other processes using this account and channel.
export function startMarketReadSyncWorker() {
  if (!marketReadAutomatic()) return;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void> | undefined;
  const schedule = (delay: number) => {
    timer = setTimeout(() => { running = tick(); }, delay);
    timer.unref();
  };
  const tick = async () => {
    if (stopped) return;
    try { await runScheduledMarketRead(); }
    catch { /* No local configuration, account data or provider text in logs. */ }
    finally { if (!stopped) schedule(60000); }
  };
  registerTimer(async () => { stopped = true; clearTimeout(timer); await running; });
  schedule(10000);
}
