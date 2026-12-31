import { Suspense } from 'react';
import { TakealotListingPanel } from '@/components/takealot/listing-panel';

export default function Page() {
  return <Suspense fallback={<p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">载入刊登准备…</p>}>
    <TakealotListingPanel />
  </Suspense>;
}
