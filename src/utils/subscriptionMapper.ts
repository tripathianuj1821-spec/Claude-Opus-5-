import { DEFAULT_SUBSCRIPTION, type SubscriptionPlanId, type SubscriptionState } from './subscription';

export interface FirestoreSubscriptionPayload {
  uid: string;
  planId: SubscriptionPlanId;
  startedAtMs: number;
  expiresAtMs: number;
  tokensUsed: number;
  tokenLimit: number;
  promoCodeUsed: string;
  amountPaidInr: number;
  paymentRef: string;
}

const VALID_PLAN_IDS: ReadonlySet<string> = new Set(['free', 'basic', 'plus', 'annual']);
const MAX_TOKENS = 1_000_000_000_000;

export function sanitizeHttpsPhotoUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.slice(0, 500);
}

export function sanitizeDisplayName(name: string | null | undefined): string {
  if (!name) return '';
  return name.trim().slice(0, 120);
}

/**
 * Maps client SubscriptionState into the exact typed payload enforced by
 * firebase-blueprint.json and firestore.rules (no nulls, strict plan invariants).
 */
export function mapSubscriptionToFirestore(
  uid: string,
  sub: SubscriptionState
): FirestoreSubscriptionPayload {
  const safeTokensUsed = Math.max(0, Math.min(MAX_TOKENS, Math.round(sub.tokensUsed || 0)));
  const safePaymentRef = (sub.paymentRef ?? '').trim().slice(0, 64);

  if (sub.planId === 'basic') {
    const usedPromo = sub.promoCodeUsed?.trim().toUpperCase() === 'CLAUDEDEV';
    return {
      uid,
      planId: 'basic',
      startedAtMs: sub.startedAt && sub.startedAt > 0 ? Math.round(sub.startedAt) : Date.now(),
      expiresAtMs: sub.expiresAt && sub.expiresAt > 0 ? Math.round(sub.expiresAt) : Date.now() + 30 * 86_400_000,
      tokensUsed: safeTokensUsed,
      tokenLimit: 100_000_000,
      promoCodeUsed: usedPromo ? 'CLAUDEDEV' : '',
      amountPaidInr: usedPromo ? 2 : 699,
      paymentRef: safePaymentRef,
    };
  }

  if (sub.planId === 'plus') {
    return {
      uid,
      planId: 'plus',
      startedAtMs: sub.startedAt && sub.startedAt > 0 ? Math.round(sub.startedAt) : Date.now(),
      expiresAtMs: sub.expiresAt && sub.expiresAt > 0 ? Math.round(sub.expiresAt) : Date.now() + 30 * 86_400_000,
      tokensUsed: safeTokensUsed,
      tokenLimit: 200_000_000,
      promoCodeUsed: '',
      amountPaidInr: 1799,
      paymentRef: safePaymentRef,
    };
  }

  if (sub.planId === 'annual') {
    return {
      uid,
      planId: 'annual',
      startedAtMs: sub.startedAt && sub.startedAt > 0 ? Math.round(sub.startedAt) : Date.now(),
      expiresAtMs: sub.expiresAt && sub.expiresAt > 0 ? Math.round(sub.expiresAt) : Date.now() + 365 * 86_400_000,
      tokensUsed: safeTokensUsed,
      tokenLimit: -1,
      promoCodeUsed: '',
      amountPaidInr: 3999,
      paymentRef: safePaymentRef,
    };
  }

  return {
    uid,
    planId: 'free',
    startedAtMs: 0,
    expiresAtMs: 0,
    tokensUsed: 0,
    tokenLimit: 0,
    promoCodeUsed: '',
    amountPaidInr: 0,
    paymentRef: '',
  };
}

/**
 * Maps a Firestore UserSubscription document back into client SubscriptionState.
 */
export function mapFirestoreToSubscription(
  data: Record<string, unknown> | undefined
): SubscriptionState {
  if (!data) return { ...DEFAULT_SUBSCRIPTION };

  const rawPlan = typeof data.planId === 'string' && VALID_PLAN_IDS.has(data.planId)
    ? (data.planId as SubscriptionPlanId)
    : 'free';

  if (rawPlan === 'free') {
    return { ...DEFAULT_SUBSCRIPTION };
  }

  const startedAtMs = typeof data.startedAtMs === 'number' && data.startedAtMs > 0 ? data.startedAtMs : null;
  const expiresAtMs = typeof data.expiresAtMs === 'number' && data.expiresAtMs > 0 ? data.expiresAtMs : null;
  const tokensUsed = typeof data.tokensUsed === 'number' && data.tokensUsed >= 0 ? Math.round(data.tokensUsed) : 0;
  const tokenLimit = typeof data.tokenLimit === 'number' ? (data.tokenLimit === -1 ? null : data.tokenLimit) : 0;
  const promoCodeUsed = typeof data.promoCodeUsed === 'string' && data.promoCodeUsed.trim() ? data.promoCodeUsed.trim() : null;
  const amountPaidInr = typeof data.amountPaidInr === 'number' && data.amountPaidInr >= 0 ? Math.round(data.amountPaidInr) : 0;
  const paymentRef = typeof data.paymentRef === 'string' && data.paymentRef.trim() ? data.paymentRef.trim() : null;

  return {
    planId: rawPlan,
    startedAt: startedAtMs,
    expiresAt: expiresAtMs,
    tokensUsed,
    tokenLimit,
    promoCodeUsed,
    amountPaidInr,
    paymentRef,
  };
}
