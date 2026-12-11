import type { FastifyInstance, FastifyReply } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { chunkArray } from '../../lib/util.js';
import {
  buildOzonCategoryCatalog,
  createPrismaOzonCategoryCatalogStore,
  searchOrRefreshOzonCategoryCatalogForShop,
  type OzonCategoryCatalogEntry,
} from '../../services/ozon-category-catalog.js';
import {
  createPrismaOzonAttributeDefinitionCacheStore,
  getCachedOzonAttributeDefinitions,
  OzonAttributeDefinitionsRequiredError,
  type OzonAttributeDefinition,
} from '../../services/ozon-attribute-definition-cache.js';
import { deriveSourceOzonCategoryIdentity, type OfficialOzonCategoryTarget } from '../../services/source-ozon-category-mapping.js';
import {
  createSourceWorkflowOzonClient,
  findSourceWorkflowOzonCredentialsUnavailableError,
} from '../../services/source-workflow-ozon-client.js';
import { parseCollectWatermarkInput } from '../../services/image-processing-input.js';

export interface CollectOzonAndCategoryRouteDeps {
  featureFlags: any;
  sourceOzonCategoryMappingService: any;
  loadCanonicalSourceOzonCategoryContext: any;
  loadAuthoritativeOzonCategoryCatalog: (input: {
    shopId: string;
    fetchTree(language: 'DEFAULT' | 'ZH_HANS'): Promise<any[]>;
  }) => Promise<any>;
  selectableOfficialOzonCategoryTarget: (
    snapshot: any,
    categoryId: number,
    typeId: number,
  ) => OfficialOzonCategoryTarget | null;
  sourceOzonCategoryKey: (categoryId: number, typeId: number) => string;
  sourceCategorySignature: (item: { sourcePlatform?: unknown; metadata?: unknown }) => string;
  sourceOzonLegacyConfirmedMappingWhere: (userId: string, signature: string) => Record<string, unknown>;
  metadataRecord: (value: unknown) => Record<string, any>;
  buildSourceOzonCategoryCandidates: (input: any) => any[];
  toOzonCategoryAttributeDefinition: (definition: OzonAttributeDefinition) => any;
  createAiOzonCategoryTranslationEnricher: (
    actorUserId: string,
  ) => Promise<undefined | ((entries: OzonCategoryCatalogEntry[]) => Promise<OzonCategoryCatalogEntry[]>)>;
  mergeSourceOzonCategoryMetadata: (input: {
    ownerUserId: string;
    supplyGoodsId: string;
    metadataPatch: Record<string, unknown>;
  }) => Promise<unknown>;
  mappingRouteError: (reply: FastifyReply, caught: unknown) => any;
  SourceOzonCategoryRouteError: new (errorCode: string, statusCode: number, message: string) => Error;
  sourceOzonCategoryConfirmationSchema: any;
  processWatermarkItemsWithConcurrency: (
    items: any[],
    config: any,
    processItemWatermarks: any,
  ) => Promise<{ processed: number; failed: number }>;
}

/** 解析 OZON 输入：链接、product_id、offer_id */
export function parseOzonInput(input: string): { type: 'product_id' | 'offer_id'; value: number | string } {
  const trimmed = input.trim();

  // OZON 商品链接格式: https://www.ozon.ru/product/xxx-123456 或 https://ozon.ru/t/xxx
  const urlMatch = trimmed.match(/ozon\.ru\/product\/.*?-(\d+)\/?/);
  if (urlMatch && urlMatch[1]) {
    return { type: 'product_id', value: parseInt(urlMatch[1], 10) };
  }

  // 短链接格式: https://ozon.ru/product/123456
  const shortUrlMatch = trimmed.match(/ozon\.ru\/product\/(\d+)\/?/);
  if (shortUrlMatch && shortUrlMatch[1]) {
    return { type: 'product_id', value: parseInt(shortUrlMatch[1], 10) };
  }

  // 纯数字 -> 当作 product_id
  if (/^\d+$/.test(trimmed)) {
    return { type: 'product_id', value: parseInt(trimmed, 10) };
  }

  // 其他情况当作 offer_id
  return { type: 'offer_id', value: trimmed };
}

export function registerCollectOzonAndCategoryRoutes(
  app: FastifyInstance,
  deps: CollectOzonAndCategoryRouteDeps,
): void {
  const {
    featureFlags,
    sourceOzonCategoryMappingService,
    loadCanonicalSourceOzonCategoryContext,
    loadAuthoritativeOzonCategoryCatalog,
    selectableOfficialOzonCategoryTarget,
    sourceOzonCategoryKey,
    sourceCategorySignature,
    sourceOzonLegacyConfirmedMappingWhere,
    metadataRecord,
    buildSourceOzonCategoryCandidates,
    toOzonCategoryAttributeDefinition,
    createAiOzonCategoryTranslationEnricher,
    mergeSourceOzonCategoryMetadata,
    mappingRouteError,
    SourceOzonCategoryRouteError,
    sourceOzonCategoryConfirmationSchema,
    processWatermarkItemsWithConcurrency,
  } = deps;

  // 诊断端点：查看商品 metadata
  app.get('/debug-metadata/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const item = await prisma.supplyGoods.findFirst({
      where: { id, user: { id: userId } },
      select: { id: true, title: true, sku: true, metadata: true },
    });
    if (!item) return reply.status(404).send({ code: 0, msg: 'not found' });
    return reply.send({ code: 1, data: item });
  });

  // OZON 商品采集 - 通过链接/SKU/product_id/offer_id 获取商品数据
  app.post('/ozon-fetch', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as {
      shopId: string;
      input: string;
      saveToCollect?: boolean;
    };

    if (!body?.shopId || !body?.input?.trim()) {
      return reply.status(400).send({ code: 0, msg: '请提供店铺ID和商品链接/SKU' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整，请先配置API凭证' });
    }

    const { OzonClient } = await import('../../services/ozon-client.js');
    const { decrypt } = await import('../../lib/crypto.js');
    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });

    const inputs = body.input.trim().split('\n').map((s) => s.trim()).filter(Boolean);
    const productIds: number[] = [];
    const offerIds: string[] = [];

    for (const raw of inputs) {
      const parsed = parseOzonInput(raw);
      if (parsed.type === 'product_id') {
        productIds.push(parsed.value as number);
      } else if (parsed.type === 'offer_id') {
        offerIds.push(parsed.value as string);
      }
    }

    if (!productIds.length && !offerIds.length) {
      return reply.status(400).send({ code: 0, msg: '无法解析有效的商品ID，请检查输入格式' });
    }

    try {
      const products: any[] = [];

      if (productIds.length) {
        const items = await client.getProductInfoList(productIds);
        products.push(...items);
      }
      if (offerIds.length) {
        const items = await client.getProductInfoByOfferId(offerIds);
        products.push(...items);
      }

      if (!products.length) {
        return reply.send({ code: 0, msg: '未找到商品数据，请确认ID是否正确' });
      }

      let savedCount = 0;
      if (body.saveToCollect !== false) {
        for (const p of products) {
          const existing = await prisma.supplyGoods.findFirst({
            where: { userId, sku: String(p.id) },
          });
          if (existing) {
            await prisma.supplyGoods.update({
              where: { id: existing.id },
              data: {
                title: p.name,
                sourceProductId: String(p.id),
                images: p.images?.length ? p.images : (p.primary_image ? [p.primary_image] : undefined),
                purchasePrice: p.price ? parseFloat(p.price) : undefined,
                currency: p.currency_code || 'CNY',
                sourceUrl: `https://www.ozon.ru/product/${p.id}`,
              },
            });
          } else {
            await prisma.supplyGoods.create({
              data: {
                user: { connect: { id: userId } },
                title: p.name,
                sourceProductId: String(p.id),
                sku: String(p.id),
                sourceUrl: `https://www.ozon.ru/product/${p.id}`,
                sourcePlatform: 'ozon',
                images: p.images?.length ? p.images : (p.primary_image ? [p.primary_image] : []),
                purchasePrice: p.price ? parseFloat(p.price) : null,
                currency: p.currency_code || 'CNY',
                notes: `offer_id: ${p.offer_id}\nsku: ${p.sku}`,
                status: 'collected',
              },
            });
          }
          savedCount++;
        }
      }

      return reply.send({
        code: 1,
        msg: `成功采集 ${products.length} 件商品`,
        data: {
          products: products.map((p) => ({
            id: p.id,
            name: p.name,
            offer_id: p.offer_id,
            images: p.images || (p.primary_image ? [p.primary_image] : []),
            price: p.price,
            old_price: p.old_price,
            currency_code: p.currency_code,
            sku: p.sku,
            is_archived: p.is_archived,
            statuses: p.statuses,
          })),
          saved: savedCount,
        },
      });
    } catch (e: any) {
      return reply.send({ code: 0, msg: `采集失败: ${e.message?.slice(0, 300) || '未知错误'}` });
    }
  });

  // OZON 批量采集 - 通过 product_id 数组或 offer_id 数组
  app.post('/ozon-batch-fetch', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as {
      shopId: string;
      productIds?: number[];
      offerIds?: string[];
      saveToCollect?: boolean;
    };

    if (!body?.shopId) {
      return reply.status(400).send({ code: 0, msg: '请提供店铺ID' });
    }
    if (!body.productIds?.length && !body.offerIds?.length) {
      return reply.status(400).send({ code: 0, msg: '请提供 productIds 或 offerIds' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const { OzonClient } = await import('../../services/ozon-client.js');
    const { decrypt } = await import('../../lib/crypto.js');
    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });

    try {
      const products: any[] = [];

      if (body.productIds?.length) {
        const chunks = chunkArray(body.productIds, 100);
        for (const chunk of chunks) {
          const items = await client.getProductInfoList(chunk);
          products.push(...items);
        }
      }
      if (body.offerIds?.length) {
        const chunks = chunkArray(body.offerIds, 100);
        for (const chunk of chunks) {
          const items = await client.getProductInfoByOfferId(chunk);
          products.push(...items);
        }
      }

      let savedCount = 0;
      if (body.saveToCollect !== false) {
        for (const p of products) {
          const existing = await prisma.supplyGoods.findFirst({
            where: { userId, sku: String(p.id) },
          });
          if (existing) {
            await prisma.supplyGoods.update({
              where: { id: existing.id },
              data: {
                sourceProductId: String(p.id),
                title: p.name,
                images: p.images?.length ? p.images : (p.primary_image ? [p.primary_image] : undefined),
                purchasePrice: p.price ? parseFloat(p.price) : undefined,
                currency: p.currency_code || 'CNY',
                sourceUrl: `https://www.ozon.ru/product/${p.id}`,
              },
            });
          } else {
            await prisma.supplyGoods.create({
              data: {
                user: { connect: { id: userId } },
                title: p.name,
                sourceProductId: String(p.id),
                sku: String(p.id),
                sourceUrl: `https://www.ozon.ru/product/${p.id}`,
                sourcePlatform: 'ozon',
                images: p.images?.length ? p.images : (p.primary_image ? [p.primary_image] : []),
                purchasePrice: p.price ? parseFloat(p.price) : null,
                currency: p.currency_code || 'CNY',
                notes: `offer_id: ${p.offer_id}\nsku: ${p.sku}`,
                status: 'collected',
              },
            });
          }
          savedCount++;
        }
      }

      return reply.send({
        code: 1,
        msg: `成功采集 ${products.length} 件商品`,
        data: {
          products: products.map((p) => ({
            id: p.id,
            name: p.name,
            offer_id: p.offer_id,
            images: p.images || (p.primary_image ? [p.primary_image] : []),
            price: p.price,
            old_price: p.old_price,
            currency_code: p.currency_code,
            sku: p.sku,
            is_archived: p.is_archived,
            statuses: p.statuses,
          })),
          saved: savedCount,
        },
      });
    } catch (e: any) {
      return reply.send({ code: 0, msg: `批量采集失败: ${e.message?.slice(0, 300) || '未知错误'}` });
    }
  });

  app.post('/enrich', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { ids: string[]; shopId: string };

    if (!body?.ids?.length || !body?.shopId) {
      return reply.status(400).send({ code: 0, msg: '请选择商品和店铺' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const items = await prisma.supplyGoods.findMany({
      where: { id: { in: body.ids }, userId },
    });
    if (!items.length) return reply.send({ code: 0, msg: '未找到商品' });

    const numericIds = items
      .map((it) => it.sku)
      .filter((s): s is string => !!s && /^\d+$/.test(s))
      .map(Number);

    const offerIds = items
      .map((it) => it.sku)
      .filter((s): s is string => !!s && !/^\d+$/.test(s));

    if (!numericIds.length && !offerIds.length) {
      return reply.send({ code: 0, msg: '所选商品无有效 SKU' });
    }

    const { OzonClient } = await import('../../services/ozon-client.js');
    const { decrypt } = await import('../../lib/crypto.js');
    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });

    try {
      const chunks = chunkArray(numericIds, 100);
      const products: any[] = [];
      for (const chunk of chunks) {
        const fetched = await client.getProductInfoList(chunk);
        products.push(...fetched);
      }
      if (offerIds.length) {
        const offerChunks = chunkArray(offerIds, 100);
        for (const chunk of offerChunks) {
          const fetched = await client.getProductInfoByOfferId(chunk);
          products.push(...fetched);
        }
      }

      const productMapById = new Map<string, any>();
      const productMapByOffer = new Map<string, any>();
      for (const p of products) {
        productMapById.set(String(p.id), p);
        if (p.offer_id) productMapByOffer.set(p.offer_id, p);
      }

      let enriched = 0;
      for (const item of items) {
        const p = productMapById.get(item.sku || '') || productMapByOffer.get(item.sku || '');
        if (!p) continue;
        const images = p.images?.length ? p.images : (p.primary_image ? [p.primary_image] : undefined);
        await prisma.supplyGoods.update({
          where: { id: item.id },
          data: {
            title: p.name || item.title,
            images: images || undefined,
            purchasePrice: p.price ? parseFloat(p.price) : undefined,
            currency: p.currency_code || undefined,
            sourceUrl: `https://www.ozon.ru/product/${p.id}`,
            notes: `offer_id: ${p.offer_id}\nsku: ${p.sku}\ncategory_id: ${p.description_category_id}\ntype_id: ${p.type_id}`,
          },
        });
        enriched++;
      }

      return reply.send({ code: 1, msg: `已补全 ${enriched} 件商品信息`, data: { enriched } });
    } catch (e: any) {
      return reply.send({ code: 0, msg: `补全失败: ${e.message?.slice(0, 200) || '未知'}` });
    }
  });

  app.post('/resolve-attributes', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { ids: string[]; shopId: string };

    if (!body?.ids?.length || !body?.shopId) {
      return reply.status(400).send({ code: 0, msg: '请提供商品ID和店铺' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const items = await prisma.supplyGoods.findMany({
      where: { id: { in: body.ids }, userId },
    });
    if (!items.length) return reply.send({ code: 0, msg: '未找到商品' });

    const productIds = items
      .map((it) => it.sku)
      .filter((s): s is string => !!s && /^\d+$/.test(s));

    if (!productIds.length) {
      return reply.send({
        code: 1,
        msg: 'no source product',
        data: { attributes: null, items: [] },
      });
    }

    const { OzonClient } = await import('../../services/ozon-client.js');
    const { decrypt } = await import('../../lib/crypto.js');
    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });

    try {
      const attrs = await client.getProductInfoAttributes({
        product_id: productIds,
        limit: Math.min(productIds.length, 100),
      });

      if (!attrs.length) {
        return reply.send({ code: 1, msg: 'no attributes', data: { attributes: null, items: [] } });
      }

      const sample = attrs[0]!;
      const dimensionUnit = sample.dimension_unit || 'mm';
      const weightUnit = sample.weight_unit || 'g';
      const toMm = (v: number) => {
        if (dimensionUnit === 'cm') return Math.round(v * 10);
        if (dimensionUnit === 'm') return Math.round(v * 1000);
        return Math.round(v);
      };
      const toG = (v: number) => {
        if (weightUnit === 'kg') return Math.round(v * 1000);
        return Math.round(v);
      };

      return reply.send({
        code: 1,
        msg: 'ok',
        data: {
          attributes: {
            categoryId: sample.description_category_id,
            typeId: sample.type_id,
            weight: toG(sample.weight) || 500,
            height: toMm(sample.height) || 100,
            depth: toMm(sample.depth) || 100,
            width: toMm(sample.width) || 100,
          },
          items: attrs.map((a) => ({
            productId: String(a.id),
            offerId: a.offer_id,
            categoryId: a.description_category_id,
            typeId: a.type_id,
            weight: toG(a.weight),
            height: toMm(a.height),
            depth: toMm(a.depth),
            width: toMm(a.width),
            images: a.images || [],
          })),
        },
      });
    } catch (e: any) {
      return reply.send({ code: 0, msg: `获取源商品属性失败: ${e.message?.slice(0, 200) || '未知'}` });
    }
  });

  app.get('/ozon-category-catalog/search', async (request, reply) => {
    const { userId } = (request as any).user;
    const query = request.query as { shopId?: string; q?: string; limit?: string; refresh?: string; language?: string };
    const shopId = String(query.shopId || '').trim();
    if (!shopId) return reply.status(400).send({ code: 0, msg: '请选择 OZON 店铺' });

    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, platform: 'OZON' } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });

    const limitRaw = Number(query.limit || 20);
    const limit = Math.min(50, Math.max(1, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 20));
    const language = String(query.language || 'DEFAULT').trim() || 'DEFAULT';
    const refresh = ['1', 'true', 'yes'].includes(String(query.refresh || '').toLowerCase());
    const store = createPrismaOzonCategoryCatalogStore(prisma);

    try {
      const enrichMissingTranslations = await createAiOzonCategoryTranslationEnricher(userId);
      const result = await searchOrRefreshOzonCategoryCatalogForShop({
        shopId,
        query: query.q || '',
        language,
        limit,
        refresh,
      }, {
        store,
        ...(enrichMissingTranslations ? { enrichMissingTranslations } : {}),
        fetchTree: async () => {
          const { OzonClient } = await import('../../services/ozon-client.js');
          const { decrypt } = await import('../../lib/crypto.js');
          const client = new OzonClient({ clientId: shop.clientId!, apiKey: decrypt(shop.apiKeyEncrypted) });
          return client.getDescriptionCategoryTree({ language });
        },
      });

      return reply.send({
        code: 1,
        msg: 'ok',
        data: {
          entries: result.entries,
          total: result.total,
          refreshed: result.refreshed,
          language,
        },
      });
    } catch (e: any) {
      return reply.send({ code: 0, msg: `搜索 Ozon 类目目录失败: ${e.message?.slice(0, 200) || '未知'}` });
    }
  });

  app.get('/:id/ozon-category-candidates', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const query = request.query as { shopId?: string };
    const shopId = String(query.shopId || '').trim();
    if (!shopId) return reply.status(400).send({ code: 0, msg: '请选择 OZON 店铺' });

    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, platform: 'OZON' } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });
    const shopCredentials = {
      clientId: shop.clientId,
      apiKeyEncrypted: shop.apiKeyEncrypted,
    };

    let client: ReturnType<typeof createSourceWorkflowOzonClient> | null = null;
    const loadClient = () => {
      client ||= createSourceWorkflowOzonClient(shopCredentials);
      return client;
    };
    try {
      const readDecision = await featureFlags.evaluate('SOURCE_OZON_MAPPING_V2_READ', {
        ownerUserId: userId,
        shopId,
        platform: 'OZON',
      });
      if (!readDecision.enabled && !readDecision.legacyAllowed) {
        throw new SourceOzonCategoryRouteError(
          'source_workflow_rollout_unavailable',
          503,
          'Ozon 类目映射读取策略暂不可用',
        );
      }

      let catalogSnapshot: any;
      try {
        catalogSnapshot = await loadAuthoritativeOzonCategoryCatalog({
          shopId,
          fetchTree: async (language) => loadClient().getDescriptionCategoryTree({ language }),
        });
      } catch (error) {
        const credentialError = findSourceWorkflowOzonCredentialsUnavailableError(error);
        if (credentialError) throw credentialError;
        throw new SourceOzonCategoryRouteError(
          'ozon_category_catalog_unavailable',
          503,
          '当前 Ozon 官方类目目录不可用，请稍后重试',
        );
      }
      if (!catalogSnapshot.catalogRevision || !Array.isArray(catalogSnapshot.entries)) {
        throw new SourceOzonCategoryRouteError(
          'ozon_category_catalog_invalid',
          503,
          '当前 Ozon 官方类目目录无效，请稍后重试',
        );
      }

      let signature: string;
      let canonicalContext: any = null;
      let historyMode: 'v2' | 'legacy_tenant';
      let confirmedMappings: any[];
      if (readDecision.enabled) {
        if (!sourceOzonCategoryMappingService || !loadCanonicalSourceOzonCategoryContext) {
          throw new SourceOzonCategoryRouteError(
            'source_ozon_mapping_v2_unavailable',
            503,
            'Ozon 类目映射 V2 服务不可用',
          );
        }
        canonicalContext = await loadCanonicalSourceOzonCategoryContext({
          ownerUserId: userId,
          supplyGoodsId: id,
        });
        if (!canonicalContext) {
          throw new SourceOzonCategoryRouteError(
            'source_capture_v2_required',
            409,
            '该商品缺少可验证的采集快照，请重新采集',
          );
        }
        signature = deriveSourceOzonCategoryIdentity(canonicalContext.source).sourceSignature;
        const visibleMappings = await sourceOzonCategoryMappingService.listVisibleMappings({
          ownerUserId: userId,
          source: canonicalContext.source,
        });
        const catalogByKey = new Map<string, any>(catalogSnapshot.entries
          .filter((entry: any) => entry.disabled !== true && entry.selectable !== false)
          .map((entry: any) => [sourceOzonCategoryKey(entry.descriptionCategoryId, entry.typeId), entry]));
        confirmedMappings = visibleMappings
          .filter((mapping: any) => (
            mapping.status === 'ACTIVE'
            && mapping.sourceSignature === signature
            && (
              (mapping.scope === 'TENANT'
                && mapping.scopeKey === `tenant:${userId}`
                && mapping.ownerUserId === userId)
              || (mapping.scope === 'GLOBAL'
                && mapping.scopeKey === 'global'
                && mapping.ownerUserId === null
                && !!mapping.reviewedByUserId
                && !!mapping.reviewedAt)
            )
          ))
          .flatMap((mapping: any) => {
            const catalog = catalogByKey.get(sourceOzonCategoryKey(mapping.targetCategoryId, mapping.targetTypeId));
            return catalog ? [{
              signature,
              categoryId: mapping.targetCategoryId,
              typeId: mapping.targetTypeId,
              categoryName: catalog.categoryNameRu,
              typeName: catalog.typeNameRu,
              confirmations: mapping.confirmCount,
              mappingId: mapping.id,
              transitionVersion: mapping.transitionVersion,
            }] : [];
          });
        historyMode = 'v2';
      } else {
        signature = sourceCategorySignature(item);
        const confirmedRows = await prisma.supplyGoods.findMany({
          where: sourceOzonLegacyConfirmedMappingWhere(userId, signature) as any,
          select: { metadata: true },
          take: 200,
          orderBy: { updatedAt: 'desc' },
        });
        const confirmedMap = new Map<string, any>();
        for (const row of confirmedRows) {
          const confirmed = metadataRecord(row.metadata).sourceOzonCategoryConfirmed;
          if (!confirmed || typeof confirmed !== 'object' || Array.isArray(confirmed)) continue;
          const categoryId = Number(confirmed.categoryId);
          const typeId = Number(confirmed.typeId);
          const target = selectableOfficialOzonCategoryTarget(catalogSnapshot, categoryId, typeId);
          if (!target) continue;
          const key = sourceOzonCategoryKey(categoryId, typeId);
          const existing = confirmedMap.get(key);
          confirmedMap.set(key, {
            signature,
            categoryId,
            typeId,
            categoryName: target.categoryName,
            typeName: target.typeName,
            confirmations: (existing?.confirmations || 0) + 1,
            mappingId: null,
            transitionVersion: 0,
          });
        }
        confirmedMappings = Array.from(confirmedMap.values());
        historyMode = 'legacy_tenant';
      }

      const preliminary = buildSourceOzonCategoryCandidates({
        item,
        sourceSignature: signature,
        ...(canonicalContext ? { sourceProfile: canonicalContext.profile } : {}),
        categoryTree: catalogSnapshot.categoryTree,
        categoryCatalog: catalogSnapshot.entries,
        confirmedMappings,
      });
      const attributesByCategory: Record<string, any[]> = {};
      const attributeDefinitionStore = createPrismaOzonAttributeDefinitionCacheStore(prisma as any);
      for (const candidate of preliminary) {
        const key = String(candidate.categoryId) + ':' + String(candidate.typeId);
        try {
          const result = await getCachedOzonAttributeDefinitions({
            shopId,
            descriptionCategoryId: candidate.categoryId,
            typeId: candidate.typeId,
            language: 'DEFAULT',
            catalogRevision: catalogSnapshot.catalogRevision,
          }, {
            store: attributeDefinitionStore,
            fetchDefinitions: () => loadClient().getDescriptionCategoryAttributes({
              description_category_id: candidate.categoryId,
              type_id: candidate.typeId,
              language: 'DEFAULT',
            }),
          });
          attributesByCategory[key] = result.definitions.map(toOzonCategoryAttributeDefinition);
        } catch (error) {
          if (error instanceof OzonAttributeDefinitionsRequiredError) throw error;
          const credentialError = findSourceWorkflowOzonCredentialsUnavailableError(error);
          if (credentialError) throw credentialError;
          throw new SourceOzonCategoryRouteError(
            'ozon_attribute_definitions_unavailable',
            503,
            `无法取得 Ozon 类目属性定义 ${candidate.categoryId}/${candidate.typeId}，请稍后重试`,
          );
        }
      }
      const candidates = buildSourceOzonCategoryCandidates({
        item,
        sourceSignature: signature,
        ...(canonicalContext ? { sourceProfile: canonicalContext.profile } : {}),
        categoryTree: catalogSnapshot.categoryTree,
        categoryCatalog: catalogSnapshot.entries,
        confirmedMappings,
        attributesByCategory,
      });
      const mappingByKey = new Map(confirmedMappings.map((mapping: any) => [
        sourceOzonCategoryKey(mapping.categoryId, mapping.typeId),
        mapping,
      ]));
      for (const candidate of candidates) {
        const mapping = mappingByKey.get(sourceOzonCategoryKey(candidate.categoryId, candidate.typeId));
        candidate.mappingId = mapping?.mappingId || null;
        candidate.transitionVersion = Math.max(0, Number(mapping?.transitionVersion) || 0);
      }
      return reply.send({
        code: 1,
        msg: 'ok',
        data: {
          signature,
          sourceSnapshotId: canonicalContext?.source.snapshotId || null,
          sourceProfileHash: canonicalContext?.source.profileHash || null,
          catalogRevision: catalogSnapshot.catalogRevision,
          historyMode,
          candidates,
        },
      });
    } catch (caught) {
      return mappingRouteError(reply, caught);
    }
  });

  app.post('/:id/ozon-category-confirm', async (request, reply) => {
    const auth = (request as any).user;
    const userId = String(auth.userId || '').trim();
    const actorUserId = String(auth.actorUserId || auth.userId || '').trim();
    const { id } = request.params as { id: string };
    const parsed = sourceOzonCategoryConfirmationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '确认参数无效' });
    }
    const body = parsed.data;
    const shop = await prisma.shop.findFirst({
      where: { id: body.shopId, userId, platform: 'OZON' },
    });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }
    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });
    const shopCredentials = {
      clientId: shop.clientId,
      apiKeyEncrypted: shop.apiKeyEncrypted,
    };

    let client: ReturnType<typeof createSourceWorkflowOzonClient> | null = null;
    const loadClient = () => {
      client ||= createSourceWorkflowOzonClient(shopCredentials);
      return client;
    };
    try {
      const writeDecision = await featureFlags.evaluate('SOURCE_OZON_MAPPING_V2_WRITE', {
        ownerUserId: userId,
        shopId: body.shopId,
        platform: 'OZON',
      });
      if (!writeDecision.enabled && !writeDecision.legacyAllowed) {
        throw new SourceOzonCategoryRouteError(
          'source_workflow_rollout_unavailable',
          503,
          'Ozon 类目映射写入策略暂不可用',
        );
      }

      let catalogSnapshot: any;
      try {
        catalogSnapshot = await loadAuthoritativeOzonCategoryCatalog({
          shopId: body.shopId,
          fetchTree: async (language) => loadClient().getDescriptionCategoryTree({ language }),
        });
      } catch (error) {
        const credentialError = findSourceWorkflowOzonCredentialsUnavailableError(error);
        if (credentialError) throw credentialError;
        throw new SourceOzonCategoryRouteError(
          'ozon_category_catalog_unavailable',
          503,
          '当前 Ozon 官方类目目录不可用，请稍后重试',
        );
      }
      if (catalogSnapshot.catalogRevision !== body.expectedCatalogRevision) {
        throw new SourceOzonCategoryRouteError(
          'ozon_category_catalog_stale',
          409,
          'Ozon 类目目录已更新，请刷新候选后重试',
        );
      }
      const target = selectableOfficialOzonCategoryTarget(
        catalogSnapshot,
        body.categoryId,
        body.typeId,
      );
      if (!target) {
        throw new SourceOzonCategoryRouteError(
          'ozon_category_target_invalid',
          422,
          '所选 Ozon 类目/type 不在当前可用官方目录中',
        );
      }

      let signature: string;
      let sourceSnapshotId: string | null = null;
      let sourceProfileHash: string | null = null;
      let mappingId: string | null = null;
      let transitionVersion = 0;
      let confirmedAt = new Date().toISOString();
      let idempotent = false;
      if (writeDecision.enabled) {
        if (!sourceOzonCategoryMappingService || !loadCanonicalSourceOzonCategoryContext) {
          throw new SourceOzonCategoryRouteError(
            'source_ozon_mapping_v2_unavailable',
            503,
            'Ozon 类目映射 V2 服务不可用',
          );
        }
        const canonicalContext = await loadCanonicalSourceOzonCategoryContext({
          ownerUserId: userId,
          supplyGoodsId: id,
        });
        if (!canonicalContext) {
          throw new SourceOzonCategoryRouteError(
            'source_capture_v2_required',
            409,
            '该商品缺少可验证的采集快照，请重新采集',
          );
        }
        const result = await sourceOzonCategoryMappingService.confirmTenantMapping({
          ownerUserId: userId,
          actorUserId,
          expectedTransitionVersion: body.expectedTransitionVersion,
          source: canonicalContext.source,
          target,
        });
        signature = result.mapping.sourceSignature;
        sourceSnapshotId = result.mapping.sourceSnapshotId;
        sourceProfileHash = result.mapping.sourceProfileHash;
        mappingId = result.mapping.id;
        transitionVersion = result.mapping.transitionVersion;
        confirmedAt = result.mapping.lastConfirmedAt || result.mapping.updatedAt;
        idempotent = result.idempotent;
      } else {
        signature = sourceCategorySignature(item);
      }

      const metadataPatch = {
        descriptionCategoryId: target.categoryId,
        typeId: target.typeId,
        sourceOzonCategoryConfirmed: {
          version: writeDecision.enabled
            ? 'source-ozon-category-confirmed/v2'
            : 'source-ozon-category-confirmed/legacy-v1',
          mappingId,
          signature,
          sourceSnapshotId,
          sourceProfileHash,
          categoryId: target.categoryId,
          typeId: target.typeId,
          categoryName: target.categoryName,
          typeName: target.typeName,
          catalogRevision: target.catalogRevision,
          transitionVersion,
          actorUserId,
          confirmedAt,
        },
      };
      await mergeSourceOzonCategoryMetadata({
        ownerUserId: userId,
        supplyGoodsId: id,
        metadataPatch,
      });
      return reply.send({
        code: 1,
        msg: '已确认 Ozon 类目',
        data: {
          id,
          signature,
          sourceSnapshotId,
          sourceProfileHash,
          categoryId: target.categoryId,
          typeId: target.typeId,
          categoryName: target.categoryName,
          typeName: target.typeName,
          catalogRevision: target.catalogRevision,
          mappingId,
          transitionVersion,
          confirmedAt,
          idempotent,
          metadataPatch,
        },
      });
    } catch (caught) {
      return mappingRouteError(reply, caught);
    }
  });

  app.post('/resolve-type-id', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { shopId: string; descriptionCategoryId: number };

    if (!body?.shopId || !body?.descriptionCategoryId) {
      return reply.status(400).send({ code: 0, msg: '请提供 shopId 和 descriptionCategoryId' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const { OzonClient } = await import('../../services/ozon-client.js');
    const { decrypt } = await import('../../lib/crypto.js');
    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });

    try {
      const tree = await client.getDescriptionCategoryTree();
      await createPrismaOzonCategoryCatalogStore(prisma)
        .replace(body.shopId, 'DEFAULT', buildOzonCategoryCatalog(tree), new Date())
        .catch(() => undefined);
      const targetId = body.descriptionCategoryId;
      const types: { typeId: number; typeName: string }[] = [];

      function searchTree(nodes: any[]) {
        for (const node of nodes) {
          if (node.description_category_id === targetId && node.type_id) {
            types.push({ typeId: node.type_id, typeName: node.type_name || '' });
          }
          if (Array.isArray(node.children)) {
            searchTree(node.children);
          }
        }
      }
      searchTree(tree);

      if (!types.length) {
        return reply.send({ code: 1, msg: '未找到该分类下的类型', data: { types: [], autoTypeId: null } });
      }

      return reply.send({
        code: 1,
        msg: 'ok',
        data: {
          types,
          autoTypeId: types.length === 1 ? types[0]!.typeId : null,
        },
      });
    } catch (e: any) {
      return reply.send({ code: 0, msg: `查询分类树失败: ${e.message?.slice(0, 200) || '未知'}` });
    }
  });

  app.delete('/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };

    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });

    await prisma.supplyGoods.delete({ where: { id } });
    return reply.send({ code: 1, msg: '已删除' });
  });

  // ====== 水印处理 ======
  app.post('/watermark', async (request, reply) => {
    const { userId } = (request as any).user;
    let parsed;
    try {
      parsed = parseCollectWatermarkInput(request.body);
    } catch (error: any) {
      return reply.status(400).send({ code: 0, msg: error.issues?.[0]?.message || '参数错误' });
    }

    const { processItemWatermarks } = await import('../../services/watermark.js');
    const { ids, config } = parsed;

    const items = await prisma.supplyGoods.findMany({
      where: { id: { in: ids }, userId },
    });

    const { processed, failed } = await processWatermarkItemsWithConcurrency(items, config, processItemWatermarks);

    return reply.send({
      code: 1,
      msg: `已处理 ${processed} 件商品的图片水印${failed ? `（${failed} 张失败）` : ''}`,
      data: { processed, failed },
    });
  });
}
