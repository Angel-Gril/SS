import { describe, expect, it } from 'vitest';
import {
  mergeCategoryMappingMatches,
  normalizeSourceCategoryKey,
} from '../services/ozon-category-mapping.js';

describe('ozon-category-mapping service', () => {
  it('builds deterministic canonical cache keys and rejects empty/1-char source categories', () => {
    expect(normalizeSourceCategoryKey('1688', '')).toBe('');
    expect(normalizeSourceCategoryKey('1688', '包')).toBe('');
    const k1 = normalizeSourceCategoryKey('1688', '  美容护肤 > 眼霜 ');
    const k2 = normalizeSourceCategoryKey('1688', '美容护肤 > 眼霜');
    expect(k1).toBe(k2);
    expect(k1).toMatch(/^catmap:1688:[a-f0-9]{32}$/u);
  });

  it('increments hit counts and ranks most confirmed Ozon categories first', () => {
    const t1 = '2026-12-20T01:00:00.000Z';
    const t2 = '2026-12-20T02:00:00.000Z';
    let list = mergeCategoryMappingMatches([], {
      categoryId: 17028991,
      typeId: 93883,
      zhName: '护肤霜',
      ruName: 'Крем для ухода за кожей',
    }, t1);
    list = mergeCategoryMappingMatches(list, {
      categoryId: 17028990,
      typeId: 93441,
      zhName: '眼部妆前乳',
      ruName: 'База под тени',
    }, t1);
    list = mergeCategoryMappingMatches(list, {
      categoryId: 17028991,
      typeId: 93883,
      zhName: '护肤霜',
      ruName: 'Крем для ухода за кожей',
    }, t2);

    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ categoryId: 17028991, typeId: 93883, hits: 2 });
    expect(list[1]).toMatchObject({ categoryId: 17028990, typeId: 93441, hits: 1 });
  });
});
