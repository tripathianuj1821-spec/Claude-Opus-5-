import {
  PERSONA_PRESETS,
  PUBLIC_MODEL_NAME,
  type ApiKeyConfig,
  type Conversation,
  type DisplayBrand,
  type PersonaConfig,
  type ThemeMode,
  type WorkspaceMode,
} from '../types';

import {
  DEFAULT_SUBSCRIPTION,
  type SubscriptionState,
} from './subscription';
import {
  DEFAULT_EFFORT_LEVEL,
  isValidEffortLevel,
  type EffortLevel,
} from './effort';
import { sanitizeConversationsForStorage } from './mediaGen';

const STORAGE_KEYS = {
  apiKeys: 'opus5_workspace_api_keys_v1',
  conversations: 'opus5_workspace_conversations_v1',
  activeConversationId: 'opus5_workspace_active_chat_v1',
  persona: 'opus5_workspace_persona_v1',
  theme: 'opus5_workspace_theme_v1',
  displayBrand: 'opus5_workspace_display_brand_v1',
  preferredKeyId: 'opus5_workspace_preferred_key_v1',
  workspaceMode: 'opus5_workspace_mode_v1',
  subscription: 'opus5_workspace_subscription_v1',
  effortLevel: 'opus5_workspace_effort_level_v1',
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function createStarterConversations(): Conversation[] {
  const now = Date.now();
  return [
    {
      id: 'welcome-architecture',
      title: 'Designing resilient failover systems',
      createdAt: now - 3600_000 * 5,
      updatedAt: now - 3600_000 * 2,
      messages: [
        {
          id: 'seed-u1',
          role: 'user',
          content:
            'Give me a concise TypeScript example for an exponential backoff helper with jitter.',
          createdAt: now - 3600_000 * 5,
        },
        {
          id: 'seed-a1',
          role: 'assistant',
          createdAt: now - 3600_000 * 2,
          content: [
            'Here is a compact, production-ready backoff helper that uses **full jitter** to avoid synchronized retries across concurrent clients:',
            '',
            '```typescript',
            'export interface RetryOptions {',
            '  attempts?: number;',
            '  baseDelayMs?: number;',
            '  maxDelayMs?: number;',
            '}',
            '',
            'export async function withBackoff<T>(',
            '  task: () => Promise<T>,',
            '  options: RetryOptions = {}',
            '): Promise<T> {',
            '  const { attempts = 3, baseDelayMs = 250, maxDelayMs = 4000 } = options;',
            '',
            '  for (let attempt = 0; attempt < attempts; attempt += 1) {',
            '    try {',
            '      return await task();',
            '    } catch (error) {',
            '      if (attempt === attempts - 1) throw error;',
            '      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);',
            '      const delay = Math.round(Math.random() * ceiling);',
            '      await new Promise((resolve) => setTimeout(resolve, delay));',
            '    }',
            '  }',
            '',
            '  throw new Error("Retry attempts exhausted");',
            '}',
            '```',
            '',
            '### Key design notes',
            '- **Full jitter** spreads load evenly when a rate limit window resets.',
            '- **Bounded ceiling** keeps interactive latency predictable.',
            '- **Immediate failure on quota errors**: skip retries for billing or hard token exhaustion and fail over directly to your next configured route.',
          ].join('\n'),
        },
      ],
    },
  ];
}

export function loadApiKeys(): ApiKeyConfig[] {
  const loaded = safeReadJson<ApiKeyConfig[]>(STORAGE_KEYS.apiKeys, []);
  if (!Array.isArray(loaded)) return [];
  return loaded
    .filter((k) => k && typeof k === 'object' && typeof k.id === 'string')
    .map((k, idx) => ({
      ...k,
      priority: typeof k.priority === 'number' ? k.priority : idx,
      cooldownMinutes: typeof k.cooldownMinutes === 'number' ? k.cooldownMinutes : 60,
      exhaustedUntil: typeof k.exhaustedUntil === 'number' ? k.exhaustedUntil : null,
      lastError: typeof k.lastError === 'string' ? k.lastError : null,
      lastTestedAt: typeof k.lastTestedAt === 'number' ? k.lastTestedAt : null,
      lastLatencyMs: typeof k.lastLatencyMs === 'number' ? k.lastLatencyMs : null,
      failureCount: typeof k.failureCount === 'number' ? k.failureCount : 0,
    }));
}

export function saveApiKeys(keys: ApiKeyConfig[]): void {
  safeWriteJson(STORAGE_KEYS.apiKeys, keys);
}

export function clearStoredApiKeys(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.apiKeys);
  } catch {
    // ignore
  }
}

export function loadConversations(): Conversation[] {
  const loaded = safeReadJson<Conversation[] | null>(STORAGE_KEYS.conversations, null);
  if (loaded === null) return createStarterConversations();
  if (!Array.isArray(loaded)) return [];
  return loaded;
}

export function saveConversations(conversations: Conversation[]): void {
  safeWriteJson(STORAGE_KEYS.conversations, sanitizeConversationsForStorage(conversations));
}

export function loadActiveConversationId(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.activeConversationId);
  } catch {
    return null;
  }
}

export function saveActiveConversationId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(STORAGE_KEYS.activeConversationId, id);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.activeConversationId);
    }
  } catch {
    // ignore
  }
}

export function loadPersona(): PersonaConfig {
  const saved = safeReadJson<PersonaConfig | null>(STORAGE_KEYS.persona, null);
  if (saved && typeof saved.systemPrompt === 'string') return saved;
  return PERSONA_PRESETS[0];
}

export function savePersona(persona: PersonaConfig): void {
  safeWriteJson(STORAGE_KEYS.persona, persona);
}

export function loadTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.theme, theme);
  } catch {
    // ignore
  }
}

export function loadDisplayBrand(): DisplayBrand {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.displayBrand);
    if (saved === 'Claude Opus 5' || saved === 'Fable 5' || saved === 'Astra 6.3') return saved;
  } catch {
    // ignore
  }
  return PUBLIC_MODEL_NAME;
}

export function loadEffortLevel(): EffortLevel {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.effortLevel);
    if (isValidEffortLevel(saved)) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_EFFORT_LEVEL;
}

export function saveEffortLevel(level: EffortLevel): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.effortLevel, level);
  } catch {
    // ignore
  }
}

export function saveDisplayBrand(brand: DisplayBrand): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.displayBrand, brand);
  } catch {
    // ignore
  }
}

export function loadPreferredKeyId(): string | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.preferredKeyId);
    return saved && saved.trim() ? saved : null;
  } catch {
    return null;
  }
}

export function savePreferredKeyId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(STORAGE_KEYS.preferredKeyId, id);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.preferredKeyId);
    }
  } catch {
    // ignore
  }
}

export function loadWorkspaceMode(): WorkspaceMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.workspaceMode);
    if (saved === 'chat' || saved === 'editor') return saved;
  } catch {
    // ignore
  }
  return 'chat';
}

export function saveWorkspaceMode(mode: WorkspaceMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.workspaceMode, mode);
  } catch {
    // ignore
  }
}

export function loadSubscription(): SubscriptionState {
  const saved = safeReadJson<SubscriptionState | null>(STORAGE_KEYS.subscription, null);
  if (saved && typeof saved === 'object' && typeof saved.planId === 'string') {
    return {
      ...DEFAULT_SUBSCRIPTION,
      ...saved,
      tokensUsed: typeof saved.tokensUsed === 'number' ? saved.tokensUsed : 0,
    };
  }
  return { ...DEFAULT_SUBSCRIPTION };
}

export function saveSubscription(subscription: SubscriptionState): void {
  safeWriteJson(STORAGE_KEYS.subscription, subscription);
}

export function exportKeysJson(keys: ApiKeyConfig[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: 1,
      keys: keys.map((k) => ({
        label: k.label,
        slot: k.slot,
        provider: k.provider,
        modelId: k.modelId,
        baseUrl: k.baseUrl,
        apiKey: k.apiKey,
        enabled: k.enabled,
        priority: k.priority,
        cooldownMinutes: k.cooldownMinutes,
      })),
    },
    null,
    2
  );
}
