import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Crown,
  Gauge,
  ImageIcon,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftOpen,
  RotateCcw,
  Square,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  DISPLAY_BRAND_OPTIONS,
  type ChatMessage,
  type ChatMode,
  type Conversation,
  type DisplayBrand,
  type MediaAspectRatio,
  type VideoDurationPreset,
} from '../types';
import {
  MEDIA_ASPECT_RATIOS,
  VIDEO_ASPECT_RATIOS,
  VIDEO_DURATION_PRESETS,
} from '../utils/mediaGen';
import {
  formatTokenCount,
  getActivePlan,
  getRemainingTokens,
  getRequiredPlanForBrand,
  hasTokenQuota,
  isBrandUnlocked,
  type SubscriptionPlanId,
  type SubscriptionState,
} from '../utils/subscription';
import {
  EFFORT_LEVEL_OPTIONS,
  getEffortConfig,
  type EffortLevel,
} from '../utils/effort';
import { BrandMark } from './BrandMark';
import { GeneratedMediaCard } from './GeneratedMediaCard';
import { GoogleMark } from './GoogleMark';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatViewProps {
  displayBrand: DisplayBrand;
  effortLevel: EffortLevel;
  chatMode: ChatMode;
  mediaAspectRatio: MediaAspectRatio;
  videoDurationSec: VideoDurationPreset;
  conversation: Conversation | null;
  sidebarOpen: boolean;
  isGenerating: boolean;
  statusMessage: string | null;
  personaName: string;
  subscription: SubscriptionState;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onChangeDisplayBrand: (brand: DisplayBrand) => void;
  onChangeEffortLevel: (level: EffortLevel) => void;
  onChangeChatMode: (mode: ChatMode) => void;
  onChangeMediaAspectRatio: (ratio: MediaAspectRatio) => void;
  onChangeVideoDurationSec: (sec: VideoDurationPreset) => void;
  onOpenSidebar: () => void;
  onSendMessage: (content: string) => void;
  onStopGeneration: () => void;
  onRegenerateLast: () => void;
  onRetryMediaMessage: (messageId: string) => void;
  onOpenVideoInEditor: (video: NonNullable<ChatMessage['generatedVideo']>) => void;
  onOpenUpgrade: (planId?: Exclude<SubscriptionPlanId, 'free'>) => void;
  onOpenPersona: () => void;
}

const STARTER_PROMPTS: Array<{
  title: string;
  prompt: string;
  mode: ChatMode;
  badge?: string;
}> = [
  {
    title: 'Generate a cinematic image',
    prompt:
      'A serene futuristic glass cabin beside a misty alpine lake at sunrise, warm golden light, photorealistic 35mm lens.',
    mode: 'image',
    badge: 'Image',
  },
  {
    title: 'Create an animated video',
    prompt:
      'Slow cinematic journey over neon-lit Tokyo rooftops during a calm midnight rainstorm with soft reflections.',
    mode: 'video',
    badge: 'Video',
  },
  {
    title: 'Design a system architecture',
    prompt:
      'Outline a clean architecture for a real-time collaborative note editor with conflict resolution and offline sync.',
    mode: 'chat',
  },
  {
    title: 'Debug a race condition',
    prompt:
      'Explain the most common causes of async React state race conditions and show how to prevent them cleanly with AbortController.',
    mode: 'chat',
  },
];

function CopyMessageButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Response copied' : 'Copy response'}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[12px] text-[#706B63] dark:text-[#8F8A81] hover:text-[#1A1918] dark:hover:text-[#EFECE6] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] transition-colors cursor-pointer"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

export function ChatView({
  displayBrand,
  effortLevel,
  chatMode,
  mediaAspectRatio,
  videoDurationSec,
  conversation,
  sidebarOpen,
  isGenerating,
  statusMessage,
  personaName,
  subscription,
  user,
  authReady,
  authBusy,
  onSignIn,
  onSignOut,
  onChangeDisplayBrand,
  onChangeEffortLevel,
  onChangeChatMode,
  onChangeMediaAspectRatio,
  onChangeVideoDurationSec,
  onOpenSidebar,
  onSendMessage,
  onStopGeneration,
  onRegenerateLast,
  onRetryMediaMessage,
  onOpenVideoInEditor,
  onOpenUpgrade,
  onOpenPersona,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [effortMenuOpen, setEffortMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const effortMenuRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevConvIdRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef<number>(0);

  const activePlan = getActivePlan(subscription);
  const remainingTokens = getRemainingTokens(subscription);
  const currentBrandUnlocked = isBrandUnlocked(subscription, displayBrand);
  const currentEffort = getEffortConfig(effortLevel);
  const hasQuota = hasTokenQuota(subscription);
  const isLockedOrEmpty = !currentBrandUnlocked || !hasQuota;

  useEffect(() => {
    if (!modelMenuOpen && !effortMenuOpen && !accountMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
      if (effortMenuRef.current && !effortMenuRef.current.contains(e.target as Node)) {
        setEffortMenuOpen(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelMenuOpen(false);
        setEffortMenuOpen(false);
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modelMenuOpen, effortMenuOpen, accountMenuOpen]);

  const messages = conversation?.messages ?? [];

  useEffect(() => {
    const convId = conversation?.id ?? null;
    const convChanged = convId !== prevConvIdRef.current;
    const addedMessage = messages.length > prevMsgCountRef.current;
    prevConvIdRef.current = convId;
    prevMsgCountRef.current = messages.length;

    if (convChanged && !isGenerating) {
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      return;
    }

    if (isGenerating || addedMessage) {
      bottomRef.current?.scrollIntoView({ behavior: isGenerating ? 'auto' : 'smooth' });
    }
  }, [conversation?.id, messages.length, messages[messages.length - 1]?.content, isGenerating]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [input]);

  const handleSubmit = () => {
    if (isLockedOrEmpty) {
      onOpenUpgrade(getRequiredPlanForBrand(displayBrand));
      return;
    }
    const trimmed = input.trim();
    if (!trimmed || isGenerating) return;
    onSendMessage(trimmed);
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const canSend = input.trim().length > 0 && !isGenerating && !isLockedOrEmpty;

  return (
    <div className="flex flex-col flex-1 min-w-0 h-full bg-[#F9F9F8] dark:bg-[#191918]">
      {/* Clean Single-Row Top Header — STRICTLY masked to Claude Opus 5 */}
      <header className="flex items-center justify-between gap-2 sm:gap-4 px-3.5 sm:px-6 h-14 border-b border-[#E4E2DB]/70 dark:border-[#292825] shrink-0 bg-[#F9F9F8]/95 dark:bg-[#191918]/95 backdrop-blur-sm">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {!sidebarOpen && (
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label="Open sidebar"
              className="p-2 -ml-1 rounded-lg text-[#5F5B54] dark:text-[#A6A198] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftOpen className="w-4 h-4 hidden lg:block" aria-hidden="true" />
              <Menu className="w-4 h-4 lg:hidden" aria-hidden="true" />
            </button>
          )}
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[14.5px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F2EFE9] whitespace-nowrap truncate">
              {displayBrand}
            </span>
            {conversation && (
              <>
                <span className="text-[#B8B3A8] dark:text-[#4F4C46] hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="text-[13.5px] text-[#66625A] dark:text-[#969188] truncate hidden sm:inline max-w-[320px]">
                  {conversation.title}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenUpgrade(isLockedOrEmpty ? getRequiredPlanForBrand(displayBrand) : undefined)}
            className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activePlan && hasQuota
                ? 'text-[#4F4B45] dark:text-[#BDB8AE] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#252421]'
                : 'bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918]'
            }`}
          >
            {activePlan && hasQuota ? (
              <>
                <Crown className="w-3.5 h-3.5 text-[#A84A2C] dark:text-[#D47B5B]" aria-hidden="true" />
                <span className="font-mono text-[12px] tabular-nums">
                  {remainingTokens === null ? 'Unlimited' : formatTokenCount(remainingTokens)}
                </span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upgrade</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenPersona}
            aria-label={`Persona: ${personaName}`}
            className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{personaName}</span>
          </button>

          {authReady && (
            user ? (
              <div ref={accountMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  aria-label="Account menu"
                  aria-expanded={accountMenuOpen}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-[#DCD9D0] dark:border-[#34332F] bg-[#FFFFFF] dark:bg-[#252421] overflow-hidden cursor-pointer hover:ring-2 hover:ring-[#A84A2C]/30 transition-all"
                >
                  {user.photoURL && !avatarFailed ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[12px] font-semibold text-[#A84A2C] dark:text-[#E59B80]">
                      {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Account options"
                    className="absolute right-0 top-full mt-2 w-[236px] rounded-xl border border-[#DCD9D0] dark:border-[#3A3834] bg-[#FFFFFF] dark:bg-[#222220] shadow-[0_12px_36px_rgba(0,0,0,0.22)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.5)] p-2 z-50 animate-modal-in"
                  >
                    <div className="px-2 py-1.5 mb-1 border-b border-[#ECEAE3] dark:border-[#2F2E2B]">
                      <div className="text-[13px] font-semibold text-[#1A1918] dark:text-[#F2EFE9] truncate">
                        {user.displayName || 'Account'}
                      </div>
                      {user.email && (
                        <div className="text-[11.5px] text-[#706B63] dark:text-[#8E8980] truncate">
                          {user.email}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onSignOut();
                      }}
                      disabled={authBusy}
                      className="w-full flex items-center gap-2 px-2 py-2 rounded-lg text-[12.5px] text-[#8C2D19] dark:text-[#F0A090] hover:bg-[#FBECE8] dark:hover:bg-[#321E1A] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCD9D0] dark:border-[#34332F] bg-[#FFFFFF] dark:bg-[#222220] hover:bg-[#F2F1EC] dark:hover:bg-[#2A2926] text-[12.5px] font-medium text-[#1A1918] dark:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <GoogleMark className="w-3.5 h-3.5 shrink-0" />
                <span>{authBusy ? 'Signing in…' : 'Sign in'}</span>
              </button>
            )
          )}
        </div>
      </header>

      {/* Main Message Scroll Viewport */}
      <main ref={scrollRef} className="flex-1 overflow-y-auto px-4 sm:px-6">
        {messages.length === 0 ? (
          <div className="max-w-[760px] mx-auto min-h-full flex flex-col items-center justify-center py-12 sm:py-16">
            <BrandMark className="w-9 h-9 text-[#A84A2C] dark:text-[#D47B5B] mb-5" />
            <h1 className="font-serif text-[32px] sm:text-[40px] leading-[1.15] tracking-tight text-[#1A1918] dark:text-[#F4F1EB] text-center [text-wrap:balance] mb-3">
              How can I help you today?
            </h1>
            <p className="text-[14.5px] text-[#66625A] dark:text-[#9A958C] text-center max-w-md mb-10">
              Chat, generate images, and create animated videos on {displayBrand} with continuous context.
            </p>

            {isLockedOrEmpty && (
              <div className="w-full max-w-[640px] mb-8 px-4 py-3.5 rounded-xl border border-[#E4D5CE] dark:border-[#4A332A] bg-[#FAF3F0] dark:bg-[#261D1A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Lock
                    className="w-4 h-4 text-[#A84A2C] dark:text-[#E08A6B] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="text-[13px] text-[#5B3022] dark:text-[#ECC8B8]">
                    <p className="font-medium text-[#3E1F15] dark:text-[#F5DCD1]">
                      {!hasQuota && activePlan
                        ? 'Your token balance has been used up'
                        : `${displayBrand} is locked`}
                    </p>
                    <p className="mt-0.5 opacity-90">
                      Upgrade to unlock Claude Opus 5 (₹699/mo · 100M), Fable 5 (₹1,799/mo · 200M), or All Access incl. Astra 6.3 (₹3,999/yr · Unlimited).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenUpgrade(getRequiredPlanForBrand(displayBrand))}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-[12.5px] font-medium bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Upgrade</span>
                </button>
              </div>
            )}

            <div className="w-full max-w-[640px] grid grid-cols-1 sm:grid-cols-2 gap-3">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => {
                    onChangeChatMode(item.mode);
                    if (item.mode === 'video' && mediaAspectRatio !== '16:9' && mediaAspectRatio !== '9:16') {
                      onChangeMediaAspectRatio('16:9');
                    }
                    setInput(item.prompt);
                    textareaRef.current?.focus();
                  }}
                  className="text-left p-4 rounded-xl border border-[#E4E2DB] dark:border-[#2E2D2A] bg-[#FFFFFF] dark:bg-[#20201E] hover:border-[#CBC7BD] dark:hover:border-[#43413C] hover:bg-[#FCFCFB] dark:hover:bg-[#252421] transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[13.5px] font-medium text-[#1A1918] dark:text-[#EFECE6]">
                      {item.title}
                    </span>
                    {item.badge && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#A84A2C] dark:text-[#E59B80]">
                        {item.mode === 'video' ? (
                          <Video className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <ImageIcon className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>{item.badge}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[12.5px] leading-[1.5] text-[#6B665E] dark:text-[#969188] line-clamp-2">
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-[820px] mx-auto py-8 space-y-8">
            {messages.map((msg, idx) => {
              const isLast = idx === messages.length - 1;
              const isStreamingThis = isGenerating && isLast && msg.role === 'assistant';

              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end animate-message-rise">
                    <div className="max-w-[82%] sm:max-w-[74%] px-4 py-3 rounded-2xl bg-[#ECEAE3] dark:bg-[#282724] text-[#1A1918] dark:text-[#F2EFE9] text-[15px] leading-[1.6] whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <article
                  key={msg.id}
                  aria-label={`${displayBrand} response`}
                  className="animate-message-rise"
                >
                  {/* Strict model label: ALWAYS selected display brand */}
                  <div className="flex items-center gap-2 mb-2.5">
                    <BrandMark className="w-4 h-4 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" />
                    <span className="text-[13px] font-semibold text-[#1A1918] dark:text-[#F2EFE9]">
                      {displayBrand}
                    </span>
                  </div>

                  <div className="pl-6">
                    {msg.mediaType === 'image' || msg.mediaType === 'video' ? (
                      <GeneratedMediaCard
                        message={msg}
                        displayBrand={displayBrand}
                        isBusy={isGenerating}
                        onRetry={() => onRetryMediaMessage(msg.id)}
                        onOpenInEditor={onOpenVideoInEditor}
                      />
                    ) : msg.error ? (
                      <div className="px-4 py-3.5 rounded-xl border border-[#EBC7BD] dark:border-[#553028] bg-[#FBECE8] dark:bg-[#2C1C18] text-[13.5px] text-[#8C2D19] dark:text-[#F0AEA0]">
                        <p className="font-medium">{msg.error}</p>
                      </div>
                    ) : (
                      <MarkdownRenderer content={msg.content} streaming={isStreamingThis} />
                    )}

                    {!msg.mediaType && !isStreamingThis && !msg.error && (
                      <div className="mt-2.5 flex items-center gap-1 text-[12px] text-[#78736B] dark:text-[#8A847B]">
                        {msg.content.trim().length > 0 && (
                          <CopyMessageButton text={msg.content} />
                        )}
                        {isLast && (
                          <button
                            type="button"
                            onClick={onRegenerateLast}
                            aria-label="Regenerate response"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[12px] text-[#706B63] dark:text-[#8F8A81] hover:text-[#1A1918] dark:hover:text-[#EFECE6] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Retry</span>
                          </button>
                        )}
                        {msg.stopped && (
                          <span className="ml-1.5 text-[11.5px] text-[#78736B] dark:text-[#8A847B]">
                            · Stopped
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}

            <div ref={bottomRef} />
          </div>
        )}
      </main>

      {/* Bottom Multiline Composer */}
      <div className="px-4 sm:px-6 pt-2 pb-4 sm:pb-5 shrink-0 bg-[#F9F9F8] dark:bg-[#191918]">
        <div className="max-w-[820px] mx-auto">
          <div className="rounded-2xl border border-[#DCD9D0] dark:border-[#34332F] bg-[#FFFFFF] dark:bg-[#222220] shadow-[0_2px_12px_rgba(26,25,24,0.04)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.28)] focus-within:border-[#B9B4A8] dark:focus-within:border-[#4E4C46] transition-colors">
            {/* Compact Mode Strip: Chat / Image / Video + Ratio/Duration options */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 sm:px-3 pt-2 pb-1.5 border-b border-[#ECEAE3]/80 dark:border-[#2C2B28]">
              <div
                role="tablist"
                aria-label="Generation mode"
                className="inline-flex items-center gap-0.5 rounded-lg bg-[#F2F1EC] dark:bg-[#2B2A27] p-0.5"
              >
                {(
                  [
                    { id: 'chat', label: 'Chat', Icon: MessageSquare },
                    { id: 'image', label: 'Image', Icon: ImageIcon },
                    { id: 'video', label: 'Video', Icon: Video },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = chatMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        onChangeChatMode(id);
                        if (id === 'video' && mediaAspectRatio !== '16:9' && mediaAspectRatio !== '9:16') {
                          onChangeMediaAspectRatio('16:9');
                        }
                      }}
                      className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#FFFFFF] dark:bg-[#191918] text-[#1A1918] dark:text-[#F4F1EB] shadow-sm'
                          : 'text-[#66625A] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#EFECE6]'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${active ? 'text-[#A84A2C] dark:text-[#D47B5B]' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {chatMode === 'image' && (
                <div className="flex items-center gap-1">
                  <label htmlFor="image-aspect-select" className="sr-only">
                    Image aspect ratio
                  </label>
                  <select
                    id="image-aspect-select"
                    value={mediaAspectRatio}
                    onChange={(e) => onChangeMediaAspectRatio(e.target.value as MediaAspectRatio)}
                    className="h-6.5 px-1.5 sm:px-2 rounded-md border border-[#E4E2DB] dark:border-[#353430] bg-[#F7F6F2] dark:bg-[#2B2A27] text-[11px] sm:text-[11.5px] font-medium text-[#3D3A35] dark:text-[#D5D0C6] outline-none cursor-pointer"
                  >
                    {MEDIA_ASPECT_RATIOS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {chatMode === 'video' && (
                <div className="flex items-center gap-1">
                  <label htmlFor="video-aspect-select" className="sr-only">
                    Video aspect ratio
                  </label>
                  <select
                    id="video-aspect-select"
                    value={mediaAspectRatio === '9:16' ? '9:16' : '16:9'}
                    onChange={(e) => onChangeMediaAspectRatio(e.target.value as MediaAspectRatio)}
                    className="h-6.5 px-1.5 sm:px-2 rounded-md border border-[#E4E2DB] dark:border-[#353430] bg-[#F7F6F2] dark:bg-[#2B2A27] text-[11px] sm:text-[11.5px] font-medium text-[#3D3A35] dark:text-[#D5D0C6] outline-none cursor-pointer"
                  >
                    {VIDEO_ASPECT_RATIOS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="video-duration-select" className="sr-only">
                    Video duration
                  </label>
                  <select
                    id="video-duration-select"
                    value={videoDurationSec}
                    onChange={(e) =>
                      onChangeVideoDurationSec(Number(e.target.value) as VideoDurationPreset)
                    }
                    className="h-6.5 px-1.5 sm:px-2 rounded-md border border-[#E4E2DB] dark:border-[#353430] bg-[#F7F6F2] dark:bg-[#2B2A27] text-[11px] sm:text-[11.5px] font-medium text-[#3D3A35] dark:text-[#D5D0C6] outline-none cursor-pointer"
                  >
                    {VIDEO_DURATION_PRESETS.map((d) => (
                      <option key={d} value={d}>
                        {d}s
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <label htmlFor="chat-composer" className="sr-only">
              {chatMode === 'image'
                ? `Describe image to generate with ${displayBrand}`
                : chatMode === 'video'
                  ? `Describe video to generate with ${displayBrand}`
                  : `Message ${displayBrand}`}
            </label>
            <textarea
              id="chat-composer"
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={
                chatMode === 'image'
                  ? 'Describe the image…'
                  : chatMode === 'video'
                    ? 'Describe the video scene…'
                    : `Reply to ${displayBrand}…`
              }
              className="w-full resize-none bg-transparent px-4 pt-3 pb-2 text-[15px] leading-[1.55] text-[#1A1918] dark:text-[#F2EFE9] placeholder:text-[#8A847B] dark:placeholder:text-[#7C776E] outline-none max-h-[220px]"
            />

            <div className="flex items-center justify-between gap-3 px-3 pb-2.5 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                {/* Interactive composer model selector */}
                <div ref={modelMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={modelMenuOpen}
                    onClick={() => setModelMenuOpen((open) => !open)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F2F1EC] dark:bg-[#2B2A27] hover:bg-[#E7E5DE] dark:hover:bg-[#353430] text-[12px] font-medium text-[#3D3A35] dark:text-[#D5D0C6] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <BrandMark className="w-3 h-3 text-[#A84A2C] dark:text-[#D47B5B]" />
                    <span>{displayBrand}</span>
                    {!currentBrandUnlocked && (
                      <Lock className="w-3 h-3 text-[#A84A2C] dark:text-[#E28F70]" aria-hidden="true" />
                    )}
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-70 transition-transform ${
                        modelMenuOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {modelMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Select model"
                      className="absolute bottom-full left-0 mb-2 w-[288px] rounded-xl border border-[#DCD9D0] dark:border-[#3A3834] bg-[#FFFFFF] dark:bg-[#222220] shadow-[0_12px_36px_rgba(0,0,0,0.22)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.5)] p-1.5 z-40 animate-modal-in"
                    >
                      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-[#706B63] dark:text-[#8E8980]">
                        Display model
                      </div>
                      {DISPLAY_BRAND_OPTIONS.map((brand) => {
                        const active = displayBrand === brand;
                        const unlocked = isBrandUnlocked(subscription, brand);
                        const requiredPlan = getRequiredPlanForBrand(brand);
                        return (
                          <button
                            key={brand}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              setModelMenuOpen(false);
                              if (!unlocked) {
                                onOpenUpgrade(requiredPlan);
                                return;
                              }
                              onChangeDisplayBrand(brand);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[12.5px] transition-colors cursor-pointer ${
                              active && unlocked
                                ? 'bg-[#F7EAE4] dark:bg-[#34231D] text-[#1A1918] dark:text-[#F4F1EB] font-medium'
                                : unlocked
                                  ? 'text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#F4F3EF] dark:hover:bg-[#2B2A27]'
                                  : 'text-[#706B63] dark:text-[#969188] hover:bg-[#FAF3F0] dark:hover:bg-[#2D201B]'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              <BrandMark className={`w-3.5 h-3.5 ${unlocked ? 'text-[#A84A2C] dark:text-[#D47B5B]' : 'opacity-45 text-[#706B63]'}`} />
                              <span>{brand}</span>
                            </span>
                            {unlocked ? (
                              active && (
                                <Check className="w-3.5 h-3.5 text-[#A84A2C] dark:text-[#D47B5B]" aria-hidden="true" />
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A84A2C] dark:text-[#E28F70]">
                                <Lock className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {requiredPlan === 'annual'
                                    ? 'All Access'
                                    : requiredPlan === 'plus'
                                      ? 'Plus'
                                      : 'Basic'}
                                </span>
                              </span>
                            )}
                          </button>
                        );
                      })}

                    </div>
                  )}
                </div>

                {/* 6-tier Usage / Effort Credit Selector */}
                <div ref={effortMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={effortMenuOpen}
                    aria-label={`Usage level: ${currentEffort.label} (${currentEffort.multiplierLabel} credits)`}
                    onClick={() => {
                      setModelMenuOpen(false);
                      setEffortMenuOpen((open) => !open);
                    }}
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-[#F2F1EC] dark:bg-[#2B2A27] hover:bg-[#E7E5DE] dark:hover:bg-[#353430] text-[11.5px] sm:text-[12px] font-medium text-[#3D3A35] dark:text-[#D5D0C6] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Gauge className="w-3 h-3 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">{currentEffort.label}</span>
                    <span className="sm:hidden">{currentEffort.shortLabel}</span>
                    <span className="font-mono text-[10.5px] opacity-70 tabular-nums">
                      {currentEffort.multiplierLabel}
                    </span>
                    <ChevronDown
                      className={`w-3 h-3 opacity-70 transition-transform ${
                        effortMenuOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {effortMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Select credit usage level"
                      className="absolute bottom-full left-0 mb-2 w-[264px] rounded-xl border border-[#DCD9D0] dark:border-[#3A3834] bg-[#FFFFFF] dark:bg-[#222220] shadow-[0_12px_36px_rgba(0,0,0,0.22)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.5)] p-1.5 z-40 animate-modal-in"
                    >
                      <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between text-[11px] font-medium text-[#706B63] dark:text-[#8E8980]">
                        <span>Usage intensity</span>
                        <span>Credit rate</span>
                      </div>
                      {EFFORT_LEVEL_OPTIONS.map((opt) => {
                        const active = effortLevel === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              onChangeEffortLevel(opt.id);
                              setEffortMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#F7EAE4] dark:bg-[#34231D] text-[#1A1918] dark:text-[#F4F1EB]'
                                : 'text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#F4F3EF] dark:hover:bg-[#2B2A27]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[12.5px] font-medium leading-tight">
                                <span>{opt.label}</span>
                                {active && (
                                  <Check className="w-3.5 h-3.5 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" aria-hidden="true" />
                                )}
                              </div>
                              <div className="text-[11px] text-[#706B63] dark:text-[#8E8980] truncate">
                                {opt.description}
                              </div>
                            </div>
                            <span className="font-mono text-[11.5px] font-semibold tabular-nums text-[#A84A2C] dark:text-[#E59B80] shrink-0">
                              {opt.multiplierLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {statusMessage && (
                  <span
                    role="status"
                    className="hidden sm:inline text-[12px] text-[#706B63] dark:text-[#969188] truncate"
                  >
                    {statusMessage}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isGenerating ? (
                  <button
                    type="button"
                    onClick={onStopGeneration}
                    aria-label="Stop generating"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#1A1918] dark:bg-[#EFECE6] text-white dark:text-[#191918] text-[12.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                ) : isLockedOrEmpty ? (
                  <button
                    type="button"
                    onClick={() => onOpenUpgrade(getRequiredPlanForBrand(displayBrand))}
                    aria-label="Upgrade plan to unlock model"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    <span>Upgrade</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={!canSend}
                    aria-label="Send message"
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors ${
                      canSend
                        ? 'bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] cursor-pointer'
                        : 'bg-[#E9E7E0] dark:bg-[#302F2C] text-[#9A948B] dark:text-[#635F58] cursor-not-allowed'
                    }`}
                  >
                    <ArrowUp className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="mt-2 text-center text-[11.5px] text-[#7A756C] dark:text-[#78736A]">
            Shift + Enter for new line · Enter to send
          </p>
        </div>
      </div>
    </div>
  );
}
