'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { api } from '@/lib/api';
import { loadDashboardSession, type DashboardSessionResult } from '@/lib/dashboard-session';
import { readCatalogListingHandoff } from './listing-handoff';

type Resolution = { kind: 'none' | 'loading' | 'invalid' | 'unavailable' } | { kind: 'ready'; product: CatalogProduct; owner: string; verifying: boolean };
function owner(session: DashboardSessionResult) {
  return session.status === 'authenticated' && session.user.status === 'ACTIVE' && session.user.isSubAccount === false
    && ['USER', 'ADMIN'].includes(session.user.role) ? session.user.id : null;
}

export function useCatalogListingHandoff(): Resolution {
  const query = useSearchParams().toString();
  const [result, setResult] = useState<{ query: string; data: Resolution } | null>(null);
  useEffect(() => {
    const target = readCatalogListingHandoff(new URLSearchParams(query));
    if (target.kind !== 'valid') return;
    let active: AbortController | undefined;
    const load = () => {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      const opts = { signal: controller.signal, timeoutMs: 10_000, redirect: 'error', noCache: true, cache: 'no-store', noAuthRedirect: true } as const;
      const commit = (data: Resolution) => { if (!controller.signal.aborted) setResult({ query, data }); };
      const currentOwner = async () => owner(await loadDashboardSession(opts));
      setResult(previous => ({
        query,
        data: previous?.query === query && previous.data.kind === 'ready' ? { ...previous.data, verifying: true } : { kind: 'loading' },
      }));
      void (async () => {
        try {
          const account = await currentOwner();
          if (!account) { commit({ kind: 'unavailable' }); return; }
          const response = await api.get<CatalogProduct>('/api/catalog-workspace/' + encodeURIComponent(target.productId), {
            ...opts, headers: { 'x-catalog-owner-id': account },
          });
          const product = response.data;
          if (response.code !== 1 || product?.id !== target.productId || product.revision !== target.sourceRevision
              || await currentOwner() !== account) { commit({ kind: 'unavailable' }); return; }
          commit({ kind: 'ready', product, owner: account, verifying: false });
        } catch { commit({ kind: 'unavailable' }); }
      })();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        active?.abort();
        setResult(previous => previous?.query === query && previous.data.kind === 'ready'
          ? { query, data: { ...previous.data, verifying: true } } : previous);
      }
      else load();
    };
    load();
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active?.abort();
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [query]);

  if (!query) return { kind: 'none' };
  if (readCatalogListingHandoff(new URLSearchParams(query)).kind === 'invalid') return { kind: 'invalid' };
  return result?.query === query ? result.data : { kind: 'loading' };
}
