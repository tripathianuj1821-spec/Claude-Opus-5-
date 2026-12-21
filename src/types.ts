export const PUBLIC_MODEL_NAME = 'Claude Opus 5';

export type DisplayBrand = 'Claude Opus 5' | 'Fable 5' | 'Astra 6.3';

export const DISPLAY_BRAND_OPTIONS: DisplayBrand[] = [
  'Claude Opus 5',
  'Fable 5',
  'Astra 6.3',
];

export type ProviderType =
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'gemini'
  | 'custom';

export type ModelSlotId = 'opus-5.5' | 'opus-4.8' | 'fable-5' | 'custom';

export type KeyStatus = 'active' | 'standby' | 'exhausted' | 'error' | 'disabled';

export interface ApiKeyConfig {
  id: string;
  label: string;
  slot: ModelSlotId;
  provider: ProviderType;
  modelId: string;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  priority: number;
  status: KeyStatus;
  cooldownMinutes: number;
  exhaustedUntil: number | null;
  lastError: string | null;
  lastTestedAt: number | null;
  lastLatencyMs: number | null;
  failureCount: number;
}

export type ChatMode = 'chat' | 'image' | 'video';

export type MediaAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export type VideoDurationPreset = 5 | 8 | 10;

export type VideoMotionStyle = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface GeneratedImageData {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  aspectRatio: MediaAspectRatio;
  prompt: string;
  seed: number;
}

export interface VideoBeat {
  text: string;
  startRatio: number;
  endRatio: number;
}

export interface GeneratedVideoData {
  videoUrl: string;
  posterUrl: string;
  mimeType: string;
  durationSec: number;
  aspectRatio: '16:9' | '9:16';
  width: number;
  height: number;
  title: string;
  motion: VideoMotionStyle;
  mood: 'warm' | 'cool' | 'cinematic' | 'vibrant' | 'noir';
  prompt: string;
  beats: VideoBeat[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  error?: string;
  retryAfterSeconds?: number;
  stopped?: boolean;
  mediaType?: 'image' | 'video';
  mediaPrompt?: string;
  mediaAspectRatio?: MediaAspectRatio;
  mediaDurationSec?: VideoDurationPreset;
  mediaStatus?: string;
  mediaProgress?: number;
  generatedImage?: GeneratedImageData;
  generatedVideo?: GeneratedVideoData;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface PersonaConfig {
  id: string;
  name: string;
  systemPrompt: string;
}

export type ThemeMode = 'light' | 'dark';

export interface ModelSlotPreset {
  id: ModelSlotId;
  label: string;
  defaultProvider: ProviderType;
  defaultModelId: string;
  defaultBaseUrl: string;
  description: string;
}

export const MODEL_SLOT_PRESETS: ModelSlotPreset[] = [
  {
    id: 'opus-5.5',
    label: 'Opus 5.5',
    defaultProvider: 'anthropic',
    defaultModelId: '',
    defaultBaseUrl: 'https://api.anthropic.com',
    description: 'Primary slot. Model is auto-detected from your API key.',
  },
  {
    id: 'opus-4.8',
    label: 'Opus 4.8',
    defaultProvider: 'anthropic',
    defaultModelId: '',
    defaultBaseUrl: 'https://api.anthropic.com',
    description: 'Secondary failover slot with automatic model detection.',
  },
  {
    id: 'fable-5',
    label: 'Fable 5',
    defaultProvider: 'openai',
    defaultModelId: '',
    defaultBaseUrl: 'https://api.openai.com/v1',
    description: 'Tertiary failover slot with automatic model detection.',
  },
  {
    id: 'custom',
    label: 'Custom',
    defaultProvider: 'custom',
    defaultModelId: '',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    description: 'Any OpenAI-compatible, Anthropic, Gemini, or custom endpoint.',
  },
];

export const PROVIDER_DEFAULTS: Record<
  ProviderType,
  { label: string; baseUrl: string; placeholderModel: string; keyPlaceholder: string }
> = {
  anthropic: {
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    placeholderModel: 'claude-opus-4-6',
    keyPlaceholder: 'sk-ant-api03-...',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    placeholderModel: 'gpt-4.1',
    keyPlaceholder: 'sk-proj-...',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    placeholderModel: 'anthropic/claude-opus-4',
    keyPlaceholder: 'sk-or-v1-...',
  },
  gemini: {
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    placeholderModel: 'gemini-helium',
    keyPlaceholder: 'AIzaSy...',
  },
  custom: {
    label: 'Custom OpenAI-Compatible',
    baseUrl: 'https://api.example.com/v1',
    placeholderModel: 'your-model-id',
    keyPlaceholder: 'Bearer API key...',
  },
};

export const PERSONA_PRESETS: PersonaConfig[] = [
  {
    id: 'default',
    name: 'Balanced Assistant',
    systemPrompt:
      'You are a thoughtful, precise, and direct AI assistant. Write clear, well-structured responses using Markdown when helpful. Explain trade-offs honestly and produce clean, production-ready code when asked.',
  },
  {
    id: 'engineer',
    name: 'Senior Engineer',
    systemPrompt:
      'You are a principal software engineer. Prioritize correctness, simplicity, security, and maintainability. Provide concrete code examples, call out edge cases, and keep explanations crisp and practical.',
  },
  {
    id: 'writer',
    name: 'Editorial Writer',
    systemPrompt:
      'You are a sharp editorial writer and strategist. Favor vivid clarity, concise structure, and strong voice. Eliminate fluff, clichés, and filler while preserving nuance and intent.',
  },
  {
    id: 'researcher',
    name: 'Research Analyst',
    systemPrompt:
      'You are a rigorous analytical researcher. Break complex questions into clear frameworks, state assumptions explicitly, compare multiple viewpoints, and summarize takeaways clearly.',
  },
];

export type WorkspaceMode = 'chat' | 'editor';

export type AspectRatioPreset = '16:9' | '9:16' | '1:1' | '4:5';

export type ExportQuality = '720p' | '1080p';

export type FitMode = 'cover' | 'contain';

export type TextPosition = 'top' | 'center' | 'bottom' | 'lower-third';

export type ColorLookId =
  | 'natural'
  | 'cinema'
  | 'noir'
  | 'warm-gold'
  | 'cool-slate'
  | 'vibrant'
  | 'vintage'
  | 'muted';

export interface ColorGrade {
  brightness: number; // 50 - 150 (100 = neutral)
  contrast: number; // 50 - 180 (100 = neutral)
  saturation: number; // 0 - 200 (100 = neutral)
  warmth: number; // 0 - 100 (sepia %)
  grayscale: number; // 0 - 100 (%)
  blur: number; // 0 - 10 (px)
  vignette: number; // 0 - 100 (%)
  letterbox: boolean; // cinema black bars
}

export interface ColorLookPreset {
  id: ColorLookId;
  label: string;
  grade: ColorGrade;
}

export interface VideoClip {
  id: string;
  name: string;
  sourceType: 'file' | 'sample';
  objectUrl?: string;
  sampleTheme?: 'sunset' | 'midnight' | 'studio';
  duration: number; // total source duration in seconds
  trimStart: number; // seconds into source
  trimEnd: number; // seconds into source
  speed: number; // 0.25 - 4
  volume: number; // 0 - 1.5
  muted: boolean;
  rotation: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  zoom: number; // 1 - 2.5
  fadeIn: number; // seconds 0 - 2
  fadeOut: number; // seconds 0 - 2
  lookId: ColorLookId;
  grade: ColorGrade;
  aspectFit?: FitMode;
}

export interface TextOverlay {
  id: string;
  text: string;
  startTime: number; // timeline seconds
  duration: number; // timeline seconds
  position: TextPosition;
  fontSize: number; // relative px at 720p base (20 - 84)
  color: string;
  backgroundBox: boolean;
  bold: boolean;
}

export interface EditorProjectState {
  clips: VideoClip[];
  overlays: TextOverlay[];
  aspectRatio: AspectRatioPreset;
  fitMode: FitMode;
  quality: ExportQuality;
  fps: 30 | 60;
}

export const DEFAULT_COLOR_GRADE: ColorGrade = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  grayscale: 0,
  blur: 0,
  vignette: 0,
  letterbox: false,
};

export const COLOR_LOOK_PRESETS: ColorLookPreset[] = [
  { id: 'natural', label: 'Natural', grade: { ...DEFAULT_COLOR_GRADE } },
  {
    id: 'cinema',
    label: 'Cinema',
    grade: {
      brightness: 96,
      contrast: 118,
      saturation: 88,
      warmth: 18,
      grayscale: 0,
      blur: 0,
      vignette: 35,
      letterbox: true,
    },
  },
  {
    id: 'noir',
    label: 'Noir B&W',
    grade: {
      brightness: 98,
      contrast: 132,
      saturation: 0,
      warmth: 0,
      grayscale: 100,
      blur: 0,
      vignette: 45,
      letterbox: false,
    },
  },
  {
    id: 'warm-gold',
    label: 'Warm Gold',
    grade: {
      brightness: 104,
      contrast: 110,
      saturation: 116,
      warmth: 28,
      grayscale: 0,
      blur: 0,
      vignette: 18,
      letterbox: false,
    },
  },
  {
    id: 'cool-slate',
    label: 'Cool Slate',
    grade: {
      brightness: 98,
      contrast: 114,
      saturation: 82,
      warmth: 0,
      grayscale: 12,
      blur: 0,
      vignette: 20,
      letterbox: false,
    },
  },
  {
    id: 'vibrant',
    label: 'Vibrant',
    grade: {
      brightness: 105,
      contrast: 116,
      saturation: 142,
      warmth: 6,
      grayscale: 0,
      blur: 0,
      vignette: 10,
      letterbox: false,
    },
  },
  {
    id: 'vintage',
    label: 'Vintage',
    grade: {
      brightness: 102,
      contrast: 92,
      saturation: 74,
      warmth: 42,
      grayscale: 0,
      blur: 0,
      vignette: 38,
      letterbox: false,
    },
  },
  {
    id: 'muted',
    label: 'Muted',
    grade: {
      brightness: 100,
      contrast: 94,
      saturation: 62,
      warmth: 8,
      grayscale: 0,
      blur: 0,
      vignette: 15,
      letterbox: false,
    },
  },
];

export const ASPECT_RATIO_OPTIONS: Array<{
  id: AspectRatioPreset;
  label: string;
  subtitle: string;
}> = [
  { id: '16:9', label: '16:9', subtitle: 'YouTube' },
  { id: '9:16', label: '9:16', subtitle: 'Reels / Shorts' },
  { id: '1:1', label: '1:1', subtitle: 'Square' },
  { id: '4:5', label: '4:5', subtitle: 'Portrait' },
];

