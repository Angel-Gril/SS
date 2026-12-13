import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M5-a: server registers Streamable HTTP MCP Server (/api/mcp) with SHA-256 hashed API keys and JSON-RPC tools', () => {
  const mcpPath = path.join(repoRoot, 'apps/server/src/routes/mcp.ts');
  assert.ok(fs.existsSync(mcpPath), 'mcp.ts should exist');
  const mcp = fs.readFileSync(mcpPath, 'utf8');
  assert.match(mcp, /jsonrpc.*2\.0/u);
  assert.match(mcp, /tools\/list/u);
  assert.match(mcp, /tools\/call/u);
  assert.match(mcp, /createHash\(['"]sha256['"]\)/u);
  assert.match(mcp, /list_shops/u);
  assert.match(mcp, /get_overdue_orders/u);
  assert.match(mcp, /get_business_diagnoses/u);

  const serverIndex = read('apps/server/src/index.ts');
  assert.match(serverIndex, /mcpRoutes/u);
  assert.match(serverIndex, /\/api\/mcp/u);
});

test('M5-b: web exposes /agent MCP key management & Claude/Cursor config page and sidebar entry', () => {
  const pagePath = path.join(repoRoot, 'apps/web/src/app/(dashboard)/agent/page.tsx');
  assert.ok(fs.existsSync(pagePath), 'agent/page.tsx should exist');
  const page = fs.readFileSync(pagePath, 'utf8');
  assert.match(page, /mcpServers/u);
  assert.match(page, /\/api\/mcp\/keys/u);
  assert.match(page, /仅显示一次|明文仅/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /\/agent/u);
});
