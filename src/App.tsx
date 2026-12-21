import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ApiKeysModal } from './components/ApiKeysModal';
import { useAuth } from './components/AuthContext';
import { ChatView } from './components/ChatView';
import { PersonaModal } from './components/PersonaModal';
import { Sidebar } from './components/Sidebar';
import { UpgradeModal } from './components/UpgradeModal';
import { VideoEditor } from './components/VideoEditor';
import {
  type ApiKeyConfig,
  type AspectRatioPreset,
  type ChatMessage,
  type ChatMode,
  type Conversation,
  type DisplayBrand,
  type MediaAspectRatio,
  type ModelSlotId,
  type PersonaConfig,
  type ThemeMode,
  type VideoDurationPreset,
  type WorkspaceMode,
} from './types';
import { streamFromKey, streamFromServer } from './utils/chatClient';
import {
  renderAnimatedVideoFromImage,
  requestGeneratedImage,
  requestVideoStoryboard,
} from './utils/mediaClient';
import { IMAGE_BASE_CREDITS, VIDEO_BASE_CREDITS } from './utils/mediaGen';
import {
  deriveConversationTitle,
  getCandidateKeys,
  isClientExhaustionMessage,
  markKeyActive,
  markKeyError,
  markKeyExhausted,
  prioritizePreferredKey,
} from './utils/failover';
import {
  clearStoredApiKeys,
  loadActiveConversationId,
  loadApiKeys,
  loadConversations,
  loadDisplayBrand,
  loadEffortLevel,
  loadPersona,
  loadPreferredKeyId,
  loadSubscription,
  loadTheme,
  loadWorkspaceMode,
  saveActiveConversationId,
  saveApiKeys,
  saveConversations,
  saveDisplayBrand,
  saveEffortLevel,
  savePersona,
  savePreferredKeyId,
  saveSubscription,
  saveTheme,
  saveWorkspaceMode,
} from './utils/storage';
import {
  applyEffortCreditMultiplier,
  type EffortLevel,
} from './utils/effort';
import {
  DEFAULT_SUBSCRIPTION,
  addUsedTokens,
  estimateConversationTokens,
  getRequiredPlanForBrand,
  hasTokenQuota,
  isBrandUnlocked,
  type SubscriptionPlanId,
  type SubscriptionState,
} from './utils/subscription';
import {
  ensureUserRecords,
  syncSubscriptionToCloud,
  syncTokensUsedToCloud,
} from './utils/userFirestore';

export default function App() {
  const {
    user,
    authReady,
    authBusy,
    authError,
    signInWithGoogle,
    signOutUser,
    clearAuthError,
  } = useAuth();
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => loadWorkspaceMode());
  const [displayBrand, setDisplayBrand] = useState<DisplayBrand>(() => loadDisplayBrand());
  const [effortLevel, setEffortLevel] = useState<EffortLevel>(() => loadEffortLevel());
  const [chatMode, setChatMode] = useState<ChatMode>('chat');
  const [mediaAspectRatio, setMediaAspectRatio] = useState<MediaAspectRatio>('1:1');
  const [videoDurationSec, setVideoDurationSec] = useState<VideoDurationPreset>(5);
  const [incomingEditorVideo, setIncomingEditorVideo] = useState<{
    name: string;
    objectUrl: string;
    duration: number;
    aspectRatio: AspectRatioPreset;
    nonce: number;
  } | null>(null);
  const [preferredKeyId, setPreferredKeyId] = useState<string | null>(() => loadPreferredKeyId());
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [apiKeys, setApiKeys] = useState<ApiKeyConfig[]>(() => loadApiKeys());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() => {
    const saved = loadActiveConversationId();
    const list = loadConversations();
    if (saved && list.some((c) => c.id === saved)) return saved;
    return null;
  });
  const [persona, setPersona] = useState<PersonaConfig>(() => loadPersona());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialSlot, setSettingsInitialSlot] = useState<ModelSlotId | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionState>(() => loadSubscription());
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeInitialPlan, setUpgradeInitialPlan] = useState<
    Exclude<SubscriptionPlanId, 'free'> | null
  >(null);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const apiKeysRef = useRef<ApiKeyConfig[]>(apiKeys);
  apiKeysRef.current = apiKeys;
  const preferredKeyIdRef = useRef<string | null>(preferredKeyId);
  preferredKeyIdRef.current = preferredKeyId;
  const subscriptionRef = useRef<SubscriptionState>(subscription);
  subscriptionRef.current = subscription;
  const effortLevelRef = useRef<EffortLevel>(effortLevel);
  effortLevelRef.current = effortLevel;
  const userRef = useRef(user);
  userRef.current = user;
  const cloudSyncedUidRef = useRef<string | null>(null);
  const cloudHasSubDocRef = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveApiKeys(apiKeys);
  }, [apiKeys]);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveActiveConversationId(activeConversationId);
  }, [activeConversationId]);

  useEffect(() => {
    savePersona(persona);
  }, [persona]);

  useEffect(() => {
    saveDisplayBrand(displayBrand);
    document.title = workspaceMode === 'editor' ? `${displayBrand} · Video Studio` : displayBrand;
  }, [displayBrand, workspaceMode]);

  useEffect(() => {
    saveWorkspaceMode(workspaceMode);
  }, [workspaceMode]);

  useEffect(() => {
    savePreferredKeyId(preferredKeyId);
  }, [preferredKeyId]);

  useEffect(() => {
    saveSubscription(subscription);
  }, [subscription]);

  useEffect(() => {
    saveEffortLevel(effortLevel);
  }, [effortLevel]);

  useEffect(() => {
    if (preferredKeyId && !apiKeys.some((k) => k.id === preferredKeyId)) {
      setPreferredKeyId(null);
    }
  }, [apiKeys, preferredKeyId]);

  // Discreet owner shortcut (Ctrl+Shift+K / Cmd+Shift+K) to manage background API keys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSettingsInitialSlot(null);
        setSettingsOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync user profile, isolated email record, and subscription on Google sign-in
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      cloudSyncedUidRef.current = null;
      cloudHasSubDocRef.current = false;
      return;
    }
    if (cloudSyncedUidRef.current === user.uid) return;
    cloudSyncedUidRef.current = user.uid;

    let cancelled = false;
    void (async () => {
      try {
        const { cloudSubscription } = await ensureUserRecords(user);
        if (cancelled) return;

        if (cloudSubscription && cloudSubscription.planId !== 'free') {
          cloudHasSubDocRef.current = true;
          subscriptionRef.current = cloudSubscription;
          setSubscription(cloudSubscription);
          return;
        }

        if (subscriptionRef.current.planId !== 'free') {
          await syncSubscriptionToCloud(user.uid, subscriptionRef.current);
          if (!cancelled) cloudHasSubDocRef.current = true;
        } else {
          cloudHasSubDocRef.current = cloudSubscription !== null;
        }
      } catch (err) {
        console.error('Account sync error:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const consumeTokens = useCallback((delta: number) => {
    if (delta <= 0) return;
    const prevUsed = subscriptionRef.current.tokensUsed;
    const nextSub = addUsedTokens(subscriptionRef.current, delta);
    subscriptionRef.current = nextSub;
    setSubscription(nextSub);

    const uid = userRef.current?.uid;
    if (uid && cloudHasSubDocRef.current && nextSub.planId !== 'free' && nextSub.tokensUsed > prevUsed) {
      void syncTokensUsedToCloud(uid, nextSub.tokensUsed).catch((err) => {
        console.error('Token sync error:', err);
      });
    }
  }, []);

  const updateAssistantMessage = useCallback(
    (conversationId: string, messageId: string, updater: (msg: ChatMessage) => ChatMessage) => {
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== conversationId) return conv;
          return {
            ...conv,
            updatedAt: Date.now(),
            messages: conv.messages.map((m) => (m.id === messageId ? updater(m) : m)),
          };
        })
      );
    },
    []
  );

  const runFailoverStream = useCallback(
    async (
      conversationId: string,
      historyMessages: Array<Pick<ChatMessage, 'role' | 'content'>>,
      assistantMessageId: string
    ) => {
      const candidates = prioritizePreferredKey(
        getCandidateKeys(apiKeysRef.current),
        preferredKeyIdRef.current
      );

      const controller = new AbortController();
      abortRef.current = controller;
      setIsGenerating(true);
      setStatusMessage('Generating response…');

      let workingKeys = apiKeysRef.current;
      let succeeded = false;
      let wasAborted = false;

      try {
        for (const candidate of candidates) {
          if (controller.signal.aborted) {
            wasAborted = true;
            break;
          }

          let bufferedContent = '';
          const activeEffort = effortLevelRef.current;
          const result = await streamFromKey(
            candidate,
            historyMessages,
            persona.systemPrompt,
            {
              signal: controller.signal,
              onDelta: (chunk) => {
                bufferedContent += chunk;
                updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
                  ...msg,
                  content: bufferedContent,
                  error: undefined,
                }));
              },
            },
            activeEffort
          );

          if (result.aborted) {
            wasAborted = true;
            if (bufferedContent.trim().length > 0) {
              consumeTokens(
                applyEffortCreditMultiplier(
                  estimateConversationTokens(persona.systemPrompt, historyMessages, bufferedContent),
                  activeEffort
                )
              );
            }
            updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
              ...msg,
              content: bufferedContent,
              stopped: true,
            }));
            break;
          }

          if (result.ok) {
            workingKeys = markKeyActive(workingKeys, candidate.id);
            apiKeysRef.current = workingKeys;
            setApiKeys(workingKeys);
            const rawTokens =
              result.usageTokens && result.usageTokens > 0
                ? result.usageTokens
                : estimateConversationTokens(persona.systemPrompt, historyMessages, bufferedContent);
            consumeTokens(applyEffortCreditMultiplier(rawTokens, activeEffort));
            succeeded = true;
            break;
          }

          // Failure: classify exhaustion vs general error, update key state, silently failover
          const reason = result.message || 'Upstream request failed.';
          const isExhaustion =
            Boolean(result.exhaustion) ||
            isClientExhaustionMessage(result.status ?? 0, reason);

          if (isExhaustion) {
            workingKeys = markKeyExhausted(workingKeys, candidate.id, reason);
          } else {
            workingKeys = markKeyError(workingKeys, candidate.id, reason);
          }
          apiKeysRef.current = workingKeys;
          setApiKeys(workingKeys);

          // Clear partial text before silently retrying the next route
          if (bufferedContent.length > 0) {
            updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
              ...msg,
              content: '',
            }));
          }
        }

        if (!succeeded && !wasAborted && !controller.signal.aborted) {
          let bufferedContent = '';
          const activeEffort = effortLevelRef.current;
          const fallbackResult = await streamFromServer(
            historyMessages,
            persona.systemPrompt,
            {
              signal: controller.signal,
              onDelta: (chunk) => {
                bufferedContent += chunk;
                updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
                  ...msg,
                  content: bufferedContent,
                  error: undefined,
                }));
              },
            },
            activeEffort
          );

          if (fallbackResult.aborted) {
            wasAborted = true;
            if (bufferedContent.trim().length > 0) {
              consumeTokens(
                applyEffortCreditMultiplier(
                  estimateConversationTokens(persona.systemPrompt, historyMessages, bufferedContent),
                  activeEffort
                )
              );
            }
            updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
              ...msg,
              content: bufferedContent,
              stopped: true,
            }));
          } else if (fallbackResult.ok) {
            const rawTokens =
              fallbackResult.usageTokens && fallbackResult.usageTokens > 0
                ? fallbackResult.usageTokens
                : estimateConversationTokens(persona.systemPrompt, historyMessages, bufferedContent);
            consumeTokens(applyEffortCreditMultiplier(rawTokens, activeEffort));
            succeeded = true;
          }
        }

        if (!succeeded && !wasAborted) {
          updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            content: '',
            error: `${displayBrand} is temporarily busy right now. Please try again in a moment.`,
          }));
        }
      } finally {
        abortRef.current = null;
        setIsGenerating(false);
        setStatusMessage(null);
      }
    },
    [consumeTokens, displayBrand, persona.systemPrompt, updateAssistantMessage]
  );

  const runImageGeneration = useCallback(
    async (
      conversationId: string,
      assistantMessageId: string,
      prompt: string,
      aspectRatio: MediaAspectRatio
    ) => {
      const controller = new AbortController();
      abortRef.current = controller;
      const activeEffort = effortLevelRef.current;
      setIsGenerating(true);
      setStatusMessage('Generating image…');

      updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
        ...msg,
        error: undefined,
        retryAfterSeconds: undefined,
        mediaType: 'image',
        mediaPrompt: prompt,
        mediaAspectRatio: aspectRatio,
        mediaStatus: `Generating image with ${displayBrand}…`,
        mediaProgress: undefined,
        generatedImage: undefined,
      }));

      try {
        const result = await requestGeneratedImage({
          prompt,
          aspectRatio,
          signal: controller.signal,
        });

        if (result.aborted) {
          updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            mediaStatus: undefined,
            error: 'Image generation stopped.',
          }));
          return;
        }

        if (!result.ok || !result.image) {
          updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            mediaStatus: undefined,
            retryAfterSeconds: result.retryAfterSeconds,
            error:
              result.error || `${displayBrand} could not generate that image right now. Please try again.`,
          }));
          return;
        }

        updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          mediaStatus: undefined,
          error: undefined,
          retryAfterSeconds: undefined,
          generatedImage: result.image,
        }));
        consumeTokens(applyEffortCreditMultiplier(IMAGE_BASE_CREDITS, activeEffort));
      } finally {
        abortRef.current = null;
        setIsGenerating(false);
        setStatusMessage(null);
      }
    },
    [consumeTokens, displayBrand, updateAssistantMessage]
  );

  const runVideoGeneration = useCallback(
    async (
      conversationId: string,
      assistantMessageId: string,
      prompt: string,
      aspectRatio: '16:9' | '9:16',
      durationSec: VideoDurationPreset
    ) => {
      const controller = new AbortController();
      abortRef.current = controller;
      const activeEffort = effortLevelRef.current;
      setIsGenerating(true);
      setStatusMessage('Creating video…');

      updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
        ...msg,
        error: undefined,
        retryAfterSeconds: undefined,
        mediaType: 'video',
        mediaPrompt: prompt,
        mediaAspectRatio: aspectRatio,
        mediaDurationSec: durationSec,
        mediaStatus: 'Directing scene & captions…',
        mediaProgress: 12,
        generatedVideo: undefined,
      }));

      try {
        const storyboard = await requestVideoStoryboard({
          prompt,
          durationSec,
          aspectRatio,
          effortLevel: activeEffort,
          signal: controller.signal,
        });

        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          mediaStatus: 'Generating cinematic visual…',
          mediaProgress: 32,
        }));

        const imgRes = await requestGeneratedImage({
          prompt: storyboard.scenePrompt,
          aspectRatio,
          signal: controller.signal,
        });

        if (imgRes.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        if (!imgRes.ok || !imgRes.image) {
          updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            mediaStatus: undefined,
            mediaProgress: undefined,
            retryAfterSeconds: imgRes.retryAfterSeconds,
            error:
              imgRes.error || `${displayBrand} could not create that video right now. Please try again.`,
          }));
          return;
        }

        updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          mediaStatus: 'Rendering animated video…',
          mediaProgress: 42,
        }));

        const videoData = await renderAnimatedVideoFromImage({
          imageDataUrl: imgRes.image.dataUrl,
          storyboard,
          aspectRatio,
          durationSec,
          prompt,
          signal: controller.signal,
          onProgress: (pct) => {
            const scaled = Math.min(99, 42 + Math.round(pct * 0.56));
            updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
              ...msg,
              mediaStatus: `Rendering animated video… ${pct}%`,
              mediaProgress: scaled,
            }));
          },
        });

        updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          mediaStatus: undefined,
          mediaProgress: undefined,
          error: undefined,
          retryAfterSeconds: undefined,
          generatedVideo: videoData,
        }));
        consumeTokens(applyEffortCreditMultiplier(VIDEO_BASE_CREDITS, activeEffort));
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            mediaStatus: undefined,
            mediaProgress: undefined,
            error: 'Video generation stopped.',
          }));
          return;
        }
        updateAssistantMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          mediaStatus: undefined,
          mediaProgress: undefined,
          error: err instanceof Error
            ? err.message
            : `${displayBrand} could not finish rendering that video. Please try again.`,
        }));
      } finally {
        abortRef.current = null;
        setIsGenerating(false);
        setStatusMessage(null);
      }
    },
    [consumeTokens, displayBrand, updateAssistantMessage]
  );

  const handleOpenUpgrade = useCallback((planId?: Exclude<SubscriptionPlanId, 'free'>) => {
    setUpgradeInitialPlan(planId ?? null);
    setUpgradeOpen(true);
  }, []);

  const handleActivateSubscription = useCallback(
    (nextState: SubscriptionState) => {
      subscriptionRef.current = nextState;
      setSubscription(nextState);
      if (!isBrandUnlocked(nextState, displayBrand)) {
        setDisplayBrand('Claude Opus 5');
      }
      const uid = userRef.current?.uid;
      if (uid) {
        void syncSubscriptionToCloud(uid, nextState)
          .then(() => {
            cloudHasSubDocRef.current = true;
          })
          .catch((err) => {
            console.error('Subscription sync error:', err);
          });
      }
    },
    [displayBrand]
  );

  const handleResetSubscription = useCallback(() => {
    const reset = { ...DEFAULT_SUBSCRIPTION };
    subscriptionRef.current = reset;
    setSubscription(reset);
    const uid = userRef.current?.uid;
    if (uid && cloudHasSubDocRef.current) {
      void syncSubscriptionToCloud(uid, reset).catch((err) => {
        console.error('Subscription reset sync error:', err);
      });
    }
  }, []);

  const handleSendMessage = useCallback(
    (content: string) => {
      if (isGenerating) return;
      if (
        !isBrandUnlocked(subscriptionRef.current, displayBrand) ||
        !hasTokenQuota(subscriptionRef.current)
      ) {
        handleOpenUpgrade(getRequiredPlanForBrand(displayBrand));
        return;
      }
      const now = Date.now();
      const userContent =
        chatMode === 'image'
          ? `Create image (${mediaAspectRatio}): ${content}`
          : chatMode === 'video'
            ? `Create video (${mediaAspectRatio === '9:16' ? '9:16' : '16:9'}, ${videoDurationSec}s): ${content}`
            : content;

      const userMsg: ChatMessage = {
        id: `u-${now}`,
        role: 'user',
        content: userContent,
        createdAt: now,
      };
      const assistantMsg: ChatMessage = {
        id: `a-${now + 1}`,
        role: 'assistant',
        content: '',
        createdAt: now + 1,
        ...(chatMode === 'image'
          ? {
              mediaType: 'image' as const,
              mediaPrompt: content,
              mediaAspectRatio,
              mediaStatus: `Generating image with ${displayBrand}…`,
            }
          : chatMode === 'video'
            ? {
                mediaType: 'video' as const,
                mediaPrompt: content,
                mediaAspectRatio: (mediaAspectRatio === '9:16' ? '9:16' : '16:9') as MediaAspectRatio,
                mediaDurationSec: videoDurationSec,
                mediaStatus: 'Directing scene & captions…',
                mediaProgress: 10,
              }
            : {}),
      };

      let targetId = activeConversationId;
      let contextHistory: Array<Pick<ChatMessage, 'role' | 'content'>> = [];

      if (!targetId || !conversations.some((c) => c.id === targetId)) {
        targetId = `chat-${now}-${Math.random().toString(36).slice(2, 6)}`;
        const newConv: Conversation = {
          id: targetId,
          title: deriveConversationTitle(content),
          messages: [userMsg, assistantMsg],
          createdAt: now,
          updatedAt: now,
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveConversationId(targetId);
        contextHistory = [{ role: 'user', content }];
      } else {
        const existing = conversations.find((c) => c.id === targetId)!;
        contextHistory = [
          ...existing.messages
            .filter((m) => !m.error && !m.mediaType && m.content.trim().length > 0)
            .map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content },
        ];
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetId
              ? {
                  ...c,
                  title:
                    c.messages.length === 0 ? deriveConversationTitle(content) : c.title,
                  updatedAt: now,
                  messages: [...c.messages, userMsg, assistantMsg],
                }
              : c
          )
        );
      }

      if (chatMode === 'image') {
        void runImageGeneration(targetId, assistantMsg.id, content, mediaAspectRatio);
      } else if (chatMode === 'video') {
        const vidAspect = mediaAspectRatio === '9:16' ? '9:16' : '16:9';
        void runVideoGeneration(targetId, assistantMsg.id, content, vidAspect, videoDurationSec);
      } else {
        void runFailoverStream(targetId, contextHistory, assistantMsg.id);
      }
    },
    [
      activeConversationId,
      chatMode,
      conversations,
      displayBrand,
      handleOpenUpgrade,
      isGenerating,
      mediaAspectRatio,
      runFailoverStream,
      runImageGeneration,
      runVideoGeneration,
      videoDurationSec,
    ]
  );

  const handleRetryMediaMessage = useCallback(
    (messageId: string) => {
      if (!activeConversation || isGenerating) return;
      if (
        !isBrandUnlocked(subscriptionRef.current, displayBrand) ||
        !hasTokenQuota(subscriptionRef.current)
      ) {
        handleOpenUpgrade(getRequiredPlanForBrand(displayBrand));
        return;
      }
      const msg = activeConversation.messages.find((m) => m.id === messageId);
      if (!msg || !msg.mediaType || !msg.mediaPrompt) return;
      if (msg.mediaType === 'image') {
        void runImageGeneration(
          activeConversation.id,
          msg.id,
          msg.mediaPrompt,
          msg.mediaAspectRatio || '1:1'
        );
      } else {
        const vidAspect = msg.mediaAspectRatio === '9:16' ? '9:16' : '16:9';
        void runVideoGeneration(
          activeConversation.id,
          msg.id,
          msg.mediaPrompt,
          vidAspect,
          msg.mediaDurationSec || 5
        );
      }
    },
    [activeConversation, displayBrand, handleOpenUpgrade, isGenerating, runImageGeneration, runVideoGeneration]
  );

  const handleOpenVideoInEditor = useCallback(
    (video: NonNullable<ChatMessage['generatedVideo']>) => {
      setIncomingEditorVideo({
        name: video.title || 'Generated Video',
        objectUrl: video.videoUrl,
        duration: video.durationSec,
        aspectRatio: video.aspectRatio,
        nonce: Date.now(),
      });
      setWorkspaceMode('editor');
    },
    []
  );

  const handleRegenerateLast = useCallback(() => {
    if (!activeConversation || isGenerating) return;
    if (
      !isBrandUnlocked(subscriptionRef.current, displayBrand) ||
      !hasTokenQuota(subscriptionRef.current)
    ) {
      handleOpenUpgrade(getRequiredPlanForBrand(displayBrand));
      return;
    }
    const msgs = activeConversation.messages;
    const lastUserIdx = [...msgs].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualUserIdx = msgs.length - 1 - lastUserIdx;
    const contextHistory = msgs
      .slice(0, actualUserIdx + 1)
      .filter((m) => !m.error && m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    const newAssistantMsg: ChatMessage = {
      id: `a-${Date.now()}`,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              updatedAt: Date.now(),
              messages: [...msgs.slice(0, actualUserIdx + 1), newAssistantMsg],
            }
          : c
      )
    );

    void runFailoverStream(activeConversation.id, contextHistory, newAssistantMsg.id);
  }, [activeConversation, displayBrand, handleOpenUpgrade, isGenerating, runFailoverStream]);

  const handleStopGeneration = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    setActiveConversationId(null);
  }, []);

  const handleRenameChat = useCallback((id: string, title: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title, updatedAt: Date.now() } : c))
    );
  }, []);

  const handleDeleteChat = useCallback(
    (id: string) => {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        abortRef.current?.abort();
        setActiveConversationId(null);
      }
    },
    [activeConversationId]
  );

  const handleClearAllKeys = useCallback(() => {
    setApiKeys([]);
    setPreferredKeyId(null);
    clearStoredApiKeys();
  }, []);

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F9F9F8] dark:bg-[#191918] text-[#1A1918] dark:text-[#EFECE6]">
      <Sidebar
        open={sidebarOpen}
        workspaceMode={workspaceMode}
        displayBrand={displayBrand}
        conversations={conversations}
        activeConversationId={activeConversationId}
        persona={persona}
        theme={theme}
        subscription={subscription}
        user={user}
        authReady={authReady}
        authBusy={authBusy}
        onSignIn={() => void signInWithGoogle()}
        onSignOut={() => void signOutUser()}
        onChangeWorkspaceMode={setWorkspaceMode}
        onCloseMobile={() => {
          if (window.innerWidth < 1024) setSidebarOpen(false);
        }}
        onCollapseDesktop={() => setSidebarOpen(false)}
        onNewChat={handleNewChat}
        onSelectChat={(id) => {
          if (id !== activeConversationId) abortRef.current?.abort();
          setActiveConversationId(id);
        }}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onOpenUpgrade={handleOpenUpgrade}
        onOpenPersona={() => setPersonaOpen(true)}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      />

      {workspaceMode === 'editor' ? (
        <VideoEditor
          displayBrand={displayBrand}
          sidebarOpen={sidebarOpen}
          apiKeys={apiKeys}
          preferredKeyId={preferredKeyId}
          incomingVideo={incomingEditorVideo}
          onUpdateApiKeys={setApiKeys}
          onConsumeTokens={consumeTokens}
          onOpenSidebar={() => setSidebarOpen(true)}
        />
      ) : (
        <ChatView
          displayBrand={displayBrand}
          effortLevel={effortLevel}
          chatMode={chatMode}
          mediaAspectRatio={mediaAspectRatio}
          videoDurationSec={videoDurationSec}
          conversation={activeConversation}
          sidebarOpen={sidebarOpen}
          isGenerating={isGenerating}
          statusMessage={statusMessage}
          personaName={persona.name}
          subscription={subscription}
          user={user}
          authReady={authReady}
          authBusy={authBusy}
          onSignIn={() => void signInWithGoogle()}
          onSignOut={() => void signOutUser()}
          onChangeDisplayBrand={setDisplayBrand}
          onChangeEffortLevel={setEffortLevel}
          onChangeChatMode={setChatMode}
          onChangeMediaAspectRatio={setMediaAspectRatio}
          onChangeVideoDurationSec={setVideoDurationSec}
          onOpenSidebar={() => setSidebarOpen(true)}
          onSendMessage={handleSendMessage}
          onStopGeneration={handleStopGeneration}
          onRegenerateLast={handleRegenerateLast}
          onRetryMediaMessage={handleRetryMediaMessage}
          onOpenVideoInEditor={handleOpenVideoInEditor}
          onOpenUpgrade={handleOpenUpgrade}
          onOpenPersona={() => setPersonaOpen(true)}
        />
      )}

      <ApiKeysModal
        open={settingsOpen}
        initialSlot={settingsInitialSlot}
        keys={apiKeys}
        displayBrand={displayBrand}
        onChangeDisplayBrand={setDisplayBrand}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsInitialSlot(null);
        }}
        onChangeKeys={setApiKeys}
        onClearAllKeys={handleClearAllKeys}
      />

      <UpgradeModal
        open={upgradeOpen}
        initialPlanId={upgradeInitialPlan}
        subscription={subscription}
        onClose={() => {
          setUpgradeOpen(false);
          setUpgradeInitialPlan(null);
        }}
        onActivate={handleActivateSubscription}
        onResetSubscription={handleResetSubscription}
      />

      <PersonaModal
        open={personaOpen}
        persona={persona}
        onClose={() => setPersonaOpen(false)}
        onSave={setPersona}
      />

      {authError && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] sm:max-w-md flex items-center gap-3 px-4 py-2.5 rounded-xl border border-[#EBC7BD] dark:border-[#553028] bg-[#FBECE8] dark:bg-[#2C1C18] text-[12.5px] text-[#8C2D19] dark:text-[#F0AEA0] shadow-lg animate-modal-in"
        >
          <span>{authError}</span>
          <button
            type="button"
            onClick={clearAuthError}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
