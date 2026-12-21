import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import {
  Download,
  Film,
  Menu,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  Redo2,
  SkipBack,
  SkipForward,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
  ImageDown,
} from 'lucide-react';
import {
  DEFAULT_COLOR_GRADE,
  type ApiKeyConfig,
  type AspectRatioPreset,
  type ColorGrade,
  type ColorLookId,
  type DisplayBrand,
  type EditorProjectState,
  type ExportQuality,
  type FitMode,
  type TextOverlay,
  type VideoClip,
} from '../types';
import { streamFromKey, streamFromServer } from '../utils/chatClient';
import {
  applyEditorCommand,
  findClipAtTime,
  formatTimecode,
  getCanvasDimensions,
  getTotalTimelineDuration,
  moveClip,
  parseAiEditPrompt,
  sanitizeAiCommand,
  splitClipAtTime,
  trimClipBounds,
  type EditorEditCommand,
} from '../utils/editorMath';
import {
  getCandidateKeys,
  isClientExhaustionMessage,
  markKeyActive,
  markKeyError,
  markKeyExhausted,
  prioritizePreferredKey,
} from '../utils/failover';
import {
  createSampleClip,
  probeVideoMetadata,
  renderFrameToCanvas,
  triggerDownload,
} from '../utils/videoRenderer';
import { estimateConversationTokens } from '../utils/subscription';
import { EditorInspector, type InspectorTab } from './editor/EditorInspector';
import { EditorTimeline } from './editor/EditorTimeline';
import { ExportModal } from './editor/ExportModal';

interface VideoEditorProps {
  displayBrand: DisplayBrand;
  sidebarOpen: boolean;
  apiKeys: ApiKeyConfig[];
  preferredKeyId: string | null;
  incomingVideo?: {
    name: string;
    objectUrl: string;
    duration: number;
    aspectRatio: AspectRatioPreset;
    nonce: number;
  } | null;
  onUpdateApiKeys: (next: ApiKeyConfig[] | ((prev: ApiKeyConfig[]) => ApiKeyConfig[])) => void;
  onConsumeTokens?: (tokens: number) => void;
  onOpenSidebar: () => void;
}

const INITIAL_PROJECT: EditorProjectState = {
  clips: [],
  overlays: [],
  aspectRatio: '16:9',
  fitMode: 'cover',
  quality: '720p',
  fps: 30,
};

const MAX_HISTORY = 40;

export function VideoEditor({
  displayBrand,
  sidebarOpen,
  apiKeys,
  preferredKeyId,
  incomingVideo,
  onUpdateApiKeys,
  onConsumeTokens,
  onOpenSidebar,
}: VideoEditorProps) {
  const [project, setProject] = useState<EditorProjectState>(INITIAL_PROJECT);
  const [past, setPast] = useState<EditorProjectState[]>([]);
  const [future, setFuture] = useState<EditorProjectState[]>([]);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('clip');
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [exportOpen, setExportOpen] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [aiDirectorBusy, setAiDirectorBusy] = useState(false);
  const [aiDirectorFeedback, setAiDirectorFeedback] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const aiAbortRef = useRef<AbortController | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const loadedUrlRef = useRef<string>('');
  const objectUrlsRef = useRef<Set<string>>(new Set());

  const totalDuration = useMemo(() => getTotalTimelineDuration(project.clips), [project.clips]);
  const selectedClip = useMemo(
    () => project.clips.find((c) => c.id === selectedClipId) ?? project.clips[0] ?? null,
    [project.clips, selectedClipId]
  );
  const selectedOverlay = useMemo(
    () => project.overlays.find((o) => o.id === selectedOverlayId) ?? null,
    [project.overlays, selectedOverlayId]
  );
  const hasAiKeys = useMemo(
    () => prioritizePreferredKey(getCandidateKeys(apiKeys), preferredKeyId).length > 0,
    [apiKeys, preferredKeyId]
  );

  // Clean up object URLs and in-flight AI Director requests on unmount
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      aiAbortRef.current?.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const lastIncomingNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!incomingVideo || incomingVideo.nonce === lastIncomingNonceRef.current) return;
    lastIncomingNonceRef.current = incomingVideo.nonce;
    const dur = Math.max(1, incomingVideo.duration);
    const clipId = `gen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newClip: VideoClip = {
      id: clipId,
      name: incomingVideo.name || 'Generated Video',
      sourceType: 'file',
      objectUrl: incomingVideo.objectUrl,
      duration: dur,
      trimStart: 0,
      trimEnd: dur,
      speed: 1,
      volume: 1,
      muted: true,
      rotation: 0,
      flipH: false,
      flipV: false,
      zoom: 1,
      fadeIn: 0,
      fadeOut: 0,
      lookId: 'natural',
      grade: { ...DEFAULT_COLOR_GRADE },
    };
    setProject((prev) => ({
      ...prev,
      aspectRatio: incomingVideo.aspectRatio,
      clips: [...prev.clips, newClip],
    }));
    setSelectedClipId(clipId);
    setCurrentTime(Math.min(0.7, dur * 0.15));
    setActiveTab('clip');
  }, [incomingVideo]);

  const commitProject = useCallback(
    (updater: (prev: EditorProjectState) => EditorProjectState, recordHistory = true) => {
      setProject((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordHistory) {
          setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
          setFuture([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setFuture((f) => [projectRef.current, ...f.slice(0, MAX_HISTORY - 1)]);
      setProject(previous);
      return prevPast.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0];
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), projectRef.current]);
      setProject(next);
      return prevFuture.slice(1);
    });
  }, []);

  // Draw current frame onto the preview monitor canvas
  const drawCurrentFrame = useCallback((timeSec: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const proj = projectRef.current;
    const dims = getCanvasDimensions(proj.aspectRatio, '720p');
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const lookup = findClipAtTime(proj.clips, timeSec);
    renderFrameToCanvas(
      ctx,
      dims.width,
      dims.height,
      lookup,
      lookup?.clip.sourceType === 'file' ? videoRef.current : null,
      proj.overlays,
      timeSec,
      proj.fitMode
    );
  }, []);

  // Keep hidden <video> synced with active clip source & timestamp
  const syncVideoElement = useCallback(
    (timeSec: number, playing: boolean) => {
      const video = videoRef.current;
      const lookup = findClipAtTime(projectRef.current.clips, timeSec);
      if (!video || !lookup || lookup.clip.sourceType !== 'file' || !lookup.clip.objectUrl) {
        if (video && !video.paused) video.pause();
        return;
      }

      const clip = lookup.clip;
      const clipUrl = clip.objectUrl;
      if (!clipUrl) return;
      if (loadedUrlRef.current !== clipUrl) {
        loadedUrlRef.current = clipUrl;
        video.src = clipUrl;
        video.load();
      }

      video.playbackRate = clip.speed;
      video.muted = clip.muted;
      video.volume = Math.max(0, Math.min(1, clip.volume));

      if (!playing) {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - lookup.sourceTime) > 0.05) {
          try {
            video.currentTime = lookup.sourceTime;
          } catch {
            // ignore seek while loading metadata
          }
        }
      } else {
        if (Math.abs(video.currentTime - lookup.sourceTime) > 0.25) {
          try {
            video.currentTime = lookup.sourceTime;
          } catch {
            // ignore
          }
        }
        if (video.paused) {
          void video.play().catch(() => {});
        }
      }
    },
    []
  );

  // Redraw when paused or when project state changes (rAF loop owns frame updates while playing)
  useEffect(() => {
    if (isPlaying) return;
    syncVideoElement(currentTime, false);
    drawCurrentFrame(currentTime);
  }, [project, currentTime, isPlaying, drawCurrentFrame, syncVideoElement]);

  // Playback rAF loop
  useEffect(() => {
    if (!isPlaying) return;
    if (totalDuration <= 0) {
      setIsPlaying(false);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const nextTime = currentTimeRef.current + dt;

      if (nextTime >= totalDuration) {
        setCurrentTime(totalDuration);
        setIsPlaying(false);
        return;
      }

      setCurrentTime(nextTime);
      syncVideoElement(nextTime, true);
      drawCurrentFrame(nextTime);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, drawCurrentFrame, syncVideoElement]);

  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      setImportError(null);
      const files = Array.from(fileList).filter((f) => f.type.startsWith('video/'));
      if (files.length === 0) {
        setImportError('Please drop or select a video file (MP4, WebM, or MOV).');
        return;
      }

      const added: VideoClip[] = [];
      for (const file of files) {
        const objectUrl = URL.createObjectURL(file);
        try {
          const meta = await probeVideoMetadata(objectUrl);
          objectUrlsRef.current.add(objectUrl);
          added.push({
            id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name.replace(/\.[^.]+$/, ''),
            sourceType: 'file',
            objectUrl,
            duration: meta.duration,
            trimStart: 0,
            trimEnd: meta.duration,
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
          });
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          setImportError(err instanceof Error ? err.message : 'Could not load video file.');
        }
      }

      if (added.length > 0) {
        commitProject((prev) => ({
          ...prev,
          clips: [...prev.clips, ...added],
        }));
        setSelectedClipId(added[0].id);
        setActiveTab('clip');
      }
    },
    [commitProject]
  );

  const handleLoadSampleProject = useCallback(
    (theme: 'sunset' | 'midnight' | 'studio' = 'sunset') => {
      const first = createSampleClip(theme, 6);
      const second = createSampleClip(theme === 'sunset' ? 'midnight' : 'sunset', 5);
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, first, ...(prev.clips.length === 0 ? [second] : [])],
        overlays:
          prev.clips.length === 0
            ? [
                {
                  id: `txt-${Date.now()}`,
                  text: 'Your Story Starts Here',
                  startTime: 0.6,
                  duration: 3.4,
                  position: 'center',
                  fontSize: 52,
                  color: '#FFFFFF',
                  backgroundBox: false,
                  bold: true,
                },
              ]
            : prev.overlays,
      }));
      setSelectedClipId(first.id);
      setCurrentTime(1.2);
      setImportError(null);
    },
    [commitProject]
  );

  const handleSplitAtPlayhead = useCallback(() => {
    setIsPlaying(false);
    const result = splitClipAtTime(projectRef.current.clips, currentTimeRef.current);
    if (!result.splitClipId) return;
    commitProject((prev) => ({ ...prev, clips: result.clips }));
    setSelectedClipId(result.splitClipId);
  }, [commitProject]);

  const handleTrimClip = useCallback(
    (id: string, trimStart: number, trimEnd: number) => {
      commitProject(
        (prev) => ({
          ...prev,
          clips: prev.clips.map((c) => (c.id === id ? trimClipBounds(c, trimStart, trimEnd) : c)),
        }),
        false
      );
    },
    [commitProject]
  );

  const handleUpdateClip = useCallback(
    (id: string, patch: Partial<VideoClip>) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id !== id) return c;
          const merged = { ...c, ...patch };
          return patch.trimStart !== undefined || patch.trimEnd !== undefined
            ? trimClipBounds(merged, merged.trimStart, merged.trimEnd)
            : merged;
        }),
      }));
    },
    [commitProject]
  );

  const handleUpdateClipGrade = useCallback(
    (id: string, patch: Partial<ColorGrade>, lookId?: ColorLookId) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.id === id
            ? {
                ...c,
                lookId: lookId ?? c.lookId,
                grade: { ...c.grade, ...patch },
              }
            : c
        ),
      }));
    },
    [commitProject]
  );

  const handleApplyGradeToAll = useCallback(
    (grade: ColorGrade, lookId: ColorLookId) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => ({ ...c, lookId, grade: { ...grade } })),
      }));
    },
    [commitProject]
  );

  const handleDuplicateClip = useCallback(
    (id: string) => {
      const idx = projectRef.current.clips.findIndex((c) => c.id === id);
      if (idx === -1) return;
      const orig = projectRef.current.clips[idx];
      const copy: VideoClip = {
        ...orig,
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${orig.name} Copy`,
        grade: { ...orig.grade },
      };
      commitProject((prev) => {
        const next = [...prev.clips];
        next.splice(idx + 1, 0, copy);
        return { ...prev, clips: next };
      });
      setSelectedClipId(copy.id);
    },
    [commitProject]
  );

  const handleDeleteClip = useCallback(
    (id: string) => {
      let nextTotal = 0;
      commitProject((prev) => {
        const nextClips = prev.clips.filter((c) => c.id !== id);
        nextTotal = getTotalTimelineDuration(nextClips);
        return { ...prev, clips: nextClips };
      });
      setSelectedClipId((curr) => (curr === id ? null : curr));
      setCurrentTime((t) => Math.min(t, nextTotal));
    },
    [commitProject]
  );

  const handleMoveClip = useCallback(
    (fromIndex: number, toIndex: number) => {
      commitProject((prev) => ({
        ...prev,
        clips: moveClip(prev.clips, fromIndex, toIndex),
      }));
    },
    [commitProject]
  );

  const handleAddOverlay = useCallback(() => {
    const newOv: TextOverlay = {
      id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      text: 'New Title',
      startTime: Number(currentTimeRef.current.toFixed(1)),
      duration: Number(Math.min(3.5, Math.max(1.5, totalDuration || 3.5)).toFixed(1)),
      position: 'center',
      fontSize: 48,
      color: '#FFFFFF',
      backgroundBox: false,
      bold: true,
    };
    commitProject((prev) => ({ ...prev, overlays: [...prev.overlays, newOv] }));
    setSelectedOverlayId(newOv.id);
    setActiveTab('text');
  }, [commitProject, totalDuration]);

  const handleUpdateOverlay = useCallback(
    (id: string, patch: Partial<TextOverlay>) => {
      commitProject((prev) => ({
        ...prev,
        overlays: prev.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)),
      }));
    },
    [commitProject]
  );

  const handleDeleteOverlay = useCallback(
    (id: string) => {
      commitProject((prev) => ({
        ...prev,
        overlays: prev.overlays.filter((o) => o.id !== id),
      }));
      setSelectedOverlayId((curr) => (curr === id ? null : curr));
    },
    [commitProject]
  );

  const handleSaveSnapshotPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) {
        triggerDownload(blob, `frame-${formatTimecode(currentTimeRef.current).replace(':', '-')}.png`);
      }
    }, 'image/png');
  }, []);

  const handleRunAiDirector = useCallback(
    async (prompt: string) => {
      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;

      setAiDirectorBusy(true);
      setAiDirectorFeedback(null);

      try {
        // Parse deterministic edits immediately so Hinglish/English commands work reliably even without API keys
        let command: EditorEditCommand = parseAiEditPrompt(prompt, totalDuration);

        // If user has configured API keys, try active routes with failover to refine the edit plan as JSON
        const candidates = prioritizePreferredKey(getCandidateKeys(apiKeys), preferredKeyId);
        const systemPrompt = [
          'You are a video editing director.',
          'Return ONLY a compact JSON object (no markdown fences) describing edits:',
          '{ "summary": string, "aspectRatio"?: "16:9"|"9:16"|"1:1"|"4:5", "lookId"?: "natural"|"cinema"|"noir"|"warm-gold"|"cool-slate"|"vibrant"|"vintage"|"muted", "speed"?: number, "fadeIn"?: number, "fadeOut"?: number, "muted"?: boolean, "gradePatch"?: { "letterbox"?: boolean, "vignette"?: number, "brightness"?: number, "contrast"?: number, "saturation"?: number, "blur"?: number }, "addOverlay"?: { "text": string, "position": "top"|"center"|"bottom"|"lower-third", "duration": number } }',
        ].join(' ');

        let directorSucceeded = false;
        for (const candidate of candidates) {
          if (controller.signal.aborted) break;
          let rawReply = '';
          const res = await streamFromKey(
            candidate,
            [{ role: 'user', content: `Current duration: ${totalDuration.toFixed(1)}s. Request: ${prompt}` }],
            systemPrompt,
            {
              signal: controller.signal,
              onDelta: (chunk) => {
                rawReply += chunk;
              },
            }
          );

          if (res.aborted) return;

          if (res.ok) {
            directorSucceeded = true;
            onUpdateApiKeys((prev) => markKeyActive(prev, candidate.id));
            const used =
              res.usageTokens && res.usageTokens > 0
                ? res.usageTokens
                : estimateConversationTokens(
                    systemPrompt,
                    [{ content: `Current duration: ${totalDuration.toFixed(1)}s. Request: ${prompt}` }],
                    rawReply
                  );
            onConsumeTokens?.(used);
            if (rawReply.trim()) {
              const jsonMatch = rawReply.match(/\{[\s\S]*\}/);
              if (jsonMatch) {
                try {
                  const parsed = JSON.parse(jsonMatch[0]) as unknown;
                  command = sanitizeAiCommand(parsed, command, totalDuration);
                } catch {
                  // Keep deterministic parsed command on JSON parse error
                }
              }
            }
            break;
          }

          const reason = res.message || 'Upstream request failed.';
          const isExhaustion =
            Boolean(res.exhaustion) || isClientExhaustionMessage(res.status ?? 0, reason);
          onUpdateApiKeys((prev) =>
            isExhaustion
              ? markKeyExhausted(prev, candidate.id, reason)
              : markKeyError(prev, candidate.id, reason)
          );
        }

        if (!directorSucceeded && !controller.signal.aborted) {
          let rawReply = '';
          const fallbackRes = await streamFromServer(
            [{ role: 'user', content: `Current duration: ${totalDuration.toFixed(1)}s. Request: ${prompt}` }],
            systemPrompt,
            {
              signal: controller.signal,
              onDelta: (chunk) => {
                rawReply += chunk;
              },
            }
          );
          if (fallbackRes.aborted) return;
          if (fallbackRes.ok) {
            const used =
              fallbackRes.usageTokens && fallbackRes.usageTokens > 0
                ? fallbackRes.usageTokens
                : estimateConversationTokens(
                    systemPrompt,
                    [{ content: `Current duration: ${totalDuration.toFixed(1)}s. Request: ${prompt}` }],
                    rawReply
                  );
            onConsumeTokens?.(used);
            if (rawReply.trim()) {
              const jsonMatch = rawReply.match(/\{[\s\S]*\}/);
              if (jsonMatch) {
                try {
                  const parsed = JSON.parse(jsonMatch[0]) as unknown;
                  command = sanitizeAiCommand(parsed, command, totalDuration);
                } catch {
                  // Keep deterministic parsed command on JSON parse error
                }
              }
            }
          }
        }

        if (!controller.signal.aborted) {
          commitProject((prev) => applyEditorCommand(prev, command));
          setAiDirectorFeedback(command.summary);
        }
      } finally {
        if (aiAbortRef.current === controller) aiAbortRef.current = null;
        setAiDirectorBusy(false);
      }
    },
    [apiKeys, preferredKeyId, totalDuration, commitProject, onUpdateApiKeys, onConsumeTokens]
  );

  // Keyboard shortcuts (Space, S, Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'SELECT' || target.tagName === 'A')) {
          return;
        }
        e.preventDefault();
        if (totalDuration > 0) {
          if (currentTimeRef.current >= totalDuration) setCurrentTime(0);
          setIsPlaying((p) => !p);
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        if (projectRef.current.clips.length > 0) {
          e.preventDefault();
          handleSplitAtPlayhead();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleSplitAtPlayhead, handleUndo, totalDuration]);

  const isFileDrag = (e: ReactDragEvent<HTMLDivElement>) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDraggingOver(false);
    if (e.dataTransfer.files?.length) {
      void handleImportFiles(e.dataTransfer.files);
    }
  };

  const dims = getCanvasDimensions(project.aspectRatio, project.quality);

  return (
    <div
      onDragEnter={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDraggingOver(true);
      }}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!isFileDrag(e)) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDraggingOver(false);
      }}
      onDrop={onDrop}
      className="flex flex-col flex-1 min-w-0 h-full bg-[#F9F9F8] dark:bg-[#191918] relative"
    >
      {/* Hidden source video element driving preview rendering */}
      <video
        ref={videoRef}
        playsInline
        preload="auto"
        className="hidden"
        onLoadedData={() => drawCurrentFrame(currentTimeRef.current)}
        onSeeked={() => drawCurrentFrame(currentTimeRef.current)}
      />

      {/* Hidden file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        multiple
        onChange={(e) => {
          if (e.target.files?.length) void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Top Studio Header — Single Clean Row */}
      <header className="flex items-center justify-between gap-4 px-4 sm:px-5 h-14 border-b border-[#E4E2DB]/80 dark:border-[#292825] shrink-0 bg-[#F9F9F8] dark:bg-[#191918]">
        <div className="flex items-center gap-2.5 min-w-0">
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
          <span className="text-[14.5px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F2EFE9] whitespace-nowrap shrink-0">
            {displayBrand}
          </span>
          <span className="text-[#B8B3A8] dark:text-[#4F4C46] hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="text-[13.5px] text-[#66625A] dark:text-[#969188] whitespace-nowrap hidden sm:inline">
            Video Studio
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-0.5 mr-1">
            <button
              type="button"
              onClick={handleUndo}
              disabled={past.length === 0}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              className="p-1.5 rounded-lg text-[#5F5B54] dark:text-[#A6A198] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={future.length === 0}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              className="p-1.5 rounded-lg text-[#5F5B54] dark:text-[#A6A198] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <Redo2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D7D4CB] dark:border-[#363531] text-[12.5px] font-medium text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#ECEAE3] dark:hover:bg-[#252421] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Import clip</span>
            <span className="sm:hidden">Import</span>
          </button>

          <button
            type="button"
            disabled={project.clips.length === 0}
            onClick={() => {
              setIsPlaying(false);
              setExportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[12.5px] font-medium disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Main Studio Area: Preview Stage + Inspector */}
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">
        {/* Center Monitor Stage */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#ECEBE6] dark:bg-[#10100F]">
          <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6 overflow-hidden relative">
            {project.clips.length === 0 ? (
              <div className="w-full max-w-[520px] p-8 rounded-2xl border border-dashed border-[#C7C2B8] dark:border-[#3A3833] bg-[#F7F6F2] dark:bg-[#191917] text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-[#EFECE5] dark:bg-[#242320] mx-auto flex items-center justify-center text-[#A84A2C] dark:text-[#D47B5B]">
                  <Film className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="font-serif text-[26px] leading-tight text-[#1A1918] dark:text-[#F2EFE9]">
                    Edit videos right here
                  </h1>
                  <p className="text-[13.5px] leading-[1.55] text-[#66625A] dark:text-[#969188]">
                    Drop MP4, WebM, or MOV clips to trim, split, color grade, add captions, adjust aspect ratios, and export directly in your browser.
                  </p>
                </div>

                {importError && (
                  <p className="text-[12.5px] text-[#A63520] dark:text-[#F09A89]">{importError}</p>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[13.5px] font-medium transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>Upload video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadSampleProject('sunset')}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-[#D2CFC6] dark:border-[#3E3C37] bg-[#FFFFFF] dark:bg-[#222220] text-[#1A1918] dark:text-[#EFECE6] text-[13.5px] font-medium hover:bg-[#F3F2EE] dark:hover:bg-[#2B2A27] transition-colors cursor-pointer"
                  >
                    <Film className="w-4 h-4" aria-hidden="true" />
                    <span>Try sample clips</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full h-full flex items-center justify-center min-h-[200px]">
                <canvas
                  ref={canvasRef}
                  aria-label="Video preview monitor"
                  className="max-w-full max-h-full w-auto h-auto rounded-lg shadow-[0_14px_40px_rgba(0,0,0,0.32)] bg-black"
                />
              </div>
            )}

            {draggingOver && (
              <div className="absolute inset-3 rounded-2xl border-2 border-dashed border-[#A84A2C] dark:border-[#D47B5B] bg-[#A84A2C]/10 dark:bg-[#D47B5B]/10 flex items-center justify-center pointer-events-none">
                <div className="px-5 py-3 rounded-xl bg-[#1A1918] text-white text-[14px] font-medium shadow-lg">
                  Drop video files to add to timeline
                </div>
              </div>
            )}
          </div>

          {/* Transport Bar */}
          <div className="h-12 px-4 border-t border-[#DFDDD6] dark:border-[#242320] bg-[#F7F6F2] dark:bg-[#171715] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-[12px] font-mono tabular-nums text-[#4F4B45] dark:text-[#BDB8AE] min-w-0">
              <span className="font-semibold text-[#1A1918] dark:text-[#F2EFE9]">
                {formatTimecode(currentTime)}
              </span>
              <span className="text-[#9A948B] dark:text-[#5E5A53]">/</span>
              <span>{formatTimecode(totalDuration)}</span>
              <span className="hidden md:inline text-[#9A948B] dark:text-[#5E5A53] ml-1">
                · {dims.width}×{dims.height}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={totalDuration === 0}
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentTime((t) => Math.max(0, t - 1));
                }}
                aria-label="Step back 1 second"
                className="p-2 rounded-lg text-[#4F4B45] dark:text-[#BDB8AE] hover:bg-[#E7E5DE] dark:hover:bg-[#242320] disabled:opacity-35 cursor-pointer"
              >
                <SkipBack className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={totalDuration === 0}
                onClick={() => {
                  if (currentTime >= totalDuration) setCurrentTime(0);
                  setIsPlaying((p) => !p);
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-9 h-9 rounded-full bg-[#1A1918] dark:bg-[#EFECE6] text-white dark:text-[#191918] flex items-center justify-center hover:opacity-90 disabled:opacity-35 transition-opacity cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                disabled={totalDuration === 0}
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentTime((t) => Math.min(totalDuration, t + 1));
                }}
                aria-label="Step forward 1 second"
                className="p-2 rounded-lg text-[#4F4B45] dark:text-[#BDB8AE] hover:bg-[#E7E5DE] dark:hover:bg-[#242320] disabled:opacity-35 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={project.clips.length === 0}
                onClick={handleSaveSnapshotPng}
                title="Save current frame as PNG"
                aria-label="Save current frame as PNG"
                className="p-1.5 rounded-lg text-[#5F5B54] dark:text-[#9A958C] hover:bg-[#E7E5DE] dark:hover:bg-[#242320] disabled:opacity-35 cursor-pointer"
              >
                <ImageDown className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setTimelineZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                aria-label="Zoom out timeline"
                className="p-1.5 rounded-lg text-[#5F5B54] dark:text-[#9A958C] hover:bg-[#E7E5DE] dark:hover:bg-[#242320] cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setTimelineZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoom in timeline"
                className="p-1.5 rounded-lg text-[#5F5B54] dark:text-[#9A958C] hover:bg-[#E7E5DE] dark:hover:bg-[#242320] cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Inspector Panel */}
        <EditorInspector
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          project={project}
          selectedClip={selectedClip}
          selectedOverlay={selectedOverlay}
          totalDuration={totalDuration}
          currentTime={currentTime}
          hasAiKeys={hasAiKeys}
          aiDirectorBusy={aiDirectorBusy}
          aiDirectorFeedback={aiDirectorFeedback}
          onUpdateClip={handleUpdateClip}
          onUpdateClipGrade={handleUpdateClipGrade}
          onApplyGradeToAll={handleApplyGradeToAll}
          onDuplicateClip={handleDuplicateClip}
          onDeleteClip={handleDeleteClip}
          onAddOverlay={handleAddOverlay}
          onUpdateOverlay={handleUpdateOverlay}
          onDeleteOverlay={handleDeleteOverlay}
          onSelectOverlay={(id) => {
            setSelectedOverlayId(id);
            setActiveTab('text');
          }}
          onChangeAspectRatio={(aspectRatio: AspectRatioPreset) =>
            commitProject((prev) => ({ ...prev, aspectRatio }))
          }
          onChangeFitMode={(fitMode: FitMode) => commitProject((prev) => ({ ...prev, fitMode }))}
          onChangeQuality={(quality: ExportQuality) =>
            commitProject((prev) => ({ ...prev, quality }))
          }
          onChangeFps={(fps: 30 | 60) => commitProject((prev) => ({ ...prev, fps }))}
          onRunAiDirector={handleRunAiDirector}
        />
      </div>

      {/* Bottom Interactive Multi-Clip Timeline */}
      <EditorTimeline
        clips={project.clips}
        overlays={project.overlays}
        currentTime={currentTime}
        selectedClipId={selectedClip?.id ?? null}
        selectedOverlayId={selectedOverlayId}
        timelineZoom={timelineZoom}
        onSeek={(time) => {
          setIsPlaying(false);
          setCurrentTime(time);
        }}
        onSelectClip={(id) => {
          setSelectedClipId(id);
          setSelectedOverlayId(null);
          if (activeTab === 'text') setActiveTab('clip');
        }}
        onSelectOverlay={(id) => {
          setSelectedOverlayId(id);
          setActiveTab('text');
        }}
        onTrimClip={handleTrimClip}
        onMoveClip={handleMoveClip}
        onSplitAtPlayhead={handleSplitAtPlayhead}
      />

      <ExportModal
        open={exportOpen}
        project={project}
        onClose={() => setExportOpen(false)}
        onSaveSnapshotPng={handleSaveSnapshotPng}
      />
    </div>
  );
}
