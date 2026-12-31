import { catalogItemInput, emptyPackage, type CatalogItemInput } from 'shared/catalog-workspace';
import type { DashboardSessionResult } from '@/lib/dashboard-session';

export function currentWbOwner(session: DashboardSessionResult) {
  if (session.status !== 'authenticated') return null;
  const user = session.user as typeof session.user & { activePortal?: string };
  return user.status === 'ACTIVE' && user.id?.trim() && user.isSubAccount === false && user.activePortal !== 'warehouse'
    && (user.role === 'USER' || user.role === 'ADMIN') ? user.id : null;
}

type Source = { title?: string | null; brand?: string | null; sizes?: Array<{ techSize?: string }> };
function clean(value: string | undefined | null) {
  return (value ?? '').normalize('NFKC').trim();
}
function unsuitable(text: string) {
  return /[\p{Cc}\p{Cf}]|https?:\/\/|www\.|@|\b(?:api[\s_-]?key|bearer|access[\s_-]?token|password)\b|(?:\d[\s().-]*){10,}/iu.test(text);
}

export function prepareWbCatalogCopy(source: Source, reviewed: boolean, includeSizes: boolean): CatalogItemInput | null {
  if (reviewed !== true) return null;
  const title = clean(source.title);
  const brand = clean(source.brand);
  if (!title || unsuitable(title) || unsuitable(brand)) return null;
  const sizes = (source.sizes ?? []).map(item => clean(item.techSize));
  const unique = new Set(sizes.map(value => value.toLowerCase()));
  if (includeSizes && (!sizes.length || sizes.length > 20 || unique.size !== sizes.length
      || sizes.some(value => !value || unsuitable(value)))) return null;
  const input = catalogItemInput.safeParse({
    title, brand,
    ...(includeSizes && { variants: sizes.map((value, i) => ({
      key: 'variant-' + (i + 1), label: value, internalSku: '', packaging: emptyPackage,
      options: [{ name: '尺码', value }],
    })) }),
  });
  return input.success ? input.data : null;
}
