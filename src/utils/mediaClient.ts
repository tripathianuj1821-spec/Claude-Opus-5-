import type {
  GeneratedImageData,
  GeneratedVideoData,
  MediaAspectRatio,
  VideoDurationPreset,
} from '../types';
import type { EffortLevel } from './effort';
import {
  computeKenBurnsTransform,
  getVideoCanvasDimensions,
  normalizeVideoStoryboard,
  type VideoMood,
  type VideoStoryboard,
} from './mediaGen';

export interface ImageGenerationResult {
  ok: boolean;
  image?: GeneratedImageData;
  error?: string;
  retryAfterSeconds?: number;
  aborted?: boolean;
}

export async function requestGeneratedImage(params: {
  prompt: string;
  aspectRatio: MediaAspectRatio;
  seed?: number;
  signal?: AbortSignal;
}): Promise<ImageGenerationResult> {
  try {
    const res = await fetch('/api/generate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        ...(typeof params.seed === 'number' ? { seed: params.seed } : {}),
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      dataUrl?: string;
      mimeType?: string;
      width?: number;
      height?: number;
      aspectRatio?: MediaAspectRatio;
      seed?: number;
      message?: string;
      retryAfterSeconds?: number;
    };

    if (!res.ok || !data.dataUrl) {
      return {
        ok: false,
        error: data.message || 'Unable to generate image right now. Please try again.',
        retryAfterSeconds:
          typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
      };
    }

    return {
      ok: true,
      image: {
        dataUrl: data.dataUrl,
        mimeType: data.mimeType || 'image/jpeg',
        width: data.width || 768,
        height: data.height || 768,
        aspectRatio: data.aspectRatio || params.aspectRatio,
        prompt: params.prompt,
        seed: typeof data.seed === 'number' ? data.seed : 0,
      },
    };
  } catch (err) {
    if (params.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, aborted: true };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error during image generation.',
    };
  }
}

export async function requestVideoStoryboard(params: {
  prompt: string;
  durationSec: VideoDurationPreset;
  aspectRatio: '16:9' | '9:16';
  effortLevel?: EffortLevel;
  signal?: AbortSignal;
}): Promise<VideoStoryboard> {
  try {
    const res = await fetch('/api/generate-video-script', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        prompt: params.prompt,
        durationSec: params.durationSec,
        aspectRatio: params.aspectRatio,
        effortLevel: params.effortLevel,
      }),
    });
    if (!res.ok) return normalizeVideoStoryboard(null, params.prompt);
    const data = (await res.json()) as { storyboard?: VideoStoryboard };
    if (data.storyboard && typeof data.storyboard.title === 'string') {
      return data.storyboard;
    }
  } catch {
    // Use safe deterministic storyboard fallback
  }
  return normalizeVideoStoryboard(null, params.prompt);
}

function getMoodFilter(mood: VideoMood): string {
  switch (mood) {
    case 'warm':
      return 'contrast(106%) saturate(114%) sepia(16%) brightness(102%)';
    case 'cool':
      return 'contrast(108%) saturate(90%) hue-rotate(8deg) brightness(99%)';
    case 'vibrant':
      return 'contrast(112%) saturate(132%) brightness(103%)';
    case 'noir':
      return 'grayscale(92%) contrast(124%) brightness(98%)';
    case 'cinematic':
    default:
      return 'contrast(110%) saturate(96%) sepia(8%) brightness(98%)';
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode generated keyframe visual.'));
    img.src = src;
  });
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser.');
  }
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function wrapCaptionLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

export async function renderAnimatedVideoFromImage(params: {
  imageDataUrl: string;
  storyboard: VideoStoryboard;
  aspectRatio: '16:9' | '9:16';
  durationSec: VideoDurationPreset;
  prompt: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<GeneratedVideoData> {
  const { width, height } = getVideoCanvasDimensions(params.aspectRatio);
  const img = await loadImageElement(params.imageDataUrl);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering context is unavailable.');
  }

  const mimeType = pickSupportedRecorderMime();
  const fps = 24;
  const stream = canvas.captureStream(fps);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_800_000 })
    : new MediaRecorder(stream);

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const totalMs = params.durationSec * 1000;
  const filterStr = getMoodFilter(params.storyboard.mood);
  const baseFont = params.aspectRatio === '9:16' ? 30 : 32;

  const drawFrame = (progress: number) => {
    ctx.save();
    ctx.fillStyle = '#0B0B0C';
    ctx.fillRect(0, 0, width, height);

    const { scale, offsetX, offsetY } = computeKenBurnsTransform(
      progress,
      params.storyboard.motion
    );

    // Cover-fit image inside canvas
    const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const canvasRatio = width / height;
    let drawW = width;
    let drawH = height;
    if (imgRatio > canvasRatio) {
      drawH = height;
      drawW = height * imgRatio;
    } else {
      drawW = width;
      drawH = width / Math.max(0.01, imgRatio);
    }
    drawW *= scale;
    drawH *= scale;

    const dx = (width - drawW) / 2 + offsetX * width;
    const dy = (height - drawH) / 2 + offsetY * height;

    ctx.filter = filterStr;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.filter = 'none';

    // Subtle cinematic vignette
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.28,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.46)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    // Subtle drifting light dust particles for alive motion
    ctx.fillStyle = 'rgba(255,244,228,0.16)';
    for (let i = 0; i < 16; i += 1) {
      const px = ((i * 197.3 + progress * width * (0.14 + (i % 3) * 0.08)) % (width + 20)) - 10;
      const py = ((i * 89.7 + Math.sin(progress * Math.PI * 2 + i) * 24) % height + height) % height;
      const radius = 1 + (i % 2) * 0.9;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle bottom readability gradient when beat captions appear
    const activeBeat = params.storyboard.beats.find(
      (b) => progress >= b.startRatio && progress <= b.endRatio
    );
    if (activeBeat) {
      const beatSpan = Math.max(0.01, activeBeat.endRatio - activeBeat.startRatio);
      const localP = (progress - activeBeat.startRatio) / beatSpan;
      const fadeIn = Math.min(1, localP / 0.18);
      const fadeOut = Math.min(1, (1 - localP) / 0.18);
      const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));

      const scrim = ctx.createLinearGradient(0, height * 0.62, 0, height);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(1, `rgba(0,0,0,${(0.62 * alpha).toFixed(3)})`);
      ctx.fillStyle = scrim;
      ctx.fillRect(0, height * 0.62, width, height * 0.38);

      ctx.globalAlpha = alpha;
      ctx.font = `600 ${baseFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#FFFFFF';

      const lines = wrapCaptionLines(ctx, activeBeat.text, width * 0.82);
      const lineH = baseFont * 1.28;
      const baseY = height * (params.aspectRatio === '9:16' ? 0.82 : 0.84) + (1 - alpha) * 12;
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, baseY - (lines.length - 1 - idx) * lineH);
      });
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }

    // Subtle cinema letterbox bars on 16:9
    if (params.aspectRatio === '16:9') {
      const barH = Math.round(height * 0.055);
      ctx.fillStyle = '#070708';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
    }

    // Smooth fade from/to black at clip edges
    if (progress < 0.08) {
      ctx.fillStyle = `rgba(0,0,0,${(1 - progress / 0.08).toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    } else if (progress > 0.9) {
      ctx.fillStyle = `rgba(0,0,0,${((progress - 0.9) / 0.1).toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  };

  // Render first frame before starting recorder so stream has valid pixels immediately
  drawFrame(0);

  return new Promise<GeneratedVideoData>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      stream.getTracks().forEach((t) => t.stop());
      params.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
      reject(new DOMException('Video generation aborted', 'AbortError'));
    };

    params.signal?.addEventListener('abort', onAbort);

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Failed to encode video in this browser.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const finalMime = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: finalMime });
      if (blob.size < 256) {
        reject(new Error('Rendered video was empty. Please try again.'));
        return;
      }
      const videoUrl = URL.createObjectURL(blob);
      params.onProgress?.(100);
      resolve({
        videoUrl,
        posterUrl: params.imageDataUrl,
        mimeType: finalMime,
        durationSec: params.durationSec,
        aspectRatio: params.aspectRatio,
        width,
        height,
        title: params.storyboard.title,
        motion: params.storyboard.motion,
        mood: params.storyboard.mood,
        prompt: params.prompt,
        beats: params.storyboard.beats,
      });
    };

    recorder.start(120);
    const startTs = performance.now();
    let lastReportedPct = -1;

    const tick = (now: number) => {
      if (settled) return;
      const elapsed = now - startTs;
      const progress = Math.min(1, elapsed / totalMs);
      drawFrame(progress);

      const pct = Math.min(99, Math.round(progress * 100));
      if (pct !== lastReportedPct && pct % 4 === 0) {
        lastReportedPct = pct;
        params.onProgress?.(pct);
      }

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setTimeout(() => {
          try {
            if (recorder.state !== 'inactive') recorder.stop();
          } catch {
            // ignore
          }
        }, 80);
      }
    };

    rafId = requestAnimationFrame(tick);
  });
}

export function triggerMediaDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
