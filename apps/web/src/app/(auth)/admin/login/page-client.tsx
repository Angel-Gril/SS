'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api, tokenStore } from '@/lib/api';
import { formatAuthNetworkError } from '@/lib/auth-ui';
import { deploymentHosts, resolveCrossDeploymentHref } from '@/lib/deployment-hosts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/components/ui/use-toast';
import {
  HumanChallenge,
  resolveHumanChallengeProvider,
  type HumanChallengeConfig,
  type HumanChallengeHandle,
} from '@/components/auth/human-challenge';

const adminLoginSchema = z.object({
  phone: z.string().min(11, '手机号格式不正确').max(11),
  password: z.string().min(6, '密码至少 6 位'),
});

type AdminLoginInput = z.infer<typeof adminLoginSchema>;

const DEFAULT_CHALLENGE_CONFIG: HumanChallengeConfig = {
  runtimeMode: process.env.NEXT_PUBLIC_RUNTIME_MODE === 'cloud' ? 'cloud' : 'local',
  smsRegisterEnabled: false,
  turnstileEnabled: false,
  turnstileSiteKey: '',
  smsRateLimitSeconds: 60,
};

function resolveUserLoginHref(hostname: string): string {
  return resolveCrossDeploymentHref(
    hostname,
    deploymentHosts.adminHostname,
    deploymentHosts.userHostname,
    '/login',
  );
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [userLoginHref, setUserLoginHref] = useState('/login');
  const [challengeConfig, setChallengeConfig] = useState<HumanChallengeConfig>(DEFAULT_CHALLENGE_CONFIG);
  const [challengeReady, setChallengeReady] = useState(true);
  const challengeRef = useRef<HumanChallengeHandle | null>(null);
  const challengeProvider = resolveHumanChallengeProvider(challengeConfig);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setUserLoginHref(resolveUserLoginHref(window.location.hostname));
    }
    api.get<HumanChallengeConfig>('/api/auth/challenge-config')
      .then((response) => {
        if (response.code === 1 && response.data) setChallengeConfig(response.data);
      })
      .catch(() => undefined);
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AdminLoginInput>({
    resolver: zodResolver(adminLoginSchema),
  });

  async function onSubmit(data: AdminLoginInput) {
    setLoading(true);
    try {
      const humanChallengeToken = await challengeRef.current?.getToken();
      if (challengeProvider !== 'disabled' && !humanChallengeToken) {
        toast({ title: '请先完成人机验证', variant: 'destructive' });
        return;
      }
      const res = await api.post<{ token?: string; user: { role: string } }>(
        '/api/admin/auth/login',
        { ...data, humanChallengeToken: humanChallengeToken || undefined },
      );
      if (res.code === 1) {
        tokenStore.clear();
        router.push('/admin/users');
      } else {
        toast({ title: res.msg || '登录失败', variant: 'destructive' });
        challengeRef.current?.reset();
      }
    } catch (error) {
      toast({ title: formatAuthNetworkError(error), variant: 'destructive' });
      challengeRef.current?.reset();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50/70 p-4 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <Card className="w-full max-w-md border-slate-200/80 shadow-lg dark:border-slate-800">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto w-12 h-12 bg-primary rounded-xl flex items-center justify-center mb-2 shadow-sm">
            <span className="text-2xl font-bold text-primary-foreground">SS</span>
          </div>
          <div className="inline-flex items-center justify-center">
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
              管理员入口
            </span>
          </div>
          <CardTitle className="text-2xl tracking-tight">松鼠跨境 ERP 后台管理</CardTitle>
          <CardDescription>同域统一鉴权 · 仅限授权管理员访问</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="phone">手机号</Label>
              <Input
                id="phone"
                placeholder="请输入手机号"
                {...register('phone')}
                autoComplete="tel"
              />
              {errors.phone && (
                <p className="text-xs text-destructive">{errors.phone.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">密码</Label>
              <Input
                id="password"
                type="password"
                placeholder="请输入密码"
                {...register('password')}
                autoComplete="current-password"
              />
              {errors.password && (
                <p className="text-xs text-destructive">{errors.password.message}</p>
              )}
            </div>
            <HumanChallenge
              ref={challengeRef}
              action="admin_login"
              provider={challengeProvider}
              turnstileSiteKey={challengeConfig.turnstileSiteKey}
              onStatusChange={setChallengeReady}
            />
            <Button type="submit" className="w-full" disabled={loading || (challengeProvider !== 'disabled' && !challengeReady)}>
              {loading ? '登录中...' : '登录'}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              用户登录请访问{' '}
              <a href={userLoginHref} className="text-primary hover:underline">
                普通登录页
              </a>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
