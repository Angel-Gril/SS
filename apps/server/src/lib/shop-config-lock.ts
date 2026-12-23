import { prisma } from './prisma.js';

/** 在店铺行锁内浅合并配置，嵌套字段由调用者基于 prev 合并。 */
export async function updateShopConfigLocked(
  shopId: string,
  updater: (prev: Record<string, any>) => Record<string, any> | null,
  db = prisma,
) {
  await db.$transaction(async (tx) => {
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM "shops" WHERE id = ${shopId} FOR UPDATE`;
    }
    const shop = await tx.shop.findUnique({ where: { id: shopId }, select: { config: true } });
    if (!shop) throw new Error('店铺不存在');
    const prev = shop.config && typeof shop.config === 'object' && !Array.isArray(shop.config) ? shop.config : {};
    const patch = updater(prev);
    if (patch === null) return;
    await tx.shop.update({ where: { id: shopId }, data: { config: { ...prev, ...patch } } });
  });
}
