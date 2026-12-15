import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  OZON_SEARCH_TAGS_ATTR_ID,
  appendOzonSearchTagsAttribute,
  buildOzonSearchTagsAttribute,
  resolveOzonSearchTagsAttributeDef,
} from '../services/ozon-rich-content.js';
import { buildCollectedGoodsMetadata } from '../routes/collect/metadata-and-draft-helpers.js';

describe('Stage M11 ERP Server Ozon content-rating parity (22232 hashtags + rich content)', () => {
  it('sanitizes Russian SEO hashtags and builds Ozon attribute 23171 (#Хештеги) without touching 22232 (ТН ВЭД)', () => {
    expect(OZON_SEARCH_TAGS_ATTR_ID).toBe(23171);
    const def = resolveOzonSearchTagsAttributeDef([
      { id: 85, name: 'Бренд' },
      { id: 22232, name: 'ТН ВЭД коды ЕАЭС' },
      { id: 23171, name: '#Хештеги' },
    ]);
    expect(def?.id).toBe(23171);

    const attr = buildOzonSearchTagsAttribute([
      '#бюстгальтер без косточек',
      'женское нижнее белье',
      'распродажа 1688',
      '中文词',
      'женское нижнее белье',
    ]);
    expect(attr).not.toBeNull();
    expect(attr!.id).toBe(23171);
    expect(attr!.values[0]!.value).toContain('#бюстгальтер_без_косточек');
    expect(attr!.values[0]!.value).toContain('#женское_нижнее_белье');
    expect(attr!.values[0]!.value).not.toContain('распродажа');
    expect(attr!.values[0]!.value).not.toContain('中文');

    const merged = appendOzonSearchTagsAttribute([{ id: 85, values: [{ value: 'Нет бренда' }] }], attr);
    expect(merged.some((a) => a.id === 23171)).toBe(true);
  });

  it('persists sourceSearchTagsRu in buildCollectedGoodsMetadata and wires 22232 injection in routes/collect.ts', () => {
    const meta = buildCollectedGoodsMetadata({
      title: 'Бюстгальтер женский',
      sourcePlatform: '1688',
      sourceSearchTagsRu: ['бюстгальтер женский', 'нижнее белье'],
    });
    expect(meta.sourceSearchTagsRu).toEqual(['бюстгальтер женский', 'нижнее белье']);

    const collectRoute = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/collect.ts'), 'utf8');
    expect(collectRoute).toContain('resolveOzonSearchTagsAttributeDef');
    expect(collectRoute).toContain('buildOzonSearchTagsAttribute');
    expect(collectRoute).toContain('appendOzonSearchTagsAttribute');
  });
});
