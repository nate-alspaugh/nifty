import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { animate, spring } from "animejs";
import {
  ChevronDown,
  ClipboardPaste,
  Clock,
  FolderOpen,
  Grid2x2,
  ImagePlus,
  Layers,
  LayoutGrid,
  Link2,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { CanvasV2Preview } from "./components/CanvasV2Preview";
import { ChatDrawer } from "./components/ChatDrawer";
import { CollectionCard, NewCollectionCard } from "./components/CollectionCard";
import { CollectionTasteBanner } from "./components/CollectionTasteBanner";
import { CreateCollectionModal } from "./components/CreateCollectionModal";
import { DetailModal } from "./components/DetailModal";
import { ImportUrlModal } from "./components/ImportUrlModal";
import { MasonryGrid } from "./components/MasonryGrid";
import { SettingsModal } from "./components/SettingsModal";
import { TopNav } from "./components/TopNav";
import { UpdateBanner } from "./components/UpdateBanner";
import { api, formatCollectionRef, formatItemRef } from "./lib/api";
import type {
  AnnotationPoint,
  Collection,
  CollectionViewMode,
  Item,
  LibraryScope,
  Settings,
  SortOrder,
  TasteEntry,
  TopTab,
} from "./types";

const MEDIA_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "bmp",
  "tiff",
  "tif",
  "mov",
  "mp4",
  "m4v",
  "webm",
  "mkv",
]);

function isMediaFilePath(path: string): boolean {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return false;
  return MEDIA_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TopTab>("library");
  const [scope, setScope] = useState<LibraryScope>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("recent");
  const [searchQuery, setSearchQuery] = useState("");
  const [cardScale, setCardScale] = useState<number>(3);

  const [items, setItems] = useState<Item[]>([]);
  const [allLibraryItems, setAllLibraryItems] = useState<Item[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [collectionViewMode, setCollectionViewMode] = useState<CollectionViewMode>("grid");
  const [syncingTasteCollectionIds, setSyncingTasteCollectionIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({
    modelPath: "",
    litertBin: "",
    backend: "gpu",
    modelReady: false,
    mcpBinaryPath: "",
  });

  const [showSettings, setShowSettings] = useState(false);
  const [showCreateCollection, setShowCreateCollection] = useState(false);
  const [showImportUrl, setShowImportUrl] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [renamingCollection, setRenamingCollection] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");

  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem("nifty-theme") === "dark";
  });

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const scopeUnderlineRef = useRef<HTMLDivElement | null>(null);
  const scopeBtnRefs = useRef<Record<LibraryScope, HTMLButtonElement | null>>({
    all: null,
    unsorted: null,
    trash: null,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
      localStorage.setItem("nifty-theme", "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem("nifty-theme", "light");
    }
  }, [isDark]);

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === activeCollectionId) ?? null,
    [collections, activeCollectionId],
  );

  const columnCount = Math.max(2, Math.min(6, 7 - cardScale));

  const loadCollections = useCallback(async () => {
    try {
      const list = await api.listCollections();
      setCollections(list);
    } catch (err) {
      console.error("Failed loading collections", err);
    }
  }, []);

  const loadAllLibraryItems = useCallback(async () => {
    try {
      const list = await api.listItems({ scope: "all", sort: "recent" });
      setAllLibraryItems(list);
    } catch (err) {
      console.error("Failed loading library catalog", err);
    }
  }, []);

  const loadItems = useCallback(async () => {
    try {
      const list = await api.listItems({
        scope,
        collectionId: activeCollectionId,
        search: searchQuery,
        sort: sortOrder,
      });
      setItems(list);
    } catch (err) {
      console.error("Failed loading items", err);
    }
  }, [scope, activeCollectionId, searchQuery, sortOrder]);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(console.error);
    loadCollections();
    loadAllLibraryItems();
  }, [loadCollections, loadAllLibraryItems]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  // Listen to live background Gemma 4 updates (items & collection taste)
  useEffect(() => {
    let unlistenItem: (() => void) | undefined;
    let unlistenTasteSync: (() => void) | undefined;
    let unlistenTasteDone: (() => void) | undefined;
    let unlistenProgress: (() => void) | undefined;

    listen<string>("nifty://import-progress", (event) => {
      showToast(event.payload);
    }).then((fn) => {
      unlistenProgress = fn;
    });

    listen<Item>("nifty://item-updated", (event) => {
      const updated = event.payload;
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setAllLibraryItems((prev) =>
        prev.map((it) => (it.id === updated.id ? updated : it)),
      );
    }).then((fn) => {
      unlistenItem = fn;
    });

    listen<string>("nifty://collection-taste-syncing", (event) => {
      const cid = event.payload;
      setSyncingTasteCollectionIds((prev) => {
        const next = new Set(prev);
        next.add(cid);
        return next;
      });
    }).then((fn) => {
      unlistenTasteSync = fn;
    });

    listen<TasteEntry>("nifty://collection-taste-updated", (event) => {
      const cid = event.payload.collectionId;
      setSyncingTasteCollectionIds((prev) => {
        const next = new Set(prev);
        next.delete(cid);
        return next;
      });
      loadCollections();
    }).then((fn) => {
      unlistenTasteDone = fn;
    });

    return () => {
      unlistenItem?.();
      unlistenTasteSync?.();
      unlistenTasteDone?.();
      unlistenProgress?.();
    };
  }, [loadCollections, showToast]);

  // Native Tauri drag-and-drop image import
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        const type = event.payload.type;
        if (type === "over" || type === "enter") {
          setIsDraggingFiles(true);
        } else if (type === "leave") {
          setIsDraggingFiles(false);
        } else if (type === "drop") {
          setIsDraggingFiles(false);
          const mediaPaths = event.payload.paths.filter(isMediaFilePath);
          if (mediaPaths.length === 0) {
            showToast("Drop PNG, JPG, WebP, GIF, MOV, MP4, or WebM files.");
            return;
          }
          const hasVideo = mediaPaths.some((p) =>
            /\.(mov|mp4|m4v|webm|mkv)$/i.test(p),
          );
          if (hasVideo) {
            showToast("Compressing screen recording…");
          }
          try {
            const added = await api.importImagePaths(mediaPaths, activeCollectionId);
            await Promise.all([loadItems(), loadAllLibraryItems(), loadCollections()]);
            showToast(
              added.length === 1
                ? settings.modelReady
                  ? `${added[0].mediaType === "video" ? "Clip" : "Screenshot"} added · Analyzing with Gemma 4…`
                  : `${added[0].mediaType === "video" ? "Clip" : "Screenshot"} added`
                : `${added.length} items added`,
            );
          } catch (err) {
            showToast(String(err));
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      unlisten?.();
    };
  }, [activeCollectionId, loadItems, loadAllLibraryItems, loadCollections, settings.modelReady, showToast]);

  // Animate scope underline with anime.js
  useLayoutEffect(() => {
    if (activeTab !== "library" || activeCollectionId) return;
    const btn = scopeBtnRefs.current[scope];
    const bar = scopeUnderlineRef.current;
    if (!btn || !bar) return;
    animate(bar, {
      translateX: btn.offsetLeft,
      width: btn.offsetWidth,
      ease: spring({ bounce: 0.16, duration: 340 }),
    });
  }, [scope, activeTab, activeCollectionId]);

  const handlePasteScreenshot = useCallback(async () => {
    try {
      const created = await api.pasteFromClipboard(activeCollectionId);
      if (created.length === 0) return;
      if (!activeCollectionId && scope === "trash") {
        setScope("all");
      }
      const createdIds = new Set(created.map((i) => i.id));
      const reversed = created.slice().reverse();
      setItems((prev) => [...reversed, ...prev.filter((i) => !createdIds.has(i.id))]);
      setAllLibraryItems((prev) => [
        ...reversed,
        ...prev.filter((i) => !createdIds.has(i.id)),
      ]);
      loadCollections();
      if (created.length === 1) {
        showToast(
          settings.modelReady
            ? "Pasted from clipboard · Analyzing with Gemma 4…"
            : "Pasted from clipboard",
        );
      } else {
        showToast(
          settings.modelReady
            ? `Pasted ${created.length} images · Analyzing with Gemma 4…`
            : `Pasted ${created.length} images`,
        );
      }
    } catch (err) {
      showToast(String(err));
    }
  }, [activeCollectionId, scope, loadCollections, settings.modelReady, showToast]);

  const handleUploadFiles = useCallback(async () => {
    try {
      const selected = await openFileDialog({
        multiple: true,
        filters: [
          {
            name: "Images & Screen Recordings",
            extensions: [
              "png",
              "jpg",
              "jpeg",
              "webp",
              "gif",
              "tiff",
              "bmp",
              "mov",
              "mp4",
              "m4v",
              "webm",
              "mkv",
            ],
          },
        ],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      if (paths.length === 0) return;

      if (paths.some((p) => /\.(mov|mp4|m4v|webm|mkv)$/i.test(p))) {
        showToast("Compressing screen recording…");
      }

      const added = await api.importImagePaths(paths, activeCollectionId);
      if (!activeCollectionId && scope === "trash") {
        setScope("all");
      }
      await Promise.all([loadItems(), loadAllLibraryItems(), loadCollections()]);
      showToast(
        added.length === 1
          ? settings.modelReady
            ? "Screenshot uploaded · Analyzing with Gemma 4…"
            : "Screenshot uploaded"
          : `${added.length} screenshots uploaded`,
      );
    } catch (err) {
      showToast(String(err));
    }
  }, [activeCollectionId, scope, loadItems, loadAllLibraryItems, loadCollections, settings.modelReady, showToast]);

  const handleImportFromUrl = useCallback(
    async (url: string) => {
      const created = await api.importFromUrl(url, activeCollectionId);
      if (created.length === 0) return;
      if (!activeCollectionId && scope === "trash") {
        setScope("all");
      }
      const createdIds = new Set(created.map((i) => i.id));
      const reversed = created.slice().reverse();
      setItems((prev) => [...reversed, ...prev.filter((i) => !createdIds.has(i.id))]);
      setAllLibraryItems((prev) => [
        ...reversed,
        ...prev.filter((i) => !createdIds.has(i.id)),
      ]);
      loadCollections();
      showToast(
        created.length === 1
          ? settings.modelReady
            ? "Imported from link · Analyzing with Gemma 4…"
            : "Imported from link"
          : `Imported ${created.length} items from link · Analyzing with Gemma 4…`,
      );
    },
    [activeCollectionId, scope, loadCollections, settings.modelReady, showToast],
  );

  // Global keyboard shortcuts: Cmd+V to paste, Cmd+K to search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "v" &&
        !inField &&
        !showSettings &&
        !showCreateCollection &&
        !showImportUrl
      ) {
        e.preventDefault();
        handlePasteScreenshot();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePasteScreenshot, showSettings, showCreateCollection, showImportUrl]);

  const handleSelectTab = (tab: TopTab) => {
    setActiveTab(tab);
    setActiveCollectionId(null);
    setCollectionViewMode("grid");
  };

  const handleOpenCollection = (col: Collection) => {
    setActiveTab("collections");
    setActiveCollectionId(col.id);
    setCollectionViewMode("grid");
    setRenamingCollection(false);
  };

  const handleCreateCollection = async (name: string) => {
    await api.createCollection(name);
    await loadCollections();
    showToast(`Created "${name}"`);
  };

  const handleDeleteCollection = async (col: Collection) => {
    await api.deleteCollection(col.id);
    if (activeCollectionId === col.id) {
      setActiveCollectionId(null);
    }
    await Promise.all([loadCollections(), loadItems()]);
    showToast(`Deleted "${col.name}"`);
  };

  const handleRenameCollectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCollection) return;
    const trimmed = renameDraft.trim();
    setRenamingCollection(false);
    if (!trimmed || trimmed === activeCollection.name) return;
    await api.renameCollection(activeCollection.id, trimmed);
    await loadCollections();
  };

  // Item mutations
  const syncItem = (updated: Item) => {
    setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    setAllLibraryItems((prev) =>
      prev.map((it) => (it.id === updated.id ? updated : it)),
    );
  };

  const handleAddTag = async (itemId: string, tag: string) => {
    const updated = await api.addTag(itemId, tag);
    syncItem(updated);
  };

  const handleRemoveTag = async (itemId: string, tag: string) => {
    const updated = await api.removeTag(itemId, tag);
    syncItem(updated);
  };

  const handleUpdateDescription = async (itemId: string, description: string) => {
    const updated = await api.updateDescription(itemId, description);
    syncItem(updated);
  };

  const handleUpdateNotes = async (itemId: string, notes: string) => {
    const updated = await api.updateNotes(itemId, notes);
    syncItem(updated);
  };

  const handleAddAnnotation = async (params: {
    itemId: string;
    kind: "box" | "freehand";
    points: AnnotationPoint[];
    comment: string;
    color: string;
    timestampMs: number | null;
  }) => {
    const updated = await api.addAnnotation(params);
    syncItem(updated);
    showToast(
      params.timestampMs != null ? "Timestamped highlight saved" : "Visual highlight saved",
    );
  };

  const handleCopyItem = useCallback(
    async (item: Item) => {
      try {
        await api.copyItemToClipboard(item.id);
        showToast(
          item.mediaType === "video"
            ? "Copied video file to clipboard"
            : "Copied image to clipboard",
        );
      } catch (err) {
        showToast(String(err));
      }
    },
    [showToast],
  );

  const handleDeleteAnnotation = async (annotationId: string) => {
    const updated = await api.deleteAnnotation(annotationId);
    syncItem(updated);
  };

  const handleToggleCollection = async (itemId: string, collectionId: string) => {
    const updated = await api.toggleItemCollection(itemId, collectionId);
    syncItem(updated);
    await loadCollections();
    if (activeCollectionId === collectionId && !updated.collectionIds.includes(collectionId)) {
      setItems((prev) => prev.filter((it) => it.id !== itemId));
      setSelectedItemId(null);
    }
  };

  const handleCreateCollectionForItem = async (itemId: string, name: string) => {
    const created = await api.createCollection(name);
    const updated = await api.toggleItemCollection(itemId, created.id);
    syncItem(updated);
    await loadCollections();
    showToast(`Added to "${created.name}"`);
  };

  const handleCopyItemRef = useCallback(
    async (item: Item) => {
      const refStr = formatItemRef(item.id);
      try {
        await navigator.clipboard.writeText(refStr);
        showToast(`Copied ${refStr}`);
      } catch {
        showToast(refStr);
      }
    },
    [showToast],
  );

  const handleCopyCollectionRef = useCallback(
    async (col: Collection) => {
      const refStr = formatCollectionRef(col.name, col.id);
      try {
        await navigator.clipboard.writeText(refStr);
        showToast(`Copied ${refStr}`);
      } catch {
        showToast(refStr);
      }
    },
    [showToast],
  );

  const handleReanalyze = async (itemId: string) => {
    try {
      const updated = await api.reanalyzeItem(itemId);
      syncItem(updated);
      showToast("Analyzing with local Gemma 4…");
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleTrashItem = async (item: Item) => {
    await api.trashItem(item.id);
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    setAllLibraryItems((prev) => prev.filter((it) => it.id !== item.id));
    if (selectedItemId === item.id) setSelectedItemId(null);
    await loadCollections();
    showToast("Moved to Trash");
  };

  const handleRestoreItem = async (item: Item) => {
    await api.restoreItem(item.id);
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    if (selectedItemId === item.id) setSelectedItemId(null);
    await Promise.all([loadCollections(), loadAllLibraryItems()]);
    showToast("Restored to Library");
  };

  const handleDeletePermanently = async (item: Item) => {
    await api.deleteItemPermanently(item.id);
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    setAllLibraryItems((prev) => prev.filter((it) => it.id !== item.id));
    if (selectedItemId === item.id) setSelectedItemId(null);
    await loadCollections();
    showToast("Deleted permanently");
  };

  const handleEmptyTrash = async () => {
    await api.emptyTrash();
    setItems([]);
    showToast("Trash emptied");
  };

  // Resolve selected item from current grid OR full library catalog (e.g. when opened from Chat!)
  const selectedIndex = useMemo(
    () => items.findIndex((i) => i.id === selectedItemId),
    [items, selectedItemId],
  );
  const selectedItem = useMemo(() => {
    if (selectedIndex >= 0) return items[selectedIndex];
    if (!selectedItemId) return null;
    return allLibraryItems.find((i) => i.id === selectedItemId) ?? null;
  }, [items, selectedIndex, selectedItemId, allLibraryItems]);

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-white text-neutral-900 dark:bg-[#0B0B0D] dark:text-neutral-100">
      {/* Top Floating Pill Navigation */}
      <TopNav
        activeTab={activeTab}
        activeCollection={activeCollection}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSelectTab={handleSelectTab}
        onBackFromCollection={() => {
          setActiveCollectionId(null);
          setCollectionViewMode("grid");
        }}
        onPasteScreenshot={handlePasteScreenshot}
        onUploadFiles={handleUploadFiles}
        onImportFromUrl={() => setShowImportUrl(true)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onOpenSettings={() => setShowSettings(true)}
        modelReady={settings.modelReady}
        searchInputRef={searchInputRef}
      />

      {/* MAIN SCROLLABLE CONTENT */}
      <main className="nifty-scroll flex flex-1 flex-col overflow-y-auto px-6 pb-24">
        {/* VIEW A: LIBRARY */}
        {activeTab === "library" && !activeCollection && (
          <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-neutral-100 pb-3 pt-2 dark:border-neutral-800/80">
              <div className="relative flex items-center gap-6">
                <div
                  ref={scopeUnderlineRef}
                  className="pointer-events-none absolute -bottom-[13px] left-0 h-[2px] rounded-full bg-[#111113] dark:bg-white"
                />
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "unsorted", label: "Unsorted" },
                    { id: "trash", label: "Trash" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      scopeBtnRefs.current[tab.id] = el;
                    }}
                    type="button"
                    onClick={() => setScope(tab.id)}
                    className={`flex items-center gap-1.5 text-[14.5px] font-medium transition-colors ${
                      scope === tab.id
                        ? "text-neutral-950 dark:text-white"
                        : "text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-300"
                    }`}
                  >
                    {tab.id === "all" && <Grid2x2 className="h-3.5 w-3.5" />}
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-4">
                {scope === "trash" && items.length > 0 && (
                  <button
                    type="button"
                    onClick={handleEmptyTrash}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 text-[12.5px] font-medium text-red-600 transition hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Empty Trash</span>
                  </button>
                )}

                <div className="flex items-center gap-2 text-neutral-400 dark:text-neutral-500">
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={cardScale}
                    onChange={(e) => setCardScale(Number(e.target.value))}
                    aria-label="Grid card size"
                    className="nifty-slider w-[88px]"
                  />
                  <Square className="h-3.5 w-3.5" />
                </div>

                <div className="relative flex items-center">
                  <Clock className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-neutral-500" />
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                    className="h-8 appearance-none rounded-full border border-neutral-200/90 bg-white pl-8 pr-7 text-[12.5px] font-medium text-neutral-700 outline-none transition hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#141417] dark:text-neutral-300"
                  >
                    <option value="recent">Most recent</option>
                    <option value="oldest">Oldest first</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-neutral-400" />
                </div>
              </div>
            </div>

            {scope === "all" && !searchQuery.trim() && (
              <section className="mb-6">
                <div className="nifty-scroll flex items-stretch gap-3.5 overflow-x-auto pb-1">
                  <NewCollectionCard
                    compact
                    onClick={() => setShowCreateCollection(true)}
                  />
                  {collections.slice(0, 6).map((col) => (
                    <CollectionCard
                      key={col.id}
                      collection={col}
                      compact
                      onOpen={handleOpenCollection}
                    />
                  ))}
                </div>
              </section>
            )}

            {items.length > 0 ? (
              <MasonryGrid
                items={items}
                columnCount={columnCount}
                isTrashView={scope === "trash"}
                onSelectItem={(item) => setSelectedItemId(item.id)}
                onCopyItem={handleCopyItem}
                onCopyItemRef={handleCopyItemRef}
                onTrashItem={handleTrashItem}
                onRestoreItem={handleRestoreItem}
                onDeletePermanently={handleDeletePermanently}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-20 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-neutral-200/90 bg-neutral-50 text-neutral-400 dark:border-neutral-800 dark:bg-neutral-900">
                  <ImagePlus className="h-6 w-6 stroke-[1.6]" />
                </div>
                <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-neutral-900 dark:text-neutral-100">
                  {searchQuery
                    ? `No matches for "${searchQuery}"`
                    : scope === "trash"
                      ? "Trash is empty"
                      : scope === "unsorted"
                        ? "Everything is organized"
                        : "Your inspiration board is ready"}
                </h2>
                <p className="mt-1.5 max-w-[360px] text-[13.5px] leading-relaxed text-neutral-400 dark:text-neutral-500">
                  {scope === "trash"
                    ? "Deleted screenshots will appear here until you empty the trash."
                    : "Press ⌘V anywhere to paste screenshots, drag images into this window, or upload from Finder."}
                </p>
                {scope !== "trash" && (
                  <div className="mt-5 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handlePasteScreenshot}
                      className="inline-flex h-9 items-center gap-2 rounded-full bg-[#111113] px-4 text-[13px] font-medium text-white transition hover:opacity-90 dark:bg-white dark:text-[#111113]"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      <span>Paste Screenshot</span>
                      <kbd className="rounded bg-white/15 px-1.5 py-0.5 text-[10.5px] dark:bg-black/15">
                        ⌘V
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={handleUploadFiles}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-neutral-200 px-4 text-[13px] font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* VIEW B: ALL COLLECTIONS PAGE */}
        {activeTab === "collections" && !activeCollection && (
          <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col pt-2">
            <div className="mb-5 flex items-center justify-between border-b border-neutral-100 pb-3 dark:border-neutral-800/80">
              <div className="flex items-center gap-2.5">
                <FolderOpen className="h-4 w-4 text-neutral-400" />
                <h1 className="text-[15px] font-semibold text-neutral-900 dark:text-white">
                  All Collections
                </h1>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[12px] font-medium text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                  {collections.length}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              <NewCollectionCard onClick={() => setShowCreateCollection(true)} />
              {collections.map((col) => (
                <CollectionCard
                  key={col.id}
                  collection={col}
                  onOpen={handleOpenCollection}
                  onDelete={handleDeleteCollection}
                />
              ))}
            </div>
          </div>
        )}

        {/* VIEW C: SINGLE COLLECTION DETAIL (Living Taste Brief + Grid | Canvas V2) */}
        {activeCollection && (
          <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col pt-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-neutral-100 pb-3 dark:border-neutral-800/80">
              <div className="flex items-center gap-3">
                {renamingCollection ? (
                  <form onSubmit={handleRenameCollectionSubmit}>
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={handleRenameCollectionSubmit}
                      autoFocus
                      className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-[16px] font-semibold text-neutral-900 outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    title="Click to rename"
                    onClick={() => {
                      setRenameDraft(activeCollection.name);
                      setRenamingCollection(true);
                    }}
                    className="text-[18px] font-semibold tracking-[-0.015em] text-neutral-900 transition hover:opacity-75 dark:text-white"
                  >
                    {activeCollection.name}
                  </button>
                )}
                <span className="text-[13px] text-neutral-400 dark:text-neutral-500">
                  {items.length} {items.length === 1 ? "save" : "saves"}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyCollectionRef(activeCollection)}
                  title={`Copy MCP reference (${formatCollectionRef(activeCollection.name, activeCollection.id)})`}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full border border-neutral-200/90 bg-neutral-50 px-2.5 text-[11.5px] font-medium text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
                >
                  <Link2 className="h-3 w-3" />
                  <span>Copy Ref</span>
                </button>
              </div>

              <div className="flex items-center gap-4">
                <div className="flex items-center rounded-full border border-neutral-200/90 bg-neutral-100/80 p-1 dark:border-neutral-800 dark:bg-neutral-900">
                  <button
                    type="button"
                    onClick={() => setCollectionViewMode("grid")}
                    className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition ${
                      collectionViewMode === "grid"
                        ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                        : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectionViewMode("canvas")}
                    className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition ${
                      collectionViewMode === "canvas"
                        ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                        : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Canvas</span>
                    <span className="rounded bg-neutral-200/90 px-1 py-0.2 text-[10px] font-semibold text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                      V2
                    </span>
                  </button>
                </div>

                {collectionViewMode === "grid" && (
                  <div className="flex items-center gap-2 text-neutral-400 dark:text-neutral-500">
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={cardScale}
                      onChange={(e) => setCardScale(Number(e.target.value))}
                      aria-label="Grid card size"
                      className="nifty-slider w-[80px]"
                    />
                    <Square className="h-3.5 w-3.5" />
                  </div>
                )}
              </div>
            </div>

            {/* Living Collection Taste Brief + Evolution Timeline */}
            <CollectionTasteBanner
              collection={activeCollection}
              itemCount={items.length}
              isSyncing={syncingTasteCollectionIds.has(activeCollection.id)}
              modelReady={settings.modelReady}
              onTasteChanged={loadCollections}
              onToast={showToast}
            />

            {collectionViewMode === "canvas" ? (
              <CanvasV2Preview
                collection={activeCollection}
                items={items}
                onSwitchToGrid={() => setCollectionViewMode("grid")}
              />
            ) : items.length > 0 ? (
              <MasonryGrid
                items={items}
                columnCount={columnCount}
                onSelectItem={(item) => setSelectedItemId(item.id)}
                onCopyItem={handleCopyItem}
                onCopyItemRef={handleCopyItemRef}
                onTrashItem={handleTrashItem}
                onRestoreItem={handleRestoreItem}
                onDeletePermanently={handleDeletePermanently}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                <p className="text-[15px] font-medium text-neutral-800 dark:text-neutral-200">
                  No screenshots in {activeCollection.name} yet
                </p>
                <p className="mt-1.5 text-[13px] text-neutral-400 dark:text-neutral-500">
                  Press ⌘V or drop files here to add straight to this collection.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePasteScreenshot}
                    className="inline-flex h-9 items-center gap-2 rounded-full bg-[#111113] px-4 text-[13px] font-medium text-white dark:bg-white dark:text-[#111113]"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <span>Paste (⌘V)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleUploadFiles}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-neutral-200 px-4 text-[13px] font-medium text-neutral-700 dark:border-neutral-800 dark:text-neutral-300"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* IN-APP AUTO-UPDATER NOTIFICATION PILL */}
      <UpdateBanner />

      {/* FLOATING BOTTOM-RIGHT CONTEXT-AWARE LOCAL GEMMA 4 CHAT */}
      <ChatDrawer
        activeCollection={activeCollection}
        allItems={allLibraryItems}
        modelReady={settings.modelReady}
        onOpenItem={(itemId) => setSelectedItemId(itemId)}
        onOpenSettings={() => setShowSettings(true)}
      />

      {/* DRAG & DROP OVERLAY */}
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-md dark:bg-black/75">
          <div className="rounded-[24px] border-2 border-dashed border-neutral-900/30 bg-white/90 px-12 py-10 text-center shadow-2xl dark:border-white/30 dark:bg-[#16161A]/90">
            <ImagePlus className="mx-auto mb-3 h-9 w-9 text-neutral-800 dark:text-white" />
            <div className="text-[17px] font-semibold text-neutral-900 dark:text-white">
              Drop screenshots to save
            </div>
            <div className="mt-1 text-[13px] text-neutral-500 dark:text-neutral-400">
              {activeCollection
                ? `Adding straight into "${activeCollection.name}"`
                : "Auto-tagged & color-analyzed automatically"}
            </div>
          </div>
        </div>
      )}

      {/* TOAST PILL */}
      {toast && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#111113] px-4 py-2 text-[13px] font-medium text-white shadow-[0_12px_32px_-8px_rgba(0,0,0,0.35)] dark:bg-white dark:text-[#111113]">
          {toast}
        </div>
      )}

      {/* DETAIL MODAL (with Visual Box/Draw Annotations & Personal Notes) */}
      {selectedItem && (
        <DetailModal
          item={selectedItem}
          collections={collections}
          modelReady={settings.modelReady}
          canPrev={selectedIndex > 0}
          canNext={selectedIndex >= 0 && selectedIndex < items.length - 1}
          onPrev={() => setSelectedItemId(items[selectedIndex - 1].id)}
          onNext={() => setSelectedItemId(items[selectedIndex + 1].id)}
          onClose={() => setSelectedItemId(null)}
          onAddTag={handleAddTag}
          onRemoveTag={handleRemoveTag}
          onTagClick={(tag) => setSearchQuery(tag)}
          onUpdateDescription={handleUpdateDescription}
          onUpdateNotes={handleUpdateNotes}
          onAddAnnotation={handleAddAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onCopyItem={handleCopyItem}
          onToggleCollection={handleToggleCollection}
          onCreateCollectionForItem={handleCreateCollectionForItem}
          onReanalyze={handleReanalyze}
          onOpenSettings={() => {
            setSelectedItemId(null);
            setShowSettings(true);
          }}
          onTrash={handleTrashItem}
          onRestore={handleRestoreItem}
          onDeletePermanently={handleDeletePermanently}
        />
      )}

      {/* SETTINGS MODAL */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSaved={(next) => setSettings(next)}
        />
      )}

      {/* CREATE COLLECTION MODAL */}
      {showCreateCollection && (
        <CreateCollectionModal
          onClose={() => setShowCreateCollection(false)}
          onCreate={handleCreateCollection}
        />
      )}

      {/* IMPORT FROM URL MODAL */}
      {showImportUrl && (
        <ImportUrlModal
          collectionName={activeCollection?.name}
          onClose={() => setShowImportUrl(false)}
          onImport={handleImportFromUrl}
        />
      )}
    </div>
  );
}
