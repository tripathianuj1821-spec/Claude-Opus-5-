import dns from 'node:dns/promises';
import net from 'node:net';
import type { ProviderType } from '../src/types';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
]);

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) return isBlockedIp(mapped);
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local / metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
    if (
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

export async function validateRemoteBaseUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Base URL is required.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid API Base URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// base URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Credentials are not allowed in the Base URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local')) {
    throw new Error('Local or internal API endpoints are not permitted.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('Private or loopback IP addresses are not permitted.');
    }
    return parsed;
  }

  // Verify DNS records do not resolve to private/loopback/metadata addresses
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      throw new Error('Unable to resolve API host.');
    }
    for (const record of records) {
      if (isBlockedIp(record.address)) {
        throw new Error('API host resolves to a restricted network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted network')) {
      throw err;
    }
    throw new Error('Unable to resolve API host address.');
  }

  return parsed;
}

export function buildProviderEndpoint(provider: ProviderType, baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');

  if (provider === 'anthropic') {
    if (clean.endsWith('/v1/messages')) return clean;
    if (clean.endsWith('/v1')) return `${clean}/messages`;
    return `${clean}/v1/messages`;
  }

  if (provider === 'openai' || provider === 'openrouter' || provider === 'custom') {
    if (clean.endsWith('/chat/completions')) return clean;
    if (clean.endsWith('/v1') || clean.endsWith('/api/v1')) {
      return `${clean}/chat/completions`;
    }
    return `${clean}/v1/chat/completions`;
  }

  return clean;
}

export function buildModelsEndpoint(provider: ProviderType, baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');

  if (provider === 'anthropic') {
    const root = clean.replace(/\/v1\/messages$/, '').replace(/\/v1$/, '');
    return `${root}/v1/models`;
  }

  const root = clean.replace(/\/chat\/completions$/, '');
  if (root.endsWith('/v1') || root.endsWith('/api/v1')) {
    return `${root}/models`;
  }
  return `${root}/v1/models`;
}

const NON_CHAT_MODEL_RE =
  /(embed|rerank|tts|whisper|transcribe|dall-e|imagen|veo|lyria|sora|moderation|audio|realtime|speech|vision-preview|babbage|davinci|curie|ada\b|aqa|computer-use|image-gen|flux)/i;

const PREFERRED_MODEL_HINTS = [
  /claude.*opus/i,
  /claude.*sonnet/i,
  /claude/i,
  /gpt-4\.1(?!-nano)/i,
  /gpt-4o(?!-audio|-realtime|-transcribe)/i,
  /o4-mini/i,
  /o3-mini/i,
  /gemini-helium/i,
  /gemini-4/i,
  /gemini-2\.5-flash/i,
  /llama-3\.3-70b/i,
  /llama-3\.1-70b/i,
  /deepseek-chat/i,
  /grok-3|grok-2/i,
  /sonar-pro|sonar/i,
  /qwen/i,
  /mistral/i,
  /gpt-4/i,
  /gpt-3\.5-turbo/i,
];

export function pickBestChatModels(provider: ProviderType, ids: string[], max = 5): string[] {
  const unique = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  const chatOnly = unique.filter((id) => !NON_CHAT_MODEL_RE.test(id));
  const pool = chatOnly.length > 0 ? chatOnly : unique;

  const score = (id: string): number => {
    let s = 0;
    if (provider === 'openrouter' && id.endsWith(':free')) s += 4; // Avoid unnecessary 402 on free OpenRouter accounts only after ranked hits
    for (let i = 0; i < PREFERRED_MODEL_HINTS.length; i += 1) {
      if (PREFERRED_MODEL_HINTS[i].test(id)) {
        s += 100 - i * 4;
        break;
      }
    }
    if (/preview|exp|nightly|deprecated|legacy|alpha|beta/i.test(id)) s -= 15;
    if (/mini|haiku|flash-lite|nano/i.test(id)) s -= 5;
    return s;
  };

  return pool.sort((a, b) => score(b) - score(a) || b.localeCompare(a)).slice(0, max);
}

export function getFallbackModelsForProvider(provider: ProviderType, baseUrl = ''): string[] {
  const lowerUrl = baseUrl.toLowerCase();
  if (provider === 'anthropic') {
    return [
      'claude-opus-4-20250514',
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-sonnet-latest',
      'claude-3-5-haiku-latest',
    ];
  }
  if (provider === 'gemini') {
    return ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
  }
  if (provider === 'openrouter') {
    return [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4o-mini',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct:free',
    ];
  }
  if (lowerUrl.includes('groq.com')) {
    return ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'gemma2-9b-it'];
  }
  if (lowerUrl.includes('x.ai')) {
    return ['grok-3-mini-latest', 'grok-2-latest'];
  }
  if (lowerUrl.includes('perplexity.ai')) {
    return ['sonar', 'sonar-pro'];
  }
  return ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'gpt-3.5-turbo'];
}

export function scrubApiKey(text: string, apiKey: string): string {
  let out = text || '';
  const trimmedKey = apiKey.trim();
  if (trimmedKey && trimmedKey.length >= 6) {
    out = out.split(trimmedKey).join('[redacted]');
  }
  out = out.replace(/sk-[a-zA-Z0-9_-]{12,}/g, '[redacted-key]');
  out = out.replace(/AIza[a-zA-Z0-9_-]{16,}/g, '[redacted-key]');
  return out.slice(0, 320);
}

export function extractUpstreamMessage(rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; type?: string; code?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // Plain text fallback
  }
  return trimmed.slice(0, 260);
}

const EXHAUSTION_PATTERNS = [
  /insufficient[_\s-]?quota/i,
  /quota[_\s-]?exceeded/i,
  /rate[_\s-]?limit/i,
  /too many requests/i,
  /credit[_\s-]?balance/i,
  /billing/i,
  /payment[_\s-]?required/i,
  /token[_\s-]?limit/i,
  /exhausted/i,
  /resource[_\s-]?exhausted/i,
  /out of credits/i,
  /overloaded/i,
  /capacity/i,
  /model[_\s-]?not[_\s-]?found/i,
  /does not exist/i,
  /not[_\s-]?available/i,
  /decommissioned/i,
];

export function classifyUpstreamError(
  status: number,
  rawBody: string,
  apiKey = ''
): { exhaustion: boolean; code: string; message: string } {
  const extracted = extractUpstreamMessage(rawBody);
  const safeMessage = scrubApiKey(extracted, apiKey);

  if (status === 402) {
    return {
      exhaustion: true,
      code: 'quota_exceeded',
      message: safeMessage || 'Payment required or credit balance exhausted.',
    };
  }

  if (status === 429) {
    return {
      exhaustion: true,
      code: 'rate_limit',
      message: safeMessage || 'Rate limit or token quota exceeded.',
    };
  }

  if (status === 529 || status === 503) {
    return {
      exhaustion: true,
      code: 'overloaded',
      message: safeMessage || 'Upstream service temporarily overloaded.',
    };
  }

  if (status === 404) {
    return {
      exhaustion: true,
      code: 'model_unavailable',
      message: safeMessage || 'Requested model or endpoint is unavailable.',
    };
  }

  const matchedExhaustion = EXHAUSTION_PATTERNS.some((re) => re.test(extracted));
  if (matchedExhaustion && (status === 400 || status === 403 || status >= 500 || status === 0)) {
    return {
      exhaustion: true,
      code: 'exhausted',
      message: safeMessage || 'Token quota or model capacity exhausted.',
    };
  }

  if (status === 401 || status === 403) {
    return {
      exhaustion: false,
      code: 'auth_error',
      message: safeMessage || 'Authentication failed. Check your API key.',
    };
  }

  return {
    exhaustion: false,
    code: 'upstream_error',
    message: safeMessage || `Upstream request failed with HTTP ${status}.`,
  };
}

export function parseOpenAISseLine(line: string): {
  text?: string;
  done?: boolean;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
} {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return {};
  const payload = trimmed.slice(5).trim();
  if (payload === '[DONE]') return { done: true };
  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string }; text?: string }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
      error?: { message?: string };
    };
    if (parsed.error?.message) return { error: parsed.error.message };
    const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.text;
    const usage = parsed.usage;
    const inputTokens =
      typeof usage?.prompt_tokens === 'number' && usage.prompt_tokens >= 0
        ? usage.prompt_tokens
        : undefined;
    const outputTokens =
      typeof usage?.completion_tokens === 'number' && usage.completion_tokens >= 0
        ? usage.completion_tokens
        : undefined;
    const totalTokens =
      typeof usage?.total_tokens === 'number' && usage.total_tokens > 0
        ? usage.total_tokens
        : undefined;
    const hasUsage =
      inputTokens !== undefined || outputTokens !== undefined || totalTokens !== undefined;
    if (typeof delta === 'string' && delta.length > 0) {
      return {
        text: delta,
        ...(hasUsage ? { inputTokens, outputTokens, totalTokens } : {}),
      };
    }
    if (hasUsage) {
      return { inputTokens, outputTokens, totalTokens };
    }
  } catch {
    // Ignore partial JSON frames
  }
  return {};
}

export function parseAnthropicSseLine(line: string): {
  text?: string;
  done?: boolean;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
} {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return {};
  const payload = trimmed.slice(5).trim();
  if (payload === '[DONE]') return { done: true };
  try {
    const parsed = JSON.parse(payload) as {
      type?: string;
      delta?: { type?: string; text?: string };
      message?: {
        usage?: {
          input_tokens?: number;
          cache_creation_input_tokens?: number;
          cache_read_input_tokens?: number;
        };
      };
      usage?: {
        output_tokens?: number;
      };
      error?: { message?: string; type?: string };
    };
    if (parsed.type === 'message_stop') return { done: true };
    if (parsed.type === 'error' || parsed.error) {
      return { error: parsed.error?.message || parsed.error?.type || 'Stream error' };
    }
    if (parsed.type === 'message_start' && parsed.message?.usage) {
      const u = parsed.message.usage;
      const input =
        (typeof u.input_tokens === 'number' ? u.input_tokens : 0) +
        (typeof u.cache_creation_input_tokens === 'number' ? u.cache_creation_input_tokens : 0) +
        (typeof u.cache_read_input_tokens === 'number' ? u.cache_read_input_tokens : 0);
      if (input > 0) return { inputTokens: input };
    }
    if (parsed.type === 'message_delta' && typeof parsed.usage?.output_tokens === 'number') {
      return { outputTokens: parsed.usage.output_tokens };
    }
    if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta') {
      if (typeof parsed.delta.text === 'string' && parsed.delta.text.length > 0) {
        return { text: parsed.delta.text };
      }
    }
  } catch {
    // Ignore non-JSON frames
  }
  return {};
}

export function sanitizeMessages(
  input: unknown
): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(input)) {
    throw new Error('Messages must be an array.');
  }
  const clean: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const item of input.slice(-100)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if ((role === 'user' || role === 'assistant') && typeof content === 'string') {
      const trimmed = content.slice(0, 64000);
      if (trimmed.length > 0) {
        clean.push({ role, content: trimmed });
      }
    }
  }
  if (clean.length === 0) {
    throw new Error('At least one valid message is required.');
  }
  return clean;
}
