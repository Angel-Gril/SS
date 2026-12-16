import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import {
  cleanRussianKeyword,
  upsertCachedCategoryKeywords,
} from '../services/ozon-category-keywords.js';

const QUEUE_NAME = 'category-keywords-feedback';
const queue = new Queue(QUEUE_NAME, { connection });

export async function runCategoryKeywordsFeedbackOnce() {
  const shops = await prisma.shop.findMany({
    where: { platform: 'OZON', status: 'ACTIVE', clientId: { not: null } },
    select: { id: true, userId: true, name: true, clientId: true, apiKeyEncrypted: true },
  });

  const now = new Date();
  const dateTo = now.toISOString().slice(0, 10);
  const dateFrom = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  let shopsProcessed = 0;
  let categoriesUpdated = 0;
  let keywordsFedBack = 0;

  for (const shop of shops) {
    if (!shop.clientId || !shop.apiKeyEncrypted) continue;
    try {
      const products = await prisma.product.findMany({
        where: { shopId: shop.id, status: { in: ['ACTIVE', 'ON_SALE', 'active'] } },
        select: { sku: true, offerId: true, categoryId: true, platformProductId: true, attributes: true },
        take: 120,
      });
      const skuToCategory = new Map<string, { cid: number; tid: number }>();
      const skus: string[] = [];
      for (const p of products) {
        const meta = (p.attributes && typeof p.attributes === 'object' && !Array.isArray(p.attributes) ? p.attributes : {}) as Record<string, any>;
        const cid = Number(meta.descriptionCategoryId ?? meta.ozonSync?.descriptionCategoryId ?? p.categoryId ?? 0);
        const tid = Number(meta.typeId ?? meta.ozonSync?.typeId ?? 0);
        const ozonSku = String(meta.ozonSku ?? meta.ozonSync?.sku ?? p.sku ?? '').trim();
        if (cid > 0 && tid > 0 && /^\d+$/.test(ozonSku)) {
          skuToCategory.set(ozonSku, { cid, tid });
          skus.push(ozonSku);
        }
      }
      if (!skus.length) continue;

      const apiKey = decrypt(shop.apiKeyEncrypted);
      const client = new OzonClient({ clientId: shop.clientId, apiKey });
      const rows = await client.getAnalyticsProductQueries({
        dateFrom,
        dateTo,
        skus: skus.slice(0, 80),
        pageSize: 200,
      });
      shopsProcessed += 1;

      const byCat = new Map<string, { cid: number; tid: number; items: Array<{ keyword: string; frequency: number; source: 'openapi-product-queries' }> }>();
      for (const row of rows) {
        const cat = skuToCategory.get(row.sku);
        const kw = cleanRussianKeyword(row.query);
        if (!cat || !kw) continue;
        const k = `${cat.cid}:${cat.tid}`;
        if (!byCat.has(k)) byCat.set(k, { cid: cat.cid, tid: cat.tid, items: [] });
        byCat.get(k)!.items.push({
          keyword: kw,
          frequency: Math.max(1, row.impressions + row.orders * 50),
          source: 'openapi-product-queries',
        });
      }

      for (const bucket of byCat.values()) {
        if (!bucket.items.length) continue;
        const res = await upsertCachedCategoryKeywords({
          userId: shop.userId,
          descriptionCategoryId: bucket.cid,
          typeId: bucket.tid,
          keywords: bucket.items,
          source: 'openapi-product-queries',
        });
        categoriesUpdated += 1;
        keywordsFedBack += res.savedCount;
      }
    } catch {
      /* gracefully skip shops without analytics permission */
    }
  }

  return { shopsProcessed, categoriesUpdated, keywordsFedBack };
}

export function startCategoryKeywordsFeedbackWorker() {
  // 低频：每周一 03:20 UTC 跑一次，仅用官方 OpenAPI /v1/analytics/product-queries 反哺活跃类目真词
  queue.upsertJobScheduler(
    'weekly-category-keywords-feedback',
    { pattern: '20 3 * * 1' },
    { name: 'feedback-category-keywords' },
  ).catch((err) => console.error('[CategoryKeywordsFeedback] Failed to register scheduler:', err.message));

  const worker = new Worker(
    QUEUE_NAME,
    async () => runCategoryKeywordsFeedbackOnce(),
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    console.error(`[CategoryKeywordsFeedback] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job) => {
    console.log(`[CategoryKeywordsFeedback] Job ${job.id} completed:`, job.returnvalue);
  });

  registerWorker(worker);
  return worker;
}
