import { useEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import { Check, Link2, Sparkles, X } from "lucide-react";
import { formatContextRef, mediaUrl } from "../lib/api";
import type { ContextPack, Item } from "../types";

interface ContextTrayProps {
  pack: ContextPack;
  items: Item[];
  open: boolean;
  onToggleOpen: (next: boolean) => void;
  onRemoveItem: (itemId: string) => void;
  onUpdateNote: (note: string) => void;
  onClear: () => void;
  onCopyLink: () => void;
  onOpenItem: (itemId: string) => void;
}

export function ContextTray({
  pack,
  items,
  open,
  onToggleOpen,
  onRemoveItem,
  onUpdateNote,
  onClear,
  onCopyLink,
  onOpenItem,
}: ContextTrayProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [noteDraft, setNoteDraft] = useState(pack.note);
  const noteTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setNoteDraft(pack.note);
  }, [pack.id, pack.note]);

  useEffect(() => {
    const el = open ? panelRef.current : pillRef.current;
    if (!el) return;
    animate(el, {
      opacity: [0, 1],
      translateY: [12, 0],
      scale: [0.96, 1],
      ease: spring({ bounce: 0.2, duration: 360 }),
    });
  }, [open]);

  if (items.length === 0) return null;

  const refStr = formatContextRef(pack.id);

  const handleCopy = () => {
    onCopyLink();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleNoteChange = (val: string) => {
    setNoteDraft(val);
    if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
    noteTimerRef.current = window.setTimeout(() => {
      onUpdateNote(val);
    }, 350);
  };

  return (
    <div className="fixed bottom-6 left-6 z-40">
      {open ? (
        <div
          ref={panelRef}
          className="w-[min(420px,calc(100vw-48px))] overflow-hidden rounded-[20px] border border-neutral-200/90 bg-white/95 shadow-[0_24px_64px_-14px_rgba(0,0,0,0.28)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#151519]/95 dark:shadow-[0_28px_72px_-12px_rgba(0,0,0,0.78)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3 dark:border-neutral-800/80">
            <div className="flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#111113] text-white dark:bg-white dark:text-[#111113]">
                <Sparkles className="h-3 w-3" />
              </div>
              <div>
                <div className="text-[13px] font-semibold tracking-[-0.01em] text-neutral-950 dark:text-white">
                  AI Context Window
                </div>
                <div className="text-[11px] text-neutral-400">
                  {items.length} {items.length === 1 ? "item" : "items"} staged · stitches into 1 masonry board
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onClear}
                className="rounded-full px-2.5 py-1 text-[11.5px] font-medium text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => onToggleOpen(false)}
                title="Collapse"
                className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Staged Thumbnails Strip */}
          <div className="px-4 pb-3 pt-3.5">
            <div className="nifty-scroll flex items-center gap-2.5 overflow-x-auto pb-1">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className="group relative h-[74px] w-[74px] shrink-0 overflow-hidden rounded-[11px] bg-neutral-100 ring-1 ring-black/10 dark:bg-neutral-900 dark:ring-white/10"
                >
                  <button
                    type="button"
                    onClick={() => onOpenItem(item.id)}
                    title={item.title || "Inspect item"}
                    className="h-full w-full"
                  >
                    <img
                      src={mediaUrl(item.thumbPath)}
                      alt={item.title || ""}
                      draggable={false}
                      className="h-full w-full object-cover object-top"
                    />
                  </button>
                  <span className="pointer-events-none absolute bottom-1 left-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-black/75 px-1 font-mono text-[9.5px] font-semibold text-white">
                    {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    title="Remove from context"
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition hover:bg-red-600 group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            {/* Optional Note for AI */}
            <div className="mt-3">
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-neutral-400">
                Note for AI (optional)
              </label>
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => handleNoteChange(e.target.value)}
                onBlur={() => onUpdateNote(noteDraft)}
                placeholder="e.g. Combine #1's type scale with #2's dark chrome…"
                className="h-9 w-full rounded-[10px] border border-neutral-200/90 bg-neutral-50 px-3 text-[12.5px] text-neutral-900 placeholder-neutral-400 outline-none transition focus:border-neutral-400 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:placeholder-neutral-500"
              />
            </div>

            {/* Quick Copy MCP Link CTA */}
            <button
              type="button"
              onClick={handleCopy}
              className={`mt-3 flex h-10 w-full items-center justify-between rounded-[11px] px-3.5 text-[12.5px] font-semibold transition ${
                copied
                  ? "bg-emerald-600 text-white"
                  : "bg-[#111113] text-white hover:opacity-90 dark:bg-white dark:text-[#111113]"
              }`}
            >
              <span className="flex items-center gap-2">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied MCP Context Link!" : "Copy MCP Link"}</span>
              </span>
              <span className="font-mono text-[11px] opacity-75">{refStr}</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={pillRef}
          className="flex items-center overflow-hidden rounded-full border border-neutral-200/90 bg-white/95 p-1 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.22)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#17171B]/95 dark:shadow-[0_18px_44px_-10px_rgba(0,0,0,0.72)]"
        >
          <button
            type="button"
            onClick={() => onToggleOpen(true)}
            className="flex h-8 items-center gap-2 rounded-full pl-2.5 pr-3 text-[12.5px] font-semibold text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#111113] text-white dark:bg-white dark:text-[#111113]">
              <Sparkles className="h-2.5 w-2.5" />
            </span>
            <span>Context ({items.length})</span>
          </button>

          <div className="h-4 w-[1px] bg-neutral-200 dark:bg-neutral-800" />

          <button
            type="button"
            onClick={handleCopy}
            title={`Copy ${refStr}`}
            className={`ml-1 flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition ${
              copied
                ? "bg-emerald-600 text-white"
                : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
            <span>{copied ? "Copied" : "Copy Link"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
