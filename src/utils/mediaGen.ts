import type {
  Conversation,
  MediaAspectRatio,
  VideoBeat,
  VideoDurationPreset,
  VideoMotionStyle,
} from '../types';

export const IMAGE_BASE_CREDITS = 1_200;
export const VIDEO_BASE_CREDITS = 3_500;
export const MAX_MEDIA_PROMPT_LENGTH = 600;

export const MEDIA_ASPECT_RATIOS: Array<{
  id: MediaAspectRatio;
  label: string;
  width: number;
  height: number;
}> = [
  { id: '1:1', label: '1:1', width: 768, height: 768 },
  { id: '16:9', label: '16:9', width: 896, height: 504 },
  { id: '9:16', label: '9:16', width: 504, height: 896 },
  { id: '4:3', label: '4:3', width: 832, height: 624 },
  { id: '3:4', label: '3:4', width: 624, height: 832 },
];

export const VIDEO_ASPECT_RATIOS: Array<'16:9' | '9:16'> = ['16:9', '9:16'];
export const VIDEO_DURATION_PRESETS: VideoDurationPreset[] = [5, 8, 10];

export function isValidMediaAspectRatio(value: unknown): value is MediaAspectRatio {
  return MEDIA_ASPECT_RATIOS.some((item) => item.id === value);
}

export function getImageDimensions(aspectRatio: MediaAspectRatio | string | undefined): {
  aspectRatio: MediaAspectRatio;
  width: number;
  height: number;
} {
  const match = MEDIA_ASPECT_RATIOS.find((item) => item.id === aspectRatio) ?? MEDIA_ASPECT_RATIOS[0];
  return {
    aspectRatio: match.id,
    width: match.width,
    height: match.height,
  };
}

export function getVideoCanvasDimensions(aspectRatio: '16:9' | '9:16'): {
  width: number;
  height: number;
} {
  return aspectRatio === '9:16' ? { width: 540, height: 960 } : { width: 960, height: 540 };
}

export function sanitizeMediaPrompt(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_MEDIA_PROMPT_LENGTH);
}

export function parseRetryAfterSeconds(rawText: string, headerValue?: string | null): number {
  if (headerValue) {
    const parsedHeader = Number(headerValue.trim());
    if (Number.isFinite(parsedHeader) && parsedHeader > 0) {
      return Math.min(180, Math.max(1, Math.ceil(parsedHeader)));
    }
  }
  const match = rawText.match(/retry\s+after\s+(\d+)\s*s/i);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(180, Math.max(1, Math.ceil(secs)));
    }
  }
  return 45;
}

export type VideoMood = 'warm' | 'cool' | 'cinematic' | 'vibrant' | 'noir';

export interface VideoStoryboard {
  title: string;
  scenePrompt: string;
  motion: VideoMotionStyle;
  mood: VideoMood;
  beats: VideoBeat[];
}

const VALID_MOTIONS: ReadonlySet<string> = new Set([
  'zoom-in',
  'zoom-out',
  'pan-left',
  'pan-right',
]);

const VALID_MOODS: ReadonlySet<string> = new Set([
  'warm',
  'cool',
  'cinematic',
  'vibrant',
  'noir',
]);

function deriveFallbackTitle(prompt: string): string {
  const words = prompt.trim().split(/\s+/).filter(Boolean).slice(0, 5);
  const title = words.join(' ');
  return title ? title.charAt(0).toUpperCase() + title.slice(1) : 'Cinematic Scene';
}

export function normalizeVideoStoryboard(
  rawText: string | null | undefined,
  fallbackPrompt: string
): VideoStoryboard {
  const cleanFallback = sanitizeMediaPrompt(fallbackPrompt) || 'Cinematic landscape at golden hour';
  const defaultStoryboard: VideoStoryboard = {
    title: deriveFallbackTitle(cleanFallback),
    scenePrompt: `${cleanFallback}, cinematic lighting, ultra detailed, photorealistic wide shot, 35mm film grain`,
    motion: 'zoom-in',
    mood: 'cinematic',
    beats: [
      { text: deriveFallbackTitle(cleanFallback), startRatio: 0.08, endRatio: 0.45 },
      { text: 'Crafted in motion', startRatio: 0.52, endRatio: 0.9 },
    ],
  };

  if (!rawText || typeof rawText !== 'string') {
    return defaultStoryboard;
  }

  let parsed: Record<string, unknown> | null = null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] ?? rawText.match(/\{[\s\S]*\}/)?.[0] ?? rawText;

  try {
    const obj = JSON.parse(candidate) as unknown;
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      parsed = obj as Record<string, unknown>;
    }
  } catch {
    return defaultStoryboard;
  }

  if (!parsed) return defaultStoryboard;

  const title =
    typeof parsed.title === 'string' && parsed.title.trim().length > 0
      ? parsed.title.trim().slice(0, 48)
      : defaultStoryboard.title;

  const scenePrompt =
    typeof parsed.scenePrompt === 'string' && parsed.scenePrompt.trim().length > 10
      ? sanitizeMediaPrompt(parsed.scenePrompt)
      : defaultStoryboard.scenePrompt;

  const motion: VideoMotionStyle =
    typeof parsed.motion === 'string' && VALID_MOTIONS.has(parsed.motion)
      ? (parsed.motion as VideoMotionStyle)
      : 'zoom-in';

  const mood: VideoMood =
    typeof parsed.mood === 'string' && VALID_MOODS.has(parsed.mood)
      ? (parsed.mood as VideoMood)
      : 'cinematic';

  const rawBeats = Array.isArray(parsed.beats) ? parsed.beats : [];
  const validTexts = rawBeats
    .map((item) => {
      if (typeof item === 'string') return item.trim().slice(0, 64);
      if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
        return ((item as { text: string }).text).trim().slice(0, 64);
      }
      return '';
    })
    .filter(Boolean)
    .slice(0, 3);

  let beats: VideoBeat[] = defaultStoryboard.beats;
  if (validTexts.length > 0) {
    const span = 0.84 / validTexts.length;
    beats = validTexts.map((text, idx) => ({
      text,
      startRatio: Number((0.08 + idx * span).toFixed(2)),
      endRatio: Number((0.08 + (idx + 1) * span - 0.04).toFixed(2)),
    }));
  }

  return { title, scenePrompt, motion, mood, beats };
}

export function computeKenBurnsTransform(
  progress: number,
  motion: VideoMotionStyle
): { scale: number; offsetX: number; offsetY: number } {
  const clamped = Math.max(0, Math.min(1, progress));
  // Smooth ease-in-out cubic
  const eased = clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;

  switch (motion) {
    case 'zoom-out':
      return {
        scale: 1.18 - 0.14 * eased,
        offsetX: (0.5 - eased) * 0.025,
        offsetY: 0,
      };
    case 'pan-left':
      return {
        scale: 1.14,
        offsetX: 0.045 - 0.09 * eased,
        offsetY: (eased - 0.5) * 0.012,
      };
    case 'pan-right':
      return {
        scale: 1.14,
        offsetX: -0.045 + 0.09 * eased,
        offsetY: (0.5 - eased) * 0.012,
      };
    case 'zoom-in':
    default:
      return {
        scale: 1.03 + 0.15 * eased,
        offsetX: (eased - 0.5) * 0.02,
        offsetY: -0.015 * eased,
      };
  }
}

export function sanitizeConversationsForStorage(conversations: Conversation[]): Conversation[] {
  return conversations.map((conv) => ({
    ...conv,
    messages: conv.messages.map((msg) => {
      const next = { ...msg };
      // Strip volatile blob URLs (invalid after reload) and huge embedded data URLs from localStorage
      if (next.generatedVideo) {
        const { videoUrl, posterUrl, ...rest } = next.generatedVideo;
        next.generatedVideo = {
          ...rest,
          videoUrl: videoUrl.startsWith('blob:') ? '' : videoUrl,
          posterUrl: posterUrl.length > 150_000 ? '' : posterUrl,
        };
      }
      if (next.generatedImage && next.generatedImage.dataUrl.length > 250_000) {
        // Keep metadata record without exceeding localStorage 5MB quota
        next.generatedImage = {
          ...next.generatedImage,
          dataUrl: '',
        };
      }
      delete next.mediaStatus;
      delete next.mediaProgress;
      return next;
    }),
  }));
}

export function scrubUpstreamMediaNames(message: string): string {
  return message
    .replace(/https?:\/\/[^\s]*pollinations\.ai[^\s]*/gi, '')
    .replace(/pollinations(?:\.ai)?/gi, 'service')
    .replace(/\bapi\s*key\b/gi, 'configuration')
    .replace(/\s+/g, ' ')
    .trim();
}
