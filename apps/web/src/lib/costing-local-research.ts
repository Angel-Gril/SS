// M65 阶段 A：本地多平台批量补查调度（纯函数，无 React 依赖，便于 node --test 直接验证）。
// 约束：严格串行、按「距上次调用满 intervalMs」动态等待（不是固定盲等）；遇未登录 / 滑块 / 429 / 502 立即停止并可续跑。
export type LocalResearchPlatform = '1688' | 'taobao' | 'pdd';

export interface LocalResearchItem {
  id: string;
  ozonSku: string;
  ozonImage: string;
  stage: string;
  reviewStatus: string;
  selectedPurchaseCostCny: number | null;
  quoteSource: string;
  /** 通过扩展发起图搜时随请求带上的标题与售价（可选） */
  ozonTitle?: string;
  ozonPriceRub?: number | null;
}

export interface LocalSearchResponse {
  ok?: boolean;
  items?: unknown[];
  error?: string;
  loginRequired?: boolean;
  captchaRequired?: boolean;
}

export interface LocalMainImageResponse {
  ok?: boolean;
  imageUrl?: string;
  error?: string;
  riskCircuitOpen?: boolean;
}

export type LocalResearchStopReason =
  | 'completed'
  | 'login_required'
  | 'captcha_required'
  | 'rate_limited'
  | 'error'
  | 'ozon_risk'
  | 'cancelled'
  | 'no_platform';

export interface LocalResearchOutcome {
  stopped: LocalResearchStopReason;
  platform?: LocalResearchPlatform;
  message?: string;
  searched: number;
  hits: number;
  missed: number;
  skippedMainImage: number;
  cancelled: boolean;
}

export interface LocalResearchDeps {
  items: LocalResearchItem[];
  platforms: LocalResearchPlatform[];
  intervalMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  shouldStop?: () => boolean;
  fetchMainImage: (item: LocalResearchItem) => Promise<LocalMainImageResponse>;
  saveMainImage: (item: LocalResearchItem, imageUrl: string) => Promise<void>;
  searchPlatform: (platform: LocalResearchPlatform, item: LocalResearchItem, imageUrl: string) => Promise<LocalSearchResponse>;
  applyCandidates: (item: LocalResearchItem, candidates: unknown[]) => Promise<void>;
}

/** 只有「未审核、非剪枝、非排队中、且还没有采购价」的条目才需要本地补查。 */
export function isLocalResearchEligible(item: Pick<LocalResearchItem, 'stage' | 'reviewStatus' | 'selectedPurchaseCostCny' | 'quoteSource'>): boolean {
  if (item.reviewStatus !== 'UNREVIEWED') return false;
  if (item.stage === 'PRUNED' || item.stage === 'PENDING') return false;
  if (item.quoteSource === 'manual') return false;
  return !(typeof item.selectedPurchaseCostCny === 'number' && item.selectedPurchaseCostCny > 0);
}

/** 与扩展端 classifyLocalSearchResult 相同的停止规则：未登录 / 滑块 / 429·502 立即停；普通无结果继续下一条。 */
export function classifyLocalSearchOutcome(result: LocalSearchResponse | null | undefined): {
  stop: boolean;
  reason: 'ok' | 'no_result' | 'login_required' | 'captcha_required' | 'rate_limited' | 'error';
  message: string;
} {
  if (!result || typeof result !== 'object') return { stop: true, reason: 'error', message: '本地图搜未返回结果' };
  const error = String(result.error || '');
  if (result.loginRequired) return { stop: true, reason: 'login_required', message: error || '站点未登录' };
  if (result.captchaRequired) return { stop: true, reason: 'captcha_required', message: error || '站点触发安全验证' };
  if (/HTTP\s*(?:429|502)\b/i.test(error)) return { stop: true, reason: 'rate_limited', message: error };
  if (result.ok && Array.isArray(result.items) && result.items.length > 0) return { stop: false, reason: 'ok', message: '' };
  if (!result.ok && /未匹配到|未返回同款|无同款|没有找到|no result/i.test(error)) return { stop: false, reason: 'no_result', message: error };
  return { stop: true, reason: 'error', message: error || '本地图搜失败' };
}

export async function runLocalResearchBatch(deps: LocalResearchDeps): Promise<LocalResearchOutcome> {
  const now = deps.now || (() => Date.now());
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const platforms = Array.from(new Set(deps.platforms));
  const outcome: LocalResearchOutcome = {
    stopped: 'completed',
    searched: 0,
    hits: 0,
    missed: 0,
    skippedMainImage: 0,
    cancelled: false,
  };
  if (!platforms.length) return { ...outcome, stopped: 'no_platform' };

  let lastCallAt = 0;
  const pace = async () => {
    const gap = deps.intervalMs - (now() - lastCallAt);
    if (lastCallAt > 0 && gap > 0) await sleep(gap);
  };
  const cancelled = () => Boolean(deps.shouldStop && deps.shouldStop());

  for (const item of deps.items) {
    if (!isLocalResearchEligible(item)) continue;
    if (cancelled()) {
      outcome.stopped = 'cancelled';
      outcome.cancelled = true;
      return outcome;
    }

    let imageUrl = item.ozonImage;
    if (!/^https?:\/\//i.test(imageUrl)) {
      const fetched = await deps.fetchMainImage(item);
      if (fetched && fetched.riskCircuitOpen) {
        return { ...outcome, stopped: 'ozon_risk', message: String(fetched.error || 'Ozon 风控熔断') };
      }
      if (!fetched || !fetched.ok || !/^https?:\/\//i.test(String(fetched.imageUrl || ''))) {
        outcome.skippedMainImage += 1;
        continue;
      }
      imageUrl = String(fetched.imageUrl);
      await deps.saveMainImage(item, imageUrl);
    }

    const collected: unknown[] = [];
    for (const platform of platforms) {
      if (cancelled()) {
        outcome.stopped = 'cancelled';
        outcome.cancelled = true;
        if (collected.length) await deps.applyCandidates(item, collected);
        return outcome;
      }
      await pace();
      const res = await deps.searchPlatform(platform, item, imageUrl);
      lastCallAt = now();
      outcome.searched += 1;
      const verdict = classifyLocalSearchOutcome(res);
      if (verdict.reason === 'ok') {
        collected.push(...(res.items || []));
        continue;
      }
      if (verdict.stop) {
        // 已经拿到的其它平台结果先落库，再立即停止，不继续后面的平台和条目
        if (collected.length) {
          await deps.applyCandidates(item, collected);
          outcome.hits += 1;
        }
        return { ...outcome, stopped: verdict.reason as LocalResearchStopReason, platform, message: verdict.message };
      }
    }

    if (collected.length) {
      await deps.applyCandidates(item, collected);
      outcome.hits += 1;
    } else {
      outcome.missed += 1;
    }
  }
  return outcome;
}
