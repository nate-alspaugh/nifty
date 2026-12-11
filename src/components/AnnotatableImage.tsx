import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate } from "animejs";
import {
  Check,
  Eye,
  EyeOff,
  Hand,
  Maximize2,
  Minus,
  MoveHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Square,
  X,
} from "lucide-react";
import { formatTimestamp, mediaUrl } from "../lib/api";
import type { Annotation, AnnotationPoint } from "../types";

export type DrawTool = "view" | "box" | "freehand";

const HIGHLIGHT_COLORS = [
  "#FF5A36", // Signal Orange
  "#F59E0B", // Amber
  "#10B981", // Emerald
  "#3B82F6", // Cobalt
  "#EC4899", // Rose
];

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8.0;

interface PendingDraft {
  kind: "box" | "freehand";
  points: AnnotationPoint[];
  color: string;
  timestampMs: number | null;
}

interface AnnotatableImageProps {
  itemId: string;
  mediaType: "image" | "video" | string;
  filePath: string;
  thumbPath: string;
  durationMs: number | null;
  width: number;
  height: number;
  title: string;
  annotations: Annotation[];
  activeAnnotationId: string | null;
  seekRequest: { ms: number; nonce: number } | null;
  onSelectAnnotation: (id: string | null) => void;
  onCreateAnnotation: (params: {
    kind: "box" | "freehand";
    points: AnnotationPoint[];
    comment: string;
    color: string;
    timestampMs: number | null;
  }) => Promise<void>;
}

function pointsToSvgPath(points: AnnotationPoint[]): string {
  if (points.length === 0) return "";
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${(p.x * 1000).toFixed(1)} ${(p.y * 1000).toFixed(1)}`)
    .join(" ");
}

function getPinAnchor(ann: { kind: string; points: AnnotationPoint[] }): AnnotationPoint {
  if (ann.points.length === 0) return { x: 0.5, y: 0.5 };
  if (ann.kind === "box" && ann.points.length >= 2) {
    return {
      x: Math.max(ann.points[0].x, ann.points[1].x),
      y: Math.min(ann.points[0].y, ann.points[1].y),
    };
  }
  let top = ann.points[0];
  for (const p of ann.points) {
    if (p.y < top.y) top = p;
  }
  return top;
}

export function AnnotatableImage({
  itemId,
  mediaType,
  filePath,
  thumbPath,
  durationMs,
  width,
  height,
  title,
  annotations,
  activeAnnotationId,
  seekRequest,
  onSelectAnnotation,
  onCreateAnnotation,
}: AnnotatableImageProps) {
  const isVideo = mediaType === "video";
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [tool, setTool] = useState<DrawTool>("view");
  const [drawColor, setDrawColor] = useState<string>(HIGHLIGHT_COLORS[0]);
  const [showPins, setShowPins] = useState<boolean>(true);

  const prevItemIdRef = useRef<string>(itemId);

  // Measure viewport synchronously before first paint to prevent a 1-frame size jump
  const [vpSize, setVpSize] = useState<{ w: number; h: number }>({ w: 760, h: 620 });

  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const measure = () => {
      setVpSize({
        w: Math.max(240, vp.clientWidth - 64),
        h: Math.max(240, vp.clientHeight - 64),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(vp);
    return () => ro.disconnect();
  }, []);

  // Compute exact fitted base dimensions at zoom === 1
  const aspect = width > 0 && height > 0 ? width / height : 4 / 3;
  let baseW = vpSize.w;
  let baseH = baseW / aspect;
  if (baseH > vpSize.h) {
    baseH = vpSize.h;
    baseW = baseH * aspect;
  }

  // Zoom & Pan state
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const renderW = Math.max(40, Math.round(baseW * zoom));
  const renderH = Math.max(40, Math.round(baseH * zoom));
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);

  // Video state
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [currentMs, setCurrentMs] = useState<number>(0);
  const [resolvedDurationMs, setResolvedDurationMs] = useState<number>(
    durationMs ?? 1000,
  );

  // Drawing state
  const [drawing, setDrawing] = useState<boolean>(false);
  const [livePoints, setLivePoints] = useState<AnnotationPoint[]>([]);
  const [pending, setPending] = useState<PendingDraft | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const clampPan = useCallback(
    (nextX: number, nextY: number, nextZoom: number) => {
      if (nextZoom <= 1.001) return { x: 0, y: 0 };
      const scaledW = baseW * nextZoom;
      const scaledH = baseH * nextZoom;

      const maxPanX = Math.max(0, (scaledW - vpSize.w) / 2 + 48);
      const maxPanY = Math.max(0, (scaledH - vpSize.h) / 2 + 48);

      return {
        x: Math.max(-maxPanX, Math.min(maxPanX, nextX)),
        y: Math.max(-maxPanY, Math.min(maxPanY, nextY)),
      };
    },
    [baseW, baseH, vpSize.w, vpSize.h],
  );

  const applyZoom = useCallback(
    (rawNext: number, customPan?: { x: number; y: number }) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(rawNext.toFixed(3))));
      setZoom(next);
      if (customPan) {
        setPan(clampPan(customPan.x, customPan.y, next));
      } else if (next <= 1.001) {
        setPan({ x: 0, y: 0 });
      } else {
        setPan((prev) => clampPan(prev.x, prev.y, next));
      }
    },
    [clampPan],
  );

  const fitToViewport = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Snap tall landing pages (or wide canvases) to crisp readable width, anchored at top
  const fitToWidth = useCallback(() => {
    if (baseW <= 0) {
      applyZoom(2.2);
      return;
    }
    const targetW = vpSize.w * 0.88;
    const targetZoom = Math.max(1.15, Math.min(MAX_ZOOM, targetW / baseW));
    const scaledH = baseH * targetZoom;
    const topAlignedY =
      scaledH > vpSize.h ? (scaledH - vpSize.h) / 2 + 12 : 0;
    applyZoom(targetZoom, { x: 0, y: topAlignedY });
  }, [applyZoom, baseW, baseH, vpSize.w, vpSize.h]);

  // Reset state when switching items (only fade on prev/next navigation, never double-flash on open)
  useEffect(() => {
    const switchedItem = prevItemIdRef.current !== itemId;
    prevItemIdRef.current = itemId;

    setPending(null);
    setLivePoints([]);
    setDrawing(false);
    setCommentDraft("");
    setTool("view");
    setCurrentMs(0);
    setResolvedDurationMs(durationMs ?? 1000);
    setIsPlaying(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });

    if (switchedItem) {
      const target = isVideo ? videoRef.current : imgRef.current;
      if (target) {
        animate(target, {
          opacity: [0.55, 1],
          duration: 180,
          ease: "outCubic",
        });
      }
    }
  }, [itemId, isVideo, durationMs]);

  // External seek requests (from clicking a timestamped highlight in the inspector)
  useEffect(() => {
    if (!isVideo || !seekRequest || !videoRef.current) return;
    const vid = videoRef.current;
    vid.pause();
    vid.currentTime = Math.max(0, seekRequest.ms / 1000);
    setCurrentMs(seekRequest.ms);
    setIsPlaying(false);
    setShowPins(true);
  }, [isVideo, seekRequest]);

  // Keyboard shortcuts: Cmd+/Cmd-/Cmd0 for zoom, Space for video play/pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (inField) return;

      if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        applyZoom(zoom * 1.25);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "-") {
        e.preventDefault();
        applyZoom(zoom / 1.25);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        fitToViewport();
        return;
      }

      if (isVideo && e.code === "Space" && !pending) {
        e.preventDefault();
        togglePlayback();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isVideo, pending, zoom, applyZoom, fitToViewport]);

  // Non-passive wheel listener for smooth trackpad pinch-to-zoom & 2-finger pan
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const onWheel = (e: WheelEvent) => {
      // macOS trackpad pinch fires wheel events with ctrlKey === true
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.01);
        setZoom((prevZoom) => {
          const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom * factor));
          if (next <= 1.001) {
            setPan({ x: 0, y: 0 });
          } else {
            setPan((prevPan) => clampPan(prevPan.x, prevPan.y, next));
          }
          return Number(next.toFixed(3));
        });
        return;
      }

      // Two-finger trackpad scroll pans smoothly when zoomed in
      if (zoom > 1.01) {
        e.preventDefault();
        setPan((prev) => clampPan(prev.x - e.deltaX, prev.y - e.deltaY, zoom));
      }
    };

    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, [zoom, clampPan]);

  const pauseVideoAtCurrentFrame = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.pause();
    setIsPlaying(false);
    setCurrentMs(Math.round(vid.currentTime * 1000));
  };

  const togglePlayback = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
      setCurrentMs(Math.round(vid.currentTime * 1000));
    }
  };

  const seekToMs = (ms: number, pauseAfter = true) => {
    const vid = videoRef.current;
    if (!vid) return;
    if (pauseAfter) {
      vid.pause();
      setIsPlaying(false);
    }
    const clamped = Math.max(0, Math.min(resolvedDurationMs, ms));
    vid.currentTime = clamped / 1000;
    setCurrentMs(clamped);
  };

  const selectTool = (nextTool: DrawTool) => {
    setTool(nextTool);
    setPending(null);
    if (nextTool !== "view") {
      setShowPins(true);
      if (isVideo) {
        pauseVideoAtCurrentFrame();
      }
    }
  };

  const toNormalized = (clientX: number, clientY: number): AnnotationPoint => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  // Viewport drag-to-pan in View mode when zoomed in
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== "view" || pending || zoom <= 1.01) return;
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.clientX;
    const dy = e.clientY - panStartRef.current.clientY;
    if (Math.hypot(dx, dy) > 4) {
      panStartRef.current.moved = true;
    }
    setPan(clampPan(panStartRef.current.panX + dx, panStartRef.current.panY + dy, zoom));
  };

  const handleViewportPointerUp = () => {
    setIsPanning(false);
  };

  // Frame drawing handlers (Box / Freehand)
  const handleFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === "view" || pending) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (isVideo) {
      pauseVideoAtCurrentFrame();
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toNormalized(e.clientX, e.clientY);
    setDrawing(true);
    setShowPins(true);
    setLivePoints(tool === "box" ? [pt, pt] : [pt]);
  };

  const handleFramePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawing || tool === "view") return;
    const pt = toNormalized(e.clientX, e.clientY);
    if (tool === "box") {
      setLivePoints((prev) => (prev.length > 0 ? [prev[0], pt] : [pt, pt]));
    } else {
      setLivePoints((prev) => {
        if (prev.length === 0) return [pt];
        const last = prev[prev.length - 1];
        const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
        if (dist < 0.008) return prev;
        return [...prev, pt];
      });
    }
  };

  const handleFramePointerUp = () => {
    if (!drawing || tool === "view") return;
    setDrawing(false);

    const capturedMs = isVideo
      ? Math.round((videoRef.current?.currentTime ?? currentMs / 1000) * 1000)
      : null;

    if (tool === "box" && livePoints.length >= 2) {
      const dx = Math.abs(livePoints[1].x - livePoints[0].x);
      const dy = Math.abs(livePoints[1].y - livePoints[0].y);
      if (dx > 0.015 && dy > 0.015) {
        setPending({
          kind: "box",
          points: livePoints,
          color: drawColor,
          timestampMs: capturedMs,
        });
        setCommentDraft("");
      }
    } else if (tool === "freehand" && livePoints.length >= 4) {
      setPending({
        kind: "freehand",
        points: livePoints,
        color: drawColor,
        timestampMs: capturedMs,
      });
      setCommentDraft("");
    }
    setLivePoints([]);
  };

  const handleSaveComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    const text = commentDraft.trim();
    if (!text) return;
    setSaving(true);
    try {
      await onCreateAnnotation({
        kind: pending.kind,
        points: pending.points,
        comment: text,
        color: pending.color,
        timestampMs: pending.timestampMs,
      });
      setPending(null);
      setCommentDraft("");
      setTool("view");
    } finally {
      setSaving(false);
    }
  };

  const isAnnotationVisibleAtMoment = (ann: Annotation): boolean => {
    if (!isVideo || ann.timestampMs == null) return true;
    if (activeAnnotationId === ann.id) return true;
    return Math.abs(ann.timestampMs - currentMs) <= 550;
  };

  const isTallImage = !isVideo && width > 0 && height / width > 1.8;

  return (
    <div className="relative z-10 flex h-full w-full flex-col overflow-hidden">
      {/* MAIN MEDIA VIEWPORT (Zero toolbars overlapping the artwork!) */}
      <div
        ref={viewportRef}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onDoubleClick={() => {
          if (tool !== "view" || pending) return;
          if (zoom > 1.05) {
            fitToViewport();
          } else if (isTallImage) {
            fitToWidth();
          } else {
            applyZoom(2.2);
          }
        }}
        className={`relative flex flex-1 items-center justify-center overflow-hidden p-8 ${
          tool !== "view"
            ? "cursor-crosshair"
            : zoom > 1.01
              ? isPanning
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-default"
        }`}
      >
        {/* Subtle transient hint only while actively drawing */}
        {tool !== "view" && !pending && (
          <div className="pointer-events-none absolute top-3.5 left-1/2 z-30 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[11.5px] font-medium text-white/95 backdrop-blur-md">
            {isVideo
              ? `Paused at ${formatTimestamp(currentMs)} · ${
                  tool === "box" ? "drag a box on this frame" : "circle a detail on this frame"
                }`
              : tool === "box"
                ? "Drag a rectangle on the image to highlight an area"
                : "Circle or draw freely on the image to highlight a detail"}
          </div>
        )}

        {/* Pan-Only Transform Container (real width/height sizing below keeps Retina text razor-sharp!) */}
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
            transition: isPanning || drawing ? "none" : "transform 140ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          className="relative flex shrink-0 items-center justify-center"
        >
          {/* Tight Media + SVG Highlight Frame sized to real zoomed pixels */}
          <div
            ref={frameRef}
            onPointerDown={handleFramePointerDown}
            onPointerMove={handleFramePointerMove}
            onPointerUp={handleFramePointerUp}
            onClick={() => {
              if (panStartRef.current?.moved) {
                panStartRef.current.moved = false;
                return;
              }
              if (isVideo && tool === "view" && !pending) {
                togglePlayback();
              }
            }}
            style={{ width: renderW, height: renderH }}
            className="relative shrink-0 select-none"
          >
            {isVideo ? (
              <video
                ref={videoRef}
                src={mediaUrl(filePath)}
                poster={mediaUrl(thumbPath)}
                autoPlay
                loop
                muted
                playsInline
                onLoadedMetadata={(e) => {
                  const dur = Math.round(e.currentTarget.duration * 1000);
                  if (Number.isFinite(dur) && dur > 0) {
                    setResolvedDurationMs(dur);
                  }
                }}
                onTimeUpdate={(e) => {
                  setCurrentMs(Math.round(e.currentTarget.currentTime * 1000));
                }}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                className="block h-full w-full rounded-[12px] object-contain shadow-[0_26px_72px_-16px_rgba(0,0,0,0.48)] ring-1 ring-white/25"
              />
            ) : (
              <img
                ref={imgRef}
                src={mediaUrl(filePath)}
                alt={title || "Screenshot"}
                draggable={false}
                className="block h-full w-full rounded-[12px] object-contain shadow-[0_26px_72px_-16px_rgba(0,0,0,0.48)] ring-1 ring-white/25"
              />
            )}

            {/* SVG Highlights Layer (scales seamlessly with zoom & pan!) */}
            {(showPins || drawing || pending) && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible rounded-[12px]"
              >
                {showPins &&
                  annotations.map((ann) => {
                    if (!isAnnotationVisibleAtMoment(ann)) return null;
                    const isActive = activeAnnotationId === ann.id;
                    if (ann.kind === "box" && ann.points.length >= 2) {
                      const x = Math.min(ann.points[0].x, ann.points[1].x) * 1000;
                      const y = Math.min(ann.points[0].y, ann.points[1].y) * 1000;
                      const w = Math.abs(ann.points[1].x - ann.points[0].x) * 1000;
                      const h = Math.abs(ann.points[1].y - ann.points[0].y) * 1000;
                      return (
                        <g key={ann.id}>
                          <rect
                            x={x}
                            y={y}
                            width={w}
                            height={h}
                            rx={6}
                            fill={ann.color}
                            fillOpacity={isActive ? 0.2 : 0.08}
                            stroke="#000000"
                            strokeOpacity={0.55}
                            strokeWidth={isActive ? 6 : 4.5}
                            vectorEffect="non-scaling-stroke"
                          />
                          <rect
                            x={x}
                            y={y}
                            width={w}
                            height={h}
                            rx={6}
                            fill="none"
                            stroke={ann.color}
                            strokeWidth={isActive ? 3.5 : 2.5}
                            vectorEffect="non-scaling-stroke"
                          />
                        </g>
                      );
                    }
                    const d = pointsToSvgPath(ann.points);
                    return (
                      <g key={ann.id}>
                        <path
                          d={d}
                          fill={ann.color}
                          fillOpacity={isActive ? 0.16 : 0.06}
                          stroke="#000000"
                          strokeOpacity={0.55}
                          strokeWidth={isActive ? 6 : 4.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke={ann.color}
                          strokeWidth={isActive ? 3.5 : 2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    );
                  })}

                {(() => {
                  const activePts = pending ? pending.points : livePoints;
                  const activeKind = pending
                    ? pending.kind
                    : tool === "freehand"
                      ? "freehand"
                      : "box";
                  const activeColor = pending ? pending.color : drawColor;
                  if (activePts.length < 2) return null;

                  if (activeKind === "box") {
                    const x = Math.min(activePts[0].x, activePts[1].x) * 1000;
                    const y = Math.min(activePts[0].y, activePts[1].y) * 1000;
                    const w = Math.abs(activePts[1].x - activePts[0].x) * 1000;
                    const h = Math.abs(activePts[1].y - activePts[0].y) * 1000;
                    return (
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        rx={6}
                        fill={activeColor}
                        fillOpacity={0.14}
                        stroke={activeColor}
                        strokeWidth={3}
                        strokeDasharray={pending ? undefined : "6 4"}
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  }
                  return (
                    <path
                      d={pointsToSvgPath(activePts)}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })()}
              </svg>
            )}

            {/* Interactive Numbered Pin Badges (naturally crisp at real pixel layout!) */}
            {showPins &&
              annotations.map((ann, idx) => {
                if (!isAnnotationVisibleAtMoment(ann)) return null;
                const anchor = getPinAnchor(ann);
                const isActive = activeAnnotationId === ann.id;
                return (
                  <button
                    key={ann.id}
                    type="button"
                    title={ann.comment}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectAnnotation(isActive ? null : ann.id);
                    }}
                    style={{
                      left: `${anchor.x * 100}%`,
                      top: `${anchor.y * 100}%`,
                      backgroundColor: ann.color,
                    }}
                    className={`absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-md ring-2 ring-white transition-transform ${
                      isActive ? "scale-125" : "hover:scale-110"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
          </div>
        </div>

        {/* Inline Comment Modal centered cleanly in viewport (never clipped at high zoom!) */}
        {pending && (
          <form
            onSubmit={handleSaveComment}
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-5 left-1/2 z-30 w-[320px] -translate-x-1/2 rounded-[16px] border border-neutral-200/90 bg-white/95 p-3.5 shadow-2xl backdrop-blur-xl dark:border-neutral-700 dark:bg-[#19191F]/95"
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-neutral-700 dark:text-neutral-200">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: pending.color }}
                />
                <span>
                  {pending.timestampMs != null
                    ? `Highlight at ${formatTimestamp(pending.timestampMs)}`
                    : "What do you like about this?"}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPending(null)}
                className="text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSaveComment(e);
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setPending(null);
                }
              }}
              rows={2}
              autoFocus
              placeholder="e.g. Love the tight tracking, spacing, or border feel…"
              className="w-full resize-none rounded-[10px] border border-neutral-200 bg-neutral-50 px-3 py-2 text-[12.5px] text-neutral-900 placeholder-neutral-400 outline-none focus:border-neutral-900 focus:bg-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
            />
            <div className="mt-2.5 flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setPending(null)}
                className="rounded-full px-3 py-1 text-[11.5px] font-medium text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!commentDraft.trim() || saving}
                className="inline-flex items-center gap-1 rounded-full bg-[#111113] px-3.5 py-1 text-[11.5px] font-medium text-white disabled:opacity-40 dark:bg-white dark:text-[#111113]"
              >
                <Check className="h-3 w-3" />
                <span>Save Highlight</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* DEDICATED BOTTOM DOCK (Sits cleanly below artwork — never overlaps!) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 shrink-0 border-t border-white/15 bg-black/45 px-4 py-2.5 text-white backdrop-blur-xl"
      >
        {/* Video Scrubber Row (when viewing a screen recording) */}
        {isVideo && (
          <div className="mb-2.5 flex items-center gap-3 border-b border-white/10 pb-2.5">
            <button
              type="button"
              onClick={togglePlayback}
              title="Play / Pause (Space)"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-black" />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-[1px] fill-black" />
              )}
            </button>

            <div className="relative flex flex-1 items-center py-2">
              <div className="relative h-1.5 w-full rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-white"
                  style={{
                    width: `${Math.min(100, (currentMs / Math.max(1, resolvedDurationMs)) * 100)}%`,
                  }}
                />
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(100, resolvedDurationMs)}
                step={30}
                value={Math.min(resolvedDurationMs, currentMs)}
                onChange={(e) => seekToMs(Number(e.target.value), true)}
                aria-label="Video timeline"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />

              {annotations.map((ann, idx) => {
                if (ann.timestampMs == null) return null;
                const pct = Math.max(
                  1,
                  Math.min(99, (ann.timestampMs / Math.max(1, resolvedDurationMs)) * 100),
                );
                const isActive = activeAnnotationId === ann.id;
                return (
                  <button
                    key={ann.id}
                    type="button"
                    title={`#${idx + 1} (${formatTimestamp(ann.timestampMs)}): ${ann.comment}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectAnnotation(ann.id);
                      seekToMs(ann.timestampMs ?? 0, true);
                    }}
                    style={{ left: `${pct}%`, backgroundColor: ann.color }}
                    className={`absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white transition-transform ${
                      isActive ? "scale-125" : "hover:scale-125"
                    }`}
                  />
                );
              })}
            </div>

            <span className="shrink-0 font-mono text-[11px] text-white/85">
              {formatTimestamp(currentMs)} / {formatTimestamp(resolvedDurationMs)}
            </span>
          </div>
        )}

        {/* Unified Controls Row: Left = Annotate Tools, Right = Zoom & Fit */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Pan / Box / Draw + Color Dots + Pins */}
          <div className="flex items-center gap-1">
            <div className="flex items-center rounded-full bg-white/10 p-0.5">
              <button
                type="button"
                onClick={() => selectTool("view")}
                title="Pan & inspect (drag when zoomed, double-click to zoom)"
                className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition ${
                  tool === "view" ? "bg-white text-black" : "text-white/80 hover:text-white"
                }`}
              >
                <Hand className="h-3.5 w-3.5" />
                <span>Pan</span>
              </button>

              <button
                type="button"
                onClick={() => selectTool("box")}
                title="Drag a box over a UI detail to comment on it"
                className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition ${
                  tool === "box" ? "bg-white text-black" : "text-white/80 hover:text-white"
                }`}
              >
                <Square className="h-3.5 w-3.5" />
                <span>Box</span>
              </button>

              <button
                type="button"
                onClick={() => selectTool("freehand")}
                title="Circle or draw freely around a detail"
                className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition ${
                  tool === "freehand" ? "bg-white text-black" : "text-white/80 hover:text-white"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Draw</span>
              </button>
            </div>

            {tool !== "view" && (
              <div className="ml-1.5 flex items-center gap-1">
                {HIGHLIGHT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setDrawColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-4 w-4 rounded-full transition ${
                      drawColor === hex
                        ? "scale-110 ring-2 ring-white"
                        : "opacity-70 hover:opacity-100"
                    }`}
                  />
                ))}
              </div>
            )}

            {annotations.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPins((s) => !s)}
                title={showPins ? "Hide visual highlights" : "Show visual highlights"}
                className="ml-1 flex h-7 items-center gap-1 rounded-full bg-white/10 px-2.5 text-[11.5px] font-medium text-white/85 transition hover:bg-white/20 hover:text-white"
              >
                {showPins ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span>{annotations.length}</span>
              </button>
            )}
          </div>

          {/* Right: Manual Drag Zoom Slider + Percentage + Fit / Width */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyZoom(zoom / 1.25)}
              title="Zoom out (⌘-)"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20 hover:text-white"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>

            <input
              type="range"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.05}
              value={zoom}
              onChange={(e) => applyZoom(Number(e.target.value))}
              aria-label="Zoom level"
              className="h-1 w-[92px] cursor-pointer accent-white"
            />

            <button
              type="button"
              onClick={() => applyZoom(zoom * 1.25)}
              title="Zoom in (⌘+)"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={fitToViewport}
              title="Click to reset to Fit (⌘0)"
              className="min-w-[46px] rounded-full bg-white/10 px-2 py-1 text-center font-mono text-[11px] font-medium text-white/90 transition hover:bg-white/20"
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              onClick={fitToViewport}
              title="Fit whole item (⌘0)"
              className={`flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition ${
                Math.abs(zoom - 1) < 0.03
                  ? "bg-white text-black"
                  : "bg-white/10 text-white/85 hover:bg-white/20"
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              <span>Fit</span>
            </button>

            <button
              type="button"
              onClick={fitToWidth}
              title="Zoom to readable width (great for tall landing pages)"
              className="flex h-7 items-center gap-1 rounded-full bg-white/10 px-2.5 text-[11px] font-medium text-white/85 transition hover:bg-white/20 hover:text-white"
            >
              <MoveHorizontal className="h-3 w-3" />
              <span>Width</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
