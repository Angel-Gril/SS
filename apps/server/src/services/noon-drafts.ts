import { noonDraftInput, noonSku, type NoonDraft, type NoonDraftIssue } from 'shared/noon';
import { prisma } from '../lib/prisma.js';
import { extractSourceBrandNames } from './ozon-attributes.js';
import { matchesProductStatusFilter } from './product-sync-metadata.js';
import { NoonError } from './noon-client.js';

// Only count plausible Ozon source images. No URL is returned, downloaded or sent to Noon.
function imageCount(images: unknown) {
  const candidates = new Set<string>();
  for (const row of Array.isArray(images) ? images.slice(0, 100) : []) {
    const text = typeof row === 'string' ? row : row?.url ?? row?.src ?? row?.original ?? row?.full;
    if (typeof text !== 'string' || text.length > 4096) continue;
    try {
      const url = new URL(text);
      if (url.protocol !== 'https:' || url.port || url.username || url.password ||
          !/\.(?:ozone\.ru|ozon\.ru|ozonstatic\.cn)$/iu.test(url.hostname) ||
          !/\.(?:jpe?g|png|webp|avif)$/iu.test(url.pathname)) continue;
      candidates.add(url.origin + url.pathname);
    } catch { /* Ignore malformed snapshot entries. */ }
  }
  return candidates.size;
}

export async function previewNoonDrafts(ownerId: string, raw: unknown): Promise<{ drafts: NoonDraft[] }> {
  const input = noonDraftInput.safeParse(raw);
  if (!input.success) throw new NoonError(400, '请核对来源、选中的商品和编辑内容，每批最多 20 件');
  const { sourceShopId, productIds, edits } = input.data;
  const products = await prisma.product.findMany({
    where: {
      id: { in: productIds }, shopId: sourceShopId,
      shop: { userId: ownerId, platform: 'OZON', status: 'ACTIVE' },
    },
    select: { id: true, title: true, offerId: true, images: true, attributes: true, visibility: true, syncStatus: true },
  });
  const drafts = productIds.map((id): NoonDraft => {
    const product = products.find(p => p.id === id);
    if (!product || !matchesProductStatusFilter(product, 'current')) throw new NoonError(404, '部分商品已不可用，请重新选择来源店铺及当前商品');
    const edit = edits.find(e => e.sourceProductId === id);
    const attrs = product.attributes;
    const brand = extractSourceBrandNames({ metadata: Array.isArray(attrs) ? { ozonAttributes: attrs } : attrs })[0];
    const suggestion = noonSku.safeParse(product.offerId);
    return {
      sourceProductId: id, sourceTitle: product.title.slice(0, 1000),
      partnerSku: edit?.partnerSku ?? (suggestion.success ? suggestion.data : ''),
      brand: edit?.brand ?? brand ?? '', imageCount: imageCount(product.images),
      category: edit?.category ?? '', titleEn: edit?.titleEn ?? '', titleAr: edit?.titleAr ?? '', missing: [],
    };
  });
  // This is a local preparation checklist, never a decision that a product can be published.
  for (const draft of drafts) {
    const issues: NoonDraftIssue[] = [];
    if (!draft.partnerSku) issues.push('partnerSku');
    if (!draft.brand) issues.push('brand');
    if (!draft.imageCount) issues.push('images');
    if (!draft.category) issues.push('category');
    if (!/[a-z]/i.test(draft.titleEn)) issues.push('titleEn');
    if (!/\p{Script=Arabic}/u.test(draft.titleAr)) issues.push('titleAr');
    if (draft.partnerSku && drafts.some(other => other !== draft && other.partnerSku === draft.partnerSku)) issues.push('duplicateSku');
    draft.missing = issues;
  }
  return { drafts };
}
