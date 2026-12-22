'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { trackTelemetryEvent } from '@/lib/telemetry';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    trackTelemetryEvent({
      type: 'client_error',
      route: typeof window !== 'undefined' ? window.location.pathname : '/',
      action: 'react.error_boundary',
      code: error?.digest || 'RENDER_ERROR',
      message: error?.message || '页面渲染异常',
    });
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base text-destructive">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            页面渲染遇到临时异常
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            系统已自动记录脱敏诊断信息用于排查。您可以重试当前页面，或先返回工作台继续操作。
          </p>
          {error?.message && (
            <div className="rounded-md bg-muted/60 px-3 py-2 text-xs font-mono text-muted-foreground break-all">
              {error.message.slice(0, 180)}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => reset()} className="gap-1.5">
              <RefreshCw className="h-4 w-4" />
              重试加载
            </Button>
            <Link href="/dashboard">
              <Button size="sm" variant="outline" className="gap-1.5">
                <Home className="h-4 w-4" />
                返回工作台
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
