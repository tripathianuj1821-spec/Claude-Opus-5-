import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  LockOpen,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import {
  PROMO_QR_ASSET_PATH,
  SUBSCRIPTION_PLANS,
  activateSubscription,
  evaluatePromoCode,
  formatInr,
  formatTokenCount,
  getActivePlan,
  getPlanById,
  getRemainingTokens,
  validatePaymentRef,
  type PromoEvaluation,
  type SubscriptionPlanId,
  type SubscriptionState,
} from '../utils/subscription';

interface UpgradeModalProps {
  open: boolean;
  initialPlanId?: Exclude<SubscriptionPlanId, 'free'> | null;
  subscription: SubscriptionState;
  onClose: () => void;
  onActivate: (nextState: SubscriptionState) => void;
  onResetSubscription: () => void;
}

type ModalStep = 'plans' | 'checkout' | 'success';

export function UpgradeModal({
  open,
  initialPlanId,
  subscription,
  onClose,
  onActivate,
  onResetSubscription,
}: UpgradeModalProps) {
  const [step, setStep] = useState<ModalStep>('plans');
  const [selectedPlanId, setSelectedPlanId] = useState<Exclude<SubscriptionPlanId, 'free'>>('basic');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoEvaluation | null>(null);
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [activatedState, setActivatedState] = useState<SubscriptionState | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep('plans');
    setSelectedPlanId(initialPlanId ?? 'plus');
    setPromoInput('');
    setAppliedPromo(null);
    setPaymentRef('');
    setPaymentError(null);
    setConfirmReset(false);
    setActivatedState(null);
  }, [open, initialPlanId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activePlan = getActivePlan(subscription);
  const remainingTokens = getRemainingTokens(subscription);
  const selectedPlan = getPlanById(selectedPlanId) ?? SUBSCRIPTION_PLANS[0];
  const effectivePromo =
    appliedPromo && appliedPromo.valid
      ? evaluatePromoCode(selectedPlan.id, appliedPromo.normalizedCode)
      : null;
  const finalPriceInr = effectivePromo ? effectivePromo.finalPriceInr : selectedPlan.priceInr;
  const discountInr = effectivePromo ? effectivePromo.discountInr : 0;

  const handleSelectPlan = (planId: Exclude<SubscriptionPlanId, 'free'>) => {
    setSelectedPlanId(planId);
    setPromoInput('');
    setAppliedPromo(null);
    setPaymentRef('');
    setPaymentError(null);
    setStep('checkout');
  };

  const handleApplyPromo = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = promoInput.trim();
    if (!trimmed) {
      setAppliedPromo(null);
      return;
    }
    const result = evaluatePromoCode(selectedPlan.id, trimmed);
    setAppliedPromo(result);
  };

  const handleVerifyPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const refCheck = validatePaymentRef(paymentRef);
    if (!refCheck.valid) {
      setPaymentError(refCheck.error ?? 'Enter a valid Transaction / UTR ID.');
      return;
    }
    setPaymentError(null);
    const promoToUse = effectivePromo?.valid ? effectivePromo.normalizedCode : '';
    const nextState = activateSubscription(selectedPlan.id, promoToUse, refCheck.cleaned);
    setActivatedState(nextState);
    onActivate(nextState);
    setStep('success');
  };

  const activatedPlan = activatedState ? getPlanById(activatedState.planId) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/55 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-modal-title"
        className="w-full max-w-[920px] max-h-[92vh] overflow-y-auto rounded-2xl border border-[#E0DDD5] dark:border-[#32302C] bg-[#F9F9F8] dark:bg-[#191918] text-[#1A1918] dark:text-[#F2EFE9] shadow-[0_24px_64px_rgba(0,0,0,0.32)] animate-modal-in"
      >
        {/* Top Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 sm:px-7 py-4 border-b border-[#E4E2DB] dark:border-[#2A2926] bg-[#F9F9F8]/95 dark:bg-[#191918]/95 backdrop-blur-sm">
          <div className="flex items-center gap-3 min-w-0">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => setStep('plans')}
                aria-label="Back to plans"
                className="p-1.5 -ml-1.5 rounded-lg text-[#5F5B54] dark:text-[#A6A198] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <div className="min-w-0">
              <h2
                id="upgrade-modal-title"
                className="font-serif text-[22px] sm:text-[24px] leading-tight tracking-tight text-[#1A1918] dark:text-[#F4F1EB] truncate"
              >
                {step === 'plans'
                  ? 'Upgrade your plan'
                  : step === 'checkout'
                    ? `Complete ${selectedPlan.name} upgrade`
                    : 'Subscription active'}
              </h2>
              <p className="text-[12.5px] text-[#6B665E] dark:text-[#969188] mt-0.5">
                {step === 'plans'
                  ? 'Choose a token tier to unlock Claude Opus 5, Fable 5, or All Access incl. Astra 6.3.'
                  : step === 'checkout'
                    ? 'Scan the PhonePe QR code below and enter your Transaction / UTR ID.'
                    : 'Your models and token balance are now ready to use.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="p-2 -mr-1 rounded-lg text-[#5F5B54] dark:text-[#9C978E] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-7">
          {step === 'plans' && (
            <div className="space-y-6">
              {/* Active Plan Status Strip */}
              {activePlan && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 rounded-xl border border-[#C8DEC9] dark:border-[#2C4A35] bg-[#EFF7F0] dark:bg-[#19281E]">
                  <div className="text-[13px] text-[#1D4029] dark:text-[#CDE6D4] space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-semibold">Current plan: {activePlan.name}</span>
                      {subscription.expiresAt && (
                        <>
                          <span className="opacity-65">·</span>
                          <span className="text-[12px] opacity-85">
                            Valid until{' '}
                            {new Date(subscription.expiresAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[12px] tabular-nums">
                      <span>{subscription.tokensUsed.toLocaleString('en-IN')} used</span>
                      <span className="opacity-60">·</span>
                      <span>
                        {remainingTokens === null
                          ? 'Unlimited remaining'
                          : `${remainingTokens.toLocaleString('en-IN')} / ${formatTokenCount(activePlan.tokenLimit)} left`}
                      </span>
                    </div>
                  </div>

                  {confirmReset ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] text-[#5B3022] dark:text-[#F0AEA0]">
                        Lock models again?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onResetSubscription();
                          setConfirmReset(false);
                        }}
                        className="px-2.5 py-1 rounded-md text-[12px] font-medium bg-[#A63520] text-white hover:bg-[#8D2B19] cursor-pointer"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="px-2 py-1 rounded-md text-[12px] text-[#5F5B54] dark:text-[#BDB8AE] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="text-[12px] font-medium text-[#3C5A46] dark:text-[#A4CEB0] underline underline-offset-2 hover:opacity-80 cursor-pointer self-start sm:self-auto shrink-0"
                    >
                      Reset plan
                    </button>
                  )}
                </div>
              )}

              {/* 3 Plan Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                {SUBSCRIPTION_PLANS.map((plan) => {
                  const isCurrent = activePlan?.id === plan.id;
                  const isSuggested = !activePlan && initialPlanId === plan.id;
                  const isAnnual = plan.id === 'annual';
                  const isPlus = plan.id === 'plus';

                  return (
                    <section
                      key={plan.id}
                      aria-label={`${plan.name} plan`}
                      className={`flex flex-col rounded-2xl p-5 border transition-colors bg-[#FFFFFF] dark:bg-[#1E1E1C] ${
                        isCurrent
                          ? 'border-[#2F6A4A] dark:border-[#5CA37A]'
                          : isSuggested || isPlus
                            ? 'border-[#A84A2C] dark:border-[#D47B5B]'
                            : 'border-[#E0DDD5] dark:border-[#2F2E2A]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <div>
                          <h3 className="text-[16px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F4F1EB]">
                            {plan.name}
                          </h3>
                          <p className="text-[12px] text-[#706B63] dark:text-[#8E8980] mt-0.5">
                            {plan.priorityLabel} access
                          </p>
                        </div>
                        {isCurrent ? (
                          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2F6A4A] dark:text-[#86C49E] shrink-0">
                            Active
                          </span>
                        ) : plan.badge ? (
                          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#A84A2C] dark:text-[#E28F70] shrink-0">
                            {plan.badge}
                          </span>
                        ) : null}
                      </div>

                      <div className="mb-1 flex items-baseline gap-1.5">
                        <span className="text-[32px] font-semibold tracking-tight tabular-nums text-[#1A1918] dark:text-[#F4F1EB]">
                          {formatInr(plan.priceInr)}
                        </span>
                        <span className="text-[13px] text-[#706B63] dark:text-[#8E8980]">
                          {plan.intervalLabel}
                        </span>
                      </div>

                      <div className="pb-4 mb-4 border-b border-[#ECEAE3] dark:border-[#2C2B27]">
                        <div className="text-[13.5px] font-medium text-[#A84A2C] dark:text-[#E28F70] tabular-nums">
                          {plan.tokenLabel}
                        </div>
                        <p className="text-[12.5px] leading-[1.45] text-[#66625A] dark:text-[#969188] mt-1">
                          {plan.summary}
                        </p>
                      </div>

                      <ul className="space-y-2.5 flex-1 mb-5">
                        {plan.features.map((feature) => (
                          <li
                            key={feature}
                            className="flex items-start gap-2 text-[13px] text-[#35322D] dark:text-[#D5D0C6]"
                          >
                            <Check
                              className="w-4 h-4 text-[#A84A2C] dark:text-[#D47B5B] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-auto space-y-2">
                        <button
                          type="button"
                          onClick={() => handleSelectPlan(plan.id)}
                          className={`w-full py-2.5 px-4 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                            isPlus || isAnnual || isSuggested
                              ? 'bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918]'
                              : 'bg-[#ECEAE3] hover:bg-[#E1DED6] dark:bg-[#2B2A26] dark:hover:bg-[#35342F] text-[#1A1918] dark:text-[#F2EFE9]'
                          }`}
                        >
                          {isCurrent ? `Renew ${plan.name}` : `Choose ${plan.name}`}
                        </button>
                        <p className="text-[11px] text-center text-[#78736B] dark:text-[#868077] min-h-[16px]">
                          {plan.id === 'basic'
                            ? 'Promo code supported at checkout'
                            : plan.id === 'annual'
                              ? 'Billed once per year · Unlimited high usage'
                              : 'Instant unlock after UPI verification'}
                        </p>
                      </div>
                    </section>
                  );
                })}
              </div>

              {/* Token tier summary strip */}
              <div className="grid grid-cols-3 gap-3 pt-1 text-center border-t border-[#E4E2DB] dark:border-[#2A2926]">
                <div className="pt-4">
                  <div className="font-mono text-[14px] font-semibold tabular-nums text-[#1A1918] dark:text-[#F2EFE9]">
                    100M
                  </div>
                  <div className="text-[11.5px] text-[#706B63] dark:text-[#8E8980]">
                    Basic · Opus 5
                  </div>
                </div>
                <div className="pt-4 border-x border-[#E4E2DB] dark:border-[#2A2926]">
                  <div className="font-mono text-[14px] font-semibold tabular-nums text-[#1A1918] dark:text-[#F2EFE9]">
                    200M
                  </div>
                  <div className="text-[11.5px] text-[#706B63] dark:text-[#8E8980]">
                    Plus · Opus 5 + Fable 5
                  </div>
                </div>
                <div className="pt-4">
                  <div className="font-mono text-[14px] font-semibold tabular-nums text-[#1A1918] dark:text-[#F2EFE9]">
                    Unlimited
                  </div>
                  <div className="text-[11.5px] text-[#706B63] dark:text-[#8E8980]">
                    Annual · Incl. Astra 6.3
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 'checkout' && (
            <div className="grid grid-cols-1 md:grid-cols-[1fr_276px] gap-6 items-start">
              {/* Left: Order Summary, Promo Code, UTR Form */}
              <div className="space-y-5">
                <div className="p-4 sm:p-5 rounded-2xl border border-[#E0DDD5] dark:border-[#2F2E2A] bg-[#FFFFFF] dark:bg-[#1E1E1C] space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-[#706B63] dark:text-[#8E8980]">
                        Selected plan
                      </div>
                      <h3 className="text-[19px] font-semibold text-[#1A1918] dark:text-[#F4F1EB] mt-0.5">
                        {selectedPlan.name} · {selectedPlan.tokenLabel}
                      </h3>
                      <p className="text-[12.5px] text-[#66625A] dark:text-[#969188] mt-1">
                        Unlocks{' '}
                        {selectedPlan.allModels
                          ? 'all models & unlimited high-priority usage'
                          : selectedPlan.unlockedBrands.join(' + ')}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      {discountInr > 0 && (
                        <div className="text-[13px] line-through text-[#8A847B] dark:text-[#78736A] tabular-nums">
                          {formatInr(selectedPlan.priceInr)}
                        </div>
                      )}
                      <div className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[#1A1918] dark:text-[#F4F1EB]">
                        {formatInr(finalPriceInr)}
                      </div>
                      <div className="text-[11.5px] text-[#706B63] dark:text-[#8E8980] mt-1">
                        {discountInr > 0 ? 'promo applied' : selectedPlan.intervalLabel}
                      </div>
                    </div>
                  </div>

                  {/* Promo Code Input */}
                  <div className="pt-4 border-t border-[#ECEAE3] dark:border-[#2C2B27]">
                    <label
                      htmlFor="promo-code-input"
                      className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#3F3C37] dark:text-[#D5D0C6] mb-2"
                    >
                      <Tag className="w-3.5 h-3.5 text-[#A84A2C] dark:text-[#D47B5B]" aria-hidden="true" />
                      <span>Promo code</span>
                    </label>
                    <form onSubmit={handleApplyPromo} className="flex gap-2">
                      <input
                        id="promo-code-input"
                        type="text"
                        value={promoInput}
                        onChange={(e) => {
                          setPromoInput(e.target.value);
                          if (appliedPromo && e.target.value.trim().toUpperCase() !== appliedPromo.normalizedCode) {
                            setAppliedPromo(null);
                          }
                        }}
                        placeholder="Enter promo code"
                        autoComplete="off"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[#D8D5CC] dark:border-[#393732] bg-[#FAF9F6] dark:bg-[#171715] text-[13.5px] uppercase tracking-[0.04em] text-[#1A1918] dark:text-[#F2EFE9] placeholder:normal-case placeholder:tracking-normal placeholder:text-[#8A847B] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg text-[13px] font-medium bg-[#ECEAE3] hover:bg-[#E1DED6] dark:bg-[#2B2A26] dark:hover:bg-[#35342F] text-[#1A1918] dark:text-[#F2EFE9] transition-colors shrink-0 cursor-pointer"
                      >
                        Apply
                      </button>
                    </form>
                    {appliedPromo && appliedPromo.message && (
                      <p
                        role="status"
                        className={`mt-2 text-[12.5px] font-medium ${
                          appliedPromo.valid
                            ? 'text-[#24633E] dark:text-[#84C99E]'
                            : 'text-[#A63520] dark:text-[#F09A89]'
                        }`}
                      >
                        {appliedPromo.message}
                      </p>
                    )}
                  </div>
                </div>

                {/* UTR Verification Form */}
                <form
                  onSubmit={handleVerifyPayment}
                  className="p-4 sm:p-5 rounded-2xl border border-[#E0DDD5] dark:border-[#2F2E2A] bg-[#FFFFFF] dark:bg-[#1E1E1C] space-y-4"
                >
                  <div>
                    <label
                      htmlFor="upi-utr-input"
                      className="block text-[13px] font-medium text-[#1A1918] dark:text-[#F2EFE9] mb-1"
                    >
                      PhonePe UTR / Transaction ID
                    </label>
                    <p className="text-[12px] text-[#706B63] dark:text-[#8E8980] mb-2.5">
                      After paying{' '}
                      <strong className="font-semibold text-[#1A1918] dark:text-[#F2EFE9] tabular-nums">
                        {formatInr(finalPriceInr)}
                      </strong>{' '}
                      on PhonePe, paste the 12-digit UTR or Transaction ID shown on your receipt.
                    </p>
                    <input
                      id="upi-utr-input"
                      type="text"
                      value={paymentRef}
                      onChange={(e) => {
                        setPaymentRef(e.target.value);
                        if (paymentError) setPaymentError(null);
                      }}
                      placeholder="e.g. 431256789012"
                      autoComplete="off"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8D5CC] dark:border-[#393732] bg-[#FAF9F6] dark:bg-[#171715] font-mono text-[13.5px] text-[#1A1918] dark:text-[#F2EFE9] placeholder:font-sans placeholder:text-[#8A847B] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                    />
                    {paymentError && (
                      <p role="alert" className="mt-2 text-[12.5px] text-[#A63520] dark:text-[#F09A89]">
                        {paymentError}
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[14px] font-medium transition-colors cursor-pointer"
                  >
                    <LockOpen className="w-4 h-4" aria-hidden="true" />
                    <span>Verify &amp; Unlock · {formatInr(finalPriceInr)}</span>
                  </button>

                  <p className="flex items-start gap-2 text-[11.5px] leading-[1.45] text-[#78736B] dark:text-[#868077]">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-80" aria-hidden="true" />
                    <span>
                      Payment confirmation and token balance are saved locally in this browser once you enter your PhonePe UTR / Transaction ID.
                    </span>
                  </p>
                </form>
              </div>

              {/* Right: Cleanly Cropped PhonePe QR Code */}
              <div className="p-4 rounded-2xl border border-[#E0DDD5] dark:border-[#2F2E2A] bg-[#FFFFFF] dark:bg-[#1E1E1C] flex flex-col items-center text-center">
                <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#706B63] dark:text-[#969188] mb-3">
                  Scan &amp; Pay via PhonePe
                </div>

                <div className="relative w-[228px] h-[228px] rounded-xl overflow-hidden bg-[#1D1D1B] border border-[#E4E2DB] dark:border-[#3A3834] shadow-sm">
                  <img
                    src={PROMO_QR_ASSET_PATH}
                    alt="PhonePe UPI QR code"
                    className="absolute left-1/2 top-1/2 w-[166%] h-auto max-w-none -translate-x-1/2 -translate-y-[39.3%] select-none pointer-events-none"
                  />
                </div>

                <div className="mt-3.5 text-[22px] font-semibold tracking-tight tabular-nums text-[#1A1918] dark:text-[#F4F1EB]">
                  Pay {formatInr(finalPriceInr)}
                </div>

                <p className="mt-2 text-[11.5px] text-[#78736B] dark:text-[#868077] whitespace-nowrap">
                  PhonePe, GPay, Paytm &amp; any UPI app
                </p>
              </div>
            </div>
          )}

          {step === 'success' && activatedPlan && activatedState && (
            <div className="max-w-[460px] mx-auto py-6 text-center space-y-5">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#E6F4EC] dark:bg-[#1E3526] text-[#24633E] dark:text-[#84C99E] flex items-center justify-center">
                <Check className="w-6 h-6" strokeWidth={2.4} aria-hidden="true" />
              </div>

              <div>
                <h3 className="font-serif text-[26px] text-[#1A1918] dark:text-[#F4F1EB]">
                  {activatedPlan.name} unlocked
                </h3>
                <p className="text-[14px] text-[#66625A] dark:text-[#969188] mt-1.5">
                  You paid{' '}
                  <strong className="text-[#1A1918] dark:text-[#F4F1EB] tabular-nums">
                    {formatInr(activatedState.amountPaidInr)}
                  </strong>
                  {activatedState.promoCodeUsed
                    ? ` using promo ${activatedState.promoCodeUsed}`
                    : ''}
                  . Your models are now ready.
                </p>
              </div>

              <div className="rounded-xl border border-[#E0DDD5] dark:border-[#2F2E2A] bg-[#FFFFFF] dark:bg-[#1E1E1C] p-4 text-left space-y-2.5 text-[13px]">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#706B63] dark:text-[#8E8980]">Unlocked models</span>
                  <span className="font-medium text-[#1A1918] dark:text-[#F2EFE9]">
                    {activatedPlan.allModels
                      ? 'All models'
                      : activatedPlan.unlockedBrands.join(' + ')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#706B63] dark:text-[#8E8980]">Token balance</span>
                  <span className="font-mono font-medium tabular-nums text-[#1A1918] dark:text-[#F2EFE9]">
                    {activatedPlan.tokenLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#706B63] dark:text-[#8E8980]">UTR Reference</span>
                  <span className="font-mono text-[12px] text-[#1A1918] dark:text-[#F2EFE9] truncate max-w-[200px]">
                    {activatedState.paymentRef}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[14px] font-medium transition-colors cursor-pointer"
              >
                Start chatting
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
