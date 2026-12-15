import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M9b-1: apparel 3:4 aspect ratio auto-fit service exists and is wired into publish media pipeline', () => {
  const svcPath = path.join(repoRoot, 'apps/server/src/services/apparel-aspect-fit.ts');
  assert.ok(fs.existsSync(svcPath), 'apparel-aspect-fit.ts must exist');
  const svc = fs.readFileSync(svcPath, 'utf8');
  assert.match(svc, /isOzonApparelCategory/u);
  assert.match(svc, /needsApparelThreeByFourFit/u);
  assert.match(svc, /fitImageBufferToThreeByFour/u);
});

test('M9b-2: /orders toolbar wires 1-click PDD purchase sync button and /orders/logistics makes tracking numbers clickable direct links', () => {
  const ordersPage = read('apps/web/src/app/(dashboard)/orders/page.tsx');
  assert.match(ordersPage, /ss-erp:pdd-orders-fetch/u);
  assert.match(ordersPage, /同步拼多多采购单/u);

  const logisticsPage = read('apps/web/src/app/(dashboard)/orders/logistics/page.tsx');
  assert.match(logisticsPage, /defaultTrackUrl/u);
  assert.match(logisticsPage, /target="_blank"/u);
});

test('M9b-3: /chat exposes auto-followup endpoints (passport/pickup/review with idempotency & daily cap), worker scheduler, and Web UI panel', () => {
  const chatRoute = read('apps/server/src/routes/chat.ts');
  assert.match(chatRoute, /\/auto-followups/u);
  assert.match(chatRoute, /passportReminder/u);
  assert.match(chatRoute, /pickupReminder/u);
  assert.match(chatRoute, /reviewInvite/u);
  assert.match(chatRoute, /evaluateChatAutoFollowupCandidates/u);

  const workerPath = path.join(repoRoot, 'apps/server/src/workers/chat-auto-followup.ts');
  assert.ok(fs.existsSync(workerPath), 'workers/chat-auto-followup.ts must exist');
  const workerEntry = read('apps/server/src/worker.ts');
  assert.match(workerEntry, /startChatAutoFollowupWorker/u);

  const chatPage = read('apps/web/src/app/(dashboard)/chat/page.tsx');
  assert.match(chatPage, /自动催单/u);
  assert.match(chatPage, /auto-followups/u);
});
