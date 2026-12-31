import { Suspense } from 'react';
import { WbListingPage } from '@/components/wildberries/listing-preflight';

export default function Page() {
  return <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">正在打开刊登预检…</p>}>
    <WbListingPage />
  </Suspense>;
}
