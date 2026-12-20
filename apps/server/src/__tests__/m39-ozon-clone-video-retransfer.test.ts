import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildOzonVideoMediaAttributesFromSourceVideos } from '../services/ozon-rich-content.js';
import { stripUnsupportedClonedOzonVideoAttrs } from '../routes/collect/publish-media-helpers.js';

describe('M39: Ozon clone / follow-sell automatic video re-transfer', () => {
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('M39-1: buildOzonVideoMediaAttributesFromSourceVideos accepts ir-*.ozonstatic.cn & cdn*.ozone.ru temporary MP4 URLs', () => {
    const attrs = buildOzonVideoMediaAttributesFromSourceVideos([
      {
        url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4',
        title: 'ozon-6743218167.mp4',
      },
    ]);
    expect(attrs).toEqual([
      { id: 21841, complex_id: 100001, values: [{ value: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4' }] },
      { id: 21837, complex_id: 100001, values: [{ value: 'ozon-6743218167.mp4' }] },
    ]);
  });

  it('M39-2: stripUnsupportedClonedOzonVideoAttrs preserves freshly re-uploaded seller sc-temporary video on white-label Ozon clones while stripping competitor VOD & cover attrs', () => {
    const mixedAttrs = [
      { id: 4180, complex_id: 0, values: [{ value: 'Босоножки' }] },
      // Competitor VOD video & cover (must be stripped)
      { id: 21841, complex_id: 100002, values: [{ value: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4' }] },
      { id: 21837, complex_id: 100002, values: [{ value: 'competitor.mp4' }] },
      { id: 21845, complex_id: 100002, values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-72/demo/cover.jpg' }] },
      // Freshly re-uploaded seller-owned temporary video (must be preserved even when isDomesticSource=false & followBrand=false!)
      { id: 21841, complex_id: 100001, values: [{ value: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4' }] },
      { id: 21837, complex_id: 100001, values: [{ value: 'ozon-6743218167.mp4' }] },
    ];
    const kept = stripUnsupportedClonedOzonVideoAttrs(mixedAttrs, { isDomesticSource: false, followBrand: false });
    expect(kept).toEqual([
      { id: 4180, complex_id: 0, values: [{ value: 'Босоножки' }] },
      { id: 21841, complex_id: 100001, values: [{ value: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4' }] },
      { id: 21837, complex_id: 100001, values: [{ value: 'ozon-6743218167.mp4' }] },
    ]);
  });

  it('M39-3: transferSourceProductVideos downloads competitor Ozon VOD MP4 and uploads to target shop Ozon CDN when retransferCompetitorVod=true, and skips already-uploaded sc-temporary MP4', async () => {
    const video = Buffer.from('00000018667479706d70343200000000', 'hex');
    const uploadBuffer = vi.fn(async (_buffer: Buffer, filename: string) => ({
      url: `https://ir-21.ozonstatic.cn/s3/sc-temporary/aa/bb/${filename}`,
      filename,
      backend: 'ozon-cdn' as const,
    }));
    const getOzonCdnStorageBackend = vi.fn(async (_shopId: string) => ({
      upload: vi.fn(),
      uploadBuffer,
    }));
    const getStorageBackend = vi.fn(async () => {
      throw new Error('generic storage must not be used for Ozon competitor VOD re-transfer');
    });

    vi.doMock('../services/image-storage.js', () => ({
      getOzonCdnStorageBackend,
      getStorageBackend,
    }));

    const { transferSourceProductVideos } = await import('../services/source-video-transfer.js');

    // Case A: competitor VOD URL -> downloaded & uploaded to target shop's Ozon CDN
    const resVod = await transferSourceProductVideos({
      sourceVideos: [
        { url: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4', title: 'demo.mp4' },
      ],
      sourcePlatform: 'ozon',
      retransferCompetitorVod: true,
      userId: 'user-1',
      shopId: 'shop-1',
      lookup: async () => [{ address: '1.1.1.1', family: 4 }],
      fetchImpl: async (url: string, init?: { method?: string }) => ({
        ok: true,
        status: 200,
        url,
        headers: {
          get(name: string) {
            if (name === 'content-type') return 'video/mp4';
            if (name === 'content-length') return String(video.length);
            return null;
          },
        },
        ...(init?.method === 'HEAD'
          ? {}
          : { arrayBuffer: async () => video.buffer.slice(video.byteOffset, video.byteOffset + video.byteLength) }),
      }) as any,
    });

    expect(getOzonCdnStorageBackend).toHaveBeenCalledWith('shop-1');
    expect(uploadBuffer).toHaveBeenCalledTimes(1);
    expect(resVod.videos[0]).toMatchObject({
      url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/aa/bb/asset_1_h264.mp4',
      originalUrl: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4',
      transferStatus: 'uploaded',
    });

    // Case B: already-uploaded sc-temporary MP4 -> marked ozon_cdn_ready without re-downloading
    const resTemp = await transferSourceProductVideos({
      sourceVideos: [
        { url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4' },
      ],
      sourcePlatform: 'ozon',
      retransferCompetitorVod: true,
      userId: 'user-1',
      shopId: 'shop-1',
    });
    expect(uploadBuffer).toHaveBeenCalledTimes(1);
    expect(resTemp.videos[0]).toMatchObject({
      url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4',
      transferStatus: 'ozon_cdn_ready',
    });
  });

  it('M39-4: collect.ts wires Ozon clone video extraction, re-transfer, and strip-before-append ordering cleanly', () => {
    const source = readFileSync(new URL('../routes/collect.ts', import.meta.url), 'utf8');
    expect(source).toContain('retransferCompetitorVod: true');
    const stripIdx = source.indexOf('stripUnsupportedClonedOzonVideoAttrs(importItem.attributes');
    const appendIdx = source.indexOf('appendCollectedOzonVideoMediaAttributes(importItem.attributes');
    expect(stripIdx).toBeGreaterThan(0);
    expect(appendIdx).toBeGreaterThan(stripIdx);
  });
});
