import { useState } from 'react';
import {
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  Plus,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  Wand2,
  Film,
  Maximize2,
  Loader2,
} from 'lucide-react';
import {
  ASPECT_RATIO_OPTIONS,
  COLOR_LOOK_PRESETS,
  DEFAULT_COLOR_GRADE,
  type AspectRatioPreset,
  type ColorGrade,
  type ColorLookId,
  type EditorProjectState,
  type ExportQuality,
  type FitMode,
  type TextOverlay,
  type TextPosition,
  type VideoClip,
} from '../../types';
import { formatTimecode } from '../../utils/editorMath';

export type InspectorTab = 'clip' | 'color' | 'text' | 'format' | 'director';

interface EditorInspectorProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  project: EditorProjectState;
  selectedClip: VideoClip | null;
  selectedOverlay: TextOverlay | null;
  totalDuration: number;
  currentTime: number;
  hasAiKeys: boolean;
  aiDirectorBusy: boolean;
  aiDirectorFeedback: string | null;
  onUpdateClip: (id: string, patch: Partial<VideoClip>) => void;
  onUpdateClipGrade: (id: string, patch: Partial<ColorGrade>, lookId?: ColorLookId) => void;
  onApplyGradeToAll: (grade: ColorGrade, lookId: ColorLookId) => void;
  onDuplicateClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onAddOverlay: () => void;
  onUpdateOverlay: (id: string, patch: Partial<TextOverlay>) => void;
  onDeleteOverlay: (id: string) => void;
  onSelectOverlay: (id: string) => void;
  onChangeAspectRatio: (ratio: AspectRatioPreset) => void;
  onChangeFitMode: (fit: FitMode) => void;
  onChangeQuality: (quality: ExportQuality) => void;
  onChangeFps: (fps: 30 | 60) => void;
  onRunAiDirector: (prompt: string) => void;
}

const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const QUICK_DIRECTOR_PRESETS = [
  {
    label: 'Viral Reel 9:16',
    prompt: 'Make it vibrant 9:16 reel with smooth fade and subtle caption "Watch till the end"',
  },
  {
    label: 'Cinematic Film',
    prompt: 'Make it cinematic 16:9 film with black bars and smooth fade in and out',
  },
  {
    label: 'Slow-Mo Noir',
    prompt: 'Slow motion 0.5x moody black and white noir look',
  },
  {
    label: 'Warm Golden Hour',
    prompt: 'Warm golden sunset look with subtle vignette',
  },
  {
    label: 'Fast Montage',
    prompt: 'Fast energetic 1.5x vibrant montage edit',
  },
];

const TEXT_COLORS = ['#FFFFFF', '#F7EAE4', '#FFE08A', '#A8E6CF', '#1A1918'];

export function EditorInspector({
  activeTab,
  onChangeTab,
  project,
  selectedClip,
  selectedOverlay,
  totalDuration,
  currentTime,
  hasAiKeys,
  aiDirectorBusy,
  aiDirectorFeedback,
  onUpdateClip,
  onUpdateClipGrade,
  onApplyGradeToAll,
  onDuplicateClip,
  onDeleteClip,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  onSelectOverlay,
  onChangeAspectRatio,
  onChangeFitMode,
  onChangeQuality,
  onChangeFps,
  onRunAiDirector,
}: EditorInspectorProps) {
  const [directorPrompt, setDirectorPrompt] = useState('');

  const tabs: Array<{ id: InspectorTab; label: string; icon: typeof SlidersHorizontal }> = [
    { id: 'clip', label: 'Clip', icon: Film },
    { id: 'color', label: 'Color', icon: SlidersHorizontal },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'format', label: 'Format', icon: Maximize2 },
    { id: 'director', label: 'AI Edit', icon: Wand2 },
  ];

  return (
    <aside
      aria-label="Video editor inspector"
      className="w-full lg:w-[318px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#E4E2DB] dark:border-[#292825] bg-[#FFFFFF] dark:bg-[#1E1E1C] flex flex-col max-h-[380px] lg:max-h-none overflow-hidden"
    >
      {/* Inspector Tab Bar */}
      <div className="grid grid-cols-5 border-b border-[#E4E2DB] dark:border-[#292825] px-1 pt-1 shrink-0">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex flex-col items-center gap-1 py-2 px-1 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#A84A2C] dark:border-[#D47B5B] text-[#A84A2C] dark:text-[#E5977B]'
                  : 'border-transparent text-[#6A655D] dark:text-[#8E8980] hover:text-[#1A1918] dark:hover:text-[#EFECE6]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Inspector Scroll Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'clip' && (
          selectedClip ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-[#1A1918] dark:text-[#F2EFE9] truncate">
                    {selectedClip.name}
                  </h3>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDuplicateClip(selectedClip.id)}
                      title="Duplicate clip"
                      aria-label="Duplicate clip"
                      className="p-1.5 rounded-md text-[#5F5B54] dark:text-[#A6A198] hover:bg-[#F2F1EC] dark:hover:bg-[#2A2926] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteClip(selectedClip.id)}
                      title="Delete clip"
                      aria-label="Delete clip"
                      className="p-1.5 rounded-md text-[#5F5B54] dark:text-[#A6A198] hover:text-[#A63520] dark:hover:text-[#F09A89] hover:bg-[#FBECE8] dark:hover:bg-[#321E1A] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="text-[11.5px] font-mono tabular-nums text-[#706B63] dark:text-[#8E8980]">
                  Source {formatTimecode(selectedClip.duration)} · Out {formatTimecode((selectedClip.trimEnd - selectedClip.trimStart) / selectedClip.speed)}
                </p>
              </div>

              {/* Trim Controls */}
              <div className="space-y-3 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
                <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                  Trim range
                </div>
                <SliderField
                  label="Trim start"
                  value={selectedClip.trimStart}
                  min={0}
                  max={Math.max(0, selectedClip.trimEnd - 0.25)}
                  step={0.05}
                  display={`${selectedClip.trimStart.toFixed(2)}s`}
                  onChange={(val) => onUpdateClip(selectedClip.id, { trimStart: val })}
                />
                <SliderField
                  label="Trim end"
                  value={selectedClip.trimEnd}
                  min={Math.min(selectedClip.duration, selectedClip.trimStart + 0.25)}
                  max={selectedClip.duration}
                  step={0.05}
                  display={`${selectedClip.trimEnd.toFixed(2)}s`}
                  onChange={(val) => onUpdateClip(selectedClip.id, { trimEnd: val })}
                />
              </div>

              {/* Speed */}
              <div className="space-y-2.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#3D3A35] dark:text-[#D4CFC5]">Speed</span>
                  <span className="font-mono tabular-nums text-[#706B63] dark:text-[#969188]">
                    {selectedClip.speed}x
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {SPEED_PRESETS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => onUpdateClip(selectedClip.id, { speed: spd })}
                      className={`py-1.5 rounded-md text-[11.5px] font-mono tabular-nums border transition-colors cursor-pointer ${
                        selectedClip.speed === spd
                          ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E] font-medium'
                          : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA] hover:bg-[#F4F3EF] dark:hover:bg-[#282724]'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Audio */}
              <div className="space-y-2.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">Audio</span>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(selectedClip.id, { muted: !selectedClip.muted })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] text-[#5F5B54] dark:text-[#A6A198] hover:bg-[#F2F1EC] dark:hover:bg-[#2A2926] cursor-pointer"
                  >
                    {selectedClip.muted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Muted</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>On</span>
                      </>
                    )}
                  </button>
                </div>
                <SliderField
                  label="Volume"
                  value={selectedClip.volume}
                  min={0}
                  max={1.5}
                  step={0.05}
                  display={`${Math.round(selectedClip.volume * 100)}%`}
                  disabled={selectedClip.muted}
                  onChange={(val) => onUpdateClip(selectedClip.id, { volume: val })}
                />
              </div>

              {/* Transform */}
              <div className="space-y-2.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
                <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                  Transform &amp; fades
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(selectedClip.id, {
                        rotation: (((selectedClip.rotation + 90) % 360) as 0 | 90 | 180 | 270),
                      })
                    }
                    className="flex items-center justify-center gap-1.5 py-2 rounded-md text-[11.5px] border border-[#E4E2DB] dark:border-[#32312E] text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#F4F3EF] dark:hover:bg-[#282724] cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{selectedClip.rotation}°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(selectedClip.id, { flipH: !selectedClip.flipH })}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-[11.5px] border transition-colors cursor-pointer ${
                      selectedClip.flipH
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#F4F3EF] dark:hover:bg-[#282724]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Flip H</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(selectedClip.id, { flipV: !selectedClip.flipV })}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-[11.5px] border transition-colors cursor-pointer ${
                      selectedClip.flipV
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#F4F3EF] dark:hover:bg-[#282724]'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Flip V</span>
                  </button>
                </div>
                <SliderField
                  label="Zoom"
                  value={selectedClip.zoom}
                  min={1}
                  max={2.2}
                  step={0.05}
                  display={`${selectedClip.zoom.toFixed(2)}x`}
                  onChange={(val) => onUpdateClip(selectedClip.id, { zoom: val })}
                />
                <SliderField
                  label="Fade in"
                  value={selectedClip.fadeIn}
                  min={0}
                  max={2}
                  step={0.1}
                  display={`${selectedClip.fadeIn.toFixed(1)}s`}
                  onChange={(val) => onUpdateClip(selectedClip.id, { fadeIn: val })}
                />
                <SliderField
                  label="Fade out"
                  value={selectedClip.fadeOut}
                  min={0}
                  max={2}
                  step={0.1}
                  display={`${selectedClip.fadeOut.toFixed(1)}s`}
                  onChange={(val) => onUpdateClip(selectedClip.id, { fadeOut: val })}
                />
              </div>
            </>
          ) : (
            <EmptyInspectorNote text="Select a clip on the timeline to trim, adjust speed, audio, or framing." />
          )
        )}

        {activeTab === 'color' && (
          selectedClip ? (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                    Color looks
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClipGrade(selectedClip.id, { ...DEFAULT_COLOR_GRADE }, 'natural')
                    }
                    className="text-[11.5px] text-[#706B63] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#EFECE6] cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {COLOR_LOOK_PRESETS.map((look) => {
                    const active = selectedClip.lookId === look.id;
                    return (
                      <button
                        key={look.id}
                        type="button"
                        onClick={() =>
                          onUpdateClipGrade(selectedClip.id, { ...look.grade }, look.id)
                        }
                        className={`px-2.5 py-2 rounded-lg text-[12px] font-medium text-left border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                            : 'border-[#E4E2DB] dark:border-[#32312E] text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#F4F3EF] dark:hover:bg-[#282724]'
                        }`}
                      >
                        {look.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
                <SliderField
                  label="Brightness"
                  value={selectedClip.grade.brightness}
                  min={50}
                  max={150}
                  step={1}
                  display={`${selectedClip.grade.brightness}%`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { brightness: val })}
                />
                <SliderField
                  label="Contrast"
                  value={selectedClip.grade.contrast}
                  min={50}
                  max={180}
                  step={1}
                  display={`${selectedClip.grade.contrast}%`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { contrast: val })}
                />
                <SliderField
                  label="Saturation"
                  value={selectedClip.grade.saturation}
                  min={0}
                  max={200}
                  step={1}
                  display={`${selectedClip.grade.saturation}%`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { saturation: val })}
                />
                <SliderField
                  label="Warmth"
                  value={selectedClip.grade.warmth}
                  min={0}
                  max={100}
                  step={1}
                  display={`${selectedClip.grade.warmth}%`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { warmth: val })}
                />
                <SliderField
                  label="Grayscale"
                  value={selectedClip.grade.grayscale}
                  min={0}
                  max={100}
                  step={1}
                  display={`${selectedClip.grade.grayscale}%`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { grayscale: val })}
                />
                <SliderField
                  label="Vignette"
                  value={selectedClip.grade.vignette}
                  min={0}
                  max={100}
                  step={1}
                  display={`${selectedClip.grade.vignette}%`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { vignette: val })}
                />
                <SliderField
                  label="Blur"
                  value={selectedClip.grade.blur}
                  min={0}
                  max={8}
                  step={0.5}
                  display={`${selectedClip.grade.blur}px`}
                  onChange={(val) => onUpdateClipGrade(selectedClip.id, { blur: val })}
                />

                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-[12px] text-[#3D3A35] dark:text-[#D4CFC5]">
                    Cinema letterbox bars
                  </span>
                  <input
                    type="checkbox"
                    checked={selectedClip.grade.letterbox}
                    onChange={(e) =>
                      onUpdateClipGrade(selectedClip.id, { letterbox: e.target.checked })
                    }
                    className="accent-[#A84A2C] dark:accent-[#D47B5B] w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>

              {project.clips.length > 1 && (
                <button
                  type="button"
                  onClick={() => onApplyGradeToAll(selectedClip.grade, selectedClip.lookId)}
                  className="w-full py-2 rounded-lg border border-[#DCD9D0] dark:border-[#3A3834] text-[12px] font-medium text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#F4F3EF] dark:hover:bg-[#282724] transition-colors cursor-pointer"
                >
                  Apply grade to all clips
                </button>
              )}
            </>
          ) : (
            <EmptyInspectorNote text="Select a clip on the timeline to apply color looks and adjustments." />
          )
        )}

        {activeTab === 'text' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={onAddOverlay}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[12.5px] font-medium transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add title at {formatTimecode(currentTime)}</span>
            </button>

            {project.overlays.length > 0 && (
              <div className="space-y-1.5">
                {project.overlays.map((ov) => (
                  <button
                    key={ov.id}
                    type="button"
                    onClick={() => onSelectOverlay(ov.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-[12px] border transition-colors cursor-pointer ${
                      selectedOverlay?.id === ov.id
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#1A1918] dark:text-[#F2EFE9]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA] hover:bg-[#F4F3EF] dark:hover:bg-[#282724]'
                    }`}
                  >
                    <span className="truncate font-medium">{ov.text || 'Untitled text'}</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-75 shrink-0">
                      {ov.startTime.toFixed(1)}s
                    </span>
                  </button>
                ))}
              </div>
            )}

            {selectedOverlay ? (
              <div className="space-y-3 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                    Edit title
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteOverlay(selectedOverlay.id)}
                    className="inline-flex items-center gap-1 text-[11.5px] text-[#A63520] dark:text-[#F09A89] hover:opacity-80 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </div>

                <textarea
                  rows={2}
                  value={selectedOverlay.text}
                  onChange={(e) => onUpdateOverlay(selectedOverlay.id, { text: e.target.value })}
                  placeholder="Enter title or caption…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#3A3834] bg-[#FAF9F7] dark:bg-[#252421] text-[13px] text-[#1A1918] dark:text-[#EFECE6] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B] resize-none"
                />

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['top', 'Top'],
                      ['center', 'Center'],
                      ['bottom', 'Bottom'],
                      ['lower-third', 'Lower third'],
                    ] as Array<[TextPosition, string]>
                  ).map(([pos, label]) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => onUpdateOverlay(selectedOverlay.id, { position: pos })}
                      className={`py-1.5 rounded-md text-[11.5px] border transition-colors cursor-pointer ${
                        selectedOverlay.position === pos
                          ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E] font-medium'
                          : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <SliderField
                  label="Start time"
                  value={selectedOverlay.startTime}
                  min={0}
                  max={Math.max(0.5, totalDuration - 0.5)}
                  step={0.1}
                  display={`${selectedOverlay.startTime.toFixed(1)}s`}
                  onChange={(val) => onUpdateOverlay(selectedOverlay.id, { startTime: val })}
                />
                <SliderField
                  label="Duration"
                  value={selectedOverlay.duration}
                  min={0.5}
                  max={Math.max(4, totalDuration)}
                  step={0.1}
                  display={`${selectedOverlay.duration.toFixed(1)}s`}
                  onChange={(val) => onUpdateOverlay(selectedOverlay.id, { duration: val })}
                />
                <SliderField
                  label="Font size"
                  value={selectedOverlay.fontSize}
                  min={22}
                  max={82}
                  step={2}
                  display={`${selectedOverlay.fontSize}px`}
                  onChange={(val) => onUpdateOverlay(selectedOverlay.id, { fontSize: val })}
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[#3D3A35] dark:text-[#D4CFC5]">Color</span>
                  <div className="flex items-center gap-1.5">
                    {TEXT_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdateOverlay(selectedOverlay.id, { color: hex })}
                        aria-label={`Set text color ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`w-5 h-5 rounded-full border cursor-pointer ${
                          selectedOverlay.color === hex
                            ? 'ring-2 ring-offset-1 ring-[#A84A2C] dark:ring-[#D47B5B] dark:ring-offset-[#1E1E1C] border-transparent'
                            : 'border-[#B9B4A8] dark:border-[#55524B]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 pt-1 text-[12px] text-[#3D3A35] dark:text-[#D4CFC5]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedOverlay.backgroundBox}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { backgroundBox: e.target.checked })
                      }
                      className="accent-[#A84A2C] dark:accent-[#D47B5B] cursor-pointer"
                    />
                    <span>Backdrop box</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedOverlay.bold}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { bold: e.target.checked })
                      }
                      className="accent-[#A84A2C] dark:accent-[#D47B5B] cursor-pointer"
                    />
                    <span>Bold</span>
                  </label>
                </div>
              </div>
            ) : (
              <EmptyInspectorNote text="Add a title or caption overlay to bake crisp text into your exported video." />
            )}
          </div>
        )}

        {activeTab === 'format' && (
          <div className="space-y-5">
            <div className="space-y-2.5">
              <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                Aspect ratio
              </div>
              <div className="grid grid-cols-2 gap-2">
                {ASPECT_RATIO_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeAspectRatio(opt.id)}
                    className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      project.aspectRatio === opt.id
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] hover:bg-[#F4F3EF] dark:hover:bg-[#282724]'
                    }`}
                  >
                    <div className="text-[12.5px] font-semibold font-mono text-[#1A1918] dark:text-[#F2EFE9]">
                      {opt.label}
                    </div>
                    <div className="text-[11px] text-[#6B665E] dark:text-[#969188]">
                      {opt.subtitle}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
              <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                Video fit
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['cover', 'Fill frame'],
                    ['contain', 'Fit inside'],
                  ] as Array<[FitMode, string]>
                ).map(([fit, label]) => (
                  <button
                    key={fit}
                    type="button"
                    onClick={() => onChangeFitMode(fit)}
                    className={`py-2 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer ${
                      project.fitMode === fit
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
              <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                Export quality
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['720p', '1080p'] as ExportQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onChangeQuality(q)}
                    className={`py-2 rounded-lg text-[12px] font-mono font-medium border transition-colors cursor-pointer ${
                      project.quality === q
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA]'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
              <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
                Frame rate
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([30, 60] as Array<30 | 60>).map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    onClick={() => onChangeFps(fps)}
                    className={`py-2 rounded-lg text-[12px] font-mono font-medium border transition-colors cursor-pointer ${
                      project.fps === fps
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                        : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA]'
                    }`}
                  >
                    {fps} fps
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'director' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-[13px] font-semibold text-[#1A1918] dark:text-[#F2EFE9] mb-1">
                Auto-Edit Director
              </h3>
              <p className="text-[12px] leading-[1.5] text-[#66625A] dark:text-[#969188]">
                Describe the edit in English or Hinglish — format, color look, slow motion, fades, or title text.
                {hasAiKeys ? ' Uses your active route automatically when available.' : ''}
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = directorPrompt.trim();
                if (!trimmed || aiDirectorBusy) return;
                onRunAiDirector(trimmed);
                setDirectorPrompt('');
              }}
              className="space-y-2"
            >
              <textarea
                rows={3}
                value={directorPrompt}
                onChange={(e) => setDirectorPrompt(e.target.value)}
                placeholder='e.g. "Cinematic 9:16 reel with warm look, black bars, and title Summer Vlog"'
                className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#3A3834] bg-[#FAF9F7] dark:bg-[#252421] text-[12.5px] leading-[1.5] text-[#1A1918] dark:text-[#EFECE6] placeholder:text-[#8A847B] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B] resize-none"
              />
              <button
                type="submit"
                disabled={!directorPrompt.trim() || aiDirectorBusy || project.clips.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[12.5px] font-medium disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {aiDirectorBusy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Applying edit…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Apply edit</span>
                  </>
                )}
              </button>
            </form>

            {aiDirectorFeedback && (
              <div className="px-3 py-2.5 rounded-lg border border-[#D4E6DC] dark:border-[#2C4739] bg-[#F1F8F4] dark:bg-[#192820] text-[12px] text-[#26543D] dark:text-[#98CEB2]">
                {aiDirectorFeedback}
              </div>
            )}

            <div className="space-y-1.5 pt-2 border-t border-[#ECEAE3] dark:border-[#2B2A27]">
              <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5] mb-1">
                One-click styles
              </div>
              {QUICK_DIRECTOR_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={project.clips.length === 0 || aiDirectorBusy}
                  onClick={() => onRunAiDirector(preset.prompt)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-[#E4E2DB] dark:border-[#32312E] hover:bg-[#F4F3EF] dark:hover:bg-[#282724] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <div className="text-[12px] font-medium text-[#1A1918] dark:text-[#EFECE6]">
                    {preset.label}
                  </div>
                  <div className="text-[11px] text-[#706B63] dark:text-[#8E8980] truncate">
                    {preset.prompt}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  display,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  disabled?: boolean;
  onChange: (val: number) => void;
}) {
  return (
    <label className={`block space-y-1 ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-[#4F4B45] dark:text-[#BDB8AE]">{label}</span>
        <span className="font-mono tabular-nums text-[#706B63] dark:text-[#969188]">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#A84A2C] dark:accent-[#D47B5B] h-1.5 cursor-pointer"
      />
    </label>
  );
}

function EmptyInspectorNote({ text }: { text: string }) {
  return (
    <p className="text-[12.5px] leading-[1.55] text-[#706B63] dark:text-[#8E8980] py-4 text-center">
      {text}
    </p>
  );
}
