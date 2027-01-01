import 'dotenv/config';
import './bootstrap-config.js';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';
import { shutdownAllWorkers } from './lib/worker-registry.js';
import { startManagedMarketWorker } from './workers/managed-market.js';

const worker = startManagedMarketWorker();
if (!worker) {
  console.error('[managed-read] disabled or configuration incomplete');
  await prisma.$disconnect();
  redis.disconnect();
  process.exitCode = 1;
} else {
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    try { await shutdownAllWorkers(); await prisma.$disconnect(); redis.disconnect(); process.exit(0); }
    catch { process.exit(1); }
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
