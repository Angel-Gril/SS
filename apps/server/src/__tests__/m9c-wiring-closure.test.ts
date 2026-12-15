import { describe, expect, it } from 'vitest';
import {
  findUntranslatedDomesticSourceImageItems,
  resolvePublishOfferId,
} from '../routes/collect/publish-media-helpers.js';
import { buildCollectedGoodsMetadata } from '../routes/collect/metadata-and-draft-helpers.js';

describe('Stage M9c wiring closure', () => {
  it('flags raw untranslated 1688 source images while ignoring Ozon or AI-translated/watermarked items', () => {
    const warnings = findUntranslatedDomesticSourceImageItems([
      {
        id: 'item-1688-raw',
        sku: '1688-9001',
        title: '1688 连衣裙',
        sourcePlatform: '1688',
        images: ['https://cbu01.alicdn.com/img/ibank/O1CN01abc.jpg'],
        metadata: {},
      },
      {
        id: 'item-1688-watermarked',
        sku: '1688-9002',
        title: '1688 已改图连衣裙',
        sourcePlatform: '1688',
        images: ['https://cbu01.alicdn.com/img/ibank/O1CN01def.jpg'],
        metadata: { watermarkedImages: ['/watermarked/clean_9002.jpg'], watermarkApplied: true },
      },
      {
        id: 'item-1688-translated',
        sku: '1688-9003',
        title: '1688 已翻译连衣裙',
        sourcePlatform: '1688',
        images: ['https://r2.ss-erp.com/translated/9003.jpg'],
        metadata: { aiImageApplied: true },
      },
      {
        id: 'item-ozon',
        sku: '2515213005',
        title: 'Платье женское',
        sourcePlatform: 'ozon',
        images: ['https://ir.ozone.ru/s3/multimedia-1/123.jpg'],
        metadata: {},
      },
    ]);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      id: 'item-1688-raw',
      sku: '1688-9001',
      platform: '1688',
      rawImageCount: 1,
    });
  });

  it('persists publishOfferId and offerIdRule in buildCollectedGoodsMetadata and feeds resolvePublishOfferId', () => {
    const meta = buildCollectedGoodsMetadata({
      title: 'Платье женское летнее',
      publishTitle: 'Платье женское летнее',
      sourcePlatform: 'ozon',
      publishOfferId: 'SS-2515213005-V1',
      offerIdRule: 'SS-{SKU}-{VAR}',
    });

    expect(meta.publishOfferId).toBe('SS-2515213005-V1');
    expect(meta.offerIdRule).toBe('SS-{SKU}-{VAR}');

    const resolved = resolvePublishOfferId({
      sourceSku: '2515213005',
      fallback: 'fallback-1',
      customOfferId: meta.publishOfferId,
      randomizeEnabled: true,
      randomOfferIdEnabled: true,
      userRandomOfferId: true,
    });
    expect(resolved).toBe('SS-2515213005-V1');
  });
});
