import {
  type TakealotListingPreview, type TakealotListingRequest, type TakealotPreparationSpec,
} from 'shared/takealot-listing';
import { publicImageCandidate } from 'shared/catalog-workspace';
import { CatalogError, catalogVariantsOf, catalogPackaging, readCatalogProduct } from './catalog-workspace.js';

const normalized = (value: string) => value.normalize('NFKC').toLowerCase();
const clean = (value: string, multiLine = false) => {
  const sample = value.normalize('NFKC');
  return !/[\p{Cc}\p{Cf}]/u.test(multiLine ? sample.replace(/[\r\n\t]/gu, '') : sample)
    && !/<[\s\S]*>|https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(sample);
};
const english = (value: string, multiLine = false) => clean(value, multiLine)
  && /[a-z]/iu.test(value) && !/[\p{Script=Han}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(value);
const plausibleBarcode = (value: string) => /^[A-Za-z0-9][A-Za-z0-9_.-]*$/u.test(value);
const sellerSku = (value: string) => /^[A-Za-z0-9_./-]+$/u.test(value);
const positiveRand = (value: number | null): value is number =>
  value !== null && Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;

function specIdentity(row: TakealotPreparationSpec) {
  return row.options.length
    ? JSON.stringify(row.options.map(({ name, value }) => [normalized(name), normalized(value)]).sort())
    : normalized(row.label);
}

export async function prepareTakealotListing(ownerUserId: string, input: TakealotListingRequest): Promise<TakealotListingPreview> {
  const product = await readCatalogProduct(ownerUserId, input.productId);
  if (product.revision !== input.sourceRevision) throw new CatalogError(409, '商品库资料已更新，请重新选择商品和规格');
  const variants = catalogVariantsOf(product);
  function select(key: string | null): TakealotPreparationSpec {
    const variant = variants.find(row => row.key === key);
    if (variants.length ? !variant : key !== null) throw new CatalogError(409, '商品库规格已变化，请重新选择');
    return variant ? {
      variantKey: variant.key, internalSku: variant.internalSku, label: variant.label,
      options: variant.options, packaging: variant.packaging,
    } : {
      variantKey: null, internalSku: product.internalSku, label: '单规格', options: [],
      packaging: catalogPackaging(product),
    };
  }

  const result: TakealotListingPreview = { mode: input.mode, checked: 'local', sent: false, issues: [], portalChecks: [], exportData: null };
  const fail = (field: string, message: string) => result.issues.push({ field, message });
  const header = { format: 'ss-erp-takealot-preparation', version: 1, market: 'ZA',
    officialTemplate: false, productId: product.id, sourceRevision: product.revision } as const;

  if (input.mode === 'offer') {
    const sourceSpec = select(input.variantKey);
    result.portalChecks = ['再次核对目录条码与实际规格、本店是否已有报价、店铺权限及可售条件。'];
    if (!input.catalogMatched) fail('catalogMatched', '请先在 Takealot 卖家后台核对商品条码和实际规格，再人工确认。');
    if (!plausibleBarcode(input.barcode)) fail('barcode', '请填写卖家后台确认的条码，保留前导零。不要填写链接、空格或联系方式。');
    if (!sellerSku(input.sellerSku)) fail('sellerSku', '卖家 SKU 须使用字母、数字、点、连字符、下划线或斜杠。');
    if (!positiveRand(input.sellingPriceRand)) fail('sellingPriceRand', '请输入大于零、最多 2,147,483,647 的整兰特金额。');
    if (input.rrpRand !== null && !positiveRand(input.rrpRand)) fail('rrpRand', '建议零售价可留空，或填大于零的整兰特。');
    else if (input.rrpRand !== null && positiveRand(input.sellingPriceRand) && input.rrpRand < input.sellingPriceRand) {
      fail('rrpRand', 'ERP 本地检查要求建议零售价不低于售价，请核对标价。');
    }
    if (result.issues.length === 0 && positiveRand(input.sellingPriceRand)) {
      const { barcode, sellerSku, sellingPriceRand, rrpRand } = input;
      result.exportData = { ...header, mode: 'offer', sourceSpec,
        proposal: { barcode, sellerSku, sellingPriceRand, rrpRand, currency: 'ZAR', catalogMatch: 'seller-confirmed' } };
    }
    return result;
  }

  result.portalChecks = [
    '核对 Takealot 类目、该类目必填属性、图片限制和商品资料模板。',
    '核对是否已有相同规格商品，以及条码有效性、分组、审核和合规要求。',
    '英文表述、图片权属和实测数据由卖家复核。页面未访问图片地址或验证可达性。',
  ];
  const content = input.content;
  if (!english(content.title)) fail('content.title', '请填写英文商品标题，去掉其他语言的来源文本、链接和 HTML。');
  if (!english(content.description, true)) fail('content.description', '请填写英文纯文本描述，不加链接、HTML 或联系方式。');
  if (!clean(content.brand)) fail('content.brand', '品牌请使用纯文本，不加链接、HTML 或联系方式。');
  if (!clean(content.categoryNote)) fail('content.categoryNote', '类目备注请填写纯文本。平台类目在卖家后台另行核验。');
  if (content.keywords.some(word => !english(word)) || new Set(content.keywords.map(normalized)).size !== content.keywords.length) {
    fail('content.keywords', '搜索词候选需用英文、逐条填写并去重，留空也可。');
  }
  const images = content.images.map(publicImageCandidate);
  if (!images.length || images.some(url => url === null) || new Set(images).size !== images.length) {
    fail('content.images', '请保留互不重复的 HTTPS 图片地址，去掉内网地址、签名和登录参数。');
  }
  if (!content.mediaReviewed) fail('content.mediaReviewed', '请人工核对图片权属、清晰度、规格和主图顺序。');

  const barcodes = new Set<string>();
  const identities = new Set<string>();
  const rows = input.variants.map((entry, index) => {
    const spec = select(entry.variantKey);
    const identity = specIdentity(spec);
    if (identities.has(identity)) fail('variants.' + index + '.variantKey', '同一个颜色和尺码组合只准备一行。');
    identities.add(identity);
    if (!spec.internalSku) fail('variants.' + index + '.internalSku', '请先在商品库为此规格设置独立内部 SKU。');
    const barcode = normalized(entry.barcode);
    if (!plausibleBarcode(entry.barcode) || barcodes.has(barcode)) {
      fail('variants.' + index + '.barcode', '每个规格填写自己的条码，不可为空或重复。条码豁免在卖家后台另行核对。');
    }
    barcodes.add(barcode);
    if (Object.values(spec.packaging).some(value => value === null)) {
      fail('variants.' + index + '.packaging', '请先在商品库补齐此规格的实测包裹长、宽、高与重量。');
    }
    return { ...spec, barcode: entry.barcode };
  });

  if (result.issues.length === 0) {
    result.exportData = { ...header, mode: 'catalog', content: { ...content, images: images.filter((url): url is string => url !== null) }, variants: rows };
  }
  return result;
}
