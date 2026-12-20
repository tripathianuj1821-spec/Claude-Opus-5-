import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Scissors,
  Type,
} from 'lucide-react';
import { type TextOverlay, type VideoClip } from '../../types';
import {
  formatCompactDuration,
  getClipDuration,
  getClipStartTime,
  getTotalTimelineDuration,
} from '../../utils/editorMath';

interface EditorTimelineProps {
  clips: VideoClip[];
  overlays: TextOverlay[];
  currentTime: number;
  selectedClipId: string | null;
  selectedOverlayId: string | null;
  timelineZoom: number;
  onSeek: (time: number) => void;
  onSelectClip: (id: string) => void;
  onSelectOverlay: (id: string) => void;
  onTrimClip: (id: string, trimStart: number, trimEnd: number) => void;
  onMoveClip: (fromIndex: number, toIndex: number) => void;
  onSplitAtPlayhead: () => void;
}

export function EditorTimeline({
  clips,
  overlays,
  currentTime,
  selectedClipId,
  selectedOverlayId,
  timelineZoom,
  onSeek,
  onSelectClip,
  onSelectOverlay,
  onTrimClip,
  onMoveClip,
  onSplitAtPlayhead,
}: EditorTimelineProps) {
  const trackContainerRef = useRef<HTMLDivElement | null>(null);
  const totalDuration = useMemo(() => getTotalTimelineDuration(clips), [clips]);
  const displayDuration = Math.max(8, totalDuration);
  const pxPerSecond = Math.round(52 * timelineZoom);
  const timelineWidth = Math.max(680, Math.ceil(displayDuration * pxPerSecond));

  const ticks = useMemo(() => {
    const step = pxPerSecond >= 90 ? 1 : pxPerSecond >= 45 ? 2 : 5;
    const list: number[] = [];
    for (let t = 0; t <= Math.ceil(displayDuration); t += step) {
      list.push(t);
    }
    return list;
  }, [displayDuration, pxPerSecond]);

  const timeFromClientX = (clientX: number): number => {
    const el = trackContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const sec = x / pxPerSecond;
    return Math.max(0, Math.min(totalDuration || 0, sec));
  };

  const startScrub = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-trim-handle="true"]')) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    onSeek(timeFromClientX(e.clientX));
  };

  const moveScrub = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    onSeek(timeFromClientX(e.clientX));
  };

  const endScrub = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startTrimDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    clip: VideoClip,
    edge: 'left' | 'right'
  ) => {
    e.stopPropagation();
    const startX = e.clientX;
    const origStart = clip.trimStart;
    const origEnd = clip.trimEnd;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const sourceDelta = (dx / pxPerSecond) * clip.speed;
      if (edge === 'left') {
        onTrimClip(clip.id, origStart + sourceDelta, origEnd);
      } else {
        onTrimClip(clip.id, origStart, origEnd + sourceDelta);
      }
    };

    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
    };

    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const playheadLeft = Math.min(timelineWidth, currentTime * pxPerSecond);

  return (
    <div className="border-t border-[#E4E2DB] dark:border-[#292825] bg-[#F4F3EF] dark:bg-[#141413] flex flex-col shrink-0">
      {/* Compact Track Toolbar */}
      <div className="flex items-center justify-between gap-3 px-4 h-10 border-b border-[#E4E2DB] dark:border-[#262522]">
        <div className="flex items-center gap-3 text-[12px] text-[#5F5B54] dark:text-[#9A958C]">
          <span className="font-medium text-[#1A1918] dark:text-[#EFECE6]">Timeline</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums font-mono">{clips.length} {clips.length === 1 ? 'clip' : 'clips'}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums font-mono">{overlays.length} {overlays.length === 1 ? 'title' : 'titles'}</span>
        </div>

        <button
          type="button"
          onClick={onSplitAtPlayhead}
          disabled={clips.length === 0}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#E6E4DD] dark:hover:bg-[#242320] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Split at playhead</span>
        </button>
      </div>

      {/* Scrollable Track Grid */}
      <div className="flex overflow-hidden">
        {/* Track Headers */}
        <div className="w-[88px] shrink-0 border-r border-[#E4E2DB] dark:border-[#262522] bg-[#EFEEE9] dark:bg-[#171715] flex flex-col select-none">
          <div className="h-7 border-b border-[#E4E2DB] dark:border-[#262522]" />
          <div className="h-[68px] px-2.5 flex items-center gap-1.5 border-b border-[#E4E2DB] dark:border-[#262522] text-[11.5px] font-medium text-[#5F5B54] dark:text-[#9E9990]">
            <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Video</span>
          </div>
          <div className="h-11 px-2.5 flex items-center gap-1.5 text-[11.5px] font-medium text-[#5F5B54] dark:text-[#9E9990]">
            <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Text</span>
          </div>
        </div>

        {/* Scrollable Ruler + Tracks */}
        <div className="flex-1 overflow-x-auto overflow-y-hidden">
          <div
            ref={trackContainerRef}
            onPointerDown={startScrub}
            onPointerMove={moveScrub}
            onPointerUp={endScrub}
            onPointerCancel={endScrub}
            style={{ width: `${timelineWidth + 32}px` }}
            className="relative select-none touch-none"
          >
            {/* Time Ruler */}
            <div className="h-7 border-b border-[#E4E2DB] dark:border-[#262522] relative cursor-ew-resize bg-[#EFEEE9]/60 dark:bg-[#161614]">
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: `${t * pxPerSecond}px` }}
                  className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                >
                  <span className="pl-1.5 pt-0.5 text-[10.5px] font-mono tabular-nums text-[#746F66] dark:text-[#7D786F]">
                    {t}s
                  </span>
                  <div className="w-px h-2 bg-[#CFCBC1] dark:bg-[#3A3834]" />
                </div>
              ))}
            </div>

            {/* Video Clips Track */}
            <div className="h-[68px] border-b border-[#E4E2DB] dark:border-[#262522] relative py-2">
              {clips.length === 0 ? (
                <div className="h-full px-4 flex items-center text-[12px] text-[#7A756C] dark:text-[#736E66]">
                  Import a video or load a sample clip to build your sequence.
                </div>
              ) : (
                clips.map((clip, idx) => {
                  const start = getClipStartTime(clips, idx);
                  const dur = getClipDuration(clip);
                  const left = start * pxPerSecond;
                  const width = Math.max(46, dur * pxPerSecond - 2);
                  const selected = clip.id === selectedClipId;

                  return (
                    <div
                      key={clip.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                      }}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      className={`group absolute top-2 bottom-2 rounded-lg overflow-hidden border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D]'
                          : 'border-[#CFCBC1] dark:border-[#3D3B36] bg-[#FFFFFF] dark:bg-[#23221F] hover:border-[#A9A396] dark:hover:border-[#59564F]'
                      }`}
                    >
                      {/* Left Trim Handle */}
                      <div
                        data-trim-handle="true"
                        onPointerDown={(e) => startTrimDrag(e, clip, 'left')}
                        title="Drag to trim start"
                        className="absolute left-0 top-0 bottom-0 w-2.5 cursor-col-resize bg-[#A84A2C]/0 hover:bg-[#A84A2C]/40 dark:hover:bg-[#D47B5B]/45 z-10 flex items-center justify-center"
                      >
                        <div className="w-0.5 h-5 rounded-full bg-[#A84A2C]/50 dark:bg-[#D47B5B]/60 opacity-0 group-hover:opacity-100" />
                      </div>

                      {/* Clip Content */}
                      <div className="h-full px-3 flex flex-col justify-between py-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <span className="text-[12px] font-medium text-[#1A1918] dark:text-[#F2EFE9] truncate">
                            {clip.name}
                          </span>
                          {selected && clips.length > 1 && width > 96 && (
                            <div className="flex items-center shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMoveClip(idx, idx - 1);
                                }}
                                aria-label="Move clip left"
                                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                              >
                                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === clips.length - 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMoveClip(idx, idx + 1);
                                }}
                                aria-label="Move clip right"
                                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                              >
                                <ChevronRight className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#66625A] dark:text-[#9A958C]">
                          <span>{formatCompactDuration(dur)}</span>
                          {clip.speed !== 1 && <span>· {clip.speed}x</span>}
                          {clip.lookId !== 'natural' && (
                            <span className="truncate capitalize hidden sm:inline">
                              · {clip.lookId.replace('-', ' ')}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right Trim Handle */}
                      <div
                        data-trim-handle="true"
                        onPointerDown={(e) => startTrimDrag(e, clip, 'right')}
                        title="Drag to trim end"
                        className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize bg-[#A84A2C]/0 hover:bg-[#A84A2C]/40 dark:hover:bg-[#D47B5B]/45 z-10 flex items-center justify-center"
                      >
                        <div className="w-0.5 h-5 rounded-full bg-[#A84A2C]/50 dark:bg-[#D47B5B]/60 opacity-0 group-hover:opacity-100" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Text Overlays Track */}
            <div className="h-11 relative py-1.5">
              {overlays.length === 0 ? (
                <div className="h-full px-4 flex items-center text-[11.5px] text-[#857F76] dark:text-[#666159]">
                  No text overlays
                </div>
              ) : (
                overlays.map((overlay) => {
                  const left = overlay.startTime * pxPerSecond;
                  const width = Math.max(44, overlay.duration * pxPerSecond - 2);
                  const selected = overlay.id === selectedOverlayId;
                  return (
                    <button
                      key={overlay.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectOverlay(overlay.id);
                      }}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      className={`absolute top-1.5 bottom-1.5 rounded-md px-2 text-left text-[11.5px] truncate border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#2E5E4E] dark:border-[#6EA893] bg-[#E5F2EC] dark:bg-[#1E312B] text-[#1A3B30] dark:text-[#C5EAE0]'
                          : 'border-[#CFCBC1] dark:border-[#3A3833] bg-[#FFFFFF] dark:bg-[#23221F] text-[#3F3C37] dark:text-[#CBC6BC] hover:border-[#A9A396]'
                      }`}
                    >
                      {overlay.text || 'Untitled text'}
                    </button>
                  );
                })
              )}
            </div>

            {/* Playhead Indicator */}
            <div
              style={{ left: `${playheadLeft}px` }}
              className="absolute top-0 bottom-0 w-px bg-[#A84A2C] dark:bg-[#E08A6B] pointer-events-none z-20"
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] bg-[#A84A2C] dark:bg-[#E08A6B] rounded-b-sm" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
