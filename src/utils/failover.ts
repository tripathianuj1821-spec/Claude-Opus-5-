import type { ApiKeyConfig, KeyStatus } from '../types';

export function getEffectiveKeyStatus(key: ApiKeyConfig, now = Date.now()): KeyStatus {
  if (!key.enabled) return 'disabled';
  if (key.status === 'exhausted' && key.exhaustedUntil !== null && key.exhaustedUntil <= now) {
    return 'standby';
  }
  return key.status;
}

export function normalizePriorities(keys: ApiKeyConfig[]): ApiKeyConfig[] {
  return keys.map((key, index) => ({
    ...key,
    priority: index,
  }));
}

export function getCandidateKeys(keys: ApiKeyConfig[], now = Date.now()): ApiKeyConfig[] {
  return [...keys]
    .sort((a, b) => a.priority - b.priority)
    .filter((key) => {
      if (!key.enabled) return false;
      if (!key.apiKey.trim()) return false;
      const status = getEffectiveKeyStatus(key, now);
      return status === 'active' || status === 'standby';
    });
}

export function prioritizePreferredKey(
  candidates: ApiKeyConfig[],
  preferredKeyId: string | null
): ApiKeyConfig[] {
  if (!preferredKeyId) return candidates;
  const idx = candidates.findIndex((k) => k.id === preferredKeyId);
  if (idx <= 0) return candidates;
  const next = [...candidates];
  const [selected] = next.splice(idx, 1);
  next.unshift(selected);
  return next;
}

export function getAllConfiguredEnabledKeys(keys: ApiKeyConfig[]): ApiKeyConfig[] {
  return [...keys]
    .sort((a, b) => a.priority - b.priority)
    .filter((key) => key.enabled && key.apiKey.trim().length > 0);
}

export function markKeyExhausted(
  keys: ApiKeyConfig[],
  id: string,
  reason: string,
  now = Date.now()
): ApiKeyConfig[] {
  return keys.map((key) => {
    if (key.id !== id) return key;
    const cooldownMs = key.cooldownMinutes > 0 ? key.cooldownMinutes * 60_000 : 0;
    return {
      ...key,
      status: 'exhausted',
      exhaustedUntil: cooldownMs > 0 ? now + cooldownMs : null,
      lastError: reason,
      lastTestedAt: now,
      failureCount: key.failureCount + 1,
    };
  });
}

export function markKeyActive(
  keys: ApiKeyConfig[],
  id: string,
  latencyMs?: number | null,
  now = Date.now()
): ApiKeyConfig[] {
  return keys.map((key) => {
    if (key.id !== id) return key;
    return {
      ...key,
      status: 'active',
      exhaustedUntil: null,
      lastError: null,
      lastTestedAt: now,
      lastLatencyMs: latencyMs ?? key.lastLatencyMs,
      failureCount: 0,
    };
  });
}

export function markKeyError(
  keys: ApiKeyConfig[],
  id: string,
  reason: string,
  latencyMs?: number | null,
  now = Date.now()
): ApiKeyConfig[] {
  return keys.map((key) => {
    if (key.id !== id) return key;
    return {
      ...key,
      status: 'error',
      exhaustedUntil: null,
      lastError: reason,
      lastTestedAt: now,
      lastLatencyMs: latencyMs ?? key.lastLatencyMs,
      failureCount: key.failureCount + 1,
    };
  });
}

export function resetKeyCooldown(keys: ApiKeyConfig[], id: string): ApiKeyConfig[] {
  return keys.map((key) => {
    if (key.id !== id) return key;
    return {
      ...key,
      status: key.enabled ? 'standby' : 'disabled',
      exhaustedUntil: null,
      lastError: null,
      failureCount: 0,
    };
  });
}

export function resetAllCooldowns(keys: ApiKeyConfig[]): ApiKeyConfig[] {
  return keys.map((key) => {
    if (key.status !== 'exhausted' && key.status !== 'error') return key;
    return {
      ...key,
      status: key.enabled ? 'standby' : 'disabled',
      exhaustedUntil: null,
      lastError: null,
      failureCount: 0,
    };
  });
}

export function moveKeyPriority(
  keys: ApiKeyConfig[],
  fromIndex: number,
  toIndex: number
): ApiKeyConfig[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= keys.length ||
    toIndex >= keys.length
  ) {
    return keys;
  }
  const next = [...keys];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return normalizePriorities(next);
}

export function maskApiKey(rawKey: string): string {
  const clean = rawKey.trim();
  if (!clean) return 'Not configured';
  if (clean.length <= 10) {
    return `${clean.slice(0, 2)}${'•'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 7)}••••${clean.slice(-4)}`;
}

export function formatCooldownRemaining(
  exhaustedUntil: number | null,
  now = Date.now()
): string {
  if (exhaustedUntil === null) return 'Manual reset';
  const diff = Math.max(0, exhaustedUntil - now);
  if (diff === 0) return 'Ready';
  const totalSec = Math.ceil(diff / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs.toString().padStart(2, '0')}s`;
  return `${secs}s`;
}

export function deriveConversationTitle(firstMessage: string): string {
  const cleaned = firstMessage.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  if (cleaned.length <= 46) return cleaned;
  return `${cleaned.slice(0, 46).trimEnd()}…`;
}

export function isClientExhaustionMessage(status: number, message: string): boolean {
  if (status === 402 || status === 429 || status === 404 || status === 503 || status === 529) {
    return true;
  }
  return /insufficient[_\s-]?quota|quota[_\s-]?exceeded|rate[_\s-]?limit|billing|credit[_\s-]?balance|token[_\s-]?limit|exhausted|resource[_\s-]?exhausted|overloaded|model[_\s-]?not[_\s-]?found|not[_\s-]?available/i.test(
    message
  );
}
