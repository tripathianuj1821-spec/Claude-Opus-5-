import { useEffect, useState } from 'react';
import {
  Download,
  Film,
  ImageIcon,
  Maximize2,
  RotateCcw,
  Scissors,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../types';
import { triggerMediaDownload } from '../utils/mediaClient';

interface GeneratedMediaCardProps {
  message: ChatMessage;
  displayBrand: string;
  isBusy: boolean;
  onRetry: () => void;
  onOpenInEditor: (video: NonNullable<ChatMessage['generatedVideo']>) => void;
}

function slugifyPrompt(prompt: string): string {
  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return slug || 'creation';
}

export function GeneratedMediaCard({
  message,
  displayBrand,
  isBusy,
  onRetry,
  onOpenInEditor,
}: GeneratedMediaCardProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [cooldown, setCooldown] = useState<number>(message.retryAfterSeconds ?? 0);

  useEffect(() => {
    setCooldown(message.retryAfterSeconds ?? 0);
  }, [message.retryAfterSeconds, message.id]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  const isImage = message.mediaType === 'image';
  const isVideo = message.mediaType === 'video';
  const prompt = message.mediaPrompt || '';
  const hasImage = Boolean(message.generatedImage?.dataUrl);
  const hasVideo = Boolean(message.generatedVideo?.videoUrl);
  const isExpiredRecord =
    (isImage && message.generatedImage && !hasImage) ||
    (isVideo && message.generatedVideo && !hasVideo);

  // Error / cooldown state
  if (message.error) {
    return (
      <div className="px-4 py-3.5 rounded-xl border border-[#EBC7BD] dark:border-[#553028] bg-[#FBECE8] dark:bg-[#2C1C18] text-[13.5px] text-[#8C2D19] dark:text-[#F0AEA0] max-w-[560px]">
        <p className="font-medium">
          {cooldown > 0
            ? `Studio is briefly cooling down. You can retry in ${cooldown}s.`
            : message.error}
        </p>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            disabled={isBusy || cooldown > 0}
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{cooldown > 0 ? `Retry in ${cooldown}s` : 'Retry'}</span>
          </button>
        </div>
      </div>
    );
  }

  // Reloaded session where ephemeral blob/large data URL was pruned from localStorage
  if (isExpiredRecord && !message.mediaStatus) {
    return (
      <div className="px-4 py-3.5 rounded-xl border border-[#E4E2DB] dark:border-[#32302C] bg-[#F4F3EF] dark:bg-[#222220] text-[13px] text-[#5F5B54] dark:text-[#A6A198] max-w-[520px] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {isVideo ? (
            <Film className="w-4 h-4 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" aria-hidden="true" />
          ) : (
            <ImageIcon className="w-4 h-4 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            Previous {isVideo ? 'video' : 'image'} session cleared after reload
          </span>
        </div>
        <button
          type="button"
          disabled={isBusy}
          onClick={onRetry}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCD9D0] dark:border-[#3A3834] bg-[#FFFFFF] dark:bg-[#2B2A27] hover:bg-[#ECEAE3] dark:hover:bg-[#353430] text-[12px] font-medium text-[#1A1918] dark:text-[#EFECE6] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Regenerate</span>
        </button>
      </div>
    );
  }

  // Loading / progress state
  if (!hasImage && !hasVideo) {
    const ratio = message.mediaAspectRatio || (isVideo ? '16:9' : '1:1');
    const ratioClass =
      ratio === '9:16'
        ? 'aspect-[9/16] max-w-[260px]'
        : ratio === '16:9'
          ? 'aspect-video max-w-[540px]'
          : ratio === '3:4'
            ? 'aspect-[3/4] max-w-[340px]'
            : ratio === '4:3'
              ? 'aspect-[4/3] max-w-[480px]'
              : 'aspect-square max-w-[420px]';
    const pct = typeof message.mediaProgress === 'number' ? message.mediaProgress : null;

    return (
      <div
        role="status"
        aria-live="polite"
        className={`relative w-full ${ratioClass} rounded-2xl overflow-hidden border border-[#E4E2DB] dark:border-[#31302D] bg-[#EFECE4] dark:bg-[#222220] flex flex-col items-center justify-center px-6 text-center`}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-[#A84A2C]/8 via-transparent to-[#D47B5B]/10 animate-pulse" />
        <div className="relative flex flex-col items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#FFFFFF]/80 dark:bg-[#2C2B28] border border-[#E4E2DB] dark:border-[#3A3834] flex items-center justify-center">
            {isVideo ? (
              <Film className="w-5 h-5 text-[#A84A2C] dark:text-[#D47B5B] animate-pulse" aria-hidden="true" />
            ) : (
              <ImageIcon className="w-5 h-5 text-[#A84A2C] dark:text-[#D47B5B] animate-pulse" aria-hidden="true" />
            )}
          </div>
          <div className="text-[13.5px] font-medium text-[#1A1918] dark:text-[#F2EFE9]">
            {message.mediaStatus ||
              (isVideo ? `Creating video with ${displayBrand}…` : `Generating image with ${displayBrand}…`)}
          </div>
          {pct !== null && (
            <div className="w-44 h-1.5 rounded-full bg-[#DCD9D0] dark:bg-[#353430] overflow-hidden">
              <div
                className="h-full bg-[#A84A2C] dark:bg-[#D47B5B] transition-all duration-150"
                style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  // Rendered Image Card
  if (isImage && message.generatedImage) {
    const img = message.generatedImage;
    const ext = img.mimeType.includes('png') ? 'png' : 'jpg';
    const maxWClass =
      img.aspectRatio === '9:16'
        ? 'max-w-[300px]'
        : img.aspectRatio === '3:4'
          ? 'max-w-[360px]'
          : img.aspectRatio === '16:9'
            ? 'max-w-[580px]'
            : 'max-w-[440px]';

    return (
      <>
        <div className={`w-full ${maxWClass} space-y-2`}>
          <div className="group relative rounded-2xl overflow-hidden border border-[#E4E2DB] dark:border-[#31302D] bg-[#ECEAE3] dark:bg-[#1E1E1C] shadow-sm">
            <img
              src={img.dataUrl}
              alt={img.prompt || 'Generated image'}
              referrerPolicy="no-referrer"
              onClick={() => setLightboxOpen(true)}
              className="w-full h-auto block cursor-zoom-in"
            />
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label="Open full-size image preview"
              className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/55 hover:bg-black/75 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#706B63] dark:text-[#969188]">
            <span className="truncate max-w-[260px]">
              {img.aspectRatio} · {img.width}×{img.height}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  triggerMediaDownload(img.dataUrl, `${slugifyPrompt(img.prompt)}.${ext}`)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[#4F4B45] dark:text-[#C8C3BA] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={onRetry}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[#4F4B45] dark:text-[#C8C3BA] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Regenerate</span>
              </button>
            </div>
          </div>
        </div>

        {lightboxOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Image preview"
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close preview"
              className="fixed top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            <img
              src={img.dataUrl}
              alt={img.prompt || 'Generated image'}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[90vh] rounded-xl shadow-2xl object-contain"
            />
          </div>
        )}
      </>
    );
  }

  // Rendered Video Card
  if (isVideo && message.generatedVideo) {
    const vid = message.generatedVideo;
    const ext = vid.mimeType.includes('mp4') ? 'mp4' : 'webm';
    const maxWClass = vid.aspectRatio === '9:16' ? 'max-w-[300px]' : 'max-w-[580px]';

    return (
      <div className={`w-full ${maxWClass} space-y-2.5`}>
        <div className="rounded-2xl overflow-hidden border border-[#E4E2DB] dark:border-[#31302D] bg-black shadow-sm">
          <video
            src={vid.videoUrl}
            poster={vid.posterUrl || undefined}
            controls
            playsInline
            loop
            className="w-full h-auto block"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#706B63] dark:text-[#969188]">
          <div className="min-w-0 truncate">
            <span className="font-medium text-[#1A1918] dark:text-[#EFECE6]">{vid.title}</span>
            <span className="mx-1.5 opacity-50">·</span>
            <span>
              {vid.durationSec}s · {vid.aspectRatio}
            </span>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => onOpenInEditor(vid)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E59B80] hover:bg-[#EFE0D8] dark:hover:bg-[#3F2A22] font-medium transition-colors cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit in Studio</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerMediaDownload(vid.videoUrl, `${slugifyPrompt(vid.title || prompt)}.${ext}`)
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[#4F4B45] dark:text-[#C8C3BA] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onRetry}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[#4F4B45] dark:text-[#C8C3BA] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
