import { useEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import {
  Check,
  FolderMinus,
  FolderPlus,
  Minus,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Collection, Item } from "../types";

interface BulkActionBarProps {
  selectedItems: Item[];
  totalCount: number;
  collections: Collection[];
  activeCollection: Collection | null;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onToggleCollection: (collectionId: string, currentlyAllIn: boolean) => Promise<void>;
  onCreateAndAddCollection: (name: string) => Promise<void>;
  onRemoveFromCollection: () => Promise<void>;
  onAddToContext: () => Promise<void>;
  onRequestDelete: () => void;
}

export function BulkActionBar({
  selectedItems,
  totalCount,
  collections,
  activeCollection,
  onSelectAll,
  onClearSelection,
  onToggleCollection,
  onCreateAndAddCollection,
  onRemoveFromCollection,
  onAddToContext,
  onRequestDelete,
}: BulkActionBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedCount = selectedItems.length;

  useEffect(() => {
    if (!barRef.current) return;
    animate(barRef.current, {
      opacity: [0, 1],
      translateY: [18, 0],
      scale: [0.96, 1],
      ease: spring({ bounce: 0.22, duration: 400 }),
    });
  }, []);

  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  const handleToggleCol = async (colId: string, allIn: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      // Keep selection & popover open so the user can check multiple collections in one pass
      await onToggleCollection(colId, allIn);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newColName.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onCreateAndAddCollection(trimmed);
      setNewColName("");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onRemoveFromCollection();
    } finally {
      setBusy(false);
    }
  };

  const handleStageContext = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onAddToContext();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={barRef}
      className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2"
    >
      {/* Upward Multi-Collection Picker Popover (stays open for checking multiple collections) */}
      {popoverOpen && (
        <>
          <div
            onClick={() => setPopoverOpen(false)}
            className="fixed inset-0 z-30"
          />
          <div className="absolute bottom-[calc(100%+10px)] left-1/2 z-40 w-[276px] -translate-x-1/2 overflow-hidden rounded-[16px] border border-neutral-200/90 bg-white/95 p-2 shadow-[0_20px_54px_-12px_rgba(0,0,0,0.28)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#19191F]/95 dark:shadow-[0_24px_64px_-12px_rgba(0,0,0,0.75)]">
            <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-400">
                Collections ({selectedCount})
              </span>
              <button
                type="button"
                onClick={() => setPopoverOpen(false)}
                className="text-[11px] font-medium text-neutral-500 transition hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
              >
                Done
              </button>
            </div>

            <div className="nifty-scroll max-h-[220px] space-y-0.5 overflow-y-auto">
              {collections.length === 0 ? (
                <div className="px-2.5 py-2 text-[12.5px] text-neutral-400">
                  No collections yet. Create one below.
                </div>
              ) : (
                collections.map((col) => {
                  const inCount = selectedItems.filter((it) =>
                    it.collectionIds.includes(col.id),
                  ).length;
                  const allIn = selectedCount > 0 && inCount === selectedCount;
                  const someIn = inCount > 0 && inCount < selectedCount;

                  return (
                    <button
                      key={col.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleCol(col.id, allIn)}
                      className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-[13px] font-medium text-neutral-800 transition hover:bg-neutral-100 disabled:opacity-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition ${
                            allIn
                              ? "border-[#111113] bg-[#111113] text-white dark:border-white dark:bg-white dark:text-[#111113]"
                              : someIn
                                ? "border-[#111113]/60 bg-neutral-200 text-neutral-900 dark:border-white/60 dark:bg-neutral-700 dark:text-white"
                                : "border-neutral-300 bg-white dark:border-neutral-600 dark:bg-neutral-900"
                          }`}
                        >
                          {allIn ? (
                            <Check className="h-3 w-3 stroke-[2.8]" />
                          ) : someIn ? (
                            <Minus className="h-3 w-3 stroke-[2.8]" />
                          ) : null}
                        </span>
                        <span className="truncate">{col.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-neutral-400">
                        {col.itemCount}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="mt-1.5 flex items-center gap-1.5 border-t border-neutral-100 pt-2 dark:border-neutral-800"
            >
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="New collection…"
                className="h-8 min-w-0 flex-1 rounded-[9px] border border-neutral-200/90 bg-neutral-50 px-2.5 text-[12.5px] text-neutral-900 placeholder-neutral-400 outline-none focus:border-neutral-400 focus:bg-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:placeholder-neutral-500"
              />
              <button
                type="submit"
                disabled={!newColName.trim() || busy}
                title="Create collection & add selected"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#111113] text-white transition hover:opacity-90 disabled:opacity-40 dark:bg-white dark:text-[#111113]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </>
      )}

      {/* Main Floating Pill Bar */}
      <div className="relative z-40 flex items-center gap-1.5 rounded-full border border-neutral-800/15 bg-[#111113]/95 px-2.5 py-1.5 text-white shadow-[0_18px_46px_-10px_rgba(0,0,0,0.45)] backdrop-blur-xl dark:border-white/15 dark:bg-[#1A1A1F]/95">
        {/* Count + Select All */}
        <div className="flex items-center gap-2 pl-2 pr-1">
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[11.5px] font-semibold text-[#111113]">
            {selectedCount}
          </span>
          <span className="text-[12.5px] font-medium text-white/90">selected</span>
          {!allSelected && (
            <button
              type="button"
              onClick={onSelectAll}
              className="rounded-full px-2 py-0.5 text-[11.5px] font-medium text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              All ({totalCount})
            </button>
          )}
        </div>

        <div className="mx-1 h-4 w-[1px] bg-white/15" />

        {/* Stage in AI Context Window */}
        <button
          type="button"
          disabled={busy}
          onClick={handleStageContext}
          title="Stage selected items into your AI Context Window for a shareable MCP link"
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[12.5px] font-semibold text-[#111113] transition hover:bg-neutral-200 disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Add to Context</span>
        </button>

        {/* Add/Toggle Collections (multi-select safe) */}
        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition ${
            popoverOpen
              ? "bg-white/25 text-white ring-1 ring-white/40"
              : "bg-white/10 text-white hover:bg-white/18"
          }`}
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>Collections</span>
        </button>

        {/* Remove from current collection (only when inside a collection) */}
        {activeCollection && (
          <button
            type="button"
            disabled={busy}
            onClick={handleRemove}
            title={`Remove from ${activeCollection.name} (keeps in Library)`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12.5px] font-medium text-white/90 transition hover:bg-white/18 disabled:opacity-50"
          >
            <FolderMinus className="h-3.5 w-3.5" />
            <span>Remove</span>
          </button>
        )}

        {/* Delete Forever */}
        <button
          type="button"
          disabled={busy}
          onClick={onRequestDelete}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-red-500/20 px-3 text-[12.5px] font-medium text-red-300 transition hover:bg-red-500/35 hover:text-red-200 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete</span>
        </button>

        {/* Clear Selection */}
        <button
          type="button"
          onClick={onClearSelection}
          title="Clear selection (Esc)"
          className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
