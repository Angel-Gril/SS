'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, KeyRound, Lock, MessageSquareText, Smartphone } from 'lucide-react';
import { loginSchema, type LoginInput } from 'shared';
import { api, tokenStore } from '@/lib/api';
import { formatAuthNetworkError } from '@/lib/auth-ui';
import { normalizeLoginReturnTo } from '@/lib/auth-return-to';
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

const IS_LOCAL_RUNTIME = process.env.NEXT_PUBLIC_RUNTIME_MODE !== 'cloud';
const DEFAULT_CHALLENGE_CONFIG: HumanChallengeConfig = {
  runtimeMode: IS_LOCAL_RUNTIME ? 'local' : 'cloud',
  smsRegisterEnabled: !IS_LOCAL_RUNTIME,
  smsLoginEnabled: false,
  turnstileEnabled: false,
  turnstileSiteKey: '',
  smsRateLimitSeconds: 60,
};

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = normalizeLoginReturnTo(searchParams.get('returnTo'));
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loginMode, setLoginMode] = useState<'password' | 'sms'>('password');
  const [smsCode, setSmsCode] = useState('');
  const [sendingSms, setSendingSms] = useState(false);
  const [smsCountdown, setSmsCountdown] = useState(0);
  const [challengeConfig, setChallengeConfig] = useState<HumanChallengeConfig>(DEFAULT_CHALLENGE_CONFIG);
  const [challengeReady, setChallengeReady] = useState(true);
  const challengeRef = useRef<HumanChallengeHandle | null>(null);
  const smsLoginEnabled = challengeConfig.runtimeMode === 'cloud' && challengeConfig.smsLoginEnabled === true;
  const challengeAction = loginMode === 'sms' ? 'sms_login' : 'login';
  const challengeProvider = resolveHumanChallengeProvider(challengeConfig);

  useEffect(() => {
    if (smsCountdown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setSmsCountdown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [smsCountdown]);

  useEffect(() => {
    (async () => {
      try {
        const challengeRes = await api.get<HumanChallengeConfig>('/api/auth/challenge-config');
        if (challengeRes.code === 1 && challengeRes.data) {
          setChallengeConfig(challengeRes.data);
        }
      } catch {
        // keep build-time fallback
      }

      try {
        const res = await api.get<{ needsSetup: boolean }>('/api/setup/status');
        if (res.code === 1 && res.data?.needsSetup) {
          router.replace('/setup');
        }
      } catch {
        // ignore
      }
    })();
  }, [router]);

  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { rememberMe: false },
  });

  function finishLogin(role: string | undefined) {
    tokenStore.clear();
    if (role === 'STAFF') router.push('/warehouse');
    else router.push(returnTo || '/dashboard');
  }

  function resetChallenge() {
    challengeRef.current?.reset();
  }

  function switchLoginMode(nextMode: 'password' | 'sms') {
    if (nextMode === 'sms' && !smsLoginEnabled) return;
    setLoginMode(nextMode);
    setSmsCode('');
    resetChallenge();
  }

  async function onSendSmsCode() {
    const validPhone = await trigger('phone');
    if (!validPhone) return;
    const phone = getValues('phone');
    setSendingSms(true);
    try {
      const humanChallengeToken = await challengeRef.current?.getToken();
      if (challengeProvider !== 'disabled' && !humanChallengeToken) {
        toast({ title: '请先完成人机验证', variant: 'destructive' });
        return;
      }
      const res = await api.post('/api/auth/sms-login-code', {
        phone,
        humanChallengeToken: humanChallengeToken || undefined,
      });
      if (res.code === 1) {
        toast({ title: res.msg || '如果账号存在，验证码将发送至该手机号' });
        setSmsCountdown(challengeConfig.smsRateLimitSeconds || 60);
      } else {
        toast({ title: res.msg || '验证码发送失败', variant: 'destructive' });
      }
      resetChallenge();
    } catch (error) {
      toast({ title: formatAuthNetworkError(error), variant: 'destructive' });
      resetChallenge();
    } finally {
      setSendingSms(false);
    }
  }

  async function onSubmitPassword(data: LoginInput) {
    setLoading(true);
    try {
      const humanChallengeToken = await challengeRef.current?.getToken();
      if (challengeProvider !== 'disabled' && !humanChallengeToken) {
        toast({ title: '请先完成人机验证', variant: 'destructive' });
        return;
      }

      const res = await api.post<{ token?: string; user: { role: string } }>('/api/auth/login', {
        ...data,
        humanChallengeToken: humanChallengeToken || undefined,
      });
      if (res.code === 1) {
        finishLogin(res.data?.user?.role);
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

  async function onSubmitSms(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validPhone = await trigger('phone');
    if (!validPhone) return;
    if (!/^\d{6}$/.test(smsCode)) {
      toast({ title: '请输入 6 位验证码', variant: 'destructive' });
      return;
    }
    setLoading(true);
    try {
      const humanChallengeToken = await challengeRef.current?.getToken();
      if (challengeProvider !== 'disabled' && !humanChallengeToken) {
        toast({ title: '请先完成人机验证', variant: 'destructive' });
        return;
      }
      const res = await api.post<{ user: { role: string } }>('/api/auth/sms-login', {
        phone: getValues('phone'),
        smsCode,
        rememberMe: getValues('rememberMe') || false,
        humanChallengeToken: humanChallengeToken || undefined,
      });
      if (res.code === 1) {
        finishLogin(res.data?.user?.role);
      } else {
        toast({ title: res.msg || '手机号或验证码错误', variant: 'destructive' });
        resetChallenge();
      }
    } catch (error) {
      toast({ title: formatAuthNetworkError(error), variant: 'destructive' });
      resetChallenge();
    } finally {
      setLoading(false);
    }
  }

  function onFormSubmit(event: FormEvent<HTMLFormElement>) {
    if (loginMode === 'sms') {
      void onSubmitSms(event);
      return;
    }
    void handleSubmit(onSubmitPassword)(event);
  }

  return (
    <AuthFluidShell
      title="欢迎登录"
      subtitle="输入手机号进入松鼠跨境工作台"
      topRight={
        <a
          href="/register"
          className="text-xs font-semibold text-primary hover:underline"
        >
          立即注册
        </a>
      }
      footer={
        <p className="text-center text-xs text-muted-foreground">
          登录即同意
          <a href="/terms" className="mx-1 hover:text-primary hover:underline">《用户协议》</a>
          与
          <a href="/privacy" className="ml-1 hover:text-primary hover:underline">《隐私政策》</a>
        </p>
      }
    >
      <form onSubmit={onFormSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="phone" className="text-xs font-medium text-slate-600 dark:text-slate-300">手机号</Label>
          <div className="relative">
            <Smartphone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              id="phone"
              placeholder="请输入手机号"
              className="h-11 rounded-xl border-slate-200/90 bg-white/90 pl-10 text-sm shadow-2xs transition-colors focus-visible:border-blue-500 focus-visible:ring-blue-500/25 dark:border-slate-700 dark:bg-slate-900/70"
              {...register('phone')}
              autoComplete="tel"
            />
          </div>
          {errors.phone && (
            <p className="text-xs text-destructive">{errors.phone.message}</p>
          )}
        </div>
        {smsLoginEnabled && (
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-800/50" role="tablist" aria-label="登录方式">
            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'password'}
              onClick={() => switchLoginMode('password')}
              className={`flex min-h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs transition-all ${loginMode === 'password' ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <KeyRound className="h-3.5 w-3.5" />密码登录
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'sms'}
              onClick={() => switchLoginMode('sms')}
              className={`flex min-h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs transition-all ${loginMode === 'sms' ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />验证码登录
            </button>
          </div>
        )}
        {loginMode === 'password' ? (
          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-xs font-medium text-slate-600 dark:text-slate-300">密码</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="请输入密码"
                className="h-11 rounded-xl border-slate-200/90 bg-white/90 pr-10 pl-10 text-sm shadow-2xs transition-colors focus-visible:border-blue-500 focus-visible:ring-blue-500/25 dark:border-slate-700 dark:bg-slate-900/70"
                {...register('password')}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                title={showPassword ? '隐藏密码' : '显示密码'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password.message}</p>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="smsCode" className="text-xs font-medium text-slate-600 dark:text-slate-300">短信验证码</Label>
            <div className="flex gap-2">
              <Input
                id="smsCode"
                value={smsCode}
                onChange={(event) => setSmsCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6 位验证码"
                className="h-11 rounded-xl border-slate-200/90 bg-white/90 text-sm shadow-2xs"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
              />
              <Button
                type="button"
                variant="outline"
                onClick={onSendSmsCode}
                disabled={
                  sendingSms
                  || smsCountdown > 0
                  || loading
                  || (challengeProvider !== 'disabled' && !challengeReady)
                }
                className="h-11 w-32 shrink-0 rounded-xl"
              >
                {smsCountdown > 0 ? `${smsCountdown}s 后重试` : sendingSms ? '发送中...' : '发送验证码'}
              </Button>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 pt-0.5 text-xs">
          <label htmlFor="rememberMe" className="flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
            <input
              id="rememberMe"
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              {...register('rememberMe')}
            />
            <span>保持登录 7 天</span>
          </label>
          <a href="/forgot-password" className="font-medium text-primary hover:underline">忘记密码？</a>
        </div>
        <HumanChallenge
          ref={challengeRef}
          action={challengeAction}
          provider={challengeProvider}
          turnstileSiteKey={challengeConfig.turnstileSiteKey}
          onStatusChange={setChallengeReady}
        />
        <Button
          type="submit"
          className="h-11 w-full rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#2563eb] text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition-all hover:opacity-95 disabled:opacity-60"
          disabled={loading || (challengeProvider !== 'disabled' && !challengeReady)}
        >
          {loading ? '登录中...' : loginMode === 'sms' ? '验证码登录' : '立即登录'}
        </Button>
      </form>
    </AuthFluidShell>
  );
}
