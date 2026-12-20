import {
  DEFAULT_COLOR_GRADE,
  type FitMode,
  type TextOverlay,
  type VideoClip,
} from '../types';
import {
  buildCssFilterString,
  findClipAtTime,
  getActiveOverlaysAtTime,
  getCanvasDimensions,
  getTotalTimelineDuration,
  type ActiveClipLookup,
} from './editorMath';
import type { EditorProjectState } from '../types';

export interface SampleThemePalette {
  top: string;
  mid: string;
  bottom: string;
  accent: string;
  ring: string;
  label: string;
}

const SAMPLE_PALETTES: Record<'sunset' | 'midnight' | 'studio', SampleThemePalette> = {
  sunset: {
    top: '#1C1622',
    mid: '#7B3429',
    bottom: '#E38A53',
    accent: '#FFD9B3',
    ring: 'rgba(255,217,179,0.28)',
    label: 'Golden Hour Reel',
  },
  midnight: {
    top: '#0B1220',
    mid: '#1D3354',
    bottom: '#467599',
    accent: '#D8F3FF',
    ring: 'rgba(216,243,255,0.24)',
    label: 'Night Drive Sequence',
  },
  studio: {
    top: '#1B1A18',
    mid: '#3B342E',
    bottom: '#8A5A44',
    accent: '#F5E7DC',
    ring: 'rgba(245,231,220,0.24)',
    label: 'Minimalist Studio Shot',
  },
};

export function createSampleClip(
  theme: 'sunset' | 'midnight' | 'studio' = 'sunset',
  duration = 8
): VideoClip {
  const palette = SAMPLE_PALETTES[theme];
  return {
    id: `sample-${theme}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: palette.label,
    sourceType: 'sample',
    sampleTheme: theme,
    duration,
    trimStart: 0,
    trimEnd: duration,
    speed: 1,
    volume: 1,
    muted: false,
    rotation: 0,
    flipH: false,
    flipV: false,
    zoom: 1,
    fadeIn: 0,
    fadeOut: 0,
    lookId: 'natural',
    grade: { ...DEFAULT_COLOR_GRADE },
  };
}

export async function probeVideoMetadata(
  objectUrl: string
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timed out reading video metadata.'));
    }, 10_000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      cleanup();
      resolve({ duration, width, height });
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Unsupported video format. Try MP4, WebM, or MOV.'));
    };

    video.src = objectUrl;
  });
}

function drawSampleScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: 'sunset' | 'midnight' | 'studio',
  sourceTime: number,
  duration: number
): void {
  const palette = SAMPLE_PALETTES[theme];
  const progress = duration > 0 ? (sourceTime % duration) / duration : 0;
  const angle = progress * Math.PI * 2;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, width * 0.2, height);
  grad.addColorStop(0, palette.top);
  grad.addColorStop(0.55, palette.mid);
  grad.addColorStop(1, palette.bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Moving warm/cool orb
  const sunX = width * (0.28 + 0.44 * progress);
  const sunY = height * (0.46 - 0.12 * Math.sin(progress * Math.PI));
  const sunRadius = Math.min(width, height) * 0.18;

  const glow = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.1, sunX, sunY, sunRadius * 2.2);
  glow.addColorStop(0, palette.accent);
  glow.addColorStop(0.45, palette.ring);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunRadius * 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Layered horizon silhouettes for realistic depth & parallax
  const baseLine = height * 0.66;
  ctx.fillStyle = 'rgba(12, 11, 14, 0.34)';
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width; x += width / 16) {
    const wave =
      Math.sin((x / width) * Math.PI * 3 + angle * 0.35) * (height * 0.045) +
      Math.cos((x / width) * Math.PI * 5 - progress * 2) * (height * 0.02);
    ctx.lineTo(x, baseLine - height * 0.04 + wave);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(8, 8, 10, 0.62)';
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width; x += width / 20) {
    const ridge = Math.sin((x / width) * Math.PI * 4 - angle * 0.6) * (height * 0.032);
    ctx.lineTo(x, baseLine + height * 0.05 + ridge);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  // Subtle architectural camera framing guides
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = Math.max(1, width * 0.0015);
  const pad = Math.min(width, height) * 0.06;
  const corner = Math.min(width, height) * 0.045;
  // Top-left & bottom-right viewfinders
  ctx.beginPath();
  ctx.moveTo(pad, pad + corner);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + corner, pad);
  ctx.moveTo(width - pad - corner, height - pad);
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(width - pad, height - pad - corner);
  ctx.stroke();

  // Subtle floating particles
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  for (let i = 0; i < 14; i += 1) {
    const px = ((i * 197.3 + progress * width * (0.2 + (i % 3) * 0.12)) % (width + 40)) - 20;
    const py = ((i * 89.7 + Math.sin(angle + i) * 32) % (height * 0.7)) + height * 0.08;
    const r = (i % 3) + 1.5;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlays: TextOverlay[]
): void {
  const scale = Math.min(width, height) / 720;

  for (const overlay of overlays) {
    if (!overlay.text.trim()) continue;
    const fontSize = Math.max(16, Math.round(overlay.fontSize * scale));
    const weight = overlay.bold ? '700' : '500';
    ctx.save();
    ctx.font = `${weight} ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    const maxWidth = width * 0.84;
    const words = overlay.text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const testLine = current ? `${current} ${word}` : word;
      if (ctx.measureText(testLine).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = testLine;
      }
    }
    if (current) lines.push(current);

    const lineHeight = fontSize * 1.24;
    const blockHeight = lines.length * lineHeight;
    const longestLine = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);

    let centerX = width / 2;
    let centerY = height / 2;
    ctx.textAlign = 'center';

    if (overlay.position === 'top') {
      centerY = height * 0.14 + blockHeight / 2;
    } else if (overlay.position === 'bottom') {
      centerY = height * 0.84 - blockHeight / 2;
    } else if (overlay.position === 'lower-third') {
      ctx.textAlign = 'left';
      centerX = width * 0.08;
      centerY = height * 0.78 - blockHeight / 2;
    }

    if (overlay.backgroundBox) {
      const padX = Math.round(fontSize * 0.48);
      const padY = Math.round(fontSize * 0.28);
      const boxX =
        overlay.position === 'lower-third' ? centerX - padX : centerX - longestLine / 2 - padX;
      const boxY = centerY - blockHeight / 2 - padY;
      const boxW = longestLine + padX * 2;
      const boxH = blockHeight + padY * 2;
      const radius = Math.min(12 * scale, boxH * 0.3);

      ctx.fillStyle = 'rgba(15, 14, 13, 0.76)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, radius);
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = Math.max(6, fontSize * 0.28);
      ctx.shadowOffsetY = Math.max(2, fontSize * 0.06);
    }

    ctx.fillStyle = overlay.color || '#FFFFFF';
    lines.forEach((line, idx) => {
      const y = centerY - blockHeight / 2 + lineHeight * (idx + 0.5);
      ctx.fillText(line, centerX, y);
    });
    ctx.restore();
  }
}

export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  lookup: ActiveClipLookup | null,
  videoEl: HTMLVideoElement | null,
  overlays: TextOverlay[],
  timelineTime: number,
  defaultFitMode: FitMode
): void {
  ctx.save();
  ctx.filter = 'none';
  ctx.fillStyle = '#0D0D0C';
  ctx.fillRect(0, 0, width, height);

  if (!lookup) {
    ctx.restore();
    return;
  }

  const { clip, sourceTime, localTime, clipDuration } = lookup;
  const fitMode = clip.aspectFit ?? defaultFitMode;

  // Apply color grading filter for media layer only
  ctx.save();
  ctx.filter = buildCssFilterString(clip.grade);

  // Transform around canvas center
  ctx.translate(width / 2, height / 2);
  ctx.rotate((clip.rotation * Math.PI) / 180);
  ctx.scale(
    (clip.flipH ? -1 : 1) * (clip.zoom || 1),
    (clip.flipV ? -1 : 1) * (clip.zoom || 1)
  );

  const rotated = clip.rotation === 90 || clip.rotation === 270;
  const targetW = rotated ? height : width;
  const targetH = rotated ? width : height;

  if (clip.sourceType === 'file' && videoEl && videoEl.readyState >= 2) {
    const srcW = videoEl.videoWidth || 1280;
    const srcH = videoEl.videoHeight || 720;
    const srcRatio = srcW / srcH;
    const dstRatio = targetW / targetH;

    let drawW = targetW;
    let drawH = targetH;
    if (fitMode === 'cover') {
      if (srcRatio > dstRatio) {
        drawH = targetH;
        drawW = targetH * srcRatio;
      } else {
        drawW = targetW;
        drawH = targetW / srcRatio;
      }
    } else {
      if (srcRatio > dstRatio) {
        drawW = targetW;
        drawH = targetW / srcRatio;
      } else {
        drawH = targetH;
        drawW = targetH * srcRatio;
      }
    }
    ctx.drawImage(videoEl, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.translate(-targetW / 2, -targetH / 2);
    drawSampleScene(
      ctx,
      targetW,
      targetH,
      clip.sampleTheme ?? 'sunset',
      sourceTime,
      clip.duration
    );
  }

  ctx.restore();

  // Vignette overlay
  if (clip.grade.vignette > 0) {
    const strength = Math.min(0.85, (clip.grade.vignette / 100) * 0.85);
    const outer = Math.hypot(width, height) * 0.56;
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      outer * 0.35,
      width / 2,
      height / 2,
      outer
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // Cinema letterbox bars
  if (clip.grade.letterbox) {
    const barH = Math.round(height * 0.11);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
  }

  // Active text overlays (always crisp & un-filtered)
  const activeOverlays = getActiveOverlaysAtTime(overlays, timelineTime);
  if (activeOverlays.length > 0) {
    drawOverlays(ctx, width, height, activeOverlays);
  }

  // Smooth fade in / fade out dip-to-black
  let fadeAlpha = 0;
  if (clip.fadeIn > 0 && localTime < clip.fadeIn) {
    fadeAlpha = Math.max(fadeAlpha, 1 - localTime / clip.fadeIn);
  }
  const timeToEnd = clipDuration - localTime;
  if (clip.fadeOut > 0 && timeToEnd < clip.fadeOut) {
    fadeAlpha = Math.max(fadeAlpha, 1 - timeToEnd / clip.fadeOut);
  }
  if (fadeAlpha > 0.005) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fadeAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

export function pickSupportedMimeType(preferMp4: boolean): { mimeType: string; extension: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }

  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ];
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];

  const order = preferMp4
    ? [...mp4Candidates, ...webmCandidates]
    : [...webmCandidates, ...mp4Candidates];

  for (const mime of order) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return {
        mimeType: mime,
        extension: mime.startsWith('video/mp4') ? 'mp4' : 'webm',
      };
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

export interface ExportVideoOptions {
  preferMp4: boolean;
  signal: AbortSignal;
  onProgress: (progress: number, currentTime: number, totalDuration: number) => void;
}

export async function exportProjectToVideo(
  project: EditorProjectState,
  options: ExportVideoOptions
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const totalDuration = getTotalTimelineDuration(project.clips);
  if (project.clips.length === 0 || totalDuration <= 0) {
    throw new Error('Add at least one clip before exporting.');
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser.');
  }

  const { width, height } = getCanvasDimensions(project.aspectRatio, project.quality);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize video export canvas.');
  }

  const { mimeType, extension } = pickSupportedMimeType(options.preferMp4);
  const stream = canvas.captureStream(project.fps);

  // Create isolated video element for clean sequential export + audio capture
  let exportVideo: HTMLVideoElement | null = null;
  let audioCtx: AudioContext | null = null;
  let currentLoadedUrl = '';
  let gainNode: GainNode | null = null;

  const hasFileClips = project.clips.some((c) => c.sourceType === 'file' && c.objectUrl);
  if (hasFileClips) {
    exportVideo = document.createElement('video');
    exportVideo.playsInline = true;
    exportVideo.preload = 'auto';

    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        audioCtx = new AudioCtor();
        const source = audioCtx.createMediaElementSource(exportVideo);
        gainNode = audioCtx.createGain();
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(gainNode);
        gainNode.connect(dest);
        dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      }
    } catch {
      // Continue silently with video-only export if audio graph cannot attach
    }
  }

  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: project.quality === '1080p' ? 6_000_000 : 3_500_000,
  });

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };

  const cleanup = () => {
    if (exportVideo) {
      exportVideo.pause();
      exportVideo.removeAttribute('src');
      exportVideo.load();
    }
    stream.getTracks().forEach((t) => t.stop());
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
  };

  const loadVideoSource = async (url: string, startSec: number) => {
    if (!exportVideo) return;
    if (currentLoadedUrl !== url) {
      currentLoadedUrl = url;
      await new Promise<void>((resolve, reject) => {
        if (!exportVideo) return resolve();
        exportVideo.onloadeddata = () => resolve();
        exportVideo.onerror = () => reject(new Error('Failed to decode source video clip.'));
        exportVideo.src = url;
        exportVideo.load();
      });
    }
    if (Math.abs(exportVideo.currentTime - startSec) > 0.08) {
      await new Promise<void>((resolve) => {
        if (!exportVideo) return resolve();
        const done = () => {
          exportVideo?.removeEventListener('seeked', done);
          resolve();
        };
        exportVideo.addEventListener('seeked', done);
        exportVideo.currentTime = startSec;
      });
    }
  };

  return new Promise<{ blob: Blob; mimeType: string; extension: string }>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      window.cancelAnimationFrame(rafId);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
      reject(err);
    };

    const onAbort = () => fail(new Error('Export cancelled.'));
    options.signal.addEventListener('abort', onAbort, { once: true });

    recorder.onerror = () => fail(new Error('Video encoder encountered an error.'));
    recorder.onstop = () => {
      options.signal.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        blob: new Blob(chunks, { type: mimeType }),
        mimeType,
        extension,
      });
    };

    const start = async () => {
      try {
        if (audioCtx && audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        recorder.start(120);

        let timelineTime = 0;
        let lastTs = performance.now();
        let activeClipId = '';

        const step = async (now: number) => {
          if (settled || options.signal.aborted) return;
          const dt = Math.min(0.08, (now - lastTs) / 1000);
          lastTs = now;

          const lookup = findClipAtTime(project.clips, timelineTime);
          if (!lookup || timelineTime >= totalDuration) {
            options.onProgress(1, totalDuration, totalDuration);
            renderFrameToCanvas(
              ctx,
              width,
              height,
              findClipAtTime(project.clips, totalDuration),
              exportVideo,
              project.overlays,
              totalDuration,
              project.fitMode
            );
            if (recorder.state !== 'inactive') recorder.stop();
            return;
          }

          if (lookup.clip.sourceType === 'file' && lookup.clip.objectUrl && exportVideo) {
            if (activeClipId !== lookup.clip.id) {
              activeClipId = lookup.clip.id;
              exportVideo.pause();
              await loadVideoSource(lookup.clip.objectUrl, lookup.sourceTime);
              exportVideo.playbackRate = lookup.clip.speed;
              exportVideo.muted = lookup.clip.muted;
              if (gainNode) {
                gainNode.gain.value = lookup.clip.muted ? 0 : lookup.clip.volume;
              }
              await exportVideo.play().catch(() => {});
              lastTs = performance.now();
            } else {
              exportVideo.playbackRate = lookup.clip.speed;
              exportVideo.muted = lookup.clip.muted;
              if (gainNode) {
                gainNode.gain.value = lookup.clip.muted ? 0 : lookup.clip.volume;
              }
            }
          } else if (exportVideo && activeClipId !== lookup.clip.id) {
            activeClipId = lookup.clip.id;
            exportVideo.pause();
          }

          renderFrameToCanvas(
            ctx,
            width,
            height,
            lookup,
            lookup.clip.sourceType === 'file' ? exportVideo : null,
            project.overlays,
            timelineTime,
            project.fitMode
          );

          options.onProgress(
            Math.min(0.99, timelineTime / totalDuration),
            timelineTime,
            totalDuration
          );
          timelineTime += dt;
          rafId = window.requestAnimationFrame((ts) => {
            void step(ts);
          });
        };

        // Paint first frame before advancing
        const initial = findClipAtTime(project.clips, 0);
        if (initial?.clip.sourceType === 'file' && initial.clip.objectUrl && exportVideo) {
          await loadVideoSource(initial.clip.objectUrl, initial.sourceTime);
        }
        renderFrameToCanvas(
          ctx,
          width,
          height,
          initial,
          exportVideo,
          project.overlays,
          0,
          project.fitMode
        );
        options.onProgress(0, 0, totalDuration);
        lastTs = performance.now();
        rafId = window.requestAnimationFrame((ts) => {
          void step(ts);
        });
      } catch (err) {
        fail(err instanceof Error ? err : new Error('Failed to start video export.'));
      }
    };

    void start();
  });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
