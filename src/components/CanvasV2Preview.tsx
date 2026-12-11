import { useEffect, useRef } from "react";
import { animate, stagger } from "animejs";
import { Layers, Sparkles } from "lucide-react";
import { mediaUrl } from "../lib/api";
import type { Collection, Item } from "../types";

interface CanvasV2PreviewProps {
  collection: Collection;
  items: Item[];
  onSwitchToGrid: () => void;
}

export function CanvasV2Preview({
  collection,
  items,
  onSwitchToGrid,
}: CanvasV2PreviewProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const cards = el.querySelectorAll<HTMLElement>("[data-canvas-ghost]");
    if (cards.length > 0) {
      animate(cards, {
        opacity: [0, 0.85],
        scale: [0.9, 1],
        duration: 500,
        delay: stagger(65),
        ease: "outCubic",
      });
    }
  }, [collection.id]);

  const sample = items.slice(0, 4);
  const positions = [
    { top: "14%", left: "11%", rotate: "-3deg", width: 165 },
    { top: "10%", right: "13%", rotate: "3deg", width: 180 },
    { bottom: "14%", left: "17%", rotate: "2deg", width: 155 },
    { bottom: "16%", right: "15%", rotate: "-2.5deg", width: 170 },
  ];

  return (
    <div
      ref={stageRef}
      className="nifty-dot-grid relative flex min-h-[520px] flex-1 flex-col items-center justify-center overflow-hidden rounded-[20px] border border-neutral-200/80 bg-[#FAFAFB]/80 p-8 dark:border-neutral-800 dark:bg-[#111114]/80"
    >
      {/* Subtle ghost preview of collection screenshots scattered in free space */}
      {sample.map((item, idx) => {
        const pos = positions[idx % positions.length];
        return (
          <div
            key={item.id}
            data-canvas-ghost
            style={{
              ...pos,
              width: pos.width,
              transform: `rotate(${pos.rotate})`,
            }}
            className="pointer-events-none absolute hidden overflow-hidden rounded-[12px] opacity-0 shadow-lg ring-1 ring-black/10 lg:block dark:ring-white/10"
          >
            <img
              src={mediaUrl(item.thumbPath)}
              alt=""
              className="h-auto w-full object-cover opacity-65 saturate-75"
            />
          </div>
        );
      })}

      {/* Center V2 roadmap card */}
      <div className="relative z-10 max-w-[440px] rounded-[20px] border border-neutral-200/90 bg-white/95 p-7 text-center shadow-[0_20px_50px_-18px_rgba(0,0,0,0.14)] backdrop-blur-md dark:border-neutral-800 dark:bg-[#17171B]/95">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-white">
          <Layers className="h-5 w-5" />
        </div>
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
          <Sparkles className="h-3 w-3" />
          <span>Planned for V2</span>
        </div>
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-neutral-900 dark:text-white">
          Freeform Canvas for {collection.name}
        </h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          Arrange, scale, overlap, and cluster screenshots freely in an infinite
          pan-and-zoom space. Per-collection canvas coordinates are already
          provisioned in SQLite and documented in{" "}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-[12px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
            docs/V2-CANVAS.md
          </code>
          .
        </p>

        <button
          type="button"
          onClick={onSwitchToGrid}
          className="mt-5 rounded-full bg-[#111113] px-4 py-2 text-[13px] font-medium text-white transition hover:opacity-90 dark:bg-white dark:text-[#111113]"
        >
          Back to Masonry Grid
        </button>
      </div>
    </div>
  );
}
