import { describe, expect, it } from 'vitest';
import {
  disambiguateOzonVariantGroupAspects,
  isOzonCredentialAuthError,
} from '../routes/collect/ozon-attribute-helpers.js';
import { stripUnsupportedClonedOzonVideoAttrs } from '../routes/collect/publish-media-helpers.js';

describe('Stage W4 behavioral fixes', () => {
  it('W4-a: strips cloned competitor Ozon VOD video & video-cover attrs (21837/21841/21845) while keeping normal attrs and valid seller-temporary uploads', () => {
    const clonedOzonAttrs = [
      { id: 4180, complex_id: 0, values: [{ value: 'Очиститель' }] },
      { id: 21837, complex_id: 100001, values: [{ value: 'VG-161 с логотипом.mp4' }] },
      { id: 21841, complex_id: 100001, values: [{ value: 'https://v-1.ozone.ru/vod/video-69/01K9HC97WSFJADB7TKKZK6QYT8/asset_2_h264.mp4' }] },
      { id: 21845, complex_id: 100002, values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-64/demo/asset_0_h264.mp4' }] },
      { id: 21846, complex_id: 100002, values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-64/demo/master.m3u8' }] },
    ];
    const cleanedOzon = stripUnsupportedClonedOzonVideoAttrs(clonedOzonAttrs, { isDomesticSource: false, followBrand: false });
    expect(cleanedOzon).toEqual([
      { id: 4180, complex_id: 0, values: [{ value: 'Очиститель' }] },
    ]);

    // Valid seller-uploaded temporary video from domestic source should stay intact
    const domesticUploadedAttrs = [
      { id: 4180, complex_id: 0, values: [{ value: 'Термобелье' }] },
      { id: 21841, complex_id: 100001, values: [{ value: 'https://cdn1.ozone.ru/s3/sc-temporary/clip.mp4' }] },
    ];
    const keptDomestic = stripUnsupportedClonedOzonVideoAttrs(domesticUploadedAttrs, { isDomesticSource: true, followBrand: false });
    expect(keptDomestic.map((a: any) => a.id)).toEqual([4180, 21841]);
  });

  it('W4-b: disambiguates colliding is_aspect attributes inside a multi-variant Ozon group (reproducing 4469230029 4-way color collision)', () => {
    const categoryAttrDefs = [
      { id: 9048, name: 'Название модели (для объединения в одну карточку)', is_aspect: false, dictionary_id: 0 },
      { id: 10096, name: 'Цвет товара', is_aspect: true, dictionary_id: 1494 },
      { id: 10097, name: 'Название цвета', is_aspect: true, dictionary_id: 0 },
    ];

    const groupItems = [
      {
        offer_id: '4469230029-ZA33',
        _sourceItemId: 'item-1',
        _isVariantItem: true,
        _variantAttrs: { 'Цвет': 'бежевый 1' },
        attributes: [
          { id: 9048, complex_id: 0, values: [{ value: 'model-4469' }] },
          { id: 10096, complex_id: 0, values: [{ dictionary_value_id: 972075846, value: 'бежевый глянец' }] },
        ],
      },
      {
        offer_id: '3055784266-HTSU',
        _sourceItemId: 'item-1',
        _isVariantItem: true,
        _variantAttrs: { 'Цвет': 'бежевый 2' },
        attributes: [
          { id: 9048, complex_id: 0, values: [{ value: 'model-4469' }] },
          { id: 10096, complex_id: 0, values: [{ dictionary_value_id: 972075846, value: 'бежевый глянец' }] },
        ],
      },
      {
        offer_id: '3055785546-0K7B',
        _sourceItemId: 'item-1',
        _isVariantItem: true,
        _variantAttrs: {},
        attributes: [
          { id: 9048, complex_id: 0, values: [{ value: 'model-4469' }] },
          { id: 10096, complex_id: 0, values: [{ dictionary_value_id: 972075846, value: 'бежевый глянец' }] },
        ],
      },
      {
        offer_id: '3055784137-DTL1',
        _sourceItemId: 'item-1',
        _isVariantItem: true,
        _variantAttrs: {},
        attributes: [
          { id: 9048, complex_id: 0, values: [{ value: 'model-4469' }] },
          { id: 10096, complex_id: 0, values: [{ dictionary_value_id: 972075846, value: 'бежевый глянец' }] },
        ],
      },
    ];

    const changed = disambiguateOzonVariantGroupAspects(groupItems, categoryAttrDefs);
    expect(changed).toBe(3);

    // Every item in the group must now have a unique aspect signature (10096 + 10097)
    const sigs = groupItems.map((it) => {
      const c = it.attributes.find((a) => a.id === 10096)?.values?.[0]?.value || '';
      const cn = it.attributes.find((a) => a.id === 10097)?.values?.[0]?.value || '';
      return `${c}|${cn}`;
    });
    expect(new Set(sigs).size).toBe(4);
  });

  it('W4-b2: injects shared 8292 merge attribute when category supports 8292 on multi-variant groups', () => {
    const categoryAttrDefs = [
      { id: 8292, name: 'Объединить на одной карточке', is_aspect: false, dictionary_id: 0 },
      { id: 10096, name: 'Цвет товара', is_aspect: true, dictionary_id: 1494 },
      { id: 4295, name: 'Российский размер', is_aspect: true, dictionary_id: 835 },
    ];
    const items = [
      {
        offer_id: 'JP-1',
        _sourceItemId: 'sg-1',
        _sourceModelId: 'model-986',
        _isVariantItem: true,
        attributes: [
          { id: 10096, complex_id: 0, values: [{ dictionary_value_id: 1, value: 'черный' }] },
          { id: 4295, complex_id: 0, values: [{ dictionary_value_id: 10, value: '44' }] },
        ],
      },
      {
        offer_id: 'JP-2',
        _sourceItemId: 'sg-1',
        _sourceModelId: 'model-986',
        _isVariantItem: true,
        attributes: [
          { id: 10096, complex_id: 0, values: [{ dictionary_value_id: 2, value: 'бежевый' }] },
          { id: 4295, complex_id: 0, values: [{ dictionary_value_id: 10, value: '44' }] },
        ],
      },
    ];

    disambiguateOzonVariantGroupAspects(items, categoryAttrDefs);
    expect(items[0]!.attributes.find((a) => a.id === 8292)?.values?.[0]?.value).toBe('model-986');
    expect(items[1]!.attributes.find((a) => a.id === 8292)?.values?.[0]?.value).toBe('model-986');
  });

  it('W4-c: distinguishes Ozon 401/403 deactivated API key errors from transient 503 network errors', () => {
    expect(isOzonCredentialAuthError(new Error('OZON API error 403 on /v1/description-category/tree: Api-key is deactivated'))).toBe(true);
    expect(isOzonCredentialAuthError(new Error('OZON API error 401: Invalid Api-Key'))).toBe(true);
    expect(isOzonCredentialAuthError(new Error('ETIMEDOUT fetching category tree'))).toBe(false);
  });
});
