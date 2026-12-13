import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('W4: collect.ts wires cloned video sanitizer, variant aspect disambiguator, and 401/403 credential error hint', () => {
  const collect = read('apps/server/src/routes/collect.ts');
  assert.match(collect, /stripUnsupportedClonedOzonVideoAttrs/u);
  assert.match(collect, /disambiguateOzonVariantGroupAspects/u);
  assert.match(collect, /isOzonCredentialAuthError/u);
  assert.match(collect, /ozon_shop_credentials_invalid/u);
});
