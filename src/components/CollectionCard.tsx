import { useRef } from "react";
import { animate, spring } from "animejs";
import { Folder, Plus, Trash2 } from "lucide-react";
import { mediaUrl } from "../lib/api";
import type { Collection } from "../types";

interface CollectionCardProps {
  collection: Collection;
  onOpen: (collection: Collection) => void;
  onDelete?: (collection: Collection) => void;
  compact?: boolean;
}

export function CollectionCard({
  collection,
  onOpen,
  onDelete,
  compact = false,
}: CollectionCardProps) {
  const stackRef = useRef<HTMLDivElement | null>(null);

  const fanOut = () => {
    const stack = stackRef.current;
    if (!stack) return;
    const cards = stack.querySelectorAll<HTMLElement>("[data-stack-card]");
    if (cards.length === 0) return;

    cards.forEach((el, idx) => {
      if (idx === 0) {
        animate(el, {
          translateY: -6,
          scale: 1.03,
          rotate: -2,
          ease: spring({ bounce: 0.28, duration: 420 }),
        });
      } else if (idx === 1) {
        animate(el, {
          translateX: 14,
          translateY: -2,
          rotate: 8,
          ease: spring({ bounce: 0.28, duration: 440 }),
        });
      } else {
        animate(el, {
          translateX: -14,
          translateY: 0,
          rotate: -10,
          ease: spring({ bounce: 0.28, duration: 440 }),
        });
      }
    });
  };

  const fanReset = () => {
    const stack = stackRef.current;
    if (!stack) return;
    const cards = stack.querySelectorAll<HTMLElement>("[data-stack-card]");
    cards.forEach((el, idx) => {
      animate(el, {
        translateX: idx === 1 ? 8 : idx === 2 ? -7 : 0,
        translateY: idx === 0 ? 0 : 2,
        scale: 1,
        rotate: idx === 1 ? 4 : idx === 2 ? -5 : 0,
        ease: spring({ bounce: 0.2, duration: 380 }),
      });
    });
  };

  const thumbs = collection.previewThumbs;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(collection)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(collection);
        }
      }}
      onMouseEnter={fanOut}
      onMouseLeave={fanReset}
      className={`group relative flex flex-col justify-between rounded-[16px] border border-neutral-200/80 bg-[#FAFAFB] text-left transition-colors hover:border-neutral-300 hover:bg-[#F5F5F7] dark:border-neutral-800/90 dark:bg-[#141417] dark:hover:border-neutral-700 dark:hover:bg-[#19191D] ${
        compact ? "h-[168px] w-[205px] shrink-0 p-3.5" : "h-[192px] p-4"
      }`}
    >
      {onDelete && (
        <button
          type="button"
          title="Delete collection"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(collection);
          }}
          className="absolute right-2.5 top-2.5 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-neutral-400 opacity-0 shadow-xs transition hover:text-red-500 group-hover:opacity-100 dark:bg-neutral-800/90 dark:text-neutral-400 dark:hover:text-red-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Visual preview area: Fanned 3-card stack or clean folder icon */}
      <div className="flex flex-1 items-center justify-center">
        {thumbs.length > 0 ? (
          <div
            ref={stackRef}
            className={`relative flex items-center justify-center ${
              compact ? "h-[86px] w-[112px]" : "h-[104px] w-[134px]"
            }`}
          >
            {thumbs[2] && (
              <div
                data-stack-card
                style={{ transform: "translateX(-7px) translateY(2px) rotate(-5deg)" }}
                className="absolute h-[82%] w-[72%] overflow-hidden rounded-[11px] bg-neutral-200 shadow-sm ring-1 ring-black/10 dark:bg-neutral-800 dark:ring-white/10"
              >
                <img
                  src={mediaUrl(thumbs[2])}
                  alt=""
                  className="h-full w-full object-cover"
                  draggable={false}
                />
              </div>
            )}
            {thumbs[1] && (
              <div
                data-stack-card
                style={{ transform: "translateX(8px) translateY(2px) rotate(4deg)" }}
                className="absolute h-[86%] w-[76%] overflow-hidden rounded-[11px] bg-neutral-200 shadow-sm ring-1 ring-black/10 dark:bg-neutral-800 dark:ring-white/10"
              >
                <img
                  src={mediaUrl(thumbs[1])}
                  alt=""
                  className="h-full w-full object-cover"
                  draggable={false}
                />
              </div>
            )}
            <div
              data-stack-card
              className="relative z-10 h-[92%] w-[80%] overflow-hidden rounded-[11px] bg-neutral-200 shadow-md ring-1 ring-black/10 dark:bg-neutral-800 dark:ring-white/10"
            >
              <img
                src={mediaUrl(thumbs[0])}
                alt=""
                className="h-full w-full object-cover"
                draggable={false}
              />
            </div>
          </div>
        ) : (
          <div className="flex h-12 w-12 items-center justify-center text-neutral-300 transition-colors group-hover:text-neutral-400 dark:text-neutral-600 dark:group-hover:text-neutral-500">
            <Folder className="h-7 w-7 stroke-[1.5]" />
          </div>
        )}
      </div>

      {/* Footer title + count */}
      <div className="pt-2">
        <div className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-neutral-900 dark:text-neutral-100">
          {collection.name}
        </div>
        <div className="text-[12px] text-neutral-400 dark:text-neutral-500">
          {collection.itemCount} {collection.itemCount === 1 ? "save" : "saves"}
        </div>
      </div>
    </div>
  );
}

interface NewCollectionCardProps {
  onClick: () => void;
  compact?: boolean;
}

export function NewCollectionCard({ onClick, compact = false }: NewCollectionCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex flex-col justify-between rounded-[16px] border border-dashed border-neutral-300/90 bg-transparent text-left transition-colors hover:border-neutral-400 hover:bg-neutral-50/80 dark:border-neutral-700/80 dark:hover:border-neutral-600 dark:hover:bg-neutral-900/50 ${
        compact ? "h-[168px] w-[195px] shrink-0 p-3.5" : "h-[192px] p-4"
      }`}
    >
      <div className="flex flex-1 items-center justify-center">
        <Plus className="h-5 w-5 text-neutral-400 transition-transform duration-200 group-hover:scale-110 group-hover:text-neutral-700 dark:text-neutral-500 dark:group-hover:text-neutral-200" />
      </div>
      <div className="text-[13px] font-medium text-neutral-500 transition-colors group-hover:text-neutral-900 dark:text-neutral-400 dark:group-hover:text-neutral-100">
        New collection
      </div>
    </button>
  );
}
