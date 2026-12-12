import { describe, expect, it } from 'vitest';
import {
  convertOzonRawAttrs,
  extractSourceBrandNames,
  findBrandDictionaryEntry,
  findNoBrandDictionaryEntry,
  isOzonVideoMediaAttributeId,
  resolveBrandPublishPolicy,
  shouldCopySourceRichMedia,
  stripSourceBrandFromText,
} from '../services/ozon-attributes.js';

describe('Ozon attribute conversion', () => {
  it('drops cloned video cover and rich media attributes before publishing', () => {
    const attrs = convertOzonRawAttrs([
      {
        attribute_id: '4180',
        complex_id: '0',
        values: [{ value: 'Название товара', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '987654',
        attribute_name: 'Видеообложка: ссылка',
        complex_id: '0',
        values: [{ value: 'https://cdn.example.com/source-video-cover.mp4', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '22336',
        name: 'Rich-контент',
        complex_id: '0',
        values: [{ value: '{"content":[]}', dictionary_value_id: '0' }],
      },
    ], true);

    expect(attrs).toEqual([
      {
        id: 4180,
        complex_id: 0,
        values: [{ value: 'Название товара' }],
      },
    ]);
  });

  it('keeps official Ozon video media attributes for normal product import', () => {
    const attrs = convertOzonRawAttrs([
      {
        attribute_id: '4180',
        complex_id: '0',
        values: [{ value: 'Название товара', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '21842',
        complex_id: '0',
        values: [{ value: 'https://ir.ozone.ru/s3/video-64/demo/cover/cover.jpg', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '21846',
        complex_id: '0',
        values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-64/demo/master.m3u8', dictionary_value_id: '0' }],
      },
    ], true);

    expect(attrs).toEqual([
      {
        id: 4180,
        complex_id: 0,
        values: [{ value: 'Название товара' }],
      },
      {
        id: 21842,
        complex_id: 0,
        values: [{ value: 'https://ir.ozone.ru/s3/video-64/demo/cover/cover.jpg' }],
      },
      {
        id: 21846,
        complex_id: 0,
        values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-64/demo/master.m3u8' }],
      },
    ]);
  });

  it('keeps the full official Ozon video media attribute group', () => {
    const attrs = convertOzonRawAttrs([
      {
        attribute_id: '21837',
        complex_id: '100001',
        values: [{ value: 'demo.mp4', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '21838',
        complex_id: '100001',
        values: [{ value: 'https://ir.ozone.ru/s3/video-63/demo/cover/cover.jpg', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '21839',
        complex_id: '100001',
        values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-63/demo/master.m3u8', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '21840',
        complex_id: '100001',
        values: [{ value: '01KF0PT40YRX4EXA18X4JW8ZYE', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '21841',
        complex_id: '100001',
        values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-63/demo/asset_3_h264.mp4', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '22964',
        complex_id: '100001',
        values: [{ value: 'true', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '23255',
        complex_id: '100001',
        values: [{ value: '1.78', dictionary_value_id: '0' }],
      },
    ], true);

    expect(attrs.map((attr) => attr.id)).toEqual([
      21837,
      21838,
      21839,
      21840,
      21841,
      22964,
      23255,
    ]);
  });

  it('drops unknown cloned attributes whose values are Ozon video media links', () => {
    const attrs = convertOzonRawAttrs([
      {
        attribute_id: '4180',
        complex_id: '0',
        values: [{ value: 'Название товара', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '999001',
        complex_id: '0',
        values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-63/demo/asset_0_h264.mp4', dictionary_value_id: '0' }],
      },
      {
        attribute_id: '999002',
        complex_id: '0',
        values: [{ value: 'https://ir.ozone.ru/s3/video-63/demo/cover/cover.jpg', dictionary_value_id: '0' }],
      },
    ], true);

    expect(attrs).toEqual([
      {
        id: 4180,
        complex_id: 0,
        values: [{ value: 'Название товара' }],
      },
    ]);
  });

  it('identifies official Ozon video media attribute ids', () => {
    expect(isOzonVideoMediaAttributeId(21837)).toBe(true);
    expect(isOzonVideoMediaAttributeId(21845)).toBe(true);
    expect(isOzonVideoMediaAttributeId(22964)).toBe(true);
    expect(isOzonVideoMediaAttributeId(23255)).toBe(true);
    expect(isOzonVideoMediaAttributeId(23256)).toBe(true);
    expect(isOzonVideoMediaAttributeId('21846')).toBe(true);
    expect(isOzonVideoMediaAttributeId(999001)).toBe(false);
  });

  it('strips both brand attributes 85 and 31 when followBrand is false and cleans source brand names from title/description', () => {
    const attrs = convertOzonRawAttrs([
      { attribute_id: '85', complex_id: '0', values: [{ value: 'Honey Kitchen', dictionary_value_id: '123' }] },
      { attribute_id: '31', complex_id: '0', values: [{ value: 'FILIN GOODS', dictionary_value_id: '456' }] },
      { attribute_id: '8229', complex_id: '0', values: [{ value: 'Зубная щетка', dictionary_value_id: '789' }] },
    ], false);
    expect(attrs.map((a) => a.id)).toEqual([8229]);

    const brands = extractSourceBrandNames({
      metadata: {
        brand: 'Honey Kitchen',
        ozonAttributes: [
          { attribute_id: '85', values: [{ value: 'FILIN GOODS' }] },
          { attribute_id: '31', values: [{ value: 'Нет бренда' }] },
        ],
      },
    });
    expect(brands).toEqual(['Honey Kitchen', 'FILIN GOODS']);

    expect(stripSourceBrandFromText('Зубная щетка Honey Kitchen мягкая, набор 4 шт', brands))
      .toBe('Зубная щетка мягкая, набор 4 шт');
    expect(stripSourceBrandFromText('FILIN GOODS / Ручка шариковая синяя', brands))
      .toBe('Ручка шариковая синяя');
    expect(stripSourceBrandFromText('Honey Kitchen', brands))
      .toBe('Honey Kitchen');
  });

  it('enables copying Ozon and domestic rich content by default while honoring explicit disable', () => {
    expect(shouldCopySourceRichMedia({ sourcePlatform: 'ozon', copySourceRichMedia: undefined })).toBe(true);
    expect(shouldCopySourceRichMedia({ sourcePlatform: 'ozon', copySourceRichMedia: false })).toBe(false);
    expect(shouldCopySourceRichMedia({ sourcePlatform: 'ozon', copySourceRichMedia: true })).toBe(true);
    expect(shouldCopySourceRichMedia({ sourcePlatform: '1688', copySourceRichMedia: undefined })).toBe(true);
    expect(shouldCopySourceRichMedia({ sourcePlatform: 'pinduoduo', copySourceRichMedia: undefined })).toBe(true);
  });

  it('resolves 3-way brand publish policy (none / own / source) and matches both Нет бренда and Без бренда', () => {
    expect(resolveBrandPublishPolicy({})).toEqual({ mode: 'none', ownBrand: '', followBrand: false });
    expect(resolveBrandPublishPolicy({ followBrand: true })).toEqual({ mode: 'source', ownBrand: '', followBrand: true });
    expect(resolveBrandPublishPolicy({ brandMode: 'own', customBrand: '  SquirrelHome  ' })).toEqual({
      mode: 'own', ownBrand: 'SquirrelHome', followBrand: false,
    });
    expect(resolveBrandPublishPolicy({ brandMode: 'own', customBrand: '' })).toEqual({
      mode: 'none', ownBrand: '', followBrand: false,
    });

    expect(findNoBrandDictionaryEntry([{ id: 126745801, value: 'Нет бренда' }])?.id).toBe(126745801);
    expect(findNoBrandDictionaryEntry([{ id: 5060050, value: 'Без бренда' }])?.id).toBe(5060050);
    expect(findBrandDictionaryEntry([{ id: 126745801, value: 'Нет бренда' }, { id: 888999, value: 'SquirrelHome' }], 'squirrelhome')?.id).toBe(888999);
  });
});
