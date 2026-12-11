import { api, apiRequestUrl, tokenStore } from '@/lib/api';

export async function runBatchShipOrders(orderIds: string[]) {
  const res = await api.post<{ results: { orderId: string; success: boolean; msg: string }[] }>(
    '/api/orders/batch-ship',
    { orderIds },
  );
  if (res.code !== 1) throw new Error(res.msg || '批量备货失败');
  const ok = res.data?.results?.filter((r) => r.success).length ?? 0;
  return { ok, total: orderIds.length };
}

export async function downloadMergedOrderLabelsPdf(orderIds: string[]) {
  const token = tokenStore.get();
  const response = await fetch(apiRequestUrl('/api/orders/labels'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ orderIds }),
  });
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.includes('application/pdf')) {
    const err = await response.json().catch(() => ({ msg: `面单下载失败 (HTTP ${response.status})` }));
    throw new Error(err?.msg || '面单下载失败');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `labels-${orderIds.length}-${new Date().toISOString().slice(0, 10)}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
