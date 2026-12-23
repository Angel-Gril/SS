'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import { registerSchema, type RegisterInput } from 'shared';
import { api, tokenStore } from '@/lib/api';
import { formatAuthNetworkError } from '@/lib/auth-ui';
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
  smsRegisterEnabled: false,
  turnstileEnabled: false,
  turnstileSiteKey: '',
  smsRateLimitSeconds: 60,
};

export default function RegisterPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [sending, setSending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [challengeConfig, setChallengeConfig] = useState<HumanChallengeConfig>(DEFAULT_CHALLENGE_CONFIG);
  const [configStatus, setConfigStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [configAttempt, setConfigAttempt] = useState(0);
  const configBlocked = !IS_LOCAL_RUNTIME && configStatus !== 'ready';
  const [challengeReady, setChallengeReady] = useState(true);
  const [signupTrial, setSignupTrial] = useState<{ enabled: boolean; days: number; tierLabel: string } | null>(null);
  const challengeRef = useRef<HumanChallengeHandle | null>(null);
  const needsSms = challengeConfig.runtimeMode === 'cloud' && challengeConfig.smsRegisterEnabled;
  const challengeProvider = needsSms ? resolveHumanChallengeProvider(challengeConfig) : 'disabled';

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get<HumanChallengeConfig>('/api/auth/challenge-config', { signal })
      .then(({ code, data }) => {
        if (signal.aborted) return;
        if (code !== 1 || !data || typeof data.smsRegisterEnabled !== 'boolean'
          || (!IS_LOCAL_RUNTIME && data.runtimeMode !== 'cloud')) {
          setConfigStatus('error');
          return;
        }
        setChallengeConfig(data);
        setConfigStatus('ready');
      })
      .catch(() => {
        if (!signal.aborted) setConfigStatus('error');
      });
    return () => controller.abort();
  }, [configAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get<{ signupTrial?: { enabled: boolean; days: number; tierLabel: string } }>('/api/auth/public-plans', { signal })
      .then(({ code, data }) => {
        if (!signal.aborted && code === 1 && data?.signupTrial) setSignupTrial(data.signupTrial);
      })
      .catch(() => {
        // 套餐提示为可选信息，不影响注册。
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { legalAccepted: false },
  });

  async function onSendCode() {
    const phone = getValues('phone');
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
      toast({ title: '请先输入有效手机号', variant: 'destructive' });
      return;
    }
    setSending(true);
    try {
      const humanChallengeToken = await challengeRef.current?.getToken();
      if (challengeProvider !== 'disabled' && !humanChallengeToken) {
        toast({ title: '请先完成人机验证', variant: 'destructive' });
        return;
      }

      const res = await api.post<unknown>('/api/auth/sms-code', { phone, humanChallengeToken });
      if (res.code === 1) {
        toast({ title: '验证码已发送' });
        setCountdown(challengeConfig.smsRateLimitSeconds || 60);
        challengeRef.current?.reset();
      } else {
        toast({ title: res.msg || '发送失败', variant: 'destructive' });
        challengeRef.current?.reset();
      }
    } catch (error) {
      toast({ title: formatAuthNetworkError(error), variant: 'destructive' });
      challengeRef.current?.reset();
    } finally {
      setSending(false);
    }
  }

  async function onSubmit(data: RegisterInput) {
    if (configBlocked) return;
    if (needsSms && !data.smsCode) {
      toast({ title: '请输入 6 位验证码', variant: 'destructive' });
      return;
    }

    setLoading(true);
    try {
      const res = await api.post<{ token?: string }>('/api/auth/register', data);
      if (res.code === 1) {
        tokenStore.clear();
        toast({ title: res.msg || '注册成功，欢迎使用松鼠跨境 ERP' });
        router.push('/dashboard');
      } else {
        toast({ title: res.msg || '注册失败', variant: 'destructive' });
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
      title="创建账号"
      subtitle="免费开通松鼠跨境工作台"
      topRight={
        <a href="/login" className="text-xs font-semibold text-primary hover:underline">
          已有账号？登录
        </a>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
        {signupTrial?.enabled && (
          <div className="flex items-center gap-2 rounded-xl border border-blue-200/80 bg-blue-50/80 px-3 py-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>
              新用户注册立赠 <strong>{signupTrial.days} 天{signupTrial.tierLabel}</strong> 全功能免费试用，无需绑卡
            </span>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="phone" className="text-xs font-medium text-slate-600 dark:text-slate-300">手机号</Label>
          <Input
            id="phone"
            placeholder="11 位手机号"
            className="h-10 rounded-xl border-slate-200/90 bg-white/90 text-sm shadow-2xs"
            {...register('phone')}
            autoComplete="tel"
          />
          {errors.phone && <p className="text-xs text-destructive">{errors.phone.message}</p>}
        </div>
        {needsSms && (
          <div className="space-y-1.5">
            <Label htmlFor="smsCode" className="text-xs font-medium text-slate-600 dark:text-slate-300">短信验证码</Label>
            <div className="flex gap-2">
              <Input
                id="smsCode"
                placeholder="6 位验证码"
                className="h-10 rounded-xl border-slate-200/90 bg-white/90 text-sm shadow-2xs"
                inputMode="numeric"
                maxLength={6}
                {...register('smsCode')}
              />
              <Button
                type="button"
                variant="outline"
                onClick={onSendCode}
                disabled={
                  sending
                  || countdown > 0
                  || (challengeProvider !== 'disabled' && !challengeReady)
                }
                className="h-10 w-32 shrink-0 rounded-xl"
              >
                {countdown > 0 ? `${countdown}s 后重试` : sending ? '发送中...' : '发送验证码'}
              </Button>
            </div>
            {errors.smsCode && <p className="text-xs text-destructive">{errors.smsCode.message}</p>}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="nickname" className="text-xs font-medium text-slate-600 dark:text-slate-300">昵称（可选）</Label>
          <Input
            id="nickname"
            placeholder="您的昵称"
            className="h-10 rounded-xl border-slate-200/90 bg-white/90 text-sm shadow-2xs"
            {...register('nickname')}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-xs font-medium text-slate-600 dark:text-slate-300">密码</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="至少 8 位，包含字母和数字"
              className="h-10 rounded-xl border-slate-200/90 bg-white/90 pr-10 text-sm shadow-2xs"
              {...register('password')}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
        <div className="space-y-1.5">
          <label htmlFor="legalAccepted" className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-muted-foreground">
            <input
              id="legalAccepted"
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              {...register('legalAccepted')}
            />
            <span>
              我已阅读并同意
              <a href="/terms" target="_blank" rel="noreferrer" className="mx-1 whitespace-nowrap font-medium text-primary hover:underline">《用户协议》</a>
              <span className="whitespace-nowrap">
                和
                <a href="/privacy" target="_blank" rel="noreferrer" className="ml-1 font-medium text-primary hover:underline">《隐私政策》</a>
              </span>
            </span>
          </label>
          {errors.legalAccepted && <p className="text-xs text-destructive">{errors.legalAccepted.message}</p>}
        </div>
        <HumanChallenge
          ref={challengeRef}
          action="register_sms"
          provider={challengeProvider}
          turnstileSiteKey={challengeConfig.turnstileSiteKey}
          onStatusChange={setChallengeReady}
        />
        {configBlocked && configStatus === 'error' && (
          <div role="alert" className="flex items-center justify-between gap-2 text-sm text-destructive">
            验证码配置加载失败，请重试
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setConfigStatus('loading');
                setConfigAttempt((attempt) => attempt + 1);
              }}
            >
              重试
            </Button>
          </div>
        )}
        <Button
          type="submit"
          className="h-11 w-full rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#2563eb] text-sm font-semibold text-white shadow-md shadow-blue-600/20 hover:opacity-95"
          disabled={loading || configBlocked}
        >
          {loading ? '注册中...' : configBlocked && configStatus === 'loading' ? '正在加载验证码配置…' : '立即注册'}
        </Button>
      </form>
    </AuthFluidShell>
  );
}
