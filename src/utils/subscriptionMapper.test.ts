import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SUBSCRIPTION, type SubscriptionState } from './subscription';
import {
  mapFirestoreToSubscription,
  mapSubscriptionToFirestore,
  sanitizeDisplayName,
  sanitizeHttpsPhotoUrl,
} from './subscriptionMapper';

describe('subscriptionMapper', () => {
  it('sanitizes photoURL to HTTPS only and enforces length bounds', () => {
    assert.equal(sanitizeHttpsPhotoUrl('https://lh3.googleusercontent.com/a/abc'), 'https://lh3.googleusercontent.com/a/abc');
    assert.equal(sanitizeHttpsPhotoUrl('http://insecure.example.com/a.png'), '');
    assert.equal(sanitizeHttpsPhotoUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeHttpsPhotoUrl(null), '');
    assert.equal(sanitizeDisplayName('  Aarav  '), 'Aarav');
    assert.equal(sanitizeDisplayName('x'.repeat(200)).length, 120);
  });

  it('maps free plan with exact Firestore rule invariants', () => {
    const out = mapSubscriptionToFirestore('uid_123', DEFAULT_SUBSCRIPTION);
    assert.deepEqual(out, {
      uid: 'uid_123',
      planId: 'free',
      startedAtMs: 0,
      expiresAtMs: 0,
      tokensUsed: 0,
      tokenLimit: 0,
      promoCodeUsed: '',
      amountPaidInr: 0,
      paymentRef: '',
    });
  });

  it('maps basic plan with CLAUDEDEV promo to ₹2 and 100M cap', () => {
    const sub: SubscriptionState = {
      planId: 'basic',
      startedAt: 1000,
      expiresAt: 2000,
      tokensUsed: 12450.7,
      tokenLimit: 100_000_000,
      promoCodeUsed: 'claudedev',
      amountPaidInr: 2,
      paymentRef: 'UTR123456',
    };
    const out = mapSubscriptionToFirestore('uid_abc', sub);
    assert.equal(out.promoCodeUsed, 'CLAUDEDEV');
    assert.equal(out.amountPaidInr, 2);
    assert.equal(out.tokenLimit, 100_000_000);
    assert.equal(out.tokensUsed, 12451);

    const roundTrip = mapFirestoreToSubscription(out as unknown as Record<string, unknown>);
    assert.equal(roundTrip.planId, 'basic');
    assert.equal(roundTrip.promoCodeUsed, 'CLAUDEDEV');
    assert.equal(roundTrip.amountPaidInr, 2);
    assert.equal(roundTrip.paymentRef, 'UTR123456');
  });

  it('maps annual unlimited plan using -1 sentinel and restores null', () => {
    const sub: SubscriptionState = {
      planId: 'annual',
      startedAt: 5000,
      expiresAt: 9000,
      tokensUsed: 987654,
      tokenLimit: null,
      promoCodeUsed: 'CLAUDEDEV', // ignored for annual
      amountPaidInr: 1, // normalized to 3999
      paymentRef: 'REF999999',
    };
    const out = mapSubscriptionToFirestore('uid_yr', sub);
    assert.equal(out.tokenLimit, -1);
    assert.equal(out.amountPaidInr, 3999);
    assert.equal(out.promoCodeUsed, '');

    const roundTrip = mapFirestoreToSubscription(out as unknown as Record<string, unknown>);
    assert.equal(roundTrip.planId, 'annual');
    assert.equal(roundTrip.tokenLimit, null);
    assert.equal(roundTrip.promoCodeUsed, null);
  });

  it('maps plus plan with 200M cap and ₹1799', () => {
    const out = mapSubscriptionToFirestore('uid_plus', {
      planId: 'plus',
      startedAt: 100,
      expiresAt: 200,
      tokensUsed: 500,
      tokenLimit: 200_000_000,
      promoCodeUsed: null,
      amountPaidInr: 1799,
      paymentRef: 'UTRPLUS01',
    });
    assert.equal(out.planId, 'plus');
    assert.equal(out.tokenLimit, 200_000_000);
    assert.equal(out.amountPaidInr, 1799);
  });
});
