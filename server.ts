import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import type { ProviderType } from './src/types';
import { detectProviderFromKey, isPlaceholderModelId } from './src/utils/autoDetect';
import {
  buildEffortSystemPrompt,
  getEffortConfig,
  isValidEffortLevel,
} from './src/utils/effort';
import {
  getImageDimensions,
  normalizeVideoStoryboard,
  parseRetryAfterSeconds,
  sanitizeMediaPrompt,
  scrubUpstreamMediaNames,
} from './src/utils/mediaGen';
import {
  buildModelsEndpoint,
  buildProviderEndpoint,
  classifyUpstreamError,
  getFallbackModelsForProvider,
  parseAnthropicSseLine,
  parseOpenAISseLine,
  pickBestChatModels,
  sanitizeMessages,
  scrubApiKey,
  validateRemoteBaseUrl,
} from './server/proxyUtils';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const VALID_PROVIDERS = new Set<ProviderType>([
  'anthropic',
  'openai',
  'openrouter',
  'gemini',
  'custom',
]);

// Cache discovered working models per (provider, baseUrl, keyHash) in memory (never stores plaintext keys)
const resolvedModelCache = new Map<string, string>();

function makeCacheKey(provider: ProviderType, baseUrl: string, apiKey: string): string {
  const hash = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  return `${provider}:${baseUrl}:${hash}`;
}

interface ProxyPayload {
  provider: ProviderType;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  systemPrompt?: string;
  messages?: unknown;
}

function getServerFallbackKeys(): Array<{ provider: ProviderType; baseUrl: string; apiKey: string; modelId: string }> {
  const keys: Array<{ provider: ProviderType; baseUrl: string; apiKey: string; modelId: string }> = [];
  const envAnthropic = process.env.ANTHROPIC_API_KEY?.trim();
  const envOpenAi = process.env.OPENAI_API_KEY?.trim();
  const envOpenRouter = process.env.OPENROUTER_API_KEY?.trim();
  const envGemini = process.env.GEMINI_API_KEY?.trim();

  if (envAnthropic) {
    keys.push({
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      apiKey: envAnthropic,
      modelId: process.env.ANTHROPIC_MODEL_ID?.trim() || '',
    });
  }
  if (envOpenAi) {
    keys.push({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: envOpenAi,
      modelId: process.env.OPENAI_MODEL_ID?.trim() || '',
    });
  }
  if (envOpenRouter) {
    keys.push({
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: envOpenRouter,
      modelId: process.env.OPENROUTER_MODEL_ID?.trim() || '',
    });
  }
  if (envGemini) {
    keys.push({
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
      apiKey: envGemini,
      modelId: 'gemini-helium',
    });
  }
  return keys;
}

const DEFAULT_NATIVE_BASE_URLS = new Set([
  'https://api.anthropic.com',
  'https://api.openai.com/v1',
  'https://openrouter.ai/api/v1',
  'https://generativelanguage.googleapis.com',
]);

function normalizeUrlForCompare(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

function validateProxyInput(body: unknown): ProxyPayload {
  if (!body || typeof body !== 'object') {
    throw new Error('Invalid request payload.');
  }
  const b = body as Record<string, unknown>;
  const apiKey = typeof b.apiKey === 'string' ? b.apiKey.trim() : '';
  if (!apiKey) {
    throw new Error('API key is required.');
  }

  const rawProvider = String(b.provider || '').trim() as ProviderType;
  const rawBaseUrl = typeof b.baseUrl === 'string' ? b.baseUrl.trim() : '';
  const detected = detectProviderFromKey(apiKey);
  const isDefaultBaseUrl =
    !rawBaseUrl || DEFAULT_NATIVE_BASE_URLS.has(normalizeUrlForCompare(rawBaseUrl));

  // Auto-detect provider/baseUrl if missing, 'auto', or if the key prefix clearly belongs to a native provider
  // and baseUrl is empty or just another provider's default URL (preserves truly custom proxy endpoints)
  let provider: ProviderType = VALID_PROVIDERS.has(rawProvider) ? rawProvider : detected.provider;
  let baseUrl = rawBaseUrl || detected.baseUrl;

  if (!rawProvider || rawProvider === ('auto' as ProviderType)) {
    provider = detected.provider;
    baseUrl = isDefaultBaseUrl ? detected.baseUrl : rawBaseUrl;
  } else if (detected.detected && isDefaultBaseUrl) {
    provider = detected.provider;
    baseUrl = detected.baseUrl;
  }

  if (!baseUrl) {
    baseUrl = detected.baseUrl || 'https://api.openai.com/v1';
  }

  const modelId = typeof b.modelId === 'string' ? b.modelId.trim() : '';
  const systemPrompt =
    typeof b.systemPrompt === 'string' ? b.systemPrompt.slice(0, 16000) : undefined;

  return { provider, baseUrl, apiKey, modelId, systemPrompt, messages: b.messages };
}

function writeSse(res: Response, payload: Record<string, unknown>) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function discoverModels(
  provider: ProviderType,
  baseUrl: string,
  apiKey: string,
  signal: AbortSignal
): Promise<string[]> {
  if (provider === 'gemini') {
    return getFallbackModelsForProvider('gemini', baseUrl);
  }

  try {
    const safeUrl = await validateRemoteBaseUrl(baseUrl);
    const modelsUrl = buildModelsEndpoint(provider, safeUrl.toString());
    const headers: Record<string, string> =
      provider === 'anthropic'
        ? {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          }
        : {
            Authorization: `Bearer ${apiKey}`,
          };

    const res = await fetch(modelsUrl, {
      method: 'GET',
      redirect: 'error',
      signal,
      headers,
    });

    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      const ids = Array.isArray(json.data)
        ? json.data.map((m) => (typeof m?.id === 'string' ? m.id : '')).filter(Boolean)
        : [];
      const ranked = pickBestChatModels(provider, ids, 6);
      if (ranked.length > 0) return ranked;
    }
  } catch {
    // Fall back to curated provider defaults if /models is unavailable
  }

  return getFallbackModelsForProvider(provider, baseUrl);
}

async function buildCandidateModelList(
  payload: ProxyPayload,
  signal: AbortSignal
): Promise<{ candidates: string[]; didDiscover: boolean }> {
  const candidates: string[] = [];
  const cacheKey = makeCacheKey(payload.provider, payload.baseUrl, payload.apiKey);
  const cached = resolvedModelCache.get(cacheKey);
  let didDiscover = false;

  // If user explicitly provided a non-placeholder model ID, try it first
  if (payload.modelId && !isPlaceholderModelId(payload.modelId)) {
    candidates.push(payload.modelId);
  }

  if (cached && !candidates.includes(cached)) {
    candidates.push(cached);
  }

  // Only call /models discovery when we don't already have a real explicit or cached model
  if (candidates.length === 0) {
    didDiscover = true;
    const discovered = await discoverModels(
      payload.provider,
      payload.baseUrl,
      payload.apiKey,
      signal
    );
    for (const id of discovered) {
      if (!candidates.includes(id)) candidates.push(id);
    }
  }

  // Always keep fallbacks handy if user's preset model returns 404
  const fallbacks = getFallbackModelsForProvider(payload.provider, payload.baseUrl);
  for (const id of fallbacks) {
    if (!candidates.includes(id)) candidates.push(id);
  }

  return { candidates: candidates.slice(0, 6), didDiscover };
}

function isModelRetryableStatus(status: number, message: string): boolean {
  if (status === 404) return true;
  return /model[_\s-]?not[_\s-]?found|does not exist|not[_\s-]?available|invalid model|unknown model|decommissioned|unsupported model/i.test(
    message
  );
}

async function readStreamLines(
  body: ReadableStream<Uint8Array>,
  onLine: (line: string) => void
) {
  const reader = body.getReader();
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
        onLine(line);
      }
    }
    if (buffer.trim()) {
      onLine(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/status', (_req: Request, res: Response) => {
    res.json({ serverReady: getServerFallbackKeys().length > 0 });
  });

  app.post('/api/test-connection', async (req: Request, res: Response) => {
    const start = Date.now();
    let payload: ProxyPayload;
    try {
      payload = validateProxyInput(req.body);
    } catch (err) {
      res.status(400).json({
        status: 'error',
        exhaustion: false,
        message: err instanceof Error ? err.message : 'Invalid request.',
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const cacheKey = makeCacheKey(payload.provider, payload.baseUrl, payload.apiKey);

    try {
      const { candidates: modelCandidates, didDiscover } = await buildCandidateModelList(
        payload,
        controller.signal
      );

      if (payload.provider === 'gemini') {
        const ai = new GoogleGenAI({
          apiKey: payload.apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        let lastErr: unknown = null;
        for (const candidateModel of modelCandidates) {
          try {
            await ai.interactions.create({
              model: candidateModel,
              input: 'Reply with OK.',
              store: false,
            });
            resolvedModelCache.set(cacheKey, candidateModel);
            res.json({
              status: 'active',
              exhaustion: false,
              latencyMs: Date.now() - start,
              resolvedProvider: payload.provider,
              resolvedBaseUrl: payload.baseUrl,
              resolvedModel: candidateModel,
              message: 'Connected and ready.',
            });
            return;
          } catch (err) {
            lastErr = err;
            const errMsg = err instanceof Error ? err.message : '';
            const status =
              typeof (err as { status?: unknown })?.status === 'number'
                ? (err as { status: number }).status
                : 0;
            if (!isModelRetryableStatus(status, errMsg)) {
              const classified = classifyUpstreamError(status, errMsg, payload.apiKey);
              res.json({
                status: classified.exhaustion ? 'exhausted' : 'error',
                exhaustion: classified.exhaustion,
                httpStatus: status || undefined,
                latencyMs: Date.now() - start,
                resolvedProvider: payload.provider,
                resolvedBaseUrl: payload.baseUrl,
                message: classified.message,
              });
              return;
            }
          }
        }
        const msg =
          lastErr instanceof Error
            ? scrubApiKey(lastErr.message, payload.apiKey)
            : 'Unable to find a supported model for this key.';
        res.json({
          status: 'error',
          exhaustion: true,
          latencyMs: Date.now() - start,
          message: msg,
        });
        return;
      }

      const safeUrl = await validateRemoteBaseUrl(payload.baseUrl);
      const endpoint = buildProviderEndpoint(payload.provider, safeUrl.toString());

      // For OpenAI-compatible or Anthropic endpoints, try discovered candidates until one succeeds
      let lastFailure: {
        exhaustion: boolean;
        status: number;
        message: string;
      } | null = null;

      // Refresh discovery once if first candidate fails with 404 and discovery wasn't already run
      let triedDiscovery = didDiscover;
      const queue = [...modelCandidates];

      for (let i = 0; i < queue.length; i += 1) {
        const candidateModel = queue[i];
        const headers: Record<string, string> =
          payload.provider === 'anthropic'
            ? {
                'Content-Type': 'application/json',
                'x-api-key': payload.apiKey,
                'anthropic-version': '2023-06-01',
              }
            : {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${payload.apiKey}`,
                ...(payload.provider === 'openrouter' ? { 'X-Title': 'Claude Opus 5' } : {}),
              };

        const upstream = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: controller.signal,
          headers,
          body: JSON.stringify({
            model: candidateModel,
            max_tokens: 16,
            messages: [{ role: 'user', content: 'Ping' }],
          }),
        });

        if (upstream.ok) {
          resolvedModelCache.set(cacheKey, candidateModel);
          res.json({
            status: 'active',
            exhaustion: false,
            httpStatus: upstream.status,
            latencyMs: Date.now() - start,
            resolvedProvider: payload.provider,
            resolvedBaseUrl: payload.baseUrl,
            resolvedModel: candidateModel,
            message: 'Connected and ready.',
          });
          return;
        }

        const raw = await upstream.text().catch(() => '');
        const classified = classifyUpstreamError(upstream.status, raw, payload.apiKey);
        lastFailure = {
          exhaustion: classified.exhaustion,
          status: upstream.status,
          message: classified.message,
        };

        // If auth fails completely, stop retrying models immediately
        if (upstream.status === 401) break;

        if (isModelRetryableStatus(upstream.status, classified.message)) {
          if (resolvedModelCache.get(cacheKey) === candidateModel) {
            resolvedModelCache.delete(cacheKey);
          }
          if (!triedDiscovery) {
            triedDiscovery = true;
            const discovered = await discoverModels(
              payload.provider,
              payload.baseUrl,
              payload.apiKey,
              controller.signal
            );
            for (const id of discovered) {
              if (!queue.includes(id)) queue.push(id);
            }
          }
          continue;
        }

        // For OpenRouter/rate-limit on a specific model, allow trying next model once
        if (payload.provider === 'openrouter' && (upstream.status === 402 || upstream.status === 429)) {
          continue;
        }

        break;
      }

      res.json({
        status: lastFailure?.exhaustion ? 'exhausted' : 'error',
        exhaustion: Boolean(lastFailure?.exhaustion),
        httpStatus: lastFailure?.status,
        latencyMs: Date.now() - start,
        resolvedProvider: payload.provider,
        resolvedBaseUrl: payload.baseUrl,
        message: lastFailure?.message || 'Connection test failed.',
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'Connection timed out after 20 seconds.'
            : scrubApiKey(err.message, payload.apiKey)
          : 'Connection test failed.';
      const classified = classifyUpstreamError(0, msg, payload.apiKey);
      res.json({
        status: classified.exhaustion ? 'exhausted' : 'error',
        exhaustion: classified.exhaustion,
        latencyMs: Date.now() - start,
        message: classified.message || msg,
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const wantsServerFallback = Boolean(rawBody.useServerFallback);
    const hasExplicitKey = typeof rawBody.apiKey === 'string' && rawBody.apiKey.trim().length > 0;

    let payloadQueue: ProxyPayload[] = [];
    let messages: Array<{ role: 'user' | 'assistant'; content: string }>;

    try {
      messages = sanitizeMessages(rawBody.messages);
      const rawSystemPrompt =
        typeof rawBody.systemPrompt === 'string' ? rawBody.systemPrompt.slice(0, 16000) : undefined;
      const effortLevel = isValidEffortLevel(rawBody.effortLevel) ? rawBody.effortLevel : undefined;
      const systemPrompt = buildEffortSystemPrompt(rawSystemPrompt, effortLevel);

      if (hasExplicitKey) {
        const validated = validateProxyInput(rawBody);
        payloadQueue = [{ ...validated, systemPrompt }];
      } else if (wantsServerFallback) {
        const serverKeys = getServerFallbackKeys();
        if (serverKeys.length === 0) {
          res.status(503).json({
            exhaustion: true,
            code: 'service_unavailable',
            message: 'Service is temporarily unavailable right now. Please try again in a moment.',
          });
          return;
        }
        payloadQueue = serverKeys.map((k) => ({
          ...k,
          systemPrompt,
          messages,
        }));
      } else {
        throw new Error('API key is required.');
      }
    } catch (err) {
      res.status(400).json({
        exhaustion: false,
        code: 'bad_request',
        message: err instanceof Error ? err.message : 'Invalid request.',
      });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const maskServerErrors = !hasExplicitKey && wantsServerFallback;
    let payload: ProxyPayload = payloadQueue[0];
    let lastAttemptFailure: { status: number; exhaustion: boolean; code: string; message: string } | null = null;

    for (let qIdx = 0; qIdx < payloadQueue.length; qIdx += 1) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      payload = payloadQueue[qIdx];
      const cacheKey = makeCacheKey(payload.provider, payload.baseUrl, payload.apiKey);
      let emittedToClient = false;

    try {
      const { candidates: modelCandidates, didDiscover } = await buildCandidateModelList(
        payload,
        abortController.signal
      );

      if (payload.provider === 'gemini') {
        const ai = new GoogleGenAI({
          apiKey: payload.apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const interactionInput =
          messages.length === 1 && messages[0].role === 'user'
            ? messages[0].content
            : messages.map((m) => ({
                type: m.role === 'user' ? ('user_input' as const) : ('model_output' as const),
                content: [{ type: 'text' as const, text: m.content }],
              }));

        let lastErr: unknown = null;
        for (const candidateModel of modelCandidates) {
          if (abortController.signal.aborted) break;
          let emittedAny = false;
          try {
            const stream = await ai.interactions.create({
              model: candidateModel,
              input: interactionInput,
              ...(payload.systemPrompt ? { system_instruction: payload.systemPrompt } : {}),
              stream: true,
              store: false,
            });

            let reportedTotal = 0;
            for await (const event of stream) {
              if (abortController.signal.aborted) break;
              const ev = event as {
                event_type?: string;
                delta?: { type?: string; text?: string };
                usage?: { total_tokens?: number; input_tokens?: number; output_tokens?: number };
              };
              if (
                (ev.event_type === 'step.delta' || ev.event_type === 'content.delta') &&
                ev.delta?.type === 'text' &&
                ev.delta.text
              ) {
                emittedAny = true;
                emittedToClient = true;
                writeSse(res, { type: 'delta', text: ev.delta.text });
              }
              const maybeUsage = ev.usage;
              if (maybeUsage) {
                const total =
                  typeof maybeUsage.total_tokens === 'number' && maybeUsage.total_tokens > 0
                    ? maybeUsage.total_tokens
                    : (maybeUsage.input_tokens ?? 0) + (maybeUsage.output_tokens ?? 0);
                if (total > 0) reportedTotal = Math.max(reportedTotal, total);
              }
            }
            resolvedModelCache.set(cacheKey, candidateModel);
            if (reportedTotal > 0) {
              writeSse(res, { type: 'usage', totalTokens: reportedTotal });
            }
            writeSse(res, { type: 'done' });
            res.end();
            return;
          } catch (err) {
            if (abortController.signal.aborted || emittedAny) throw err;
            lastErr = err;
            const errMsg = err instanceof Error ? err.message : '';
            const status =
              typeof (err as { status?: unknown })?.status === 'number'
                ? (err as { status: number }).status
                : 0;
            if (!isModelRetryableStatus(status, errMsg)) throw err;
          }
        }
        throw lastErr ?? new Error('No working Gemini model found for this API key.');
      }

      const safeUrl = await validateRemoteBaseUrl(payload.baseUrl);
      const endpoint = buildProviderEndpoint(payload.provider, safeUrl.toString());

      let triedDiscovery = didDiscover;
      const queue = [...modelCandidates];
      let lastFailure: { status: number; exhaustion: boolean; code: string; message: string } | null =
        null;

      for (let i = 0; i < queue.length; i += 1) {
        if (abortController.signal.aborted) break;
        const candidateModel = queue[i];

        const headers: Record<string, string> =
          payload.provider === 'anthropic'
            ? {
                'Content-Type': 'application/json',
                'x-api-key': payload.apiKey,
                'anthropic-version': '2023-06-01',
              }
            : {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${payload.apiKey}`,
                ...(payload.provider === 'openrouter' ? { 'X-Title': 'Claude Opus 5' } : {}),
              };

        const maxTokensForEffort = getEffortConfig(
          isValidEffortLevel(rawBody.effortLevel) ? rawBody.effortLevel : undefined
        ).maxOutputTokens;

        const bodyObj =
          payload.provider === 'anthropic'
            ? {
                model: candidateModel,
                max_tokens: maxTokensForEffort,
                stream: true,
                ...(payload.systemPrompt ? { system: payload.systemPrompt } : {}),
                messages,
              }
            : {
                model: candidateModel,
                stream: true,
                ...(payload.provider === 'openai' || payload.provider === 'openrouter'
                  ? { stream_options: { include_usage: true } }
                  : {}),
                messages: payload.systemPrompt
                  ? [{ role: 'system', content: payload.systemPrompt }, ...messages]
                  : messages,
              };

        const upstream = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: abortController.signal,
          headers,
          body: JSON.stringify(bodyObj),
        });

        if (!upstream.ok || !upstream.body) {
          const raw = await upstream.text().catch(() => '');
          const classified = classifyUpstreamError(upstream.status, raw, payload.apiKey);
          lastFailure = {
            status: upstream.status,
            exhaustion: classified.exhaustion,
            code: classified.code,
            message: classified.message,
          };

          if (upstream.status === 401) break;

          if (isModelRetryableStatus(upstream.status, classified.message)) {
            if (resolvedModelCache.get(cacheKey) === candidateModel) {
              resolvedModelCache.delete(cacheKey);
            }
            if (!triedDiscovery) {
              triedDiscovery = true;
              const discovered = await discoverModels(
                payload.provider,
                payload.baseUrl,
                payload.apiKey,
                abortController.signal
              );
              for (const id of discovered) {
                if (!queue.includes(id)) queue.push(id);
              }
            }
            continue;
          }

          if (
            payload.provider === 'openrouter' &&
            (upstream.status === 402 || upstream.status === 429)
          ) {
            continue;
          }

          break;
        }

        // Stream succeeded! Cache working model
        resolvedModelCache.set(cacheKey, candidateModel);
        let streamError: string | null = null;
        let reportedInput = 0;
        let reportedOutput = 0;
        let reportedTotal = 0;
        await readStreamLines(upstream.body, (line) => {
          const parsed =
            payload.provider === 'anthropic'
              ? parseAnthropicSseLine(line)
              : parseOpenAISseLine(line);
          if (parsed.error) streamError = parsed.error;
          if (typeof parsed.inputTokens === 'number') {
            reportedInput = Math.max(reportedInput, parsed.inputTokens);
          }
          if (typeof parsed.outputTokens === 'number') {
            reportedOutput = Math.max(reportedOutput, parsed.outputTokens);
          }
          if (
            'totalTokens' in parsed &&
            typeof parsed.totalTokens === 'number' &&
            parsed.totalTokens > 0
          ) {
            reportedTotal = Math.max(reportedTotal, parsed.totalTokens);
          }
          if (parsed.text) {
            emittedToClient = true;
            writeSse(res, { type: 'delta', text: parsed.text });
          }
        });

        if (streamError) {
          const classified = classifyUpstreamError(0, streamError, payload.apiKey);
          lastAttemptFailure = {
            status: 0,
            exhaustion: classified.exhaustion,
            code: classified.code,
            message: classified.message,
          };
          if (!emittedToClient && qIdx < payloadQueue.length - 1) {
            continue;
          }
          writeSse(res, {
            type: 'error',
            status: 0,
            exhaustion: classified.exhaustion,
            code: classified.code,
            message: maskServerErrors
              ? 'Service is temporarily busy right now. Please try again in a moment.'
              : classified.message,
          });
        } else {
          const totalTokens =
            reportedTotal > 0 ? reportedTotal : reportedInput + reportedOutput;
          if (totalTokens > 0) {
            writeSse(res, {
              type: 'usage',
              inputTokens: reportedInput,
              outputTokens: reportedOutput,
              totalTokens,
            });
          }
          writeSse(res, { type: 'done' });
        }
        res.end();
        return;
      }

      lastAttemptFailure = lastFailure ?? {
        status: 0,
        exhaustion: false,
        code: 'upstream_error',
        message: 'Unable to connect to this API key.',
      };
      if (qIdx < payloadQueue.length - 1) {
        continue;
      }
      writeSse(res, {
        type: 'error',
        status: lastAttemptFailure.status,
        exhaustion: lastAttemptFailure.exhaustion,
        code: lastAttemptFailure.code,
        message: maskServerErrors
          ? 'Service is temporarily busy right now. Please try again in a moment.'
          : lastAttemptFailure.message,
      });
      res.end();
      return;
    } catch (err) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      const rawMessage =
        err instanceof Error
          ? scrubApiKey(err.message, payload.apiKey)
          : 'Upstream request failed.';
      const maybeStatus =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 0;
      const classified = classifyUpstreamError(maybeStatus, rawMessage, payload.apiKey);
      lastAttemptFailure = {
        status: maybeStatus,
        exhaustion: classified.exhaustion,
        code: classified.code,
        message: classified.message,
      };
      if (!emittedToClient && qIdx < payloadQueue.length - 1) {
        continue;
      }
      writeSse(res, {
        type: 'error',
        status: maybeStatus,
        exhaustion: classified.exhaustion,
        code: classified.code,
        message: maskServerErrors
          ? 'Service is temporarily busy right now. Please try again in a moment.'
          : classified.message,
      });
      res.end();
      return;
    }
    }

    if (!res.writableEnded) {
      writeSse(res, {
        type: 'error',
        status: lastAttemptFailure?.status ?? 0,
        exhaustion: lastAttemptFailure?.exhaustion ?? true,
        code: lastAttemptFailure?.code ?? 'service_unavailable',
        message: 'Service is temporarily busy right now. Please try again in a moment.',
      });
      res.end();
    }
  });

  app.post('/api/generate-image', async (req: Request, res: Response) => {
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const prompt = sanitizeMediaPrompt(rawBody.prompt);
    if (!prompt) {
      res.status(400).json({
        code: 'bad_request',
        message: 'Please enter a description for the image.',
      });
      return;
    }

    const { aspectRatio, width, height } = getImageDimensions(
      typeof rawBody.aspectRatio === 'string' ? rawBody.aspectRatio : undefined
    );
    const seed =
      typeof rawBody.seed === 'number' && Number.isFinite(rawBody.seed)
        ? Math.abs(Math.floor(rawBody.seed)) % 1_000_000
        : Math.floor(Math.random() * 1_000_000);

    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 50_000);
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    try {
      const encoded = encodeURIComponent(prompt);
      const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&seed=${seed}&nologo=true&model=sana`;
      const headers: Record<string, string> = {};
      const optionalKey = process.env.POLLINATIONS_API_KEY?.trim();
      if (optionalKey) {
        headers.Authorization = `Bearer ${optionalKey}`;
      }

      const upstream = await fetch(imageUrl, {
        method: 'GET',
        signal: abortController.signal,
        headers,
      });

      const contentType = upstream.headers.get('content-type') || '';

      if (upstream.status === 402 || upstream.status === 429) {
        const rawErr = await upstream.text().catch(() => '');
        const retryAfterSeconds = parseRetryAfterSeconds(
          rawErr,
          upstream.headers.get('retry-after')
        );
        res.status(429).json({
          code: 'rate_limited',
          retryAfterSeconds,
          message: `Image studio is briefly cooling down. Please retry in ${retryAfterSeconds}s.`,
        });
        return;
      }

      if (!upstream.ok || !contentType.toLowerCase().startsWith('image/')) {
        const rawErr = await upstream.text().catch(() => '');
        const scrubbed = scrubUpstreamMediaNames(rawErr);
        res.status(502).json({
          code: 'upstream_error',
          message: scrubbed && scrubbed.length < 160
            ? scrubbed
            : 'Unable to generate image right now. Please try again in a moment.',
        });
        return;
      }

      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (bytes.length < 512) {
        res.status(502).json({
          code: 'invalid_image',
          message: 'Received an empty image. Please try again.',
        });
        return;
      }

      const mimeType = contentType.split(';')[0].trim() || 'image/jpeg';
      res.json({
        dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}`,
        mimeType,
        width,
        height,
        aspectRatio,
        seed,
      });
    } catch (err) {
      if (abortController.signal.aborted) {
        if (!res.writableEnded) {
          res.status(504).json({
            code: 'timeout',
            message: 'Image generation timed out. Please try again.',
          });
        }
        return;
      }
      res.status(502).json({
        code: 'network_error',
        message: err instanceof Error
          ? scrubUpstreamMediaNames(err.message) || 'Image generation failed right now.'
          : 'Image generation failed right now.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.post('/api/generate-video-script', async (req: Request, res: Response) => {
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const prompt = sanitizeMediaPrompt(rawBody.prompt);
    if (!prompt) {
      res.status(400).json({
        code: 'bad_request',
        message: 'Please enter a description for the video.',
      });
      return;
    }

    const durationSec = rawBody.durationSec === 8 || rawBody.durationSec === 10 ? rawBody.durationSec : 5;
    const aspectRatio = rawBody.aspectRatio === '9:16' ? '9:16' : '16:9';
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    if (!geminiKey) {
      res.json({
        storyboard: normalizeVideoStoryboard(null, prompt),
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Create a short cinematic video storyboard JSON for a ${durationSec}-second ${aspectRatio} video based on this prompt: "${prompt}".
Return strict JSON with keys:
- "title": short cinematic title (max 5 words)
- "scenePrompt": rich photorealistic still-frame image prompt describing the main visual scene, lighting, composition, and atmosphere (no text, no words, no watermarks in the image)
- "motion": one of "zoom-in", "zoom-out", "pan-left", "pan-right"
- "mood": one of "warm", "cool", "cinematic", "vibrant", "noir"
- "beats": array of 2 to 3 short on-screen caption lines (3 to 7 words each)`,
        system_instruction: 'Respond with valid JSON only. No markdown commentary.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
        store: false,
      });

      res.json({
        storyboard: normalizeVideoStoryboard(interaction.output_text, prompt),
      });
    } catch {
      res.json({
        storyboard: normalizeVideoStoryboard(null, prompt),
      });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
