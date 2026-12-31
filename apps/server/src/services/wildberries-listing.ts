import { z } from 'zod';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { checkWildberriesToken, wildberriesPageSize } from 'shared/wildberries-preview';
import {
  wbAttributeRule, wbListingRequest, wbParent, wbSubject, type WbListingIssue, type WbListingRequest, type WbListingResult, type WbSubjectSearch, type WbSubjectTarget,
} from 'shared/wildberries-listing';
import { projectCatalogItem, readCatalogProduct } from './catalog-workspace.js';
import {
  createWildberriesReader, invalidWildberriesResponse, WildberriesError, type WildberriesReader,
} from './wildberries-client.js';

type Preflight = Extract<WbListingRequest, { operation: 'preflight' }>;
type Preview = Extract<WbListingResult, { kind: 'preflight' }>;
const envelope = <T>(schema: z.ZodType<T>) => z.object({ data: schema, error: z.literal(false) });
const parentsSchema = envelope(z.array(wbParent).max(500));
const subjectsSchema = envelope(z.array(wbSubject).max(wildberriesPageSize));
const rulesSchema = envelope(z.array(wbAttributeRule).max(300));
const noContacts = /https?:|www\.|(?:[\p{L}\d.-]+\.(?:ru|cn|com|org|net|io|рф))(?:\b|$)|[@#]|[\p{L}\d_-]{8,}\.[\p{L}\d_-]{8,}\.[\p{L}\d_-]{6,}|(?:\d[\s().-]*){10,}/iu;
const barcodeSyntax = /^[A-Za-z0-9/*\-+@№%&$!=(){}\[\]]{1,30}$/u;
const length = (value: string) => Array.from(value).length;

function ensureDistinct(values: number[]) {
  if (new Set(values).size !== values.length) throw invalidWildberriesResponse();
}
function locale(connection: WbListingRequest) {
  return new URLSearchParams(connection.environment === 'live' ? { locale: 'ru' } : {});
}

async function loadSubjects(reader: WildberriesReader, connection: WbListingRequest, search: WbSubjectSearch) {
  const query = locale(connection);
  if (search.parentId !== undefined) query.set('parentID', String(search.parentId));
  if (search.name) query.set('name', search.name);
  query.set('limit', String(wildberriesPageSize));
  query.set('offset', String(search.offset));
  const { data } = await reader.read('/content/v2/object/all?' + query, subjectsSchema);
  ensureDistinct(data.map(item => item.subjectID));
  if (search.parentId !== undefined && data.some(item => item.parentID !== search.parentId)) throw invalidWildberriesResponse();
  return data;
}

async function selectedRules(reader: WildberriesReader, connection: WbListingRequest, target: WbSubjectTarget) {
  const rows = await loadSubjects(reader, connection, target.search);
  const subject = rows.find(item => item.subjectID === target.subjectId && item.parentID === target.parentId);
  if (!subject) throw new WildberriesError(409, '所选叶类目已不在这页结果，请重新搜索并选择。');
  await reader.pause();
  const query = locale(connection);
  const { data } = await reader.read('/content/v2/object/charcs/' + subject.subjectID + (query.size ? '?' + query : ''), rulesSchema);
  ensureDistinct(data.map(item => item.charcID));
  if (data.some(item => item.subjectID !== subject.subjectID)) throw invalidWildberriesResponse();
  return { subject, rules: data };
}

function selectedVariant(product: CatalogProduct, key: string | null) {
  if (product.variants.length === 0 && key === null) return null;
  const chosen = product.variants.find(item => item.key === key);
  if (!chosen) throw new WildberriesError(400, '请在当前商品版本选择一个规格。');
  return chosen;
}

function evaluate(input: Preflight, product: CatalogProduct, variant: ReturnType<typeof selectedVariant>,
  { subject, rules }: Awaited<ReturnType<typeof selectedRules>>): Preview {
  const issues: WbListingIssue[] = [];
  const add = (level: WbListingIssue['level'], code: string, label: string, field?: string) =>
    issues.push({ level, code, label, ...(field && { field }) });

  const draft = input.draft;
  if (!draft.title || length(draft.title) > 60) add('error', 'title-length', '标题需填写且不超过 60 个字符。', 'title');
  if (!draft.description || length(draft.description) > 5000) add('error', 'description-length', '描述需填写且不超过 5000 个字符。', 'description');
  else if (length(draft.description) > 1000) add('review', 'description-limit', '请到卖家后台核对此类目的描述长度。', 'description');
  for (const [field, value] of [['title', draft.title], ['description', draft.description]] as const) {
    if (value && !/[А-Яа-яЁё]/u.test(value)) add('error', 'russian-copy', '请填写包含俄语的标题和描述。', field);
  }
  if (!draft.vendorCode || length(draft.vendorCode) > 72 || /[\p{Cc}\p{Cf}]/u.test(draft.vendorCode)) {
    add('error', 'vendor-code', '请填写不超过 72 个字符的 WB 卖家货号。', 'vendorCode');
  }
  if ([draft.title, draft.description, draft.brand, draft.technicalSize, draft.russianSize].some(item => noContacts.test(item))) {
    add('error', 'copy-contact', '文案及尺码不得包含链接、凭据、联系方式或标签。', 'copy');
  }
  if (draft.sizeApplies === null) {
    add('error', 'size-review', '请确认这个商品是否有尺码。', 'sizes');
  } else if (draft.sizeApplies && (!draft.technicalSize || !draft.russianSize)) {
    add('error', 'size-required', '请按核对后的尺码表填写生产尺码和对应俄罗斯尺码。', 'sizes');
  } else if (!draft.sizeApplies && (draft.technicalSize || draft.russianSize)) {
    add('error', 'size-unexpected', '当前选择无尺码，请清空尺码或改用有尺码。', 'sizes');
  } else if (draft.sizeApplies) {
    add('review', 'size-chart', '尺码映射需以该商品的实测及适用尺码表为准。', 'sizes');
  }
  if (!barcodeSyntax.test(draft.barcode)) add('error', 'barcode-format', '请填写实物或包装条码。支持英文字母、数字及 WB 允许的符号，最多 30 字符。', 'barcode');
  else add('review', 'barcode-uniqueness', '请核对实物印刷条码和目标账户下的货号、条码是否唯一。', 'barcode');

  const box = variant ? variant.packaging : product.packaging;
  const { lengthMm, widthMm, heightMm, weightG } = box;
  const dimensions = lengthMm !== null && widthMm !== null && heightMm !== null && weightG !== null
    ? { length: Math.ceil(lengthMm / 10), width: Math.ceil(widthMm / 10), height: Math.ceil(heightMm / 10), weightBrutto: Math.ceil(weightG) / 1000 } : null;
  const overLimit = dimensions && Math.max(dimensions.length, dimensions.width, dimensions.height) > 700;
  const wb = !overLimit && draft.packagingReviewed ? dimensions : null;
  if (!dimensions) add('error', 'measurements-missing', '请在商品库补全选中规格的包装尺寸和毛重。', 'packaging');
  else if (overLimit) add('error', 'measurements-limit', '包装任意一边超过卖家手册的 700 厘米上限。', 'packaging');
  else if (!draft.packagingReviewed) add('error', 'measurements-unreviewed', '请确认商品库的包装是该规格的实测数据。', 'packaging');
  else if ([lengthMm, widthMm, heightMm].some(item => item !== null && item % 10) || (weightG !== null && !Number.isInteger(weightG))) {
    add('notice', 'measurements-rounded', '厘米按整厘米向上取整，亚克级毛重按整克向上取整后换算公斤。', 'packaging');
  }

  const coverUrl = draft.coverIndex === null ? undefined : product.images[draft.coverIndex];
  const cover = draft.coverIndex !== null && coverUrl ? { index: draft.coverIndex, url: coverUrl, inspected: false as const } : null;
  if (!cover) add('error', 'cover-missing', '请选择商品库中的主图候选。若没有候选，请先在商品库补充。', 'media');
  else add('review', 'media-unverified', draft.mediaReviewed
    ? '已记录选图确认，图片大小、清晰度、授权和 WB 实际审核仍需核对。'
    : '请核对主图使用权、构图和文件要求。ERP 未读取或上传图片。', 'media');

  const known = new Map(rules.map(rule => [rule.charcID, rule]));
  const included = new Set<number>();
  for (const item of draft.attributes) {
    const field = 'attribute-' + item.id;
    if (included.has(item.id)) {
      add('error', 'attribute-duplicate', '同一个 WB 属性不能重复提交。', field);
      continue;
    }
    included.add(item.id);
    const rule = known.get(item.id);
    if (!rule) { add('error', 'attribute-unknown', '当前官方模板中没有这个属性。', field); continue; }
    if (rule.charcType === 0) { add('error', 'attribute-inactive', '官方模板标记此属性已停用。', field); continue; }
    if (rule.existNamedField !== false || ![1, 4].includes(rule.charcType)) {
      add('error', 'attribute-unsupported', '该属性须按卖家后台的专用字段或规则填写。', field);
      continue;
    }
    if (rule.charcType === 1) {
      if (!Array.isArray(item.value) || !item.value.length || item.value.some(value => typeof value !== 'string')) {
        add('error', 'attribute-type', '此属性需要逐项填写文本。', field);
      } else if ((rule.maxCount > 0 && item.value.length > rule.maxCount) || new Set<string | number>(item.value).size !== item.value.length) {
        add('error', 'attribute-count', '属性值重复或超过官方数量限制。', field);
      } else if (item.value.some(value => typeof value === 'string' && noContacts.test(value))) {
        add('error', 'attribute-content', '属性值不得带有链接、凭据、联系方式或标签。', field);
      }
    } else if (typeof item.value !== 'number') {
      add('error', 'attribute-type', '此属性需要一个数值，请使用官方标明的单位。', field);
    }
  }
  for (const rule of rules) {
    if (rule.charcType === 0) continue;
    const field = 'attribute-' + rule.charcID;
    if (rule.existNamedField !== false && (rule.existNamedField || rule.required)) {
      add('review', 'named-field', rule.name + ' 使用专用字段，请在 WB 卖家后台核对。', field);
    } else if (rule.required && ![1, 4].includes(rule.charcType)) {
      add('review', 'unsupported-required', rule.name + ' 的必填规则需在 WB 卖家后台核对。', field);
    } else if (rule.required && !included.has(rule.charcID)) {
      add('error', 'attribute-missing', '缺少必填属性 ' + rule.name + '。', field);
    }
  }
  if (!rules.length) add('review', 'attributes-empty', '该类目未返回属性。请在 WB 卖家后台核对模板。');
  if (draft.attributes.length) add('review', 'attributes-directory', '颜色、产地等词典值及字段含义仍需在 WB 卖家后台核对。');
  add('review', 'permits-review', '按商品和销售地核对 TN VED、OKPD、KIZ、品牌及许可证。此预检不确认合规。');

  return {
    kind: 'preflight', previewOnly: true, checkedAt: new Date().toISOString(), region: input.region, environment: input.environment,
    source: { id: product.id, revision: product.revision, variantKey: variant?.key ?? null, variantLabel: variant?.label ?? null },
    subject, rules, draft, structure: issues.some(item => item.level === 'error') ? 'blocked' : 'ready',
    package: { source: box, wb }, cover, issues,
  };
}

export async function previewWbListing(owner: string, raw: unknown): Promise<WbListingResult> {
  const parsed = wbListingRequest.safeParse(raw);
  if (!parsed.success) throw new WildberriesError(400, '请检查类目、连接及刊登预检字段。');
  const input = parsed.data;
  const token = checkWildberriesToken(input.token, input.environment, 'check-content');
  if (!token.ok) throw new WildberriesError(400, token.message);
  const { token: rawToken, ...searchOrDraft } = input;
  if (JSON.stringify(searchOrDraft).includes(rawToken)) throw new WildberriesError(400, '请勿将令牌填入类目或草稿。');
  const reader = createWildberriesReader(input, token.sid, 'Content');

  if (input.operation === 'parents') {
    const query = locale(input);
    const { data } = await reader.read('/content/v2/object/parent/all' + (query.size ? '?' + query : ''), parentsSchema);
    ensureDistinct(data.map(item => item.id));
    return { kind: 'parents', rows: data };
  }
  if (input.operation === 'subjects') {
    const rows = await loadSubjects(reader, input, input.search);
    const nextOffset = rows.length === wildberriesPageSize && input.search.offset < 980 ? input.search.offset + wildberriesPageSize : null;
    return { kind: 'subjects', rows, nextOffset };
  }
  if (input.operation === 'attributes') return { kind: 'attributes', ...await selectedRules(reader, input, input.target) };

  const load = async () => {
    const product = projectCatalogItem(await readCatalogProduct(owner, input.productId));
    if (product.revision !== input.revision) throw new WildberriesError(409, '商品库资料已变更，请重新选择当前版本。');
    return product;
  };
  const before = await load();
  selectedVariant(before, input.variantKey);
  const details = await selectedRules(reader, input, input.target);
  const product = await load();
  const result = evaluate(input, product, selectedVariant(product, input.variantKey), details);
  if (JSON.stringify(result).includes(input.token)) throw invalidWildberriesResponse();
  return result;
}
