import type { DisplayBrand } from '../types';

export type SubscriptionPlanId = 'free' | 'basic' | 'plus' | 'annual';

export interface SubscriptionPlan {
  id: Exclude<SubscriptionPlanId, 'free'>;
  name: string;
  priceInr: number;
  interval: 'month' | 'year';
  intervalLabel: string;
  durationDays: number;
  tokenLimit: number | null; // null = unlimited
  tokenLabel: string;
  unlockedBrands: DisplayBrand[];
  allModels: boolean;
  priorityLabel: string;
  summary: string;
  features: string[];
  badge?: string;
}

export interface SubscriptionState {
  planId: SubscriptionPlanId;
  startedAt: number | null;
  expiresAt: number | null;
  tokensUsed: number;
  tokenLimit: number | null;
  promoCodeUsed: string | null;
  amountPaidInr: number;
  paymentRef: string | null;
}

export const PROMO_CODE_CLAUDEDEV = 'CLAUDEDEV';
export const PROMO_QR_ASSET_PATH = '/assets/aistudio/Screenshot_20261218_205342_454d7188.jpg';

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'basic',
    name: 'Basic',
    priceInr: 699,
    interval: 'month',
    intervalLabel: '/ month',
    durationDays: 30,
    tokenLimit: 100_000_000,
    tokenLabel: '100M tokens',
    unlockedBrands: ['Claude Opus 5'],
    allModels: false,
    priorityLabel: 'Standard',
    summary: 'Unlock Claude Opus 5 with 100M monthly tokens.',
    features: [
      'Claude Opus 5 unlocked',
      '100M tokens included',
      'Fast automatic failover routing',
      'Video Studio editing & export',
    ],
  },
  {
    id: 'plus',
    name: 'Plus',
    priceInr: 1799,
    interval: 'month',
    intervalLabel: '/ month',
    durationDays: 30,
    tokenLimit: 200_000_000,
    tokenLabel: '200M tokens',
    unlockedBrands: ['Claude Opus 5', 'Fable 5'],
    allModels: false,
    priorityLabel: 'Priority',
    badge: 'Popular',
    summary: 'Unlock both Claude Opus 5 and Fable 5 with 200M tokens.',
    features: [
      'Claude Opus 5 & Fable 5 unlocked',
      '200M tokens included',
      'Priority high-speed routing',
      'Full Video Studio & AI Edit',
    ],
  },
  {
    id: 'annual',
    name: 'All Access',
    priceInr: 3999,
    interval: 'year',
    intervalLabel: '/ year',
    durationDays: 365,
    tokenLimit: null,
    tokenLabel: 'Unlimited tokens',
    unlockedBrands: ['Claude Opus 5', 'Fable 5', 'Astra 6.3'],
    allModels: true,
    priorityLabel: 'High priority',
    badge: 'Best value',
    summary: 'All models incl. Astra 6.3 with unlimited high-priority usage for a year.',
    features: [
      'Opus 5, Fable 5 & Astra 6.3 unlocked',
      'Unlimited high-priority tokens',
      'Zero monthly renewal hassle',
      'Full Video Studio & AI Edit',
    ],
  },
];

export const DEFAULT_SUBSCRIPTION: SubscriptionState = {
  planId: 'free',
  startedAt: null,
  expiresAt: null,
  tokensUsed: 0,
  tokenLimit: 0,
  promoCodeUsed: null,
  amountPaidInr: 0,
  paymentRef: null,
};

export function getPlanById(
  planId: SubscriptionPlanId
): SubscriptionPlan | null {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId) ?? null;
}

export function isSubscriptionExpired(
  state: SubscriptionState,
  now = Date.now()
): boolean {
  if (state.planId === 'free') return false;
  if (state.expiresAt === null) return false;
  return state.expiresAt <= now;
}

export function getActivePlan(
  state: SubscriptionState,
  now = Date.now()
): SubscriptionPlan | null {
  if (state.planId === 'free' || isSubscriptionExpired(state, now)) return null;
  return getPlanById(state.planId);
}

export function isBrandUnlocked(
  state: SubscriptionState,
  brand: DisplayBrand,
  now = Date.now()
): boolean {
  const plan = getActivePlan(state, now);
  if (!plan) return false;
  if (plan.allModels) return true;
  return plan.unlockedBrands.includes(brand);
}

export function hasAnyUnlockedModel(
  state: SubscriptionState,
  now = Date.now()
): boolean {
  return getActivePlan(state, now) !== null;
}

export function getRequiredPlanForBrand(brand: DisplayBrand): Exclude<SubscriptionPlanId, 'free'> {
  if (brand === 'Astra 6.3') return 'annual';
  if (brand === 'Fable 5') return 'plus';
  return 'basic';
}

export interface PromoEvaluation {
  valid: boolean;
  normalizedCode: string;
  finalPriceInr: number;
  discountInr: number;
  message: string;
}

export function evaluatePromoCode(
  planId: Exclude<SubscriptionPlanId, 'free'>,
  rawCode: string
): PromoEvaluation {
  const plan = getPlanById(planId)!;
  const normalizedCode = rawCode.trim().toUpperCase();

  if (!normalizedCode) {
    return {
      valid: false,
      normalizedCode: '',
      finalPriceInr: plan.priceInr,
      discountInr: 0,
      message: '',
    };
  }

  if (normalizedCode === PROMO_CODE_CLAUDEDEV) {
    if (planId === 'basic') {
      return {
        valid: true,
        normalizedCode,
        finalPriceInr: 2,
        discountInr: Math.max(0, plan.priceInr - 2),
        message: 'Promo applied! Basic plan is now ₹2.',
      };
    }
    return {
      valid: false,
      normalizedCode,
      finalPriceInr: plan.priceInr,
      discountInr: 0,
      message: 'CLAUDEDEV applies only to the ₹699/month Basic plan.',
    };
  }

  return {
    valid: false,
    normalizedCode,
    finalPriceInr: plan.priceInr,
    discountInr: 0,
    message: 'Invalid promo code.',
  };
}

export function validatePaymentRef(rawRef: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = rawRef.trim().replace(/\s+/g, '');
  if (!cleaned) {
    return {
      valid: false,
      cleaned: '',
      error: 'Enter your PhonePe UTR / Transaction ID to activate.',
    };
  }
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Enter a valid Transaction / UTR ID (6–32 letters or numbers).',
    };
  }
  return { valid: true, cleaned };
}

export function activateSubscription(
  planId: Exclude<SubscriptionPlanId, 'free'>,
  rawPromoCode: string,
  paymentRef: string,
  now = Date.now()
): SubscriptionState {
  const plan = getPlanById(planId)!;
  const promo = evaluatePromoCode(planId, rawPromoCode);
  return {
    planId,
    startedAt: now,
    expiresAt: now + plan.durationDays * 86_400_000,
    tokensUsed: 0,
    tokenLimit: plan.tokenLimit,
    promoCodeUsed: promo.valid ? promo.normalizedCode : null,
    amountPaidInr: promo.finalPriceInr,
    paymentRef: paymentRef.trim(),
  };
}

export function estimateTokens(text: string): number {
  const len = text.trim().length;
  if (len === 0) return 0;
  return Math.max(1, Math.ceil(len / 4));
}

export function estimateConversationTokens(
  systemPrompt: string,
  messages: Array<{ content: string }>,
  assistantOutput: string
): number {
  let total = estimateTokens(systemPrompt);
  for (const m of messages) {
    total += estimateTokens(m.content) + 4; // message framing overhead
  }
  total += estimateTokens(assistantOutput);
  return total;
}

export function getRemainingTokens(
  state: SubscriptionState,
  now = Date.now()
): number | null {
  const plan = getActivePlan(state, now);
  if (!plan) return 0;
  if (plan.tokenLimit === null) return null; // unlimited
  return Math.max(0, plan.tokenLimit - state.tokensUsed);
}

export function hasTokenQuota(
  state: SubscriptionState,
  now = Date.now()
): boolean {
  const remaining = getRemainingTokens(state, now);
  return remaining === null || remaining > 0;
}

export function addUsedTokens(
  state: SubscriptionState,
  delta: number
): SubscriptionState {
  if (delta <= 0 || state.planId === 'free') return state;
  return {
    ...state,
    tokensUsed: state.tokensUsed + Math.round(delta),
  };
}

export function formatTokenCount(tokens: number | null): string {
  if (tokens === null) return 'Unlimited';
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return String(tokens);
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}
