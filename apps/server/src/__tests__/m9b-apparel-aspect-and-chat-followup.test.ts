import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  isOzonApparelCategory,
  needsApparelThreeByFourFit,
  fitImageBufferToThreeByFour,
} from '../services/apparel-aspect-fit.js';
import { evaluateChatAutoFollowupCandidates } from '../routes/chat.js';

describe('Stage M9b apparel 3:4 aspect fit & chat auto-followup engine', () => {
  it('detects Ozon apparel categories and converts 1:1 square image into clean 900x1200 (3:4) JPEG', async () => {
    expect(isOzonApparelCategory({ descriptionCategoryId: 200000933 })).toBe(true);
    expect(isOzonApparelCategory({ categoryLabel: '服装 / 连衣裙' })).toBe(true);
    expect(isOzonApparelCategory({ descriptionCategoryId: 17028922, categoryLabel: '家居装饰' })).toBe(false);

    expect(needsApparelThreeByFourFit(800, 800)).toBe(true);
    expect(needsApparelThreeByFourFit(900, 1200)).toBe(false);

    const squareBuf = await sharp({
      create: { width: 800, height: 800, channels: 3, background: { r: 245, g: 240, b: 235 } },
    }).jpeg().toBuffer();

    const fitted = await fitImageBufferToThreeByFour(squareBuf);
    const meta = await sharp(fitted).metadata();
    expect(meta.width).toBe(900);
    expect(meta.height).toBe(1200);
  });

  it('selects passport/pickup/review candidates while enforcing 1-send-per-order idempotency and daily cap', () => {
    const candidates = evaluateChatAutoFollowupCandidates({
      orders: [
        { id: 'o1', postingNumber: 'P-1', status: 'awaiting_deliver', subStatus: 'passport_required', updatedAt: new Date() },
        { id: 'o2', postingNumber: 'P-2', status: 'delivering', subStatus: 'arrived_at_pickup_point', updatedAt: new Date() },
        { id: 'o3', postingNumber: 'P-3', status: 'delivered', subStatus: null, updatedAt: new Date() },
        { id: 'o4', postingNumber: 'P-4', status: 'delivered', subStatus: null, updatedAt: new Date() },
      ],
      rules: {
        enabled: true,
        passportReminder: true,
        pickupReminder: true,
        reviewInvite: true,
        maxDailyMessages: 2,
      },
      alreadySentKeys: new Set(['o3:reviewInvite']),
      sentTodayCount: 0,
    });
    expect(candidates.map((c) => `${c.orderId}:${c.ruleType}`)).toEqual([
      'o1:passportReminder',
      'o2:pickupReminder',
    ]);
  });
});
