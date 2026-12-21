import type { ApiKeyConfig, ChatMessage } from '../types';
import type { EffortLevel } from './effort';

export interface StreamCallbacks {
  onDelta: (chunk: string) => void;
  signal: AbortSignal;
}

export interface StreamResult {
  ok: boolean;
  aborted?: boolean;
  exhaustion?: boolean;
  status?: number;
  message?: string;
  usageTokens?: number;
}

async function readChatStreamResponse(
  response: Response,
  callbacks: StreamCallbacks
): Promise<StreamResult> {
  let receivedAnyDelta = false;
  let usageTokens = 0;

  if (!response.ok || !response.body) {
    let msg = `Request failed (${response.status})`;
    let exhaustion = response.status === 402 || response.status === 429 || response.status === 503;
    try {
      const data = (await response.json()) as { message?: string; exhaustion?: boolean };
      if (data.message) msg = data.message;
      if (typeof data.exhaustion === 'boolean') exhaustion = data.exhaustion;
    } catch {
      // ignore JSON parse error
    }
    return { ok: false, status: response.status, exhaustion, message: msg };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const raw = trimmed.slice(5).trim();
        if (!raw) continue;

        try {
          const event = JSON.parse(raw) as {
            type?: string;
            text?: string;
            status?: number;
            exhaustion?: boolean;
            message?: string;
            totalTokens?: number;
            inputTokens?: number;
            outputTokens?: number;
          };

          if (event.type === 'delta' && event.text) {
            receivedAnyDelta = true;
            callbacks.onDelta(event.text);
          } else if (event.type === 'usage') {
            const total =
              typeof event.totalTokens === 'number' && event.totalTokens > 0
                ? event.totalTokens
                : (typeof event.inputTokens === 'number' ? event.inputTokens : 0) +
                  (typeof event.outputTokens === 'number' ? event.outputTokens : 0);
            if (total > 0) usageTokens = Math.max(usageTokens, Math.round(total));
          } else if (event.type === 'error') {
            return {
              ok: false,
              status: event.status ?? 0,
              exhaustion: Boolean(event.exhaustion),
              message: event.message || 'Upstream request failed.',
            };
          } else if (event.type === 'done') {
            return {
              ok: true,
              ...(usageTokens > 0 ? { usageTokens } : {}),
            };
          }
        } catch {
          // Skip malformed SSE frame
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return receivedAnyDelta
    ? { ok: true, ...(usageTokens > 0 ? { usageTokens } : {}) }
    : { ok: false, status: 0, exhaustion: false, message: 'Empty response received.' };
}

export async function streamFromKey(
  keyConfig: ApiKeyConfig,
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>,
  systemPrompt: string,
  callbacks: StreamCallbacks,
  effortLevel?: EffortLevel
): Promise<StreamResult> {
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: callbacks.signal,
      body: JSON.stringify({
        provider: keyConfig.provider,
        baseUrl: keyConfig.baseUrl,
        apiKey: keyConfig.apiKey,
        modelId: keyConfig.modelId,
        systemPrompt,
        messages,
        ...(effortLevel ? { effortLevel } : {}),
      }),
    });
    return await readChatStreamResponse(response, callbacks);
  } catch (err) {
    if (callbacks.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, aborted: true };
    }
    return {
      ok: false,
      status: 0,
      exhaustion: false,
      message: err instanceof Error ? err.message : 'Network error occurred.',
    };
  }
}

export async function streamFromServer(
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>,
  systemPrompt: string,
  callbacks: StreamCallbacks,
  effortLevel?: EffortLevel
): Promise<StreamResult> {
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: callbacks.signal,
      body: JSON.stringify({
        useServerFallback: true,
        systemPrompt,
        messages,
        ...(effortLevel ? { effortLevel } : {}),
      }),
    });
    return await readChatStreamResponse(response, callbacks);
  } catch (err) {
    if (callbacks.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, aborted: true };
    }
    return {
      ok: false,
      status: 0,
      exhaustion: false,
      message: err instanceof Error ? err.message : 'Network error occurred.',
    };
  }
}

export interface ConnectionTestResult {
  status: 'active' | 'exhausted' | 'error';
  exhaustion: boolean;
  latencyMs?: number;
  httpStatus?: number;
  resolvedProvider?: ApiKeyConfig['provider'];
  resolvedBaseUrl?: string;
  resolvedModel?: string;
  message: string;
}

export async function testKeyConnection(keyConfig: ApiKeyConfig): Promise<ConnectionTestResult> {
  try {
    const response = await fetch('/api/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: keyConfig.provider,
        baseUrl: keyConfig.baseUrl,
        apiKey: keyConfig.apiKey,
        modelId: keyConfig.modelId,
      }),
    });
    const data = (await response.json()) as ConnectionTestResult;
    return data;
  } catch (err) {
    return {
      status: 'error',
      exhaustion: false,
      message: err instanceof Error ? err.message : 'Network request failed.',
    };
  }
}
