import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate } from "animejs";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderPlus,
  Highlighter,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  StickyNote,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { api, formatItemRef, formatTimestamp } from "../lib/api";
import type { AnnotationPoint, Collection, Item } from "../types";
import { AnnotatableImage } from "./AnnotatableImage";
import { MeshBackdrop } from "./MeshBackdrop";

interface DetailModalProps {
  item: Item;
  collections: Collection[];
  modelReady: boolean;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onAddTag: (itemId: string, tag: string) => Promise<void>;
  onRemoveTag: (itemId: string, tag: string) => Promise<void>;
  onTagClick: (tag: string) => void;
  onUpdateDescription: (itemId: string, description: string) => Promise<void>;
  onUpdateNotes: (itemId: string, notes: string) => Promise<void>;
  onAddAnnotation: (params: {
    itemId: string;
    kind: "box" | "freehand";
    points: AnnotationPoint[];
    comment: string;
    color: string;
    timestampMs: number | null;
  }) => Promise<void>;
  onDeleteAnnotation: (annotationId: string) => Promise<void>;
  onCopyItem: (item: Item) => void;
  onToggleCollection: (itemId: string, collectionId: string) => Promise<void>;
  onCreateCollectionForItem: (itemId: string, name: string) => Promise<void>;
  onReanalyze: (itemId: string) => Promise<void>;
  onOpenSettings: () => void;
  onTrash: (item: Item) => Promise<void>;
  onRestore: (item: Item) => Promise<void>;
  onDeletePermanently: (item: Item) => Promise<void>;
}

export function DetailModal({
  item,
  collections,
  modelReady,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onClose,
  onAddTag,
  onRemoveTag,
  onTagClick,
  onUpdateDescription,
  onUpdateNotes,
  onAddAnnotation,
  onDeleteAnnotation,
  onCopyItem,
  onToggleCollection,
  onCreateCollectionForItem,
  onReanalyze,
  onOpenSettings,
  onTrash,
  onRestore,
  onDeletePermanently,
}: DetailModalProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const [tagInput, setTagInput] = useState("");
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(item.description);

  const [notesDraft, setNotesDraft] = useState(item.notes);
  const [notesSavedToast, setNotesSavedToast] = useState(false);

  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [seekRequest, setSeekRequest] = useState<{ ms: number; nonce: number } | null>(null);

  const [addingCollection, setAddingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");

  useEffect(() => {
    setDescDraft(item.description);
    setEditingDesc(false);
    setNotesDraft(item.notes);
    setActiveAnnotationId(null);
  }, [item.id, item.description, item.notes]);

  useLayoutEffect(() => {
    if (overlayRef.current) {
      animate(overlayRef.current, {
        opacity: [0, 1],
        duration: 180,
        ease: "outQuad",
      });
    }
    if (dialogRef.current) {
      animate(dialogRef.current, {
        opacity: [0, 1],
        translateY: [10, 0],
        duration: 240,
        ease: "outCubic",
      });
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (!inField && e.key === "ArrowLeft" && canPrev) {
        e.preventDefault();
        onPrev();
      } else if (!inField && e.key === "ArrowRight" && canNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onPrev, onNext, canPrev, canNext]);

  const handleCopyHex = async (hex: string, btnEl: HTMLElement | null) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      if (btnEl) {
        animate(btnEl, {
          scale: [1, 0.93, 1.04, 1],
          duration: 320,
          ease: "outCubic",
        });
      }
      setTimeout(() => setCopiedHex((curr) => (curr === hex ? null : curr)), 1400);
    } catch {
      // Ignore
    }
  };

  const handleCopyPrompt = async (btnEl: HTMLElement | null) => {
    if (!item.recreatePrompt) return;
    try {
      await navigator.clipboard.writeText(item.recreatePrompt);
      setCopiedPrompt(true);
      if (btnEl) {
        animate(btnEl, {
          scale: [1, 0.95, 1.03, 1],
          duration: 300,
          ease: "outCubic",
        });
      }
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyRef = async (btnEl: HTMLElement | null) => {
    const refStr = formatItemRef(item.id);
    try {
      await navigator.clipboard.writeText(refStr);
      setCopiedRef(true);
      if (btnEl) {
        animate(btnEl, {
          scale: [1, 0.94, 1.04, 1],
          duration: 280,
          ease: "outCubic",
        });
      }
      setTimeout(() => setCopiedRef(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleAddTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagInput.trim();
    if (!cleaned) return;
    setTagInput("");
    await onAddTag(item.id, cleaned);
  };

  const handleSaveDescription = async () => {
    setEditingDesc(false);
    if (descDraft.trim() !== item.description.trim()) {
      await onUpdateDescription(item.id, descDraft.trim());
    }
  };

  const handleSaveNotes = async () => {
    if (notesDraft === item.notes) return;
    await onUpdateNotes(item.id, notesDraft);
    setNotesSavedToast(true);
    setTimeout(() => setNotesSavedToast(false), 1400);
  };

  const handleInlineCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCollectionName.trim();
    if (!name) return;
    setNewCollectionName("");
    setAddingCollection(false);
    await onCreateCollectionForItem(item.id, name);
  };

  const isAnalyzing = item.aiStatus === "analyzing";

  return (
    <div
      ref={overlayRef}
      onClick={onClose}
      style={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-5 backdrop-blur-md"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        style={{ opacity: 0 }}
        className="relative flex h-full max-h-[840px] w-full max-w-[1300px] overflow-hidden rounded-[22px] bg-white shadow-[0_32px_90px_-16px_rgba(0,0,0,0.45)] ring-1 ring-black/10 dark:bg-[#141417] dark:ring-white/10"
      >
        {/* LEFT STAGE: Dynamic Blurred Mesh Gradient + Zoomable/Annotatable Stage + Bottom Dock */}
        <div className="relative flex flex-1 flex-col overflow-hidden">
          <MeshBackdrop colors={item.colors} />

          {canPrev && (
            <button
              type="button"
              onClick={onPrev}
              title="Previous (←)"
              className="absolute left-3.5 top-1/2 z-30 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md transition hover:scale-105 hover:bg-black/55"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {canNext && (
            <button
              type="button"
              onClick={onNext}
              title="Next (→)"
              className="absolute right-3.5 top-1/2 z-30 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md transition hover:scale-105 hover:bg-black/55"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          <AnnotatableImage
            itemId={item.id}
            mediaType={item.mediaType}
            filePath={item.filePath}
            thumbPath={item.thumbPath}
            durationMs={item.durationMs}
            width={item.width}
            height={item.height}
            title={item.title}
            annotations={item.annotations}
            activeAnnotationId={activeAnnotationId}
            seekRequest={seekRequest}
            onSelectAnnotation={setActiveAnnotationId}
            onCreateAnnotation={(params) =>
              onAddAnnotation({ itemId: item.id, ...params })
            }
          />
        </div>

        {/* RIGHT INSPECTOR PANEL */}
        <aside className="flex w-[410px] shrink-0 flex-col border-l border-neutral-200/80 bg-white dark:border-neutral-800/90 dark:bg-[#141417]">
          {/* Inspector Header */}
          <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3.5 dark:border-neutral-800/80">
            <div className="flex items-center gap-2">
              <Sparkles
                className={`h-4 w-4 ${
                  isAnalyzing
                    ? "animate-pulse text-amber-500"
                    : "text-neutral-400 dark:text-neutral-500"
                }`}
              />
              <span className="text-[13px] font-semibold tracking-[-0.01em] text-neutral-900 dark:text-neutral-100">
                Details
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onCopyItem(item)}
                title={item.mediaType === "video" ? "Copy video file" : "Copy image"}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-neutral-200/90 bg-neutral-50 text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
              >
                <Copy className="h-3 w-3" />
              </button>

              <button
                type="button"
                onClick={(e) => handleCopyRef(e.currentTarget)}
                title={`Copy MCP reference (${formatItemRef(item.id)})`}
                className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition ${
                  copiedRef
                    ? "border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : "border-neutral-200/90 bg-neutral-50 text-neutral-600 hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
                }`}
              >
                {copiedRef ? (
                  <>
                    <Check className="h-3 w-3" />
                    <span>Copied Ref</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3 w-3" />
                    <span className="font-mono">{item.id.slice(0, 8)}</span>
                  </>
                )}
              </button>

              {item.isTrashed ? (
                <>
                  <button
                    type="button"
                    onClick={() => onRestore(item)}
                    title="Restore item"
                    className="flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-neutral-700 transition hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePermanently(item)}
                    title="Delete permanently"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-red-500 transition hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onTrash(item)}
                  title="Move to Trash"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-red-500 dark:hover:bg-neutral-800 dark:hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                title="Close (Esc)"
                className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Inspector Body */}
          <div className="nifty-scroll flex-1 space-y-6 overflow-y-auto px-5 py-5">
            {item.sourceUrl && (
              <div className="flex items-center justify-between rounded-[11px] border border-neutral-200/80 bg-neutral-50/80 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/70">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-neutral-400">
                    Source
                  </div>
                  <div className="truncate text-[12px] font-medium text-neutral-700 dark:text-neutral-300">
                    {item.sourceUrl.replace(/^https?:\/\/(www\.)?/, "")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => api.openExternalUrl(item.sourceUrl!)}
                  className="ml-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-[11.5px] font-medium text-neutral-700 ring-1 ring-neutral-200 transition hover:text-black dark:bg-neutral-800 dark:text-neutral-200 dark:ring-neutral-700 dark:hover:text-white"
                >
                  <span>Open</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* 1. OBSERVED COLORS */}
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                  Observed Colors
                </h3>
                <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                  Click to copy
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {item.colors.map((swatch, idx) => {
                  const isCopied = copiedHex === swatch.hex;
                  return (
                    <button
                      key={`${swatch.hex}-${idx}`}
                      type="button"
                      onClick={(e) => handleCopyHex(swatch.hex, e.currentTarget)}
                      className="group flex items-center gap-2.5 rounded-[11px] border border-neutral-200/80 bg-neutral-50/70 p-2 text-left transition hover:border-neutral-300 hover:bg-neutral-100/80 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-neutral-700 dark:hover:bg-neutral-800/80"
                    >
                      <span
                        className="h-7 w-7 shrink-0 rounded-[8px] shadow-inner ring-1 ring-black/10 dark:ring-white/15"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium text-neutral-800 dark:text-neutral-200">
                          {isCopied ? "Copied!" : swatch.name}
                        </div>
                        <div className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
                          {swatch.hex}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. MY NOTES (Sent to MCP + Gemma 4 Chat & Taste) */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <StickyNote className="h-3 w-3 text-neutral-400" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                    My Notes
                  </h3>
                </div>
                <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                  {notesSavedToast ? "Saved · synced to MCP" : "Included in MCP & AI"}
                </span>
              </div>

              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                onBlur={handleSaveNotes}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.currentTarget.blur();
                  }
                }}
                rows={3}
                placeholder="Jot down why you saved this, what to borrow, or layout notes…"
                className="w-full resize-none rounded-[12px] border border-neutral-200/90 bg-[#FAFAFB] p-3 text-[13px] leading-relaxed text-neutral-800 placeholder-neutral-400 outline-none transition focus:border-neutral-900 focus:bg-white dark:border-neutral-800 dark:bg-[#19191D] dark:text-neutral-100 dark:placeholder-neutral-500 dark:focus:border-neutral-500"
              />
            </section>

            {/* 3. VISUAL HIGHLIGHTS (Box / Draw Pins) */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Highlighter className="h-3 w-3 text-neutral-400" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                    Highlights ({item.annotations.length})
                  </h3>
                </div>
                <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                  Box or Draw on image
                </span>
              </div>

              {item.annotations.length === 0 ? (
                <p className="rounded-[11px] border border-dashed border-neutral-200 px-3 py-2.5 text-[12px] text-neutral-400 dark:border-neutral-800 dark:text-neutral-500">
                  {item.mediaType === "video"
                    ? "Pause anywhere or click Box / Draw above the video to highlight a specific moment in the interaction."
                    : "Select Box or Draw above the image to circle a specific UI element and leave a comment for the AI."}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {item.annotations.map((ann, idx) => {
                    const isActive = activeAnnotationId === ann.id;
                    return (
                      <div
                        key={ann.id}
                        onClick={() => {
                          setActiveAnnotationId(isActive ? null : ann.id);
                          if (ann.timestampMs != null) {
                            setSeekRequest({ ms: ann.timestampMs, nonce: Date.now() });
                          }
                        }}
                        className={`group flex cursor-pointer items-start gap-2.5 rounded-[11px] border p-2.5 transition ${
                          isActive
                            ? "border-neutral-900 bg-neutral-100/80 dark:border-neutral-300 dark:bg-neutral-800/80"
                            : "border-neutral-200/80 bg-neutral-50/70 hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-neutral-700"
                        }`}
                      >
                        <span
                          style={{ backgroundColor: ann.color }}
                          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold text-white"
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          {ann.timestampMs != null && (
                            <span className="mb-1 inline-block rounded bg-neutral-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">
                              {formatTimestamp(ann.timestampMs)}
                            </span>
                          )}
                          <p className="text-[12.5px] leading-snug text-neutral-700 dark:text-neutral-200">
                            {ann.comment}
                          </p>
                        </div>
                        <button
                          type="button"
                          title="Delete highlight"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteAnnotation(ann.id);
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-400 opacity-0 transition hover:bg-neutral-200/70 hover:text-red-500 group-hover:opacity-100 dark:hover:bg-neutral-700"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 4. AI DESCRIPTION */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                  AI Description
                </h3>
                {!editingDesc && item.description && (
                  <button
                    type="button"
                    onClick={() => setEditingDesc(true)}
                    className="flex items-center gap-1 text-[11.5px] font-medium text-neutral-400 transition hover:text-neutral-800 dark:hover:text-neutral-200"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                )}
              </div>

              {isAnalyzing ? (
                <div className="space-y-2 rounded-[12px] border border-neutral-200/80 bg-neutral-50/70 p-3.5 dark:border-neutral-800 dark:bg-neutral-900/60">
                  <div className="flex items-center gap-2 text-[12.5px] font-medium text-neutral-600 dark:text-neutral-300">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse text-amber-500" />
                    <span>Examining with local Gemma 4…</span>
                  </div>
                  <div className="h-2.5 w-11/12 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                  <div className="h-2.5 w-4/5 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                </div>
              ) : editingDesc ? (
                <div className="space-y-2">
                  <textarea
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    rows={3}
                    autoFocus
                    className="w-full resize-none rounded-[11px] border border-neutral-300 bg-white p-2.5 text-[13px] leading-relaxed text-neutral-800 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-400"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDescDraft(item.description);
                        setEditingDesc(false);
                      }}
                      className="rounded-lg px-2.5 py-1 text-[12px] font-medium text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveDescription}
                      className="rounded-lg bg-[#111113] px-3 py-1 text-[12px] font-medium text-white dark:bg-white dark:text-[#111113]"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : item.description ? (
                <p className="text-[13.5px] leading-[1.6] text-neutral-700 dark:text-neutral-300">
                  {item.description}
                </p>
              ) : !modelReady ? (
                <div className="rounded-[12px] border border-amber-200/80 bg-amber-50/70 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/30">
                  <p className="text-[12.5px] leading-relaxed text-amber-900 dark:text-amber-200">
                    Point Nifty to your local Gemma 4 model file to auto-tag screenshots,
                    extract design colors, and draft recreate prompts on-device.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="mt-2.5 rounded-full bg-[#111113] px-3 py-1.5 text-[12px] font-medium text-white transition hover:opacity-90 dark:bg-white dark:text-[#111113]"
                  >
                    Configure Gemma 4
                  </button>
                </div>
              ) : item.aiStatus === "error" ? (
                <div className="rounded-[12px] border border-red-200/80 bg-red-50/70 p-3.5 dark:border-red-900/50 dark:bg-red-950/30">
                  <p className="text-[12.5px] text-red-700 dark:text-red-300">
                    {item.aiError || "Local Gemma 4 analysis failed."}
                  </p>
                  <button
                    type="button"
                    onClick={() => onReanalyze(item.id)}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-[12px] font-medium text-white hover:bg-red-700"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Retry analysis</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onReanalyze(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-[12.5px] font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Analyze with Gemma 4</span>
                </button>
              )}
            </section>

            {/* 5. TAGS */}
            <section>
              <div className="mb-2.5 flex items-center gap-1.5">
                <Tag className="h-3 w-3 text-neutral-400" />
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                  Tags
                </h3>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="group inline-flex items-center gap-1 rounded-full border border-neutral-200/90 bg-neutral-100/75 pl-2.5 pr-1.5 py-1 text-[12px] font-medium text-neutral-700 transition hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onTagClick(tag);
                        onClose();
                      }}
                      className="hover:text-black dark:hover:text-white"
                    >
                      #{tag}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveTag(item.id, tag)}
                      title={`Remove #${tag}`}
                      className="flex h-4 w-4 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-300/60 hover:text-neutral-900 dark:hover:bg-neutral-700 dark:hover:text-white"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}

                <form onSubmit={handleAddTagSubmit} className="inline-flex">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="+ Add tag"
                    className="w-[104px] rounded-full border border-dashed border-neutral-300 bg-transparent px-2.5 py-1 text-[12px] text-neutral-800 placeholder-neutral-400 outline-none transition-all focus:w-[136px] focus:border-solid focus:border-neutral-900 dark:border-neutral-700 dark:text-neutral-200 dark:placeholder-neutral-500 dark:focus:border-neutral-400"
                  />
                </form>
              </div>
            </section>

            {/* 6. COLLECTIONS */}
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <FolderPlus className="h-3 w-3 text-neutral-400" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                    Collections
                  </h3>
                </div>
                {!addingCollection && (
                  <button
                    type="button"
                    onClick={() => setAddingCollection(true)}
                    className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
                  >
                    <Plus className="h-3 w-3" />
                    <span>New</span>
                  </button>
                )}
              </div>

              {addingCollection && (
                <form
                  onSubmit={handleInlineCreateCollection}
                  className="mb-2.5 flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={newCollectionName}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    placeholder="Collection name…"
                    autoFocus
                    className="h-8 flex-1 rounded-lg border border-neutral-300 bg-white px-2.5 text-[12.5px] text-neutral-900 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
                  />
                  <button
                    type="submit"
                    className="h-8 rounded-lg bg-[#111113] px-3 text-[12px] font-medium text-white dark:bg-white dark:text-[#111113]"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingCollection(false);
                      setNewCollectionName("");
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              )}

              {collections.length === 0 ? (
                <p className="text-[12.5px] text-neutral-400 dark:text-neutral-500">
                  No collections yet — create one to organize this shot.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {collections.map((col) => {
                    const active = item.collectionIds.includes(col.id);
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => onToggleCollection(item.id, col.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition ${
                          active
                            ? "bg-[#111113] text-white shadow-xs dark:bg-white dark:text-[#111113]"
                            : "border border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-700"
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        <span>{col.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 7. RECREATE PROMPT */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400 dark:text-neutral-500">
                  Recreate Prompt
                </h3>
                {modelReady && (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => onReanalyze(item.id)}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-neutral-400 transition hover:text-neutral-900 disabled:opacity-40 dark:hover:text-neutral-200"
                  >
                    <RefreshCw className={`h-3 w-3 ${isAnalyzing ? "animate-spin" : ""}`} />
                    <span>Regenerate</span>
                  </button>
                )}
              </div>

              <div className="rounded-[13px] border border-neutral-200/90 bg-[#FAFAFB] p-3.5 dark:border-neutral-800 dark:bg-[#19191D]">
                {item.recreatePrompt ? (
                  <>
                    <p className="text-[12.5px] leading-[1.6] text-neutral-700 dark:text-neutral-300">
                      {item.recreatePrompt}
                    </p>
                    <div className="mt-3 flex items-center justify-end">
                      <button
                        type="button"
                        onClick={(e) => handleCopyPrompt(e.currentTarget)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition ${
                          copiedPrompt
                            ? "bg-emerald-600 text-white"
                            : "bg-[#111113] text-white hover:opacity-90 dark:bg-white dark:text-[#111113]"
                        }`}
                      >
                        {copiedPrompt ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Copied Prompt</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy Prompt</span>
                          </>
                        )}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[12.5px] leading-relaxed text-neutral-400 dark:text-neutral-500">
                    {isAnalyzing
                      ? "Drafting a recreation prompt with local Gemma 4…"
                      : "Run Gemma 4 analysis to generate an AI prompt for recreating a similar style."}
                  </p>
                )}
              </div>
            </section>
          </div>
        </aside>
      </div>
    </div>
  );
}
