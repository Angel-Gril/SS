import { z } from 'zod';
import type { PackageMeasurements } from 'shared/catalog-workspace';
import type { YandexLibraryPreview, YandexLibraryPreviewRequest, YandexLibraryTarget } from 'shared/yandex-catalog-preview';
import { decrypt } from '../lib/crypto.js';
import { prisma } from '../lib/prisma.js';
import { CatalogError, catalogImageCandidates, catalogPackaging, catalogVariantsOf, readCatalogProduct } from './catalog-workspace.js';
import { readYandexShopContext } from './yandex-market-catalog.js';
import { YandexMarketApiError, YandexMarketClient } from './yandex-market-client.js';
import { validateYandexParameters, yandexId, yandexLeafCategories } from './yandex-market-contract.js';

const bindingSchema = z.object({ yandexMarket: z.object({ campaignId: yandexId, businessId: yandexId }) });

function russianText(value: string) {
  return /[а-яё]/iu.test(value) && !/https?:\/\/|www\.|[\p{Script=Han}<>@]|(?:\+?\d[\s().-]*){9,}/iu.test(value);
}

function packaging(value?: PackageMeasurements) {
  if (!value?.lengthMm || !value.widthMm || !value.heightMm || !value.weightG) return null;
  return { length: value.lengthMm / 10, width: value.widthMm / 10, height: value.heightMm / 10, weight: value.weightG / 1000 };
}

function localChecks(target: YandexLibraryTarget) {
  const missing: string[] = [];
  if (!target.offerId) missing.push('offerId');
  if (!russianText(target.name)) missing.push('name');
  if (!russianText(target.description)) missing.push('description');
  if (!target.vendor) missing.push('vendor');
  if (!target.barcodes.length) missing.push('barcodes');
  if (!target.pictures.length) missing.push('pictures');
  if (!target.imagesReviewed) missing.push('imagesReviewed');
  if (!target.marketCategoryId) missing.push('marketCategoryId');
  return missing;
}

/** No publication command or draft hash is created. The local path never decrypts a key. */
export async function previewYandexLibraryProduct(ownerUserId: string, shopId: string, request: YandexLibraryPreviewRequest): Promise<YandexLibraryPreview> {
  const bindingWhere = { id: shopId, userId: ownerUserId, platform: 'YANDEX', status: 'ACTIVE', apiKeyEncrypted: { not: '' } } as const;
  const shop = await prisma.shop.findFirst({
    where: bindingWhere,
    select: { clientId: true, config: true, updatedAt: true, status: true, apiKeyEncrypted: request.verifyCategory },
  });
  if (!shop) throw new CatalogError(404, '未找到启用中的 Yandex 店铺');
  const binding = bindingSchema.safeParse(shop.config);
  if (!binding.success || binding.data.yandexMarket.campaignId !== shop.clientId) {
    throw new CatalogError(409, '请先到店铺页测试连接，确认 Yandex 商家和店铺绑定');
  }
  const product = await readCatalogProduct(ownerUserId, request.productId);
  if (product.revision !== request.sourceRevision) throw new CatalogError(409, '商品资料已更新，请重新选择商品');
  const variants = catalogVariantsOf(product);
  const variant = variants.find(row => row.key === request.variantKey);
  if (request.variantKey && !variant) throw new CatalogError(409, '商品规格已变化，请重新选择');
  const measurements = packaging(variants.length ? variant?.packaging : catalogPackaging(product));
  const target = request.target ?? {
    offerId: '',
    name: russianText(product.title) && product.title.length <= 256 ? product.title : '',
    description: russianText(product.description) ? product.description : '',
    vendor: product.brand,
    pictures: catalogImageCandidates(product),
    imagesReviewed: false,
    marketCategoryId: null,
    barcodes: [],
    parameterValues: [],
  };
  const missing = localChecks(target);
  if (variants.length && !variant) missing.push('variantKey');
  if (!measurements) missing.push('weightDimensions');
  const result: YandexLibraryPreview = { target, measurements, missing, checked: 'local', packet: null };
  const categoryId = target.marketCategoryId;
  if (!categoryId || !request.verifyCategory) {
    if (categoryId) missing.push('categoryNotChecked');
    return result;
  }

  const client = new YandexMarketClient({ apiKey: decrypt(shop.apiKeyEncrypted) });
  let businessId: string;
  try {
    const context = await readYandexShopContext(shop, client);
    if (context.campaign.apiAvailability !== 'AVAILABLE') throw new CatalogError(409, 'Yandex 尚未确认此店铺的 API 准入');
    businessId = context.businessId;
  } catch (error) {
    if (error instanceof YandexMarketApiError) throw error;
    throw new CatalogError(409, '无法确认此 Yandex 店铺的准入状态及商家归属，请重新测试连接');
  }
  const categories = await client.getCategoryTree();
  if (!yandexLeafCategories(categories).some(leaf => leaf.id === categoryId)) {
    missing.push('leafCategory');
  } else {
    const contract = await client.getCategoryParameters(categoryId, businessId);
    if (contract.categoryId !== categoryId) throw new CatalogError(502, 'Yandex 类目不匹配，请重新核对');
    missing.push(...validateYandexParameters(contract.parameters, target.parameterValues));
  }
  const [currentShop, currentProduct] = await Promise.all([
    prisma.shop.findFirst({ where: { ...bindingWhere, clientId: shop.clientId, apiKeyEncrypted: shop.apiKeyEncrypted, updatedAt: shop.updatedAt }, select: { id: true } }),
    prisma.catalogWorkspaceProduct.findFirst({ where: { id: product.id, ownerUserId, revision: product.revision }, select: { id: true } }),
  ]);
  if (!currentShop || !currentProduct) throw new CatalogError(409, '店铺或商品资料已变化，请重新核对');
  result.checked = 'official';
  if (!missing.length && measurements) {
    result.packet = {
      method: 'POST',
      path: '/v2/businesses/' + businessId + '/offer-mappings/update?language=RU',
      body: { offerMappings: [{ offer: {
        offerId: target.offerId, name: target.name, vendor: target.vendor, description: target.description,
        pictures: target.pictures, barcodes: target.barcodes, marketCategoryId: categoryId,
        weightDimensions: measurements,
        ...(target.parameterValues.length ? { parameterValues: target.parameterValues } : {}),
      } }] },
    };
  }
  return result;
}
