import { useEffect, useLayoutEffect, useRef } from "react";
import { animate, spring } from "animejs";
import {
  ArrowLeft,
  FolderOpen,
  LayoutGrid,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import type { Collection, TopTab } from "../types";

interface TopNavProps {
  activeTab: TopTab;
  activeCollection: Collection | null;
  onSelectTab: (tab: TopTab) => void;
  onBackFromCollection: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  modelReady: boolean;
}

export function TopNav({
  activeTab,
  activeCollection,
  onSelectTab,
  onBackFromCollection,
  isDark,
  onToggleTheme,
  onOpenSettings,
  modelReady,
}: TopNavProps) {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const libraryBtnRef = useRef<HTMLButtonElement | null>(null);
  const collectionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const hasMountedRef = useRef(false);

  const syncPill = (immediate: boolean) => {
    const targetBtn =
      activeTab === "library" ? libraryBtnRef.current : collectionsBtnRef.current;
    const pill = pillRef.current;
    if (!targetBtn || !pill) return;

    const x = targetBtn.offsetLeft;
    const width = targetBtn.offsetWidth;

    if (immediate) {
      pill.style.transform = `translateX(${x}px)`;
      pill.style.width = `${width}px`;
    } else {
      animate(pill, {
        translateX: x,
        width,
        ease: spring({ bounce: 0.2, duration: 400 }),
      });
    }
  };

  useLayoutEffect(() => {
    syncPill(!hasMountedRef.current);
    hasMountedRef.current = true;
  }, [activeTab]);

  useEffect(() => {
    const onResize = () => syncPill(true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [activeTab]);

  return (
    <header
      data-tauri-drag-region
      className="relative z-30 grid h-[58px] shrink-0 select-none grid-cols-3 items-center px-5"
    >
      {/* Left: clears macOS Overlay traffic lights (quiet back button only inside a collection) */}
      <div data-tauri-drag-region className="flex items-center pl-[68px]">
        {activeCollection && (
          <button
            type="button"
            onClick={onBackFromCollection}
            title="Back to Collections"
            aria-label="Back to Collections"
            className="group flex h-8 w-8 items-center justify-center rounded-full border border-neutral-200/80 bg-white/90 text-neutral-600 transition hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-950 dark:border-neutral-800 dark:bg-[#17171A]/90 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
          </button>
        )}
      </div>

      {/* Center: Centered Library / Collections Pill Switcher */}
      <div data-tauri-drag-region className="flex items-center justify-center">
        <div className="pointer-events-auto flex items-center rounded-full border border-neutral-200/80 bg-white/95 p-1 shadow-[0_4px_18px_-6px_rgba(0,0,0,0.08)] backdrop-blur-md dark:border-neutral-800 dark:bg-[#17171A]/95 dark:shadow-[0_6px_22px_-6px_rgba(0,0,0,0.48)]">
          <div className="relative flex items-center">
            {/* Anime.js sliding active pill */}
            <div
              ref={pillRef}
              className="pointer-events-none absolute bottom-0 left-0 top-0 rounded-full bg-[#111113] shadow-xs dark:bg-white"
            />

            <button
              ref={libraryBtnRef}
              type="button"
              onClick={() => onSelectTab("library")}
              className={`relative z-10 flex h-[30px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200 ${
                activeTab === "library"
                  ? "text-white dark:text-[#111113]"
                  : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Library</span>
            </button>

            <button
              ref={collectionsBtnRef}
              type="button"
              onClick={() => onSelectTab("collections")}
              className={`relative z-10 flex h-[30px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200 ${
                activeTab === "collections"
                  ? "text-white dark:text-[#111113]"
                  : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Collections</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right: global app controls only (Theme + Settings) */}
      <div data-tauri-drag-region className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onToggleTheme}
          title={isDark ? "Switch to light mode" : "Switch to dark mode"}
          className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          {isDark ? <Sun className="h-[16px] w-[16px]" /> : <Moon className="h-[16px] w-[16px]" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings & Local AI"
          className="relative flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Settings className="h-[16px] w-[16px]" />
          {!modelReady && (
            <span
              title="Configure local Gemma 4 model path"
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-[#0b0b0d]"
            />
          )}
        </button>
      </div>
    </header>
  );
}
