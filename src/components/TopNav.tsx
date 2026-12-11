import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import {
  ArrowLeft,
  ClipboardPaste,
  FolderOpen,
  Globe,
  LayoutGrid,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Upload,
  X,
} from "lucide-react";
import type { Collection, TopTab } from "../types";

interface TopNavProps {
  activeTab: TopTab;
  activeCollection: Collection | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectTab: (tab: TopTab) => void;
  onBackFromCollection: () => void;
  onPasteScreenshot: () => void;
  onUploadFiles: () => void;
  onImportFromUrl: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  modelReady: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

export function TopNav({
  activeTab,
  activeCollection,
  searchQuery,
  onSearchChange,
  onSelectTab,
  onBackFromCollection,
  onPasteScreenshot,
  onUploadFiles,
  onImportFromUrl,
  isDark,
  onToggleTheme,
  onOpenSettings,
  modelReady,
  searchInputRef,
}: TopNavProps) {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const libraryBtnRef = useRef<HTMLButtonElement | null>(null);
  const collectionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const hasMountedRef = useRef(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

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
        ease: spring({ bounce: 0.2, duration: 420 }),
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
      className="relative z-30 flex h-[62px] shrink-0 select-none items-center justify-between px-5"
    >
      {/* Left: clears macOS Overlay traffic lights */}
      <div
        data-tauri-drag-region
        className="flex min-w-[210px] items-center gap-2.5 pl-[66px]"
      >
        {activeCollection ? (
          <button
            type="button"
            onClick={onBackFromCollection}
            className="group flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[14px] font-medium text-neutral-700 transition hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
            <span>Collections</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5" data-tauri-drag-region>
            {/* Minimal geometric Nifty mark */}
            <div className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#111113] shadow-xs dark:bg-white">
              <div className="relative flex h-3.5 w-3.5 items-center justify-center rounded-full border-[2px] border-white dark:border-[#111113]">
                <span className="absolute -right-[2px] -top-[2px] h-1.5 w-1.5 rounded-full bg-[#FF684A]" />
              </div>
            </div>
            <span className="text-[15px] font-semibold tracking-[-0.015em] text-neutral-900 dark:text-neutral-100">
              {activeTab === "library" ? "Library" : "Collections"}
            </span>
          </div>
        )}
      </div>

      {/* Center: Floating Pill Switcher matching reference screenshot */}
      <div className="pointer-events-auto flex items-center rounded-full border border-neutral-200/80 bg-white/95 p-1.5 shadow-[0_6px_24px_-6px_rgba(0,0,0,0.09)] backdrop-blur-md dark:border-neutral-800 dark:bg-[#17171A]/95 dark:shadow-[0_8px_28px_-6px_rgba(0,0,0,0.5)]">
        <button
          type="button"
          onClick={() => searchInputRef.current?.focus()}
          title="Search (⌘K)"
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Search className="h-[16px] w-[16px]" />
        </button>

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
            className={`relative z-10 flex h-9 items-center gap-2 rounded-full px-4 text-[13.5px] font-medium transition-colors duration-200 ${
              activeTab === "library"
                ? "text-white dark:text-[#111113]"
                : "text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
            }`}
          >
            <LayoutGrid className="h-[15px] w-[15px]" />
            <span>Library</span>
          </button>

          <button
            ref={collectionsBtnRef}
            type="button"
            onClick={() => onSelectTab("collections")}
            className={`relative z-10 flex h-9 items-center gap-2 rounded-full px-4 text-[13.5px] font-medium transition-colors duration-200 ${
              activeTab === "collections"
                ? "text-white dark:text-[#111113]"
                : "text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
            }`}
          >
            <FolderOpen className="h-[15px] w-[15px]" />
            <span>Collections</span>
          </button>
        </div>
      </div>

      {/* Right: + Add + Search pill + Theme toggle + Settings */}
      <div className="flex min-w-[270px] items-center justify-end gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setAddMenuOpen((v) => !v)}
            title="Add screenshots (⌘V or upload)"
            className="flex h-8 items-center gap-1 rounded-full border border-neutral-200/80 bg-white px-2.5 text-[12.5px] font-medium text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:text-white"
          >
            <Plus className={`h-3.5 w-3.5 transition-transform ${addMenuOpen ? "rotate-45" : ""}`} />
            <span>Add</span>
          </button>

          {addMenuOpen && (
            <>
              <div
                onClick={() => setAddMenuOpen(false)}
                className="fixed inset-0 z-30"
              />
              <div className="absolute right-0 top-10 z-40 w-[210px] overflow-hidden rounded-[14px] border border-neutral-200/90 bg-white/95 p-1.5 shadow-xl backdrop-blur-md dark:border-neutral-800 dark:bg-[#19191E]/95">
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onPasteScreenshot();
                  }}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <span className="flex items-center gap-2">
                    <ClipboardPaste className="h-3.5 w-3.5 text-neutral-500" />
                    <span>Paste Clipboard</span>
                  </span>
                  <kbd className="text-[10.5px] text-neutral-400">⌘V</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onUploadFiles();
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <Upload className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Upload Images / Video…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onImportFromUrl();
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-[12.5px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <Globe className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Import from Link…</span>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-neutral-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search"
            className="h-8 w-[158px] rounded-full border border-neutral-200/80 bg-neutral-100/75 pl-8 pr-11 text-[13px] text-neutral-900 placeholder-neutral-400 outline-none transition-all focus:w-[210px] focus:border-neutral-300 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder-neutral-500 dark:focus:border-neutral-700 dark:focus:bg-[#17171A]"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-neutral-300/70 text-neutral-700 hover:bg-neutral-400/70 dark:bg-neutral-700 dark:text-neutral-200"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2.5 rounded px-1 py-0.5 text-[10.5px] font-medium text-neutral-400 dark:text-neutral-500">
              ⌘K
            </kbd>
          )}
        </div>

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
          title="Settings & Local Gemma 4"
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
