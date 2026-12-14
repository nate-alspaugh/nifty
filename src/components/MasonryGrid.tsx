import { useEffect, useMemo, useRef, useState } from "react";
import { animate } from "animejs";
import {
  Check,
  Copy,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Play,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatDuration, formatItemRef, mediaUrl } from "../lib/api";
import type { ImportGhostPreview, Item } from "../types";

interface MasonryGridProps {
  items: Item[];
  ghosts?: ImportGhostPreview[];
  justAddedIds?: Set<string>;
  selectedIds?: Set<string>;
  columnCount: number;
  onSelectItem: (item: Item) => void;
  onToggleSelect?: (item: Item, shiftKey: boolean) => void;
  onCopyItem: (item: Item) => void;
  onCopyItemRef: (item: Item) => void;
  onDeleteItem: (item: Item) => void;
}

interface ContextMenuState {
  item: Item;
  x: number;
  y: number;
}

function VideoPreview({ item }: { item: Item }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hoveredRef = useRef(false);
  const previewPlayedRef = useRef(false);
  const [hovered, setHovered] = useState(false);

  // Auto-play first 3 seconds silently when scrolled into view
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!previewPlayedRef.current && !hoveredRef.current) {
              previewPlayedRef.current = true;
              vid.currentTime = 0;
              vid.play().catch(() => {});
            }
          } else {
            vid.pause();
            previewPlayedRef.current = false;
          }
        }
      },
      { threshold: 0.35 },
    );

    observer.observe(vid);
    return () => observer.disconnect();
  }, [item.id]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!hoveredRef.current && vid.currentTime >= 3.0) {
      vid.pause();
    }
  };

  const handleMouseEnter = () => {
    hoveredRef.current = true;
    setHovered(true);
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.currentTime >= 2.9 || vid.ended) {
      vid.currentTime = 0;
    }
    vid.loop = true;
    vid.play().catch(() => {});
  };

  const handleMouseLeave = () => {
    hoveredRef.current = false;
    setHovered(false);
    const vid = videoRef.current;
    if (!vid) return;
    vid.loop = false;
    vid.pause();
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative h-full w-full"
    >
      <video
        ref={videoRef}
        src={mediaUrl(item.filePath)}
        poster={mediaUrl(item.thumbPath)}
        muted
        playsInline
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
      />

      {/* Crisp duration badge */}
      <div className="pointer-events-none absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
        <Play className={`h-2.5 w-2.5 fill-white ${hovered ? "animate-pulse" : ""}`} />
        <span>{formatDuration(item.durationMs)}</span>
      </div>
    </div>
  );
}

type GridEntry =
  | { kind: "ghost"; ghost: ImportGhostPreview }
  | { kind: "item"; item: Item };

export function MasonryGrid({
  items,
  ghosts = [],
  justAddedIds,
  selectedIds,
  columnCount,
  onSelectItem,
  onToggleSelect,
  onCopyItem,
  onCopyItemRef,
  onDeleteItem,
}: MasonryGridProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animatedIdsRef = useRef<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const selectionMode = (selectedIds?.size ?? 0) > 0;

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  const columns = useMemo(() => {
    const count = Math.max(2, Math.min(6, columnCount));
    const cols: GridEntry[][] = Array.from({ length: count }, () => []);
    const heights = new Array<number>(count).fill(0);

    const place = (entry: GridEntry, ratio: number) => {
      let shortestIdx = 0;
      for (let i = 1; i < count; i++) {
        if (heights[i] < heights[shortestIdx]) {
          shortestIdx = i;
        }
      }
      cols[shortestIdx].push(entry);
      heights[shortestIdx] += ratio + 0.08;
    };

    // Place incoming shimmer ghost cards first so they immediately populate the top of the grid
    for (const ghost of ghosts) {
      place({ kind: "ghost", ghost }, ghost.isVideo ? 0.65 : 0.85);
    }

    for (const item of items) {
      const rawRatio = item.width > 0 ? item.height / item.width : 1;
      const clampedRatio = Math.min(1.5, Math.max(0.45, rawRatio));
      place({ kind: "item", item }, clampedRatio);
    }

    return cols;
  }, [items, ghosts, columnCount]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const newEls: HTMLElement[] = [];
    root.querySelectorAll<HTMLElement>("[data-masonry-card]").forEach((el) => {
      const id = el.dataset.itemId;
      if (id && !animatedIdsRef.current.has(id)) {
        animatedIdsRef.current.add(id);
        newEls.push(el);
      }
    });

    if (newEls.length > 0) {
      const rootTop = root.getBoundingClientRect().top;
      const measured = newEls.map((el) => {
        const rect = el.getBoundingClientRect();
        return { el, relY: Math.max(0, rect.top - rootTop), left: rect.left };
      });

      // Cascade cleanly top-to-bottom across all columns rather than left-to-right per column
      measured.sort((a, b) => a.relY - b.relY || a.left - b.left);
      const sortedEls = measured.map((m) => m.el);
      const delays = measured.map((m) => Math.min(260, Math.round(m.relY * 0.22)));

      animate(sortedEls, {
        opacity: [0, 1],
        translateY: [12, 0],
        scale: [0.985, 1],
        duration: 420,
        delay: (_el, i) => delays[i ?? 0],
        ease: "outQuart",
      });
    }
  }, [items]);

  const handleCardContextMenu = (e: React.MouseEvent, item: Item) => {
    e.preventDefault();
    e.stopPropagation();
    const menuW = 200;
    const menuH = 190;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
    setContextMenu({ item, x, y });
  };

  return (
    <>
      <div
        ref={containerRef}
        className="grid items-start gap-4"
        style={{
          gridTemplateColumns: `repeat(${Math.max(2, Math.min(6, columnCount))}, minmax(0, 1fr))`,
        }}
      >
        {columns.map((col, colIdx) => (
          <div key={colIdx} className="flex flex-col gap-4">
            {col.map((entry) => {
              if (entry.kind === "ghost") {
                const { ghost } = entry;
                return (
                  <div
                    key={ghost.slotId}
                    style={{ aspectRatio: ghost.isVideo ? "16 / 10" : "4 / 3.4" }}
                    className="relative overflow-hidden rounded-[14px] bg-neutral-100 ring-1 ring-black/[0.07] dark:bg-[#17171B] dark:ring-white/[0.08]"
                  >
                    {/* Instant low-res blurred preview for local images */}
                    {ghost.previewPath ? (
                      <img
                        src={mediaUrl(ghost.previewPath)}
                        alt=""
                        draggable={false}
                        className="h-full w-full scale-110 object-cover opacity-85 blur-[18px]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-neutral-300 dark:text-neutral-700">
                        {ghost.isVideo ? (
                          <Film className="h-7 w-7 stroke-[1.5]" />
                        ) : (
                          <ImageIcon className="h-7 w-7 stroke-[1.5]" />
                        )}
                      </div>
                    )}

                    {/* Silky diagonal shimmer sweep */}
                    <div
                      aria-hidden="true"
                      className="nifty-shimmer-sweep pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/12"
                    />

                    {/* Subtle frosted status pill */}
                    <div className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur-md">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                      <span>{ghost.label}</span>
                    </div>
                  </div>
                );
              }

              const { item } = entry;
              const rawRatio = item.width > 0 && item.height > 0 ? item.height / item.width : 0.75;
              const isTallPage = item.mediaType !== "video" && rawRatio > 1.5;
              const aspectRatio = isTallPage
                ? "2 / 3"
                : item.width > 0 && item.height > 0
                  ? `${item.width} / ${item.height}`
                  : "4 / 3";
              const bgHint = item.colors[0]?.hex ?? "#f3f4f6";
              const isVideo = item.mediaType === "video";
              const isSelected = selectedIds?.has(item.id) ?? false;
              const isJustAdded = justAddedIds?.has(item.id) ?? false;

              return (
                <div
                  key={item.id}
                  data-masonry-card
                  data-item-id={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    if (selectionMode && onToggleSelect) {
                      e.preventDefault();
                      onToggleSelect(item, e.shiftKey);
                    } else {
                      onSelectItem(item);
                    }
                  }}
                  onContextMenu={(e) => handleCardContextMenu(e, item)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (selectionMode && onToggleSelect) {
                        onToggleSelect(item, e.shiftKey);
                      } else {
                        onSelectItem(item);
                      }
                    }
                  }}
                  style={{ aspectRatio, backgroundColor: `${bgHint}24` }}
                  className={`group relative overflow-hidden rounded-[14px] transition-all duration-200 focus:outline-none ${
                    isSelected
                      ? "ring-1 ring-black/45 shadow-[0_8px_24px_-10px_rgba(0,0,0,0.22)] dark:ring-white/55 dark:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)]"
                      : "ring-1 ring-black/[0.06] hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.22)] focus:ring-1 focus:ring-black/50 dark:ring-white/[0.08] dark:hover:shadow-[0_18px_40px_-12px_rgba(0,0,0,0.65)] dark:focus:ring-white/60"
                  }`}
                >
                  {isVideo ? (
                    <VideoPreview item={item} />
                  ) : (
                    <>
                      <img
                        src={mediaUrl(isTallPage ? item.filePath : item.thumbPath)}
                        alt={item.title || "Design reference"}
                        loading="lazy"
                        draggable={false}
                        className={`h-full w-full object-cover transition-transform duration-300 ${
                          isSelected ? "scale-[0.985]" : "group-hover:scale-[1.015]"
                        } ${isTallPage ? "object-top" : "object-center"} ${
                          isJustAdded ? "nifty-progressive-reveal" : ""
                        }`}
                      />
                      {isTallPage && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/22 to-transparent" />
                      )}
                    </>
                  )}

                  {isSelected && (
                    <div className="pointer-events-none absolute inset-0 bg-black/[0.06] ring-1 ring-inset ring-white/25 dark:bg-white/[0.05] dark:ring-white/20" />
                  )}

                  {item.aiStatus === "analyzing" && (
                    <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                      <Sparkles className="h-3 w-3 animate-pulse text-amber-300" />
                      <span>Analyzing…</span>
                    </div>
                  )}

                  <div
                    className={`pointer-events-none absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-transparent transition-opacity duration-200 ${
                      selectionMode ? "opacity-60" : "opacity-0 group-hover:opacity-100"
                    }`}
                  />

                  {/* Top-left Selection Checkbox — frosted glass hairline circle */}
                  {onToggleSelect && (
                    <button
                      type="button"
                      title={isSelected ? "Deselect" : "Select"}
                      aria-label={isSelected ? "Deselect item" : "Select item"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelect(item, e.shiftKey);
                      }}
                      className={`absolute left-2.5 top-2.5 z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full border backdrop-blur-md transition-all duration-150 ${
                        isSelected
                          ? "scale-100 border-white/70 bg-white/92 text-[#111113] opacity-100 shadow-[0_2px_8px_rgba(0,0,0,0.28)]"
                          : selectionMode
                            ? "border-white/45 bg-black/28 opacity-100 shadow-[0_1px_6px_rgba(0,0,0,0.24),inset_0_0.5px_0_rgba(255,255,255,0.22)] hover:scale-105 hover:border-white/75 hover:bg-black/42"
                            : "border-white/45 bg-black/28 opacity-0 shadow-[0_1px_6px_rgba(0,0,0,0.24),inset_0_0.5px_0_rgba(255,255,255,0.22)] hover:scale-105 hover:border-white/75 hover:bg-black/42 group-hover:opacity-100"
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </button>
                  )}

                  {/* Top-right Quick Actions (hidden during bulk selection mode) */}
                  {!selectionMode && (
                    <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                      <button
                        type="button"
                        title={isVideo ? "Copy video file" : "Copy image"}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopyItem(item);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white/90 backdrop-blur-md transition hover:scale-105 hover:bg-black/80"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={`Copy MCP ref (${formatItemRef(item.id)})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopyItemRef(item);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white/90 backdrop-blur-md transition hover:scale-105 hover:bg-black/80"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteItem(item);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white/90 backdrop-blur-md transition hover:scale-105 hover:bg-red-600/90"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-[198px] overflow-hidden rounded-[14px] border border-neutral-200/90 bg-white/95 p-1.5 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.25)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#19191F]/95"
        >
          <button
            type="button"
            onClick={() => {
              onCopyItem(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Copy className="h-3.5 w-3.5 text-neutral-500" />
            <span>
              {contextMenu.item.mediaType === "video" ? "Copy Video File" : "Copy Image"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onCopyItemRef(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Link2 className="h-3.5 w-3.5 text-neutral-500" />
            <span>Copy MCP Ref</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectItem(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <ExternalLink className="h-3.5 w-3.5 text-neutral-500" />
            <span>Open Details</span>
          </button>

          <div className="my-1 h-[1px] bg-neutral-100 dark:bg-neutral-800" />

          <button
            type="button"
            onClick={() => {
              onDeleteItem(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      )}
    </>
  );
}
