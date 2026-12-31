
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createNoonImagePreparation } from '../services/noon-image-preparation.js';

const service = createNoonImagePreparation();

async function preparedImage(format: 'jpeg' | 'png' | 'webp' = 'png') {
  return sharp({
    create: { width: 90, height: 45, channels: 4, background: { r: 230, g: 90, b: 20, alpha: 1 } },
  }).toFormat(format).toBuffer();
}

describe('Noon 本机图片处理', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('converts %s to an exact 1200-by-1200 JPEG with white padding', async format => {
    const input = await preparedImage(format);
    const data = await service({ mime: 'image/' + format, data: input.toString('base64'), shape: 'square', fit: 'pad' });
    expect(data).toMatchObject({
      width: 1200, height: 1200, mime: 'image/jpeg', sourceWidth: 90, sourceHeight: 45,
    });
    const { data: samples } = await sharp(Buffer.from(data.data, 'base64'))
      .extract({ left: 600, top: 40, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    expect([...samples]).toEqual([255, 255, 255]);
    const center = await sharp(Buffer.from(data.data, 'base64'))
      .extract({ left: 600, top: 600, width: 1, height: 1 }).raw().toBuffer();
    expect(center[0]).toBeGreaterThan(200);
    expect(center[1]).toBeLessThan(130);
    expect(data.bytes).toBe(Buffer.from(data.data, 'base64').byteLength);
  });

  it('crops a vertically framed image without adding padding and scales it to exact dimensions', async () => {
    const data = await service({ mime: 'image/png', data: (await preparedImage()).toString('base64'), shape: 'portrait', fit: 'crop' });
    const jpeg = Buffer.from(data.data, 'base64');
    const { width, height, format } = await sharp(jpeg).metadata();
    expect([width, height, format]).toEqual([1200, 1500, 'jpeg']);
    const top = await sharp(jpeg).extract({ left: 600, top: 40, width: 1, height: 1 }).raw().toBuffer();
    expect(top[0]).toBeGreaterThan(200);
    expect(top[1]).toBeLessThan(130);
  });

  it('honors orientation without emitting original metadata', async () => {
    const jpeg = await sharp(await preparedImage())
      .withExif({ IFD0: { Artist: 'synthetic@example.invalid' } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const original = await sharp(jpeg).metadata();
    expect(original.exif).toBeDefined();
    expect(original.orientation).toBe(6);
    const data = await service({ mime: 'image/jpeg', data: jpeg.toString('base64'), shape: 'portrait', fit: 'pad' });
    const output = await sharp(Buffer.from(data.data, 'base64')).metadata();
    expect(data).toMatchObject({ sourceWidth: 45, sourceHeight: 90 });
    expect(output.exif).toBeUndefined();
    expect(output.xmp).toBeUndefined();
    expect(output.orientation).toBeUndefined();
  });

  it('flattens translucent pixels on white', async () => {
    const png = await sharp({ create: { width: 50, height: 50, channels: 4, background: '#00000000' } }).png().toBuffer();
    const data = await service({ mime: 'image/png', data: png.toString('base64'), shape: 'square', fit: 'crop' });
    const pixel = await sharp(Buffer.from(data.data, 'base64')).extract({ left: 600, top: 600, width: 1, height: 1 }).raw().toBuffer();
    expect([...pixel]).toEqual([255, 255, 255]);
  });

  it('rejects non-canonical Base64, SVG masquerading as JPEG, and mismatched media', async () => {
    const jpeg = await preparedImage('jpeg');
    const malformed = '+' + jpeg.toString('base64') + '\n';
    for (const data of [malformed, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect /></svg>').toString('base64')]) {
      await expect(service({ mime: 'image/jpeg', shape: 'square', fit: 'pad', data })).rejects.toMatchObject({ status: 422 });
    }
    await expect(service({ mime: 'image/webp', shape: 'square', fit: 'pad', data: jpeg.toString('base64') }))
      .rejects.toMatchObject({ status: 422 });
  });

  it('rejects truncated pixels even when the header looks valid', async () => {
    const jpeg = await preparedImage('jpeg');
    await expect(service({ mime: 'image/jpeg', shape: 'square', fit: 'pad', data: jpeg.subarray(0, jpeg.length - 5).toString('base64') }))
      .rejects.toMatchObject({ status: 422 });
  });

  it('rejects over-limit byte, edge and pixel counts', async () => {
    await expect(service({
      mime: 'image/png', shape: 'square', fit: 'pad', data: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64'),
    })).rejects.toMatchObject({ status: 413 });
    for (const dimensions of [{ width: 8193, height: 10 }, { width: 5000, height: 5000 }]) {
      const png = await sharp({ create: { ...dimensions, channels: 3, background: 'red' } }).png().toBuffer();
      await expect(service({ mime: 'image/png', shape: 'square', fit: 'pad', data: png.toString('base64') }))
        .rejects.toMatchObject({ status: 422 });
    }
  });

  it('rejects animation, including PNG animation chunks ignored by a static decoder', async () => {
    const still = await preparedImage();
    const animationControl = Buffer.alloc(20);
    animationControl.writeUInt32BE(8);
    animationControl.write('acTL', 4, 'ascii');
    animationControl.writeUInt32BE(2, 8);
    const png = Buffer.concat([still.subarray(0, 33), animationControl, still.subarray(33)]);
    await expect(service({ mime: 'image/png', shape: 'square', fit: 'pad', data: png.toString('base64') }))
      .rejects.toMatchObject({ status: 422 });
    const animated = await sharp({
      create: { width: 32, height: 64, channels: 4, background: '#229000', pageHeight: 32 },
    }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    // The embedded VP8X animation flag is authoritative even if libvips collapses identical frames.
    const at = animated.indexOf('VP8X');
    if (at >= 0) animated[at + 8] = (animated[at + 8] ?? 0) | 2;
    const webp = at >= 0 ? animated : Buffer.concat([
      animated.subarray(0, 12), Buffer.from([86, 80, 56, 88, 10, 0, 0, 0, 2, 0, 0, 0, 31, 0, 0, 31, 0, 0]), animated.subarray(12),
    ]);
    await expect(service({ mime: 'image/webp', shape: 'square', fit: 'pad', data: webp.toString('base64') }))
      .rejects.toMatchObject({ status: 422 });
  });

  it('bounds concurrent native work without preventing subsequent use', async () => {
    const payload = { mime: 'image/png', shape: 'square', fit: 'pad', data: (await preparedImage()).toString('base64') } as const;
    const results = await Promise.allSettled([service(payload), service(payload), service(payload)]);
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(2);
    expect(results[2]).toMatchObject({ status: 'rejected', reason: { status: 429 } });
    await expect(service(payload)).resolves.toHaveProperty('width', 1200);
  });
});
