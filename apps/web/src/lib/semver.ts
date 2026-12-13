export function isSemverOlder(installed: string | null | undefined, latest: string | null | undefined): boolean {
  const a = String(installed || '').trim().replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10));
  const b = String(latest || '').trim().replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10));
  if (!a.length || !b.length || a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv;
  }
  return false;
}
