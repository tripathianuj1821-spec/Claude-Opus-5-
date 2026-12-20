import test from 'node:test';
import assert from 'node:assert/strict';
import type { ApiKeyConfig } from '../types';
import {
  deriveConversationTitle,
  formatCooldownRemaining,
  getCandidateKeys,
  getEffectiveKeyStatus,
  isClientExhaustionMessage,
  markKeyActive,
  markKeyExhausted,
  maskApiKey,
  moveKeyPriority,
  prioritizePreferredKey,
  resetKeyCooldown,
} from './failover';

function makeKey(overrides: Partial<ApiKeyConfig>): ApiKeyConfig {
  return {
    id: overrides.id ?? 'k1',
    label: overrides.label ?? 'Key 1',
    slot: overrides.slot ?? 'opus-5.5',
    provider: overrides.provider ?? 'anthropic',
    modelId: overrides.modelId ?? 'claude-opus-5-5',
    baseUrl: overrides.baseUrl ?? 'https://api.anthropic.com',
    apiKey: overrides.apiKey ?? 'sk-ant-test1234567890',
    enabled: overrides.enabled ?? true,
    priority: overrides.priority ?? 0,
    status: overrides.status ?? 'standby',
    cooldownMinutes: overrides.cooldownMinutes ?? 60,
    exhaustedUntil: overrides.exhaustedUntil ?? null,
    lastError: overrides.lastError ?? null,
    lastTestedAt: overrides.lastTestedAt ?? null,
    lastLatencyMs: overrides.lastLatencyMs ?? null,
    failureCount: overrides.failureCount ?? 0,
  };
}

test('getCandidateKeys orders enabled active/standby keys by priority and skips exhausted/disabled', () => {
  const now = 1_000_000;
  const keys = [
    makeKey({ id: 'fable', slot: 'fable-5', priority: 2, status: 'standby' }),
    makeKey({ id: 'exhausted', slot: 'opus-5.5', priority: 0, status: 'exhausted', exhaustedUntil: now + 60_000 }),
    makeKey({ id: 'disabled', slot: 'opus-4.8', priority: 1, enabled: false, status: 'active' }),
    makeKey({ id: 'backup', slot: 'opus-4.8', priority: 1, status: 'active' }),
  ];

  const candidates = getCandidateKeys(keys, now);
  assert.deepEqual(
    candidates.map((k) => k.id),
    ['backup', 'fable']
  );
});

test('exhausted key automatically becomes standby after cooldown expires', () => {
  const now = 1_000_000;
  const keys = [makeKey({ id: 'primary', priority: 0, status: 'active', cooldownMinutes: 5 })];
  const exhausted = markKeyExhausted(keys, 'primary', '429 rate limit', now);

  assert.equal(getEffectiveKeyStatus(exhausted[0], now + 10_000), 'exhausted');
  assert.equal(getCandidateKeys(exhausted, now + 10_000).length, 0);

  const afterCooldown = now + 5 * 60_000 + 1;
  assert.equal(getEffectiveKeyStatus(exhausted[0], afterCooldown), 'standby');
  assert.equal(getCandidateKeys(exhausted, afterCooldown).length, 1);
});

test('markKeyActive and resetKeyCooldown restore exhausted keys', () => {
  const now = 5_000;
  let keys = [makeKey({ id: 'k1', status: 'active' })];
  keys = markKeyExhausted(keys, 'k1', 'insufficient_quota', now);
  assert.equal(keys[0].failureCount, 1);

  keys = resetKeyCooldown(keys, 'k1');
  assert.equal(keys[0].status, 'standby');
  assert.equal(keys[0].exhaustedUntil, null);

  keys = markKeyActive(keys, 'k1', 142, now + 100);
  assert.equal(keys[0].status, 'active');
  assert.equal(keys[0].lastLatencyMs, 142);
  assert.equal(keys[0].failureCount, 0);
});

test('moveKeyPriority reorders keys and normalizes priority indices', () => {
  const keys = [
    makeKey({ id: 'a', priority: 0 }),
    makeKey({ id: 'b', priority: 1 }),
    makeKey({ id: 'c', priority: 2 }),
  ];
  const moved = moveKeyPriority(keys, 2, 0);
  assert.deepEqual(
    moved.map((k) => [k.id, k.priority]),
    [
      ['c', 0],
      ['a', 1],
      ['b', 2],
    ]
  );
});

test('maskApiKey never exposes the full secret', () => {
  const raw = 'sk-ant-api03-supersecretvalue9876';
  const masked = maskApiKey(raw);
  assert.equal(masked.includes('supersecret'), false);
  assert.equal(masked.endsWith('9876'), true);
});

test('formatCooldownRemaining handles manual reset, ready, minutes, and hours', () => {
  assert.equal(formatCooldownRemaining(null, 1000), 'Manual reset');
  assert.equal(formatCooldownRemaining(500, 1000), 'Ready');
  assert.equal(formatCooldownRemaining(1000 + 95_000, 1000), '1m 35s');
  assert.equal(formatCooldownRemaining(1000 + 3_720_000, 1000), '1h 2m');
});

test('deriveConversationTitle and exhaustion detection work accurately', () => {
  assert.equal(deriveConversationTitle('   Hello   world   '), 'Hello world');
  assert.equal(isClientExhaustionMessage(429, 'Too many requests'), true);
  assert.equal(isClientExhaustionMessage(402, 'Payment required'), true);
  assert.equal(isClientExhaustionMessage(400, 'insufficient_quota'), true);
  assert.equal(isClientExhaustionMessage(401, 'Invalid API key'), false);
});

test('prioritizePreferredKey moves selected route first while preserving failover order', () => {
  const keys = [
    makeKey({ id: 'first', priority: 0 }),
    makeKey({ id: 'second', priority: 1 }),
    makeKey({ id: 'third', priority: 2 }),
  ];
  assert.deepEqual(
    prioritizePreferredKey(keys, 'third').map((k) => k.id),
    ['third', 'first', 'second']
  );
  assert.deepEqual(
    prioritizePreferredKey(keys, null).map((k) => k.id),
    ['first', 'second', 'third']
  );
  assert.deepEqual(
    prioritizePreferredKey(keys, 'missing').map((k) => k.id),
    ['first', 'second', 'third']
  );
});
