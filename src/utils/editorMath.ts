import {
  COLOR_LOOK_PRESETS,
  type AspectRatioPreset,
  type ColorGrade,
  type ColorLookId,
  type EditorProjectState,
  type ExportQuality,
  type TextOverlay,
  type TextPosition,
  type VideoClip,
} from '../types';

export interface ActiveClipLookup {
  clip: VideoClip;
  index: number;
  clipStartTime: number;
  clipDuration: number;
  sourceTime: number;
  localTime: number;
}

export interface EditorEditCommand {
  summary: string;
  aspectRatio?: AspectRatioPreset;
  lookId?: ColorLookId;
  gradePatch?: Partial<ColorGrade>;
  speed?: number;
  fadeIn?: number;
  fadeOut?: number;
  muted?: boolean;
  addOverlay?: {
    text: string;
    position?: TextPosition;
    startTime?: number;
    duration?: number;
    fontSize?: number;
    color?: string;
    backgroundBox?: boolean;
    bold?: boolean;
  };
}

export const MIN_CLIP_DURATION = 0.25;

export function getClipDuration(clip: Pick<VideoClip, 'trimStart' | 'trimEnd' | 'speed'>): number {
  const safeSpeed = Math.max(0.25, Math.min(4, clip.speed || 1));
  const raw = Math.max(MIN_CLIP_DURATION, clip.trimEnd - clip.trimStart);
  return raw / safeSpeed;
}

export function getTotalTimelineDuration(clips: VideoClip[]): number {
  return clips.reduce((sum, clip) => sum + getClipDuration(clip), 0);
}

export function getClipStartTime(clips: VideoClip[], index: number): number {
  let acc = 0;
  for (let i = 0; i < Math.min(index, clips.length); i += 1) {
    acc += getClipDuration(clips[i]);
  }
  return acc;
}

export function findClipAtTime(clips: VideoClip[], timelineTime: number): ActiveClipLookup | null {
  if (clips.length === 0) return null;
  const total = getTotalTimelineDuration(clips);
  const clamped = Math.max(0, Math.min(timelineTime, total));

  let cursor = 0;
  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i];
    const clipDuration = getClipDuration(clip);
    const clipEnd = cursor + clipDuration;
    const isLast = i === clips.length - 1;

    if (clamped < clipEnd || isLast) {
      const localTime = Math.max(0, Math.min(clipDuration, clamped - cursor));
      const safeSpeed = Math.max(0.25, Math.min(4, clip.speed || 1));
      const sourceTime = Math.max(
        clip.trimStart,
        Math.min(clip.trimEnd, clip.trimStart + localTime * safeSpeed)
      );
      return {
        clip,
        index: i,
        clipStartTime: cursor,
        clipDuration,
        sourceTime,
        localTime,
      };
    }
    cursor = clipEnd;
  }

  return null;
}

export function trimClipBounds(
  clip: VideoClip,
  nextTrimStart: number,
  nextTrimEnd: number
): VideoClip {
  const safeStart = Math.max(0, Math.min(nextTrimStart, clip.duration - MIN_CLIP_DURATION));
  const safeEnd = Math.min(clip.duration, Math.max(nextTrimEnd, safeStart + MIN_CLIP_DURATION));
  return {
    ...clip,
    trimStart: Number(safeStart.toFixed(3)),
    trimEnd: Number(safeEnd.toFixed(3)),
  };
}

export function splitClipAtTime(
  clips: VideoClip[],
  timelineTime: number,
  newId: () => string = () => `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
): { clips: VideoClip[]; splitClipId: string | null } {
  const lookup = findClipAtTime(clips, timelineTime);
  if (!lookup) return { clips, splitClipId: null };

  const { clip, index, sourceTime } = lookup;
  const minSourceGap = Math.max(MIN_CLIP_DURATION, 0.25 * clip.speed);

  if (sourceTime - clip.trimStart < minSourceGap || clip.trimEnd - sourceTime < minSourceGap) {
    return { clips, splitClipId: null };
  }

  const cutPoint = Number(sourceTime.toFixed(3));
  const partA: VideoClip = {
    ...clip,
    trimEnd: cutPoint,
    fadeOut: 0,
  };
  const partB: VideoClip = {
    ...clip,
    id: newId(),
    name: clip.name.endsWith(' (Pt 2)') ? clip.name : `${clip.name} (Pt 2)`,
    trimStart: cutPoint,
    fadeIn: 0,
    grade: { ...clip.grade },
  };

  const next = [...clips];
  next.splice(index, 1, partA, partB);
  return { clips: next, splitClipId: partB.id };
}

export function moveClip(clips: VideoClip[], fromIndex: number, toIndex: number): VideoClip[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= clips.length ||
    toIndex >= clips.length
  ) {
    return clips;
  }
  const next = [...clips];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function getCanvasDimensions(
  aspectRatio: AspectRatioPreset,
  quality: ExportQuality
): { width: number; height: number } {
  const high = quality === '1080p';
  switch (aspectRatio) {
    case '9:16':
      return high ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
    case '1:1':
      return high ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
    case '4:5':
      return high ? { width: 1080, height: 1350 } : { width: 720, height: 900 };
    case '16:9':
    default:
      return high ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  }
}

export function buildCssFilterString(grade: ColorGrade): string {
  const parts: string[] = [];
  if (grade.brightness !== 100) parts.push(`brightness(${grade.brightness}%)`);
  if (grade.contrast !== 100) parts.push(`contrast(${grade.contrast}%)`);
  if (grade.saturation !== 100) parts.push(`saturate(${grade.saturation}%)`);
  if (grade.warmth > 0) parts.push(`sepia(${grade.warmth}%)`);
  if (grade.grayscale > 0) parts.push(`grayscale(${grade.grayscale}%)`);
  if (grade.blur > 0) parts.push(`blur(${grade.blur}px)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatCompactDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (safe < 60) return `${safe.toFixed(1)}s`;
  const mins = Math.floor(safe / 60);
  const secs = Math.round(safe % 60);
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export function getActiveOverlaysAtTime(overlays: TextOverlay[], time: number): TextOverlay[] {
  return overlays.filter((o) => time >= o.startTime && time <= o.startTime + o.duration);
}

export function getPresetGrade(lookId: ColorLookId): ColorGrade {
  const found = COLOR_LOOK_PRESETS.find((p) => p.id === lookId) ?? COLOR_LOOK_PRESETS[0];
  return { ...found.grade };
}

function extractQuotedText(prompt: string): string | null {
  const match = prompt.match(/["'“”]([^"'“”]{2,80})["'“”]/);
  if (match && match[1].trim()) return match[1].trim();
  const titled = prompt.match(/(?:title|text|caption|likho|naam)\s*[:=-]\s*([^\n,.]{2,60})/i);
  if (titled && titled[1].trim()) return titled[1].trim();
  return null;
}

export function parseAiEditPrompt(rawPrompt: string, totalDuration: number): EditorEditCommand {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();
  const notes: string[] = [];
  const command: EditorEditCommand = { summary: '' };

  if (/\b(9:16|reel|reels|short|shorts|tiktok|vertical|portrait reel)\b/.test(lower)) {
    command.aspectRatio = '9:16';
    notes.push('9:16 vertical format');
  } else if (/\b(1:1|square|instagram post)\b/.test(lower)) {
    command.aspectRatio = '1:1';
    notes.push('1:1 square format');
  } else if (/\b(4:5|portrait|insta)\b/.test(lower)) {
    command.aspectRatio = '4:5';
    notes.push('4:5 portrait format');
  } else if (/\b(16:9|youtube|landscape|wide|horizontal)\b/.test(lower)) {
    command.aspectRatio = '16:9';
    notes.push('16:9 landscape format');
  }

  if (/\b(noir|black\s*(?:&|and)\s*white|b&w|monochrome|grayscale)\b/.test(lower)) {
    command.lookId = 'noir';
    notes.push('Noir B&W grade');
  } else if (/\b(cinema|cinematic|film|movie|dramatic|hollywood)\b/.test(lower)) {
    command.lookId = 'cinema';
    notes.push('Cinema color grade + letterbox');
  } else if (/\b(warm|gold|golden|sunset|sunny|dhoop)\b/.test(lower)) {
    command.lookId = 'warm-gold';
    notes.push('Warm Gold look');
  } else if (/\b(cool|cold|blue|slate|moody|winter|night)\b/.test(lower)) {
    command.lookId = 'cool-slate';
    notes.push('Cool Slate grade');
  } else if (/\b(vintage|retro|old|classic|90s)\b/.test(lower)) {
    command.lookId = 'vintage';
    notes.push('Vintage film look');
  } else if (/\b(vibrant|pop|bright|colorful|vivid|punchy|enhance|auto)\b/.test(lower)) {
    command.lookId = 'vibrant';
    notes.push('Vibrant enhancement');
  } else if (/\b(muted|soft|matte|calm|minimal|desaturated)\b/.test(lower)) {
    command.lookId = 'muted';
    notes.push('Muted matte look');
  } else if (/\b(reset|natural|original|normal)\b/.test(lower)) {
    command.lookId = 'natural';
    notes.push('Natural color reset');
  }

  const gradePatch: Partial<ColorGrade> = {};
  if (/\b(black bars|letterbox|bars|widescreen bars|patti)\b/.test(lower)) {
    gradePatch.letterbox = true;
    if (!notes.some((n) => n.includes('letterbox'))) notes.push('cinema bars');
  }
  if (/\b(no bars|remove bars)\b/.test(lower)) {
    gradePatch.letterbox = false;
  }
  if (/\b(vignette|dark edges)\b/.test(lower)) {
    gradePatch.vignette = 42;
    notes.push('vignette');
  }
  if (/\b(blur|soft focus|dreamy)\b/.test(lower)) {
    gradePatch.blur = 2;
    notes.push('subtle soft blur');
  }
  if (Object.keys(gradePatch).length > 0) {
    command.gradePatch = gradePatch;
  }

  const explicitSpeed = lower.match(/(\d(?:\.\d{1,2})?)\s*x\b/);
  if (explicitSpeed) {
    const parsed = Number(explicitSpeed[1]);
    if (parsed >= 0.25 && parsed <= 4) {
      command.speed = parsed;
      notes.push(`${parsed}x speed`);
    }
  } else if (/\b(slow\s*mo|slow\s*motion|slow|dheere|slomo)\b/.test(lower)) {
    command.speed = 0.5;
    notes.push('0.5x slow motion');
  } else if (/\b(fast|speed up|montage|hyperlapse|tez|energetic|quick)\b/.test(lower)) {
    command.speed = 1.5;
    notes.push('1.5x energetic pace');
  }

  if (/\b(fade|smooth transition|smooth intro|outro|dip to black)\b/.test(lower)) {
    command.fadeIn = 0.6;
    command.fadeOut = 0.8;
    notes.push('smooth fade in/out');
  }

  if (/\b(mute|silent|no audio|remove sound|awaz band)\b/.test(lower)) {
    command.muted = true;
    notes.push('muted audio');
  } else if (/\b(unmute|audio on|sound on)\b/.test(lower)) {
    command.muted = false;
  }

  const quotedText = extractQuotedText(prompt);
  if (quotedText || /\b(title|caption|text|lower third|intro text|subtitle)\b/.test(lower)) {
    const position: TextPosition = /\b(top|upper)\b/.test(lower)
      ? 'top'
      : /\b(lower third|name plate)\b/.test(lower)
        ? 'lower-third'
        : /\b(bottom|subtitle|caption)\b/.test(lower)
          ? 'bottom'
          : 'center';

    const overlayDur = Math.max(2, Math.min(4, totalDuration > 0 ? totalDuration * 0.6 : 3.5));
    command.addOverlay = {
      text: quotedText ?? 'Featured Story',
      position,
      startTime: 0,
      duration: Number(overlayDur.toFixed(1)),
      fontSize: position === 'center' ? 54 : 38,
      color: '#FFFFFF',
      backgroundBox: position !== 'center',
      bold: true,
    };
    notes.push(`text "${command.addOverlay.text}"`);
  }

  if (notes.length === 0) {
    command.lookId = 'cinema';
    command.fadeIn = 0.5;
    command.fadeOut = 0.6;
    command.summary = 'Applied balanced Cinema grade with smooth fade in and fade out.';
    return command;
  }

  command.summary = `Applied ${notes.join(', ')}.`;
  return command;
}

const VALID_ASPECT_RATIOS = new Set<AspectRatioPreset>(['16:9', '9:16', '1:1', '4:5']);
const VALID_LOOK_IDS = new Set<ColorLookId>(COLOR_LOOK_PRESETS.map((p) => p.id));
const VALID_TEXT_POSITIONS = new Set<TextPosition>(['top', 'center', 'bottom', 'lower-third']);

function clampNum(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, value));
}

export function sanitizeAiCommand(
  raw: unknown,
  fallback: EditorEditCommand,
  totalDuration: number
): EditorEditCommand {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const next: EditorEditCommand = {
    summary:
      typeof obj.summary === 'string' && obj.summary.trim()
        ? obj.summary.trim().slice(0, 180)
        : fallback.summary,
  };

  const ratio =
    typeof obj.aspectRatio === 'string' && VALID_ASPECT_RATIOS.has(obj.aspectRatio as AspectRatioPreset)
      ? (obj.aspectRatio as AspectRatioPreset)
      : fallback.aspectRatio;
  if (ratio) next.aspectRatio = ratio;

  const lookId =
    typeof obj.lookId === 'string' && VALID_LOOK_IDS.has(obj.lookId as ColorLookId)
      ? (obj.lookId as ColorLookId)
      : fallback.lookId;
  if (lookId) next.lookId = lookId;

  const speed = clampNum(obj.speed, 0.25, 4) ?? fallback.speed;
  if (speed !== undefined) next.speed = speed;

  const fadeIn = clampNum(obj.fadeIn, 0, 2) ?? fallback.fadeIn;
  if (fadeIn !== undefined) next.fadeIn = fadeIn;

  const fadeOut = clampNum(obj.fadeOut, 0, 2) ?? fallback.fadeOut;
  if (fadeOut !== undefined) next.fadeOut = fadeOut;

  const muted = typeof obj.muted === 'boolean' ? obj.muted : fallback.muted;
  if (muted !== undefined) next.muted = muted;

  const patch: Partial<ColorGrade> = { ...(fallback.gradePatch ?? {}) };
  if (obj.gradePatch && typeof obj.gradePatch === 'object') {
    const gp = obj.gradePatch as Record<string, unknown>;
    const brightness = clampNum(gp.brightness, 50, 150);
    const contrast = clampNum(gp.contrast, 50, 180);
    const saturation = clampNum(gp.saturation, 0, 200);
    const warmth = clampNum(gp.warmth, 0, 100);
    const grayscale = clampNum(gp.grayscale, 0, 100);
    const blur = clampNum(gp.blur, 0, 8);
    const vignette = clampNum(gp.vignette, 0, 100);
    if (brightness !== undefined) patch.brightness = brightness;
    if (contrast !== undefined) patch.contrast = contrast;
    if (saturation !== undefined) patch.saturation = saturation;
    if (warmth !== undefined) patch.warmth = warmth;
    if (grayscale !== undefined) patch.grayscale = grayscale;
    if (blur !== undefined) patch.blur = blur;
    if (vignette !== undefined) patch.vignette = vignette;
    if (typeof gp.letterbox === 'boolean') patch.letterbox = gp.letterbox;
  }
  if (Object.keys(patch).length > 0) next.gradePatch = patch;

  if (obj.addOverlay && typeof obj.addOverlay === 'object') {
    const ov = obj.addOverlay as Record<string, unknown>;
    const text = typeof ov.text === 'string' ? ov.text.trim().slice(0, 80) : '';
    if (text) {
      const pos =
        typeof ov.position === 'string' && VALID_TEXT_POSITIONS.has(ov.position as TextPosition)
          ? (ov.position as TextPosition)
          : 'center';
      const maxDur = Math.max(0.5, totalDuration || 4);
      const startTime = clampNum(ov.startTime, 0, Math.max(0, maxDur - 0.5)) ?? 0;
      const duration = clampNum(ov.duration, 0.5, maxDur) ?? Math.min(3.5, maxDur);
      next.addOverlay = {
        text,
        position: pos,
        startTime,
        duration,
        fontSize: clampNum(ov.fontSize, 22, 82) ?? (pos === 'center' ? 52 : 36),
        color:
          typeof ov.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(ov.color)
            ? ov.color
            : '#FFFFFF',
        backgroundBox: typeof ov.backgroundBox === 'boolean' ? ov.backgroundBox : pos !== 'center',
        bold: typeof ov.bold === 'boolean' ? ov.bold : true,
      };
    }
  } else if (fallback.addOverlay) {
    next.addOverlay = fallback.addOverlay;
  }

  return next;
}

export function applyEditorCommand(
  state: EditorProjectState,
  command: EditorEditCommand,
  createId: () => string = () => `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
): EditorProjectState {
  const nextClips = state.clips.map((clip, idx, arr) => {
    const baseGrade = command.lookId ? getPresetGrade(command.lookId) : { ...clip.grade };
    const mergedGrade = command.gradePatch ? { ...baseGrade, ...command.gradePatch } : baseGrade;
    return {
      ...clip,
      lookId: command.lookId ?? clip.lookId,
      grade: mergedGrade,
      speed: command.speed ?? clip.speed,
      muted: command.muted ?? clip.muted,
      fadeIn: command.fadeIn !== undefined && idx === 0 ? command.fadeIn : clip.fadeIn,
      fadeOut:
        command.fadeOut !== undefined && idx === arr.length - 1 ? command.fadeOut : clip.fadeOut,
    };
  });

  const totalDur = getTotalTimelineDuration(nextClips);
  const nextOverlays = command.addOverlay
    ? [
        ...state.overlays,
        {
          id: createId(),
          text: command.addOverlay.text,
          startTime: Math.max(
            0,
            Math.min(
              command.addOverlay.startTime ?? 0,
              Math.max(0, totalDur - 0.5)
            )
          ),
          duration: Math.max(
            0.5,
            Math.min(command.addOverlay.duration ?? 3.5, Math.max(0.5, totalDur || 3.5))
          ),
          position: command.addOverlay.position ?? 'center',
          fontSize: command.addOverlay.fontSize ?? 48,
          color: command.addOverlay.color ?? '#FFFFFF',
          backgroundBox: command.addOverlay.backgroundBox ?? false,
          bold: command.addOverlay.bold ?? true,
        },
      ]
    : state.overlays;

  return {
    ...state,
    aspectRatio: command.aspectRatio ?? state.aspectRatio,
    clips: nextClips,
    overlays: nextOverlays,
  };
}
