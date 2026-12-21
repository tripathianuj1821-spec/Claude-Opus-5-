import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SUBSCRIPTION,
  activateSubscription,
  addUsedTokens,
  estimateConversationTokens,
  estimateTokens,
  evaluatePromoCode,
  formatInr,
  formatTokenCount,
  getRemainingTokens,
  hasTokenQuota,
  isBrandUnlocked,
  validatePaymentRef,
} from './subscription';

test('default free state locks all models and has zero token quota', () => {
  assert.equal(isBrandUnlocked(DEFAULT_SUBSCRIPTION, 'Claude Opus 5'), false);
  assert.equal(isBrandUnlocked(DEFAULT_SUBSCRIPTION, 'Fable 5'), false);
  assert.equal(isBrandUnlocked(DEFAULT_SUBSCRIPTION, 'Astra 6.3'), false);
  assert.equal(getRemainingTokens(DEFAULT_SUBSCRIPTION), 0);
  assert.equal(hasTokenQuota(DEFAULT_SUBSCRIPTION), false);
});

test('CLAUDEDEV promo drops Basic ₹699 plan to ₹2 and rejects other plans', () => {
  const basicOk = evaluatePromoCode('basic', 'claudedev');
  assert.equal(basicOk.valid, true);
  assert.equal(basicOk.finalPriceInr, 2);
  assert.equal(basicOk.discountInr, 697);

  const plusRejected = evaluatePromoCode('plus', 'CLAUDEDEV');
  assert.equal(plusRejected.valid, false);
  assert.equal(plusRejected.finalPriceInr, 1799);

  const invalidCode = evaluatePromoCode('basic', 'WRONGCODE');
  assert.equal(invalidCode.valid, false);
  assert.equal(invalidCode.finalPriceInr, 699);
});

test('basic unlocks Opus 5 (100M), plus unlocks Opus 5 + Fable 5 (200M), annual unlocks all unlimited', () => {
  const now = 1_000_000;
  const basic = activateSubscription('basic', 'CLAUDEDEV', 'UTR123456789', now);
  assert.equal(basic.amountPaidInr, 2);
  assert.equal(basic.promoCodeUsed, 'CLAUDEDEV');
  assert.equal(isBrandUnlocked(basic, 'Claude Opus 5', now), true);
  assert.equal(isBrandUnlocked(basic, 'Fable 5', now), false);
  assert.equal(isBrandUnlocked(basic, 'Astra 6.3', now), false);
  assert.equal(getRemainingTokens(basic, now), 100_000_000);

  const plus = activateSubscription('plus', '', 'UTR223456789', now);
  assert.equal(plus.amountPaidInr, 1799);
  assert.equal(isBrandUnlocked(plus, 'Claude Opus 5', now), true);
  assert.equal(isBrandUnlocked(plus, 'Fable 5', now), true);
  assert.equal(isBrandUnlocked(plus, 'Astra 6.3', now), false);
  assert.equal(getRemainingTokens(plus, now), 200_000_000);

  const annual = activateSubscription('annual', '', 'UTR323456789', now);
  assert.equal(annual.amountPaidInr, 3999);
  assert.equal(isBrandUnlocked(annual, 'Claude Opus 5', now), true);
  assert.equal(isBrandUnlocked(annual, 'Fable 5', now), true);
  assert.equal(isBrandUnlocked(annual, 'Astra 6.3', now), true);
  assert.equal(getRemainingTokens(annual, now), null);
  assert.equal(hasTokenQuota(annual, now), true);
});

test('expired subscriptions re-lock models automatically', () => {
  const now = 1_000_000;
  const basic = activateSubscription('basic', '', 'UTR123456789', now);
  const afterMonth = now + 31 * 86_400_000;
  assert.equal(isBrandUnlocked(basic, 'Claude Opus 5', afterMonth), false);
  assert.equal(hasTokenQuota(basic, afterMonth), false);
});

test('token accounting and payment reference validation work accurately', () => {
  const now = 1_000_000;
  let state = activateSubscription('basic', '', 'UTR123456789', now);
  const est = estimateTokens('Hello world from AI Studio');
  assert.ok(est > 0);
  state = addUsedTokens(state, 100_000_000);
  assert.equal(getRemainingTokens(state, now), 0);
  assert.equal(hasTokenQuota(state, now), false);

  assert.equal(validatePaymentRef('12345').valid, false);
  assert.equal(validatePaymentRef('4312 5678 9012').valid, true);
  assert.equal(formatTokenCount(100_000_000), '100M');
  assert.equal(formatTokenCount(null), 'Unlimited');
  assert.equal(formatInr(3999), '₹3,999');

  const convTokens = estimateConversationTokens(
    'You are helpful.',
    [{ content: 'First message' }, { content: 'Second message' }],
    'Here is the complete reply.'
  );
  assert.ok(convTokens > estimateTokens('Second message') + estimateTokens('Here is the complete reply.'));

  const basic = activateSubscription('basic', '', 'UTR123456789', now);
  const afterChat = addUsedTokens(basic, convTokens);
  assert.equal(afterChat.tokensUsed, convTokens);
  assert.equal(getRemainingTokens(afterChat, now), 100_000_000 - convTokens);
});
