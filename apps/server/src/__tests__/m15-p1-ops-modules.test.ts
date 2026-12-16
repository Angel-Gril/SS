import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

describe('M15-P1: persistent buyer blacklist, follow-sale patrol, and competitor shop monitor routes', () => {
  it('exposes tenant-scoped blacklist, follow-patrol, and competitor-shops endpoints in business-insights.ts', () => {
    const src = fs.readFileSync(path.join(serverRoot, 'routes/business-insights.ts'), 'utf8');
    expect(src).toContain("'/blacklist'");
    expect(src).toContain("'/follow-patrol'");
    expect(src).toContain("'/competitor-shops'");
    expect(src).toMatch(/buyer_blacklist_v1:/u);
    expect(src).toMatch(/follow_sale_patrol_v1:/u);
    expect(src).toMatch(/competitor_shop_monitor_v1:/u);
  });
});
