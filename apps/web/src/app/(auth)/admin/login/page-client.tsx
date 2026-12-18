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
import { AuthFluidShell } from '@/components/auth/auth-fluid-shell';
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
    <AuthFluidShell
      title="管理后台"
      subtitle="请使用管理员账号登录"
      topRight={
        <a href={userLoginHref} className="text-xs font-semibold text-primary hover:underline">
          返回登录
        </a>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="phone" className="text-xs font-medium text-slate-600 dark:text-slate-300">手机号</Label>
          <Input
            id="phone"
            placeholder="请输入手机号"
            className="h-11 rounded-xl border-slate-200/90 bg-white/90 text-sm shadow-2xs"
            {...register('phone')}
            autoComplete="tel"
          />
          {errors.phone && (
            <p className="text-xs text-destructive">{errors.phone.message}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-xs font-medium text-slate-600 dark:text-slate-300">密码</Label>
          <Input
            id="password"
            type="password"
            placeholder="请输入密码"
            className="h-11 rounded-xl border-slate-200/90 bg-white/90 text-sm shadow-2xs"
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
        <Button
          type="submit"
          className="h-11 w-full rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#2563eb] text-sm font-semibold text-white shadow-md shadow-blue-600/20 hover:opacity-95"
          disabled={loading || (challengeProvider !== 'disabled' && !challengeReady)}
        >
          {loading ? '登录中...' : '登录管理后台'}
        </Button>
      </form>
    </AuthFluidShell>
  );
}
