import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ shop: vi.fn(), config: vi.fn() }));
vi.mock('../lib/prisma.js', () => ({ prisma: { shop: { findFirst: mocks.shop } } }));
vi.mock('../adapters/runtime-config.js', () => ({ getRuntimeConfigForStorage: mocks.config }));
import { getStorageBackend } from '../services/image-storage.js';

describe('shop-aware image storage ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.config.mockResolvedValue({ imageStorage: 'local', localBaseUrl: 'https://images.example.test' });
  });
  it('checks the owner before choosing any storage backend for a supplied shop', async () => {
    mocks.shop.mockResolvedValue(null);
    await expect(getStorageBackend('foreign-shop', 'owner-1')).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.shop).toHaveBeenCalledWith({ where: { id: 'foreign-shop', userId: 'owner-1' }, select: { id: true } });
    expect(mocks.config).not.toHaveBeenCalled();
  });
  it('keeps an owned shop usable and retains the shop-free storage path', async () => {
    mocks.shop.mockResolvedValue({ id: 'shop-1' });
    await expect(getStorageBackend('shop-1', 'owner-1')).resolves.toBeTruthy();
    await expect(getStorageBackend()).resolves.toBeTruthy();
    expect(mocks.shop).toHaveBeenCalledTimes(1);
  });
});
