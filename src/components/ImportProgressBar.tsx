import { useEffect, useRef } from "react";
import { animate, spring } from "animejs";
import { CheckCircle2, Loader2 } from "lucide-react";

export interface ImportProgressState {
  batchId: string;
  label: string;
  completed: number;
  total: number;
  done: boolean;
}

interface ImportProgressBarProps {
  progress: ImportProgressState;
  hasBulkBar: boolean;
}

export function ImportProgressBar({ progress, hasBulkBar }: ImportProgressBarProps) {
  const pillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pillRef.current) return;
    animate(pillRef.current, {
      opacity: [0, 1],
      translateY: [14, 0],
      scale: [0.96, 1],
      ease: spring({ bounce: 0.2, duration: 380 }),
    });
  }, [progress.batchId]);

  const pct =
    progress.total > 0
      ? Math.max(
          progress.done ? 100 : 12,
          Math.min(100, Math.round((progress.completed / progress.total) * 100)),
        )
      : 15;

  return (
    <div
      ref={pillRef}
      style={{ bottom: hasBulkBar ? 78 : 24 }}
      className="fixed left-1/2 z-40 w-[min(360px,calc(100vw-48px))] -translate-x-1/2 rounded-full border border-neutral-200/90 bg-white/95 px-4 py-2.5 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.22)] backdrop-blur-xl transition-[bottom] duration-200 dark:border-neutral-800 dark:bg-[#17171B]/95 dark:shadow-[0_18px_44px_-10px_rgba(0,0,0,0.72)]"
    >
      <div className="flex items-center gap-3">
        {progress.done ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
        ) : (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-neutral-900 dark:text-white" />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-neutral-900 dark:text-neutral-100">
            <span className="truncate">{progress.label}</span>
            <span className="shrink-0 font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
              {progress.completed}/{progress.total}
            </span>
          </div>

          <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-neutral-200/80 dark:bg-neutral-800">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                progress.done
                  ? "bg-emerald-500"
                  : "bg-[#111113] dark:bg-white"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
