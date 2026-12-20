import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ImageDown, Loader2, X, AlertCircle } from 'lucide-react';
import { type EditorProjectState } from '../../types';
import { formatTimecode, getCanvasDimensions, getTotalTimelineDuration } from '../../utils/editorMath';
import {
  exportProjectToVideo,
  pickSupportedMimeType,
  triggerDownload,
} from '../../utils/videoRenderer';

interface ExportModalProps {
  open: boolean;
  project: EditorProjectState;
  onClose: () => void;
  onSaveSnapshotPng: () => void;
}

export function ExportModal({ open, project, onClose, onSaveSnapshotPng }: ExportModalProps) {
  const [preferMp4, setPreferMp4] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [resultInfo, setResultInfo] = useState<{
    filename: string;
    sizeMb: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const totalDuration = getTotalTimelineDuration(project.clips);
  const dims = getCanvasDimensions(project.aspectRatio, project.quality);
  const detected = pickSupportedMimeType(preferMp4);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setExporting(false);
      setProgress(0);
      setCurrentTime(0);
      setError(null);
      setResultInfo(null);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const startExport = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setExporting(true);
    setProgress(0);
    setCurrentTime(0);
    setError(null);
    setResultInfo(null);

    try {
      const { blob, extension } = await exportProjectToVideo(project, {
        preferMp4,
        signal: controller.signal,
        onProgress: (p, t) => {
          setProgress(p);
          setCurrentTime(t);
        },
      });
      const filename = `edited-video-${project.aspectRatio.replace(':', 'x')}-${project.quality}.${extension}`;
      triggerDownload(blob, filename);
      setResultInfo({
        filename,
        sizeMb: (blob.size / (1024 * 1024)).toFixed(2),
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Export failed.');
      }
    } finally {
      abortRef.current = null;
      setExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export video"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-[460px] rounded-2xl border border-[#DCD9D0] dark:border-[#34332F] bg-[#FFFFFF] dark:bg-[#1E1E1C] shadow-2xl animate-modal-in overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E4E2DB] dark:border-[#2C2B28]">
          <div>
            <h2 className="text-[16px] font-semibold text-[#1A1918] dark:text-[#F2EFE9]">
              Export video
            </h2>
            <p className="text-[12px] font-mono tabular-nums text-[#706B63] dark:text-[#969188] mt-0.5">
              {dims.width}×{dims.height} · {project.fps} fps · {formatTimecode(totalDuration)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            aria-label="Close export modal"
            className="p-1.5 rounded-lg text-[#6B665E] dark:text-[#9A958C] hover:bg-[#F2F1EC] dark:hover:bg-[#2A2926] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[#3D3A35] dark:text-[#D4CFC5]">
              Container format
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setPreferMp4(true)}
                className={`py-2 px-3 rounded-lg border text-[12.5px] font-medium transition-colors cursor-pointer ${
                  preferMp4
                    ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                    : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA]'
                }`}
              >
                MP4 (auto fallback)
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => setPreferMp4(false)}
                className={`py-2 px-3 rounded-lg border text-[12.5px] font-medium transition-colors cursor-pointer ${
                  !preferMp4
                    ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#F7EAE4] dark:bg-[#34231D] text-[#A84A2C] dark:text-[#E89B7E]'
                    : 'border-[#E4E2DB] dark:border-[#32312E] text-[#4A4741] dark:text-[#B8B3AA]'
                }`}
              >
                WebM (VP9/VP8)
              </button>
            </div>
            <p className="text-[11.5px] text-[#706B63] dark:text-[#8E8980]">
              Output codec: <span className="font-mono">{detected.mimeType}</span>
            </p>
          </div>

          {exporting && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[12px] font-mono tabular-nums text-[#3D3A35] dark:text-[#D4CFC5]">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A84A2C] dark:text-[#D47B5B]" aria-hidden="true" />
                  Rendering {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
                </span>
                <span>{Math.round(progress * 100)}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#ECEAE3] dark:bg-[#2C2B28] overflow-hidden">
                <div
                  style={{ width: `${Math.round(progress * 100)}%` }}
                  className="h-full bg-[#A84A2C] dark:bg-[#D47B5B] transition-all duration-150"
                />
              </div>
              <p className="text-[11.5px] text-[#706B63] dark:text-[#8E8980]">
                Keep this tab active while frames render in real time.
              </p>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-[#EBC7BD] dark:border-[#553028] bg-[#FBECE8] dark:bg-[#2C1C18] text-[12.5px] text-[#8C2D19] dark:text-[#F0AEA0]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {resultInfo && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-[#C9E2D4] dark:border-[#2C4739] bg-[#F1F8F4] dark:bg-[#192820] text-[12.5px] text-[#24573E] dark:text-[#98CEB2]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium">Download started</p>
                <p className="font-mono text-[11.5px] opacity-90">
                  {resultInfo.filename} · {resultInfo.sizeMb} MB
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[#E4E2DB] dark:border-[#2C2B28] bg-[#F7F6F2] dark:bg-[#181816]">
          <button
            type="button"
            disabled={exporting || project.clips.length === 0}
            onClick={onSaveSnapshotPng}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12.5px] font-medium text-[#3D3A35] dark:text-[#D4CFC5] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] disabled:opacity-45 cursor-pointer"
          >
            <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save frame</span>
          </button>

          <div className="flex items-center gap-2">
            {exporting ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-3.5 py-2 rounded-lg text-[12.5px] font-medium border border-[#D2CFC6] dark:border-[#43413C] text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#ECEAE3] dark:hover:bg-[#262522] cursor-pointer"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={startExport}
                disabled={project.clips.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[12.5px] font-medium disabled:opacity-45 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{resultInfo ? 'Export again' : 'Render & Download'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
