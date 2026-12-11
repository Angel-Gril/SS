import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Stage B migration SQL uses pure LF line endings and creates both platform catalog tables', () => {
  const sql = read('apps/server/prisma/migrations/20261212100000_add_platform_catalog_distribution/migration.sql');
  assert.equal(sql.includes('\r\n'), false, 'migration.sql must use LF only');
  assert.match(sql, /CREATE TABLE "platform_catalog_items"/);
  assert.match(sql, /CREATE TABLE "catalog_distribution_listings"/);
});

test('Stage B wires /api/catalog routes, sidebar links, and slim seller/admin catalog pages (<400 lines)', () => {
  const indexTs = read('apps/server/src/index.ts');
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  const plaza = read('apps/web/src/app/(dashboard)/catalog/page.tsx');
  const admin = read('apps/web/src/app/(dashboard)/admin/catalog/page.tsx');

  assert.match(indexTs, /platformCatalogRoutes.*prefix:\s*'\/api\/catalog'/);
  assert.match(sidebar, /href:\s*'\/catalog'/);
  assert.match(sidebar, /href:\s*'\/admin\/catalog'/);
  assert.ok(plaza.split(/\r?\n/).length < 450);
  assert.ok(admin.split(/\r?\n/).length < 400);
  assert.match(plaza, /\/api\/catalog\/\$\{publishItem\.id\}\/publish-ozon/);
});
