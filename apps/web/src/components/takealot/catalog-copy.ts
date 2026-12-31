import { catalogId, catalogItemInput, type CatalogItemInput } from 'shared/catalog-workspace';
import type { DashboardSessionResult } from '@/lib/dashboard-session';
import type { AuthUser } from 'shared';

export function takealotCatalogOwner(result: DashboardSessionResult): string | null {
  if (result.status !== 'authenticated') return null;
  const user: AuthUser & { activePortal?: string } = result.user;
  return user.id?.trim() && user.status === 'ACTIVE' && user.isSubAccount === false
    && (user.role === 'USER' || user.role === 'ADMIN') && user.activePortal !== 'warehouse' ? user.id : null;
}

// Use the one approved field. A marketplace row is never an authenticated ERP source snapshot.
export function reviewedTakealotTitle(input: { title: string; reviewed: boolean }): Pick<CatalogItemInput, 'title'> | null {
  if (input.reviewed !== true) return null;
  const parsed = catalogItemInput.safeParse({ title: input.title });
  if (!parsed.success) return null;
  const title = parsed.data.title;
  const text = title.normalize('NFKC');
  if (/[\p{Cc}\p{Cf}]|https?:\/\/|www\.|@|\b(?:api[\s_-]?key|bearer|access[\s_-]?token|password)\b|(?:\+\d{1,3}[\s.-]?)?(?:\d[\s().-]*){10,}/iu.test(text)) return null;
  return { title };
}

type WriteResult = { code: string | number; data?: { id?: string; title?: string; revision?: number; origin?: { type?: string } } };

export function takealotCatalogWriteState(result: WriteResult | null | undefined, title: string): 'saved' | 'unconfirmed' {
  const row = result?.data;
  return result?.code === 1 && row?.origin?.type === 'manual' && catalogId.safeParse(row.id).success
    && row.title === title && row.revision === 1 ? 'saved' : 'unconfirmed';
}
