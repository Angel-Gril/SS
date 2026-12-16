import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

describe('M13-1/2/3: 20-tag fix, 7-day category keyword cache, OpenAPI product-queries, and SEO coverage optimizer', () => {
  it('M13-1: product-content-ai keeps up to 20 searchTags (<= 28 chars each) instead of truncating at 8', () => {
    const src = fs.readFileSync(path.join(serverRoot, 'services/product-content-ai.ts'), 'utf8');
    expect(src).toMatch(/cleanDraftList\(object\.searchTags\s*\?\?\s*object\.tags\s*\?\?\s*object\.keywords,\s*20,\s*28\)/u);
    expect(src).toMatch(/realKeywords\??\s*:\s*string\[\]/u);
  });

  it('M13-2: ozon-category-keywords service normalizes, merges by source authority, extracts from RU titles, and evaluates SEO coverage', async () => {
    const mod = await import('../services/ozon-category-keywords.js');
    expect(mod.CATEGORY_KEYWORDS_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(mod.categoryKeywordsCacheKey(200001517, 93065)).toBe('catkw:200001517:93065');

    const cleaned = mod.normalizeCategoryKeywords([
      { keyword: '#Бесшовный бюстгальтер', frequency: 12000, source: 'seller-all-queries' },
      { keyword: 'бесшовный бюстгальтер', frequency: 500, source: 'ozon-autocomplete' },
      { keyword: '中文垃圾词', frequency: 9999 },
      { keyword: 'распродажа скидка 90%', frequency: 5000 },
      { keyword: 'топ женский без косточек', frequency: 4500, source: 'openapi-product-queries' },
    ]);
    expect(cleaned.map((x: { keyword: string }) => x.keyword)).toEqual([
      'топ женский без косточек',
      'бесшовный бюстгальтер',
    ]);

    const extracted = mod.extractKeywordsFromTitlesRu([
      'Бюстгальтер женский бесшовный без косточек пуш ап',
      'Бесшовный бюстгальтер женский мягкий на каждый день',
      'Бюстгальтер без косточек женский для большой груди',
    ]);
    expect(extracted.some((k: string) => k.includes('бюстгальтер'))).toBe(true);
    expect(extracted.some((k: string) => k.includes('бесшовный') || k.includes('косточек'))).toBe(true);

    const audit = mod.evaluateProductSeoCoverage(
      'Бюстгальтер женский бежевый',
      ['бюстгальтер женский'],
      ['бюстгальтер женский', 'бесшовный бюстгальтер', 'без косточек', 'большие размеры'],
    );
    expect(audit.coveragePct).toBe(25);
    expect(audit.matchedKeywords).toEqual(['бюстгальтер женский']);
    expect(audit.missingKeywords).toEqual(['бесшовный бюстгальтер', 'без косточек', 'большие размеры']);
    expect(audit.lowCoverage).toBe(true);
  });

  it('M13-3: OzonClient exposes getAnalyticsProductQueries (/v1/analytics/product-queries), routes expose category-keywords and seo-optimize endpoints, and worker is wired', async () => {
    const { OzonClient } = await import('../services/ozon-client.js');
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      items: [
        { sku: '6696545723', query: 'бесшовный бюстгальтер', impressions: 820, clicks: 44, orders: 6, gmv: 9600 },
        { sku: '6696545723', query: 'топ женский мягкий', impressions: 310, clicks: 15, orders: 2, gmv: 3100 },
      ],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const client = new OzonClient({ clientId: '12345', apiKey: 'test-key-0000000000000000', requestFetch: mockFetch as any });
    const rows = await client.getAnalyticsProductQueries({
      dateFrom: '2026-11-16',
      dateTo: '2026-12-16',
      skus: ['6696545723'],
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String((mockFetch.mock.calls[0] as unknown[])[0])).toContain('/v1/analytics/product-queries');
    expect(rows.length).toBe(2);
    expect(rows[0]?.query).toBe('бесшовный бюстгальтер');

    const analyticsRouteSrc = fs.readFileSync(path.join(serverRoot, 'routes/ozon-analytics.ts'), 'utf8');
    expect(analyticsRouteSrc).toContain('/category-keywords');

    const extDevRouteSrc = fs.readFileSync(path.join(serverRoot, 'routes/extension-device.ts'), 'utf8');
    expect(extDevRouteSrc).toContain('/category-keywords');

    const insightsSrc = fs.readFileSync(path.join(serverRoot, 'routes/business-insights.ts'), 'utf8');
    expect(insightsSrc).toContain('/seo-audit');
    expect(insightsSrc).toContain('/seo-optimize/preview');
    expect(insightsSrc).toContain('/seo-optimize/apply');

    const workerSrc = fs.readFileSync(path.join(serverRoot, 'worker.ts'), 'utf8');
    expect(workerSrc).toContain('startCategoryKeywordsFeedbackWorker');
  });
});
