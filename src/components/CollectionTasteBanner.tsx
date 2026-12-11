import { useEffect, useRef, useState } from "react";
import { animate, spring, stagger } from "animejs";
import {
  Check,
  History,
  Pencil,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type { Collection, TasteEntry } from "../types";

interface CollectionTasteBannerProps {
  collection: Collection;
  itemCount: number;
  isSyncing: boolean;
  modelReady: boolean;
  onTasteChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

function formatTimestamp(ms: number): string {
  try {
    const d = new Date(ms);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function CollectionTasteBanner({
  collection,
  itemCount,
  isSyncing,
  modelReady,
  onTasteChanged,
  onToast,
}: CollectionTasteBannerProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(collection.latestTaste?.summary ?? "");
  const [refreshing, setRefreshing] = useState(false);
  const [savingManual, setSavingManual] = useState(false);

  const [showTimeline, setShowTimeline] = useState(false);
  const [history, setHistory] = useState<TasteEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const timelineCardRef = useRef<HTMLDivElement | null>(null);
  const timelineListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraft(collection.latestTaste?.summary ?? "");
    setEditing(false);
  }, [collection.id, collection.latestTaste?.summary]);

  useEffect(() => {
    if (!showTimeline) return;
    setLoadingHistory(true);
    api
      .listTasteHistory(collection.id)
      .then((entries) => {
        setHistory(entries);
      })
      .finally(() => setLoadingHistory(false));

    if (timelineCardRef.current) {
      animate(timelineCardRef.current, {
        opacity: [0, 1],
        scale: [0.96, 1],
        translateY: [10, 0],
        ease: spring({ bounce: 0.16, duration: 360 }),
      });
    }
  }, [showTimeline, collection.id, collection.tasteVersionCount]);

  useEffect(() => {
    if (!showTimeline || loadingHistory || !timelineListRef.current) return;
    const rows = timelineListRef.current.querySelectorAll<HTMLElement>("[data-timeline-row]");
    if (rows.length > 0) {
      animate(rows, {
        opacity: [0, 1],
        translateY: [10, 0],
        duration: 320,
        delay: stagger(45),
        ease: "outCubic",
      });
    }
  }, [showTimeline, loadingHistory, history.length]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await api.refreshCollectionTaste(collection.id);
      await onTasteChanged();
      onToast("Taste brief updated by Gemma 4");
    } catch (err) {
      onToast(String(err));
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSavingManual(true);
    try {
      await api.saveManualTaste(collection.id, trimmed);
      setEditing(false);
      await onTasteChanged();
      onToast("Saved new taste version");
    } catch (err) {
      onToast(String(err));
    } finally {
      setSavingManual(false);
    }
  };

  const handleRestore = async (entryId: string) => {
    try {
      await api.restoreTasteVersion(collection.id, entryId);
      await onTasteChanged();
      const updated = await api.listTasteHistory(collection.id);
      setHistory(updated);
      onToast("Restored earlier taste version");
    } catch (err) {
      onToast(String(err));
    }
  };

  const latest = collection.latestTaste;
  const busy = isSyncing || refreshing;

  return (
    <>
      <section className="mb-6 rounded-[18px] border border-neutral-200/85 bg-[#FAFAFB] px-5 py-4 dark:border-neutral-800/90 dark:bg-[#141418]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles
              className={`h-3.5 w-3.5 ${
                busy
                  ? "animate-pulse text-amber-500"
                  : "text-neutral-500 dark:text-neutral-400"
              }`}
            />
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-500 dark:text-neutral-400">
              Taste Brief
            </span>

            {latest && (
              <span className="inline-flex items-center gap-1 rounded-full bg-neutral-200/70 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                <span>v{Math.max(1, collection.tasteVersionCount)}</span>
                <span>·</span>
                <span>{latest.source === "manual" ? "Edited by you" : "AI Auto"}</span>
              </span>
            )}

            {busy && (
              <span className="text-[11.5px] text-amber-600 dark:text-amber-400">
                Synthesizing taste…
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {collection.tasteVersionCount > 0 && (
              <button
                type="button"
                onClick={() => setShowTimeline(true)}
                className="inline-flex h-7 items-center gap-1.5 rounded-full border border-neutral-200/90 bg-white px-2.5 text-[11.5px] font-medium text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
              >
                <History className="h-3 w-3" />
                <span>Timeline ({collection.tasteVersionCount})</span>
              </button>
            )}

            {!editing && (
              <button
                type="button"
                onClick={() => {
                  setDraft(latest?.summary ?? "");
                  setEditing(true);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-neutral-200/90 bg-white px-2.5 text-[11.5px] font-medium text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </button>
            )}

            {itemCount > 0 && modelReady && (
              <button
                type="button"
                disabled={busy}
                onClick={handleRefresh}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[#111113] px-3 text-[11.5px] font-medium text-white transition hover:opacity-90 disabled:opacity-40 dark:bg-white dark:text-[#111113]"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
                <span>{latest ? "Evolve" : "Generate"}</span>
              </button>
            )}
          </div>
        </div>

        {editing ? (
          <form onSubmit={handleSaveManual} className="space-y-2.5">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              autoFocus
              placeholder="Describe the visual direction, typography mood, color energy, and craft of this collection…"
              className="w-full resize-none rounded-[12px] border border-neutral-300 bg-white p-3 text-[13.5px] leading-relaxed text-neutral-900 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
            />
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-neutral-400">
                Saving appends a new version to the Taste Evolution Timeline &amp; syncs to MCP.
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-full px-3 py-1 text-[12px] font-medium text-neutral-500 hover:bg-neutral-200/60 dark:hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!draft.trim() || savingManual}
                  className="inline-flex items-center gap-1 rounded-full bg-[#111113] px-3.5 py-1 text-[12px] font-medium text-white disabled:opacity-40 dark:bg-white dark:text-[#111113]"
                >
                  <Check className="h-3 w-3" />
                  <span>Save Version</span>
                </button>
              </div>
            </div>
          </form>
        ) : latest ? (
          <div className="space-y-2.5">
            <p className="text-[13.5px] leading-[1.6] text-neutral-700 dark:text-neutral-200">
              {latest.summary}
            </p>
            {latest.palette.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {latest.palette.map((c, idx) => (
                  <span
                    key={`${c.hex}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200/80 bg-white px-2 py-0.5 text-[11px] text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="font-mono">{c.hex}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[13px] text-neutral-400 dark:text-neutral-500">
            {itemCount === 0
              ? "Drop screenshots into this collection and Gemma 4 will automatically synthesize a living Taste Brief as it evolves."
              : busy
                ? "Local Gemma 4 is reading your saves, notes, and visual highlights…"
                : "Click Generate to synthesize a Taste Brief from your saves, or Edit to write your own direction."}
          </p>
        )}
      </section>

      {/* TASTE EVOLUTION TIMELINE MODAL */}
      {showTimeline && (
        <div
          onClick={() => setShowTimeline(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-5 backdrop-blur-sm"
        >
          <div
            ref={timelineCardRef}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-[620px] flex-col overflow-hidden rounded-[22px] border border-neutral-200/85 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#151519]"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-neutral-500" />
                <div>
                  <h2 className="text-[15px] font-semibold text-neutral-900 dark:text-white">
                    Taste Evolution · {collection.name}
                  </h2>
                  <p className="text-[11.5px] text-neutral-400">
                    How this collection&apos;s visual direction shifted over time
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTimeline(false)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div
              ref={timelineListRef}
              className="nifty-scroll flex-1 overflow-y-auto px-6 py-5"
            >
              {loadingHistory ? (
                <div className="py-12 text-center text-[13px] text-neutral-400">
                  Loading timeline…
                </div>
              ) : history.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-neutral-400">
                  No taste snapshots yet.
                </div>
              ) : (
                <div className="relative space-y-5 pl-6">
                  {/* Vertical timeline rail */}
                  <div className="absolute bottom-3 left-[7px] top-3 w-[2px] rounded-full bg-neutral-200 dark:bg-neutral-800" />

                  {history.map((entry, idx) => {
                    const versionNum = history.length - idx;
                    const isCurrent = idx === 0;
                    return (
                      <div
                        key={entry.id}
                        data-timeline-row
                        className="relative rounded-[15px] border border-neutral-200/85 bg-[#FAFAFB] p-4 dark:border-neutral-800 dark:bg-[#1B1B20]"
                      >
                        {/* Timeline node dot */}
                        <span
                          className={`absolute -left-[22px] top-5 h-3 w-3 rounded-full ring-4 ring-white dark:ring-[#151519] ${
                            isCurrent
                              ? "bg-[#111113] dark:bg-white"
                              : "bg-neutral-300 dark:bg-neutral-600"
                          }`}
                        />

                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                            <span className="font-semibold text-neutral-900 dark:text-white">
                              v{versionNum}
                            </span>
                            <span className="text-neutral-400">
                              {formatTimestamp(entry.createdAt)}
                            </span>
                            <span className="text-neutral-400">·</span>
                            <span className="text-neutral-500 dark:text-neutral-400">
                              {entry.itemCount} {entry.itemCount === 1 ? "save" : "saves"}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                entry.source === "manual"
                                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                                  : "bg-neutral-200/70 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                              }`}
                            >
                              {entry.source === "manual" ? "Edited by you" : "AI Auto"}
                            </span>
                          </div>

                          {isCurrent ? (
                            <span className="rounded-full bg-[#111113] px-2.5 py-0.5 text-[10.5px] font-medium text-white dark:bg-white dark:text-[#111113]">
                              Current
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRestore(entry.id)}
                              className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 transition hover:border-neutral-300 hover:text-black dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Restore</span>
                            </button>
                          )}
                        </div>

                        <p className="text-[13px] leading-relaxed text-neutral-700 dark:text-neutral-200">
                          {entry.summary}
                        </p>

                        {entry.palette.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {entry.palette.map((c, ci) => (
                              <span
                                key={`${c.hex}-${ci}`}
                                className="inline-flex items-center gap-1 rounded-full border border-neutral-200/80 bg-white px-2 py-0.5 font-mono text-[10.5px] text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400"
                              >
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: c.hex }}
                                />
                                {c.hex}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
