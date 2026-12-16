import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  Clock,
  Film,
  Image as ImageIcon,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  X,
} from "lucide-react";
import type { Item, SortOrder } from "../types";

export type MediaTypeFilter = "all" | "image" | "video";

interface GridToolbarProps {
  /** Unfiltered items in the current scope (used to compute available tags & media counts) */
  allScopeItems: Item[];
  /** Filtered count currently shown in the grid */
  matchingCount: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  semanticActive?: boolean;
  semanticSearching?: boolean;
  similarSourceItem?: Item | null;
  onClearSimilar?: () => void;
  mediaTypeFilter: MediaTypeFilter;
  onMediaTypeFilterChange: (t: MediaTypeFilter) => void;
  selectedTags: string[];
  onToggleTagFilter: (tag: string) => void;
  onClearFilters: () => void;
  cardScale: number;
  onCardScaleChange: (scale: number) => void;
  sortOrder: SortOrder;
  onSortOrderChange: (sort: SortOrder) => void;
  showSizeAndSort?: boolean;
}

export function GridToolbar({
  allScopeItems,
  matchingCount,
  searchQuery,
  onSearchChange,
  searchInputRef,
  semanticActive = false,
  semanticSearching = false,
  similarSourceItem = null,
  onClearSimilar,
  mediaTypeFilter,
  onMediaTypeFilterChange,
  selectedTags,
  onToggleTagFilter,
  onClearFilters,
  cardScale,
  onCardScaleChange,
  sortOrder,
  onSortOrderChange,
  showSizeAndSort = true,
}: GridToolbarProps) {
  const [filterOpen, setFilterOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState("");

  const { imageCount, videoCount, tagCounts } = useMemo(() => {
    let images = 0;
    let videos = 0;
    const map = new Map<string, number>();

    for (const item of allScopeItems) {
      if (item.mediaType === "video") {
        videos += 1;
      } else {
        images += 1;
      }
      for (const t of item.tags) {
        const clean = t.trim();
        if (!clean) continue;
        map.set(clean, (map.get(clean) ?? 0) + 1);
      }
    }

    const sortedTags = Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { imageCount: images, videoCount: videos, tagCounts: sortedTags };
  }, [allScopeItems]);

  const visibleTags = useMemo(() => {
    const q = tagSearch.trim().toLowerCase();
    if (!q) return tagCounts;
    return tagCounts.filter(([tag]) => tag.toLowerCase().includes(q));
  }, [tagCounts, tagSearch]);

  const activeFilterCount = (mediaTypeFilter !== "all" ? 1 : 0) + selectedTags.length;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 pt-1">
      {/* Left: Search · Filter · Active filter / visual-similar chips */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Inline Search pill (⌘K) — upgrades seamlessly to EmbeddingGemma 2 visual+text search */}
        <div className="relative flex items-center">
          {semanticSearching ? (
            <Sparkles className="pointer-events-none absolute left-3 h-3.5 w-3.5 animate-pulse text-amber-500" />
          ) : (
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-neutral-400" />
          )}
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={semanticActive ? "Search vibes, visuals, tags…" : "Search"}
            className="h-8 w-[205px] rounded-full border border-neutral-200/85 bg-neutral-100/75 pl-8 pr-11 text-[12.5px] text-neutral-900 placeholder-neutral-400 outline-none transition-all focus:w-[270px] focus:border-neutral-300 focus:bg-white dark:border-neutral-800 dark:bg-[#141417] dark:text-neutral-100 dark:placeholder-neutral-500 dark:focus:border-neutral-700 dark:focus:bg-[#18181C]"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-neutral-300/75 text-neutral-700 hover:bg-neutral-400/75 dark:bg-neutral-700 dark:text-neutral-200"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2.5 rounded px-1 py-0.5 text-[10.5px] font-medium text-neutral-400 dark:text-neutral-500">
              ⌘K
            </kbd>
          )}
        </div>

        {/* Filter Popover (Type: Images / Videos + Tags) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition ${
              activeFilterCount > 0 || filterOpen
                ? "border-neutral-900/25 bg-neutral-900/[0.06] text-neutral-950 dark:border-white/25 dark:bg-white/[0.1] dark:text-white"
                : "border-neutral-200/85 bg-white text-neutral-700 hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-[#141417] dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:text-white"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#111113] px-1 text-[10px] font-semibold text-white dark:bg-white dark:text-[#111113]">
                {activeFilterCount}
              </span>
            )}
            <ChevronDown
              className={`h-3 w-3 text-neutral-400 transition-transform ${filterOpen ? "rotate-180" : ""}`}
            />
          </button>

          {filterOpen && (
            <>
              <div onClick={() => setFilterOpen(false)} className="fixed inset-0 z-30" />
              <div className="absolute left-0 top-10 z-40 w-[304px] overflow-hidden rounded-[16px] border border-neutral-200/90 bg-white/96 p-3.5 shadow-[0_22px_54px_-14px_rgba(0,0,0,0.24)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#16161B]/96 dark:shadow-[0_24px_60px_-14px_rgba(0,0,0,0.8)]">
                {/* TYPE SECTION */}
                <div>
                  <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
                    Type
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-[11px] bg-neutral-100/90 p-1 dark:bg-neutral-900">
                    {(
                      [
                        { id: "all", label: "All", count: allScopeItems.length, Icon: LayoutGrid },
                        { id: "image", label: "Images", count: imageCount, Icon: ImageIcon },
                        { id: "video", label: "Videos", count: videoCount, Icon: Film },
                      ] as const
                    ).map(({ id, label, count, Icon }) => {
                      const active = mediaTypeFilter === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onMediaTypeFilterChange(id)}
                          className={`flex h-7 items-center justify-center gap-1 rounded-[8px] px-2 text-[12px] font-medium transition ${
                            active
                              ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                              : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                          }`}
                        >
                          <Icon className="h-3 w-3 shrink-0" />
                          <span>{label}</span>
                          <span className="text-[10.5px] opacity-60">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* TAGS SECTION */}
                <div className="mt-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
                      <Tag className="h-3 w-3" />
                      <span>Tags</span>
                    </span>
                    {selectedTags.length > 0 && (
                      <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                        {selectedTags.length} selected
                      </span>
                    )}
                  </div>

                  {tagCounts.length > 8 && (
                    <div className="relative mb-2">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-neutral-400" />
                      <input
                        type="text"
                        value={tagSearch}
                        onChange={(e) => setTagSearch(e.target.value)}
                        placeholder="Filter tags…"
                        className="h-7 w-full rounded-[9px] border border-neutral-200/80 bg-neutral-50 pl-7 pr-2.5 text-[12px] text-neutral-800 placeholder-neutral-400 outline-none focus:border-neutral-300 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:placeholder-neutral-500 dark:focus:border-neutral-700"
                      />
                    </div>
                  )}

                  {visibleTags.length > 0 ? (
                    <div className="nifty-scroll flex max-h-[168px] flex-wrap gap-1.5 overflow-y-auto pr-0.5">
                      {visibleTags.map(([tag, count]) => {
                        const active = selectedTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => onToggleTagFilter(tag)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                              active
                                ? "border-[#111113] bg-[#111113] text-white dark:border-white dark:bg-white dark:text-[#111113]"
                                : "border-neutral-200/85 bg-neutral-50/90 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:text-white"
                            }`}
                          >
                            {active && <Check className="h-2.5 w-2.5 stroke-[2.6]" />}
                            <span>#{tag}</span>
                            <span className="text-[10px] opacity-60">{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="py-3 text-center text-[12px] text-neutral-400 dark:text-neutral-500">
                      {tagCounts.length === 0 ? "No tags yet" : `No tags matching "${tagSearch}"`}
                    </p>
                  )}
                </div>

                {/* Footer summary + Reset */}
                <div className="mt-3.5 flex items-center justify-between border-t border-neutral-100 pt-2.5 text-[11.5px] dark:border-neutral-800/90">
                  <span className="text-neutral-500 dark:text-neutral-400">
                    {matchingCount} {matchingCount === 1 ? "match" : "matches"}
                  </span>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearFilters();
                        setTagSearch("");
                      }}
                      className="font-medium text-neutral-700 transition hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
                    >
                      Reset all
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Active Visual-Similar Chip (when exploring similar shots via EmbeddingGemma 2) */}
        {similarSourceItem && onClearSimilar && (
          <button
            type="button"
            onClick={onClearSimilar}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 text-[11.5px] font-medium text-amber-800 transition hover:bg-amber-500/18 dark:border-amber-400/30 dark:bg-amber-400/12 dark:text-amber-200"
          >
            <Sparkles className="h-3 w-3" />
            <span>Similar to {similarSourceItem.title || similarSourceItem.id.slice(0, 8)}</span>
            <X className="h-3 w-3 opacity-70" />
          </button>
        )}

        {/* Inline Active Filter Chips */}
        {mediaTypeFilter !== "all" && (
          <button
            type="button"
            onClick={() => onMediaTypeFilterChange("all")}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-neutral-200/90 bg-neutral-100/90 px-2.5 text-[11.5px] font-medium text-neutral-800 transition hover:bg-neutral-200/80 dark:border-neutral-800 dark:bg-neutral-800/90 dark:text-neutral-200 dark:hover:bg-neutral-700"
          >
            {mediaTypeFilter === "video" ? (
              <Film className="h-3 w-3 text-neutral-500 dark:text-neutral-400" />
            ) : (
              <ImageIcon className="h-3 w-3 text-neutral-500 dark:text-neutral-400" />
            )}
            <span>{mediaTypeFilter === "video" ? "Videos" : "Images"}</span>
            <X className="h-3 w-3 text-neutral-400" />
          </button>
        )}

        {selectedTags.map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => onToggleTagFilter(tag)}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-neutral-200/90 bg-neutral-100/90 px-2.5 text-[11.5px] font-medium text-neutral-800 transition hover:bg-neutral-200/80 dark:border-neutral-800 dark:bg-neutral-800/90 dark:text-neutral-200 dark:hover:bg-neutral-700"
          >
            <span>#{tag}</span>
            <X className="h-3 w-3 text-neutral-400" />
          </button>
        ))}

        {activeFilterCount > 1 && (
          <button
            type="button"
            onClick={onClearFilters}
            className="px-1.5 text-[11.5px] font-medium text-neutral-400 transition hover:text-neutral-800 dark:text-neutral-500 dark:hover:text-neutral-200"
          >
            Clear
          </button>
        )}
      </div>

      {/* Right: Grid Size Slider + Sort dropdown (all in line) */}
      {showSizeAndSort && (
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-neutral-400 dark:text-neutral-500">
            <LayoutGrid className="h-3.5 w-3.5" />
            <input
              type="range"
              min={1}
              max={5}
              step={1}
              value={cardScale}
              onChange={(e) => onCardScaleChange(Number(e.target.value))}
              aria-label="Grid card size"
              className="nifty-slider w-[88px]"
            />
            <Square className="h-3.5 w-3.5" />
          </div>

          <div className="relative flex items-center">
            <Clock className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-neutral-500" />
            <select
              value={sortOrder}
              onChange={(e) => onSortOrderChange(e.target.value as SortOrder)}
              className="h-8 appearance-none rounded-full border border-neutral-200/90 bg-white pl-8 pr-7 text-[12.5px] font-medium text-neutral-700 outline-none transition hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#141417] dark:text-neutral-300"
            >
              <option value="recent">Most recent</option>
              <option value="oldest">Oldest first</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-neutral-400" />
          </div>
        </div>
      )}
    </div>
  );
}
