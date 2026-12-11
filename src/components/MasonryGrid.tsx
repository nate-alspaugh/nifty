import { useEffect, useMemo, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import {
  Copy,
  ExternalLink,
  Link2,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatDuration, formatItemRef, mediaUrl } from "../lib/api";
import type { Item } from "../types";

interface MasonryGridProps {
  items: Item[];
  columnCount: number;
  isTrashView?: boolean;
  onSelectItem: (item: Item) => void;
  onCopyItem: (item: Item) => void;
  onCopyItemRef: (item: Item) => void;
  onTrashItem: (item: Item) => void;
  onRestoreItem: (item: Item) => void;
  onDeletePermanently: (item: Item) => void;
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

export function MasonryGrid({
  items,
  columnCount,
  isTrashView = false,
  onSelectItem,
  onCopyItem,
  onCopyItemRef,
  onTrashItem,
  onRestoreItem,
  onDeletePermanently,
}: MasonryGridProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animatedIdsRef = useRef<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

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
    const cols: Item[][] = Array.from({ length: count }, () => []);
    const heights = new Array<number>(count).fill(0);

    for (const item of items) {
      let shortestIdx = 0;
      for (let i = 1; i < count; i++) {
        if (heights[i] < heights[shortestIdx]) {
          shortestIdx = i;
        }
      }
      cols[shortestIdx].push(item);
      const rawRatio = item.width > 0 ? item.height / item.width : 1;
      const clampedRatio = Math.min(1.5, Math.max(0.45, rawRatio));
      heights[shortestIdx] += clampedRatio + 0.08;
    }

    return cols;
  }, [items, columnCount]);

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
      animate(newEls, {
        opacity: [0, 1],
        translateY: [16, 0],
        scale: [0.975, 1],
        duration: 420,
        delay: stagger(28),
        ease: "outCubic",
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
            {col.map((item) => {
              const rawRatio = item.width > 0 && item.height > 0 ? item.height / item.width : 0.75;
              const isTallPage = item.mediaType !== "video" && rawRatio > 1.5;
              const aspectRatio = isTallPage
                ? "2 / 3"
                : item.width > 0 && item.height > 0
                  ? `${item.width} / ${item.height}`
                  : "4 / 3";
              const bgHint = item.colors[0]?.hex ?? "#f3f4f6";
              const isVideo = item.mediaType === "video";

              return (
                <div
                  key={item.id}
                  data-masonry-card
                  data-item-id={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectItem(item)}
                  onContextMenu={(e) => handleCardContextMenu(e, item)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectItem(item);
                    }
                  }}
                  style={{ aspectRatio, backgroundColor: `${bgHint}24` }}
                  className="group relative overflow-hidden rounded-[14px] ring-1 ring-black/[0.06] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.22)] focus:outline-none focus:ring-2 focus:ring-black dark:ring-white/[0.08] dark:hover:shadow-[0_18px_40px_-12px_rgba(0,0,0,0.65)] dark:focus:ring-white"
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
                        className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015] ${
                          isTallPage ? "object-top" : "object-center"
                        }`}
                      />
                      {isTallPage && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/22 to-transparent" />
                      )}
                    </>
                  )}

                  {item.aiStatus === "analyzing" && (
                    <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                      <Sparkles className="h-3 w-3 animate-pulse text-amber-300" />
                      <span>Analyzing…</span>
                    </div>
                  )}

                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />

                  <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    {isTrashView ? (
                      <>
                        <button
                          type="button"
                          title="Restore"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestoreItem(item);
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-neutral-800 shadow-sm backdrop-blur-md transition hover:scale-105 hover:bg-white"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete permanently"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeletePermanently(item);
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-red-500/90 text-white shadow-sm backdrop-blur-md transition hover:scale-105 hover:bg-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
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
                          title="Move to trash"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTrashItem(item);
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white/90 backdrop-blur-md transition hover:scale-105 hover:bg-black/80"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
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

          {isTrashView ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onRestoreItem(contextMenu.item);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <RotateCcw className="h-3.5 w-3.5 text-neutral-500" />
                <span>Restore</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeletePermanently(contextMenu.item);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Permanently</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                onTrashItem(contextMenu.item);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-[12.5px] font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Move to Trash</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
