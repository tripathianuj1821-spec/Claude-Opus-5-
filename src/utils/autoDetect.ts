import type { ProviderType } from '../types';

export interface DetectedProvider {
  provider: ProviderType;
  baseUrl: string;
  label: string;
  detected: boolean;
}

export const PLACEHOLDER_MODEL_IDS = new Set([
  'claude-opus-5-5',
  'claude-opus-4-8',
  'fable-5',
  'opus-5.5',
  'opus-4.8',
  'auto',
]);

export function isPlaceholderModelId(modelId: string): boolean {
  const clean = modelId.trim().toLowerCase();
  return !clean || PLACEHOLDER_MODEL_IDS.has(clean);
}

export function detectProviderFromKey(rawKey: string): DetectedProvider {
  const key = rawKey.trim();

  if (key.startsWith('sk-ant-')) {
    return {
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      label: 'Anthropic',
      detected: true,
    };
  }

  if (key.startsWith('sk-or-')) {
    return {
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      label: 'OpenRouter',
      detected: true,
    };
  }

  if (key.startsWith('AIza')) {
    return {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
      label: 'Gemini',
      detected: true,
    };
  }

  if (key.startsWith('gsk_')) {
    return {
      provider: 'custom',
      baseUrl: 'https://api.groq.com/openai/v1',
      label: 'Groq',
      detected: true,
    };
  }

  if (key.startsWith('xai-')) {
    return {
      provider: 'custom',
      baseUrl: 'https://api.x.ai/v1',
      label: 'xAI',
      detected: true,
    };
  }

  if (key.startsWith('pplx-')) {
    return {
      provider: 'custom',
      baseUrl: 'https://api.perplexity.ai',
      label: 'Perplexity',
      detected: true,
    };
  }

  if (key.startsWith('nvapi-')) {
    return {
      provider: 'custom',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      label: 'NVIDIA',
      detected: true,
    };
  }

  if (key.startsWith('hf_')) {
    return {
      provider: 'custom',
      baseUrl: 'https://router.huggingface.co/v1',
      label: 'Hugging Face',
      detected: true,
    };
  }

  if (key.startsWith('fw_')) {
    return {
      provider: 'custom',
      baseUrl: 'https://api.fireworks.ai/inference/v1',
      label: 'Fireworks',
      detected: true,
    };
  }

  if (key.startsWith('sk-')) {
    return {
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      label: 'OpenAI',
      detected: true,
    };
  }

  return {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    label: 'OpenAI-Compatible',
    detected: false,
  };
}
