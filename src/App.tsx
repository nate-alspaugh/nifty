import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import {
  ClipboardPaste,
  FolderOpen,
  ImagePlus,
  Layers,
  LayoutGrid,
  Link2,
  Upload,
} from "lucide-react";
import { BulkActionBar } from "./components/BulkActionBar";
import { CanvasV2Preview } from "./components/CanvasV2Preview";
import { CollectionCard, NewCollectionCard } from "./components/CollectionCard";
import { CollectionTasteBanner } from "./components/CollectionTasteBanner";
import { ConfirmDeleteModal } from "./components/ConfirmDeleteModal";
import { ContextTray } from "./components/ContextTray";
import { CreateCollectionModal } from "./components/CreateCollectionModal";
import { DetailModal } from "./components/DetailModal";
import { FloatingAddButton } from "./components/FloatingAddButton";
import { GridToolbar, type MediaTypeFilter } from "./components/GridToolbar";
import { ImportProgressBar, type ImportProgressState } from "./components/ImportProgressBar";
import { ImportUrlModal } from "./components/ImportUrlModal";
import { MasonryGrid } from "./components/MasonryGrid";
import { SettingsModal } from "./components/SettingsModal";
import { TopNav } from "./components/TopNav";
import { UpdateBanner } from "./components/UpdateBanner";
import { api, formatCollectionRef, formatContextRef, formatItemRef } from "./lib/api";
import type {
  AnnotationPoint,
  Collection,
  CollectionViewMode,
  ContextPack,
  EmbedStatus,
  ImportBatchDoneEvent,
  ImportBatchStartEvent,
  ImportBatchUpdateEvent,
  ImportGhostPreview,
  ImportItemAddedEvent,
  Item,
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
  const [sortOrder, setSortOrder] = useState<SortOrder>("recent");
  const [searchQuery, setSearchQuery] = useState("");
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>("all");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastSelectedIdRef = useRef<string | null>(null);
  const [pendingDeleteItems, setPendingDeleteItems] = useState<Item[]>([]);
  const [contextPack, setContextPack] = useState<ContextPack | null>(null);
  const [contextTrayOpen, setContextTrayOpen] = useState(false);
  const [importGhosts, setImportGhosts] = useState<ImportGhostPreview[]>([]);
  const [importProgress, setImportProgress] = useState<ImportProgressState | null>(null);
  const [justAddedIds, setJustAddedIds] = useState<Set<string>>(() => new Set());
  const importDoneTimerRef = useRef<number | null>(null);
  const [settings, setSettings] = useState<Settings>({
    modelPath: "",
    litertBin: "",
    backend: "gpu",
    modelReady: false,
    mcpBinaryPath: "",
  });
  const [embedStatus, setEmbedStatus] = useState<EmbedStatus | null>(null);
  const [semanticSearching, setSemanticSearching] = useState(false);
  const [similarSourceItem, setSimilarSourceItem] = useState<Item | null>(null);
  const searchNonceRef = useRef(0);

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

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (mediaTypeFilter === "video" && item.mediaType !== "video") return false;
      if (mediaTypeFilter === "image" && item.mediaType === "video") return false;
      if (selectedTags.length > 0) {
        const itemTagSet = new Set(item.tags.map((t) => t.toLowerCase()));
        for (const tag of selectedTags) {
          if (!itemTagSet.has(tag.toLowerCase())) return false;
        }
      }
      return true;
    });
  }, [items, mediaTypeFilter, selectedTags]);

  const hasActiveFilters = mediaTypeFilter !== "all" || selectedTags.length > 0;

  const handleToggleTagFilter = useCallback((tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }, []);

  const handleClearFilters = useCallback(() => {
    setMediaTypeFilter("all");
    setSelectedTags([]);
  }, []);

  useEffect(() => {
    setMediaTypeFilter("all");
    setSelectedTags([]);
    setSimilarSourceItem(null);
  }, [activeCollectionId, activeTab]);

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
    const nonce = ++searchNonceRef.current;
    const trimmed = searchQuery.trim();
    try {
      if (similarSourceItem) {
        setSemanticSearching(true);
        const list = await api.findSimilarItems({
          itemId: similarSourceItem.id,
          collectionId: activeCollectionId,
          limit: 24,
        });
        if (searchNonceRef.current === nonce) {
          setItems(list);
          setSemanticSearching(false);
        }
        return;
      }

      if (trimmed.length >= 2 && embedStatus?.ready && (embedStatus.indexedCount ?? 0) > 0) {
        setSemanticSearching(true);
        const list = await api.semanticSearchItems({
          scope: "all",
          collectionId: activeCollectionId,
          query: trimmed,
          sort: sortOrder,
        });
        if (searchNonceRef.current === nonce) {
          setItems(list);
          setSemanticSearching(false);
        }
        return;
      }

      setSemanticSearching(false);
      const list = await api.listItems({
        scope: "all",
        collectionId: activeCollectionId,
        search: trimmed,
        sort: sortOrder,
      });
      if (searchNonceRef.current === nonce) {
        setItems(list);
      }
    } catch (err) {
      if (searchNonceRef.current === nonce) {
        setSemanticSearching(false);
      }
      console.error("Failed loading items", err);
    }
  }, [activeCollectionId, searchQuery, sortOrder, similarSourceItem, embedStatus?.ready, embedStatus?.indexedCount]);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(console.error);
    api.getEmbedStatus().then(setEmbedStatus).catch(console.error);
    api.getActiveContextPack().then(setContextPack).catch(console.error);
    loadCollections();
    loadAllLibraryItems();
  }, [loadCollections, loadAllLibraryItems]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    // Debounce live semantic queries gently (200ms) so fast typing feels butter-smooth
    if (!similarSourceItem && trimmed.length >= 2 && embedStatus?.ready) {
      const t = window.setTimeout(() => {
        loadItems();
      }, 200);
      return () => window.clearTimeout(t);
    }
    loadItems();
  }, [loadItems, searchQuery, similarSourceItem, embedStatus?.ready]);

  // Clear bulk selection when navigating between views or changing search
  useEffect(() => {
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  }, [activeTab, activeCollectionId, searchQuery]);

  // Listen to live streaming import progress + background Gemma 4 updates
  useEffect(() => {
    let unlistenItem: (() => void) | undefined;
    let unlistenTasteSync: (() => void) | undefined;
    let unlistenTasteDone: (() => void) | undefined;
    let unlistenProgress: (() => void) | undefined;
    let unlistenBatchStart: (() => void) | undefined;
    let unlistenBatchUpdate: (() => void) | undefined;
    let unlistenItemAdded: (() => void) | undefined;
    let unlistenBatchDone: (() => void) | undefined;
    let unlistenEmbed: (() => void) | undefined;

    listen<string>("nifty://import-progress", (event) => {
      showToast(event.payload);
    }).then((fn) => {
      unlistenProgress = fn;
    });

    listen<ImportBatchStartEvent>("nifty://import-batch-start", (event) => {
      const p = event.payload;
      if (importDoneTimerRef.current) {
        window.clearTimeout(importDoneTimerRef.current);
        importDoneTimerRef.current = null;
      }
      setImportGhosts((prev) => [
        ...p.ghosts,
        ...prev.filter((g) => !g.slotId.startsWith(`${p.batchId}-`)),
      ]);
      setImportProgress({
        batchId: p.batchId,
        label: p.label,
        completed: 0,
        total: p.total,
        done: false,
      });
    }).then((fn) => {
      unlistenBatchStart = fn;
    });

    listen<ImportBatchUpdateEvent>("nifty://import-batch-update", (event) => {
      const p = event.payload;
      if (p.ghosts) {
        const nextGhosts = p.ghosts;
        setImportGhosts((prev) => [
          ...nextGhosts,
          ...prev.filter((g) => !g.slotId.startsWith(`${p.batchId}-`)),
        ]);
      }
      setImportProgress((prev) => ({
        batchId: p.batchId,
        label: p.label,
        completed: p.completed,
        total: p.total,
        done: prev?.batchId === p.batchId ? prev.done : false,
      }));
    }).then((fn) => {
      unlistenBatchUpdate = fn;
    });

    listen<ImportItemAddedEvent>("nifty://import-item-added", (event) => {
      const p = event.payload;
      if (p.slotId) {
        setImportGhosts((prev) => prev.filter((g) => g.slotId !== p.slotId));
      } else {
        setImportGhosts((prev) => {
          const idx = prev.findIndex((g) => g.slotId.startsWith(`${p.batchId}-`));
          if (idx < 0) return prev;
          return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
        });
      }

      setItems((prev) => [p.item, ...prev.filter((it) => it.id !== p.item.id)]);
      setAllLibraryItems((prev) => [p.item, ...prev.filter((it) => it.id !== p.item.id)]);
      setJustAddedIds((prev) => {
        const next = new Set(prev);
        next.add(p.item.id);
        return next;
      });
      window.setTimeout(() => {
        setJustAddedIds((prev) => {
          if (!prev.has(p.item.id)) return prev;
          const next = new Set(prev);
          next.delete(p.item.id);
          return next;
        });
      }, 750);

      setImportProgress((prev) =>
        prev && prev.batchId === p.batchId
          ? { ...prev, completed: p.completed, total: p.total }
          : prev,
      );
      loadCollections();
    }).then((fn) => {
      unlistenItemAdded = fn;
    });

    listen<ImportBatchDoneEvent>("nifty://import-batch-done", (event) => {
      const p = event.payload;
      setImportGhosts((prev) => prev.filter((g) => !g.slotId.startsWith(`${p.batchId}-`)));
      if (p.error || p.completed === 0) {
        setImportProgress((prev) => (prev?.batchId === p.batchId ? null : prev));
        return;
      }
      setImportProgress({
        batchId: p.batchId,
        label:
          p.completed === 1
            ? "Added 1 item"
            : `Added ${p.completed} items`,
        completed: p.completed,
        total: p.total,
        done: true,
      });
      if (importDoneTimerRef.current) window.clearTimeout(importDoneTimerRef.current);
      importDoneTimerRef.current = window.setTimeout(() => {
        setImportProgress((prev) => (prev?.batchId === p.batchId ? null : prev));
        importDoneTimerRef.current = null;
      }, 1700);
    }).then((fn) => {
      unlistenBatchDone = fn;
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

    listen<EmbedStatus>("nifty://embed-status", (event) => {
      setEmbedStatus(event.payload);
    }).then((fn) => {
      unlistenEmbed = fn;
    });

    return () => {
      unlistenItem?.();
      unlistenTasteSync?.();
      unlistenTasteDone?.();
      unlistenProgress?.();
      unlistenBatchStart?.();
      unlistenBatchUpdate?.();
      unlistenItemAdded?.();
      unlistenBatchDone?.();
      unlistenEmbed?.();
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
          try {
            await api.importImagePaths(mediaPaths, activeCollectionId);
            await loadCollections();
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
  }, [activeCollectionId, loadCollections, showToast]);

  const handlePasteScreenshot = useCallback(async () => {
    try {
      await api.pasteFromClipboard(activeCollectionId);
      loadCollections();
    } catch (err) {
      showToast(String(err));
    }
  }, [activeCollectionId, loadCollections, showToast]);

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

      await api.importImagePaths(paths, activeCollectionId);
      await loadCollections();
    } catch (err) {
      showToast(String(err));
    }
  }, [activeCollectionId, loadCollections, showToast]);

  const handleImportFromUrl = useCallback(
    async (url: string) => {
      await api.importFromUrl(url, activeCollectionId);
      loadCollections();
    },
    [activeCollectionId, loadCollections],
  );

  // Global keyboard shortcuts: Cmd+V to paste, Cmd+K to search, Cmd+A / Esc for bulk select
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      const modalOpen =
        showSettings ||
        showCreateCollection ||
        showImportUrl ||
        pendingDeleteItems.length > 0 ||
        Boolean(selectedItemId);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === "Escape" && !inField && !modalOpen && selectedIds.size > 0) {
        e.preventDefault();
        setSelectedIds(new Set());
        lastSelectedIdRef.current = null;
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "a" &&
        !inField &&
        !modalOpen &&
        filteredItems.length > 0 &&
        (activeTab === "library" || Boolean(activeCollectionId))
      ) {
        e.preventDefault();
        setSelectedIds(new Set(filteredItems.map((it) => it.id)));
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "v" &&
        !inField &&
        !modalOpen
      ) {
        e.preventDefault();
        handlePasteScreenshot();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handlePasteScreenshot,
    showSettings,
    showCreateCollection,
    showImportUrl,
    pendingDeleteItems.length,
    selectedItemId,
    selectedIds.size,
    filteredItems,
    activeTab,
    activeCollectionId,
  ]);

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

  const handleToggleSelect = useCallback(
    (item: Item, shiftKey: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastSelectedIdRef.current) {
          const anchorIdx = filteredItems.findIndex((i) => i.id === lastSelectedIdRef.current);
          const targetIdx = filteredItems.findIndex((i) => i.id === item.id);
          if (anchorIdx >= 0 && targetIdx >= 0) {
            const [lo, hi] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
            for (let i = lo; i <= hi; i++) {
              next.add(filteredItems[i].id);
            }
            return next;
          }
        }
        if (next.has(item.id)) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
        return next;
      });
      lastSelectedIdRef.current = item.id;
    },
    [filteredItems],
  );

  const handleBulkToggleCollection = async (
    collectionId: string,
    currentlyAllIn: boolean,
  ) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const colName = collections.find((c) => c.id === collectionId)?.name ?? "collection";
    if (currentlyAllIn) {
      await api.bulkRemoveFromCollection(ids, collectionId);
      await Promise.all([loadItems(), loadAllLibraryItems(), loadCollections()]);
      showToast(
        ids.length === 1
          ? `Removed 1 item from "${colName}"`
          : `Removed ${ids.length} items from "${colName}"`,
      );
    } else {
      await api.bulkAddToCollection(ids, collectionId);
      await Promise.all([loadItems(), loadAllLibraryItems(), loadCollections()]);
      showToast(
        ids.length === 1
          ? `Added 1 item to "${colName}"`
          : `Added ${ids.length} items to "${colName}"`,
      );
    }
  };

  const handleBulkCreateAndAddCollection = async (name: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const created = await api.createCollection(name);
    await api.bulkAddToCollection(ids, created.id);
    await Promise.all([loadItems(), loadAllLibraryItems(), loadCollections()]);
    showToast(
      ids.length === 1
        ? `Added 1 item to "${created.name}"`
        : `Added ${ids.length} items to "${created.name}"`,
    );
  };

  const handleBulkAddToContext = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const existing = contextPack?.itemIds ?? [];
    const merged = [...existing];
    for (const id of ids) {
      if (!merged.includes(id)) merged.push(id);
    }
    const saved = await api.saveContextPack({
      id: contextPack?.id ?? null,
      itemIds: merged,
      note: contextPack?.note ?? "",
    });
    setContextPack(saved);
    setContextTrayOpen(true);
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
    showToast(
      ids.length === 1
        ? "Staged 1 item in AI Context"
        : `Staged ${ids.length} items in AI Context`,
    );
  };

  const handleRemoveFromContext = async (itemId: string) => {
    if (!contextPack) return;
    const nextIds = contextPack.itemIds.filter((id) => id !== itemId);
    if (nextIds.length === 0) {
      await api.clearContextPack(contextPack.id);
      setContextPack(null);
      setContextTrayOpen(false);
      return;
    }
    const saved = await api.saveContextPack({
      id: contextPack.id,
      itemIds: nextIds,
      note: contextPack.note,
    });
    setContextPack(saved);
  };

  const handleUpdateContextNote = async (note: string) => {
    if (!contextPack || contextPack.itemIds.length === 0) return;
    const saved = await api.saveContextPack({
      id: contextPack.id,
      itemIds: contextPack.itemIds,
      note,
    });
    setContextPack(saved);
  };

  const handleClearContext = async () => {
    if (!contextPack) return;
    await api.clearContextPack(contextPack.id);
    setContextPack(null);
    setContextTrayOpen(false);
    showToast("Cleared AI Context Window");
  };

  const handleCopyContextLink = useCallback(async () => {
    if (!contextPack) return;
    const refStr = formatContextRef(contextPack.id);
    try {
      await navigator.clipboard.writeText(refStr);
      showToast(`Copied ${refStr}`);
    } catch {
      showToast(refStr);
    }
  }, [contextPack, showToast]);

  const handleBulkRemoveFromCollection = async () => {
    if (!activeCollection) return;
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await api.bulkRemoveFromCollection(ids, activeCollection.id);
    const removedSet = new Set(ids);
    setItems((prev) => prev.filter((it) => !removedSet.has(it.id)));
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
    await Promise.all([loadAllLibraryItems(), loadCollections()]);
    showToast(
      ids.length === 1
        ? `Removed 1 item from "${activeCollection.name}"`
        : `Removed ${ids.length} items from "${activeCollection.name}"`,
    );
  };

  const handleConfirmDelete = async () => {
    if (pendingDeleteItems.length === 0) return;
    const targets = pendingDeleteItems;
    const ids = targets.map((t) => t.id);
    const idSet = new Set(ids);
    if (ids.length === 1) {
      await api.deleteItemPermanently(ids[0]);
    } else {
      await api.bulkDeleteItemsPermanently(ids);
    }
    setPendingDeleteItems([]);
    setItems((prev) => prev.filter((it) => !idSet.has(it.id)));
    setAllLibraryItems((prev) => prev.filter((it) => !idSet.has(it.id)));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
    if (contextPack && contextPack.itemIds.some((id) => idSet.has(id))) {
      const remaining = contextPack.itemIds.filter((id) => !idSet.has(id));
      if (remaining.length === 0) {
        api.clearContextPack(contextPack.id).catch(console.error);
        setContextPack(null);
        setContextTrayOpen(false);
      } else {
        api
          .saveContextPack({ id: contextPack.id, itemIds: remaining, note: contextPack.note })
          .then(setContextPack)
          .catch(console.error);
      }
    }
    if (selectedItemId && idSet.has(selectedItemId)) setSelectedItemId(null);
    await loadCollections();
    showToast(ids.length === 1 ? "Deleted permanently" : `Deleted ${ids.length} items permanently`);
  };

  // Resolve selected items for BulkActionBar live checkmarks + Context Tray items
  const selectedItemsList = useMemo(
    () => items.filter((it) => selectedIds.has(it.id)),
    [items, selectedIds],
  );

  const contextItems = useMemo(() => {
    if (!contextPack || contextPack.itemIds.length === 0) return [];
    const byId = new Map<string, Item>();
    for (const it of allLibraryItems) byId.set(it.id, it);
    for (const it of items) byId.set(it.id, it);
    return contextPack.itemIds
      .map((id) => byId.get(id))
      .filter((it): it is Item => Boolean(it));
  }, [contextPack, allLibraryItems, items]);

  // Resolve selected item from current grid OR full library catalog (e.g. when opened from Chat!)
  const selectedIndex = useMemo(
    () => filteredItems.findIndex((i) => i.id === selectedItemId),
    [filteredItems, selectedItemId],
  );
  const selectedItem = useMemo(() => {
    if (selectedIndex >= 0) return filteredItems[selectedIndex];
    if (!selectedItemId) return null;
    return allLibraryItems.find((i) => i.id === selectedItemId) ?? null;
  }, [filteredItems, selectedIndex, selectedItemId, allLibraryItems]);

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-white text-neutral-900 dark:bg-[#0B0B0D] dark:text-neutral-100">
      {/* Top Minimal Window Bar (Library / Collections anchored left) */}
      <TopNav
        activeTab={activeTab}
        activeCollection={activeCollection}
        onSelectTab={handleSelectTab}
        onBackFromCollection={() => {
          setActiveCollectionId(null);
          setCollectionViewMode("grid");
        }}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onOpenSettings={() => setShowSettings(true)}
        modelReady={settings.modelReady}
      />

      {/* MAIN SCROLLABLE CONTENT */}
      <main className="nifty-scroll flex flex-1 flex-col overflow-y-auto px-6 pb-24">
        {/* VIEW A: LIBRARY */}
        {activeTab === "library" && !activeCollection && (
          <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col">
            <GridToolbar
              allScopeItems={items}
              matchingCount={filteredItems.length}
              searchQuery={searchQuery}
              onSearchChange={(q) => {
                setSimilarSourceItem(null);
                setSearchQuery(q);
              }}
              searchInputRef={searchInputRef}
              semanticActive={Boolean(embedStatus?.ready && embedStatus.indexedCount > 0)}
              semanticSearching={semanticSearching}
              similarSourceItem={similarSourceItem}
              onClearSimilar={() => setSimilarSourceItem(null)}
              mediaTypeFilter={mediaTypeFilter}
              onMediaTypeFilterChange={setMediaTypeFilter}
              selectedTags={selectedTags}
              onToggleTagFilter={handleToggleTagFilter}
              onClearFilters={handleClearFilters}
              cardScale={cardScale}
              onCardScaleChange={setCardScale}
              sortOrder={sortOrder}
              onSortOrderChange={setSortOrder}
            />

            {filteredItems.length > 0 || importGhosts.length > 0 ? (
              <MasonryGrid
                items={filteredItems}
                ghosts={importGhosts}
                justAddedIds={justAddedIds}
                selectedIds={selectedIds}
                columnCount={columnCount}
                onSelectItem={(item) => setSelectedItemId(item.id)}
                onToggleSelect={handleToggleSelect}
                onCopyItem={handleCopyItem}
                onCopyItemRef={handleCopyItemRef}
                onDeleteItem={(item) => setPendingDeleteItems([item])}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-20 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-neutral-200/90 bg-neutral-50 text-neutral-400 dark:border-neutral-800 dark:bg-neutral-900">
                  <ImagePlus className="h-6 w-6 stroke-[1.6]" />
                </div>
                <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-neutral-900 dark:text-neutral-100">
                  {searchQuery || hasActiveFilters
                    ? "No matching items"
                    : "Your inspiration board is ready"}
                </h2>
                <p className="mt-1.5 max-w-[360px] text-[13.5px] leading-relaxed text-neutral-400 dark:text-neutral-500">
                  {searchQuery || hasActiveFilters
                    ? "Try clearing a filter or broadening your search."
                    : "Press ⌘V anywhere to paste screenshots, drag images into this window, or upload from Finder."}
                </p>
                {searchQuery || hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      handleClearFilters();
                    }}
                    className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full border border-neutral-200 px-4 text-[13px] font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                  >
                    <span>Reset search & filters</span>
                  </button>
                ) : (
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

            {/* Unified Collection Grid Toolbar (Search · Filter · Size · Sort) */}
            {collectionViewMode === "grid" && (
              <GridToolbar
                allScopeItems={items}
                matchingCount={filteredItems.length}
                searchQuery={searchQuery}
                onSearchChange={(q) => {
                  setSimilarSourceItem(null);
                  setSearchQuery(q);
                }}
                searchInputRef={searchInputRef}
                semanticActive={Boolean(embedStatus?.ready && embedStatus.indexedCount > 0)}
                semanticSearching={semanticSearching}
                similarSourceItem={similarSourceItem}
                onClearSimilar={() => setSimilarSourceItem(null)}
                mediaTypeFilter={mediaTypeFilter}
                onMediaTypeFilterChange={setMediaTypeFilter}
                selectedTags={selectedTags}
                onToggleTagFilter={handleToggleTagFilter}
                onClearFilters={handleClearFilters}
                cardScale={cardScale}
                onCardScaleChange={setCardScale}
                sortOrder={sortOrder}
                onSortOrderChange={setSortOrder}
              />
            )}

            {collectionViewMode === "canvas" ? (
              <CanvasV2Preview
                collection={activeCollection}
                items={filteredItems}
                onSwitchToGrid={() => setCollectionViewMode("grid")}
              />
            ) : filteredItems.length > 0 || importGhosts.length > 0 ? (
              <MasonryGrid
                items={filteredItems}
                ghosts={importGhosts}
                justAddedIds={justAddedIds}
                selectedIds={selectedIds}
                columnCount={columnCount}
                onSelectItem={(item) => setSelectedItemId(item.id)}
                onToggleSelect={handleToggleSelect}
                onCopyItem={handleCopyItem}
                onCopyItemRef={handleCopyItemRef}
                onDeleteItem={(item) => setPendingDeleteItems([item])}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                <p className="text-[15px] font-medium text-neutral-800 dark:text-neutral-200">
                  {searchQuery || hasActiveFilters
                    ? `No matching items in ${activeCollection.name}`
                    : `No screenshots in ${activeCollection.name} yet`}
                </p>
                <p className="mt-1.5 text-[13px] text-neutral-400 dark:text-neutral-500">
                  {searchQuery || hasActiveFilters
                    ? "Try clearing a filter or broadening your search."
                    : "Press ⌘V or drop files here to add straight to this collection."}
                </p>
                {searchQuery || hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      handleClearFilters();
                    }}
                    className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full border border-neutral-200 px-4 text-[13px] font-medium text-neutral-700 dark:border-neutral-800 dark:text-neutral-300"
                  >
                    <span>Reset search & filters</span>
                  </button>
                ) : (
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
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* IN-APP AUTO-UPDATER NOTIFICATION PILL */}
      <UpdateBanner />

      {/* STREAMING IMPORT PROGRESS BAR */}
      {importProgress && (
        <ImportProgressBar
          progress={importProgress}
          hasBulkBar={true}
        />
      )}

      {/* FLOATING BULK ACTION BAR (replaces bottom-center + while multi-selecting) */}
      {selectedIds.size > 0 ? (
        <BulkActionBar
          selectedItems={selectedItemsList}
          totalCount={filteredItems.length}
          collections={collections}
          activeCollection={activeCollection}
          onSelectAll={() => setSelectedIds(new Set(filteredItems.map((it) => it.id)))}
          onClearSelection={() => {
            setSelectedIds(new Set());
            lastSelectedIdRef.current = null;
          }}
          onToggleCollection={handleBulkToggleCollection}
          onCreateAndAddCollection={handleBulkCreateAndAddCollection}
          onRemoveFromCollection={handleBulkRemoveFromCollection}
          onAddToContext={handleBulkAddToContext}
          onRequestDelete={() => {
            if (selectedItemsList.length > 0) setPendingDeleteItems(selectedItemsList);
          }}
        />
      ) : (
        <FloatingAddButton
          onPasteScreenshot={handlePasteScreenshot}
          onUploadFiles={handleUploadFiles}
          onImportFromUrl={() => setShowImportUrl(true)}
          activeCollectionName={activeCollection?.name}
        />
      )}

      {/* FLOATING BOTTOM-LEFT AI CONTEXT WINDOW TRAY */}
      {contextPack && contextItems.length > 0 && (
        <ContextTray
          pack={contextPack}
          items={contextItems}
          open={contextTrayOpen}
          onToggleOpen={setContextTrayOpen}
          onRemoveItem={handleRemoveFromContext}
          onUpdateNote={handleUpdateContextNote}
          onClear={handleClearContext}
          onCopyLink={handleCopyContextLink}
          onOpenItem={(itemId) => setSelectedItemId(itemId)}
        />
      )}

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
        <div
          style={{
            bottom: importProgress ? 140 : 84,
          }}
          className="pointer-events-none fixed left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#111113] px-4 py-2 text-[13px] font-medium text-white shadow-[0_12px_32px_-8px_rgba(0,0,0,0.35)] transition-[bottom] duration-200 dark:bg-white dark:text-[#111113]"
        >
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
          canNext={selectedIndex >= 0 && selectedIndex < filteredItems.length - 1}
          onPrev={() => setSelectedItemId(filteredItems[selectedIndex - 1].id)}
          onNext={() => setSelectedItemId(filteredItems[selectedIndex + 1].id)}
          onClose={() => setSelectedItemId(null)}
          onAddTag={handleAddTag}
          onRemoveTag={handleRemoveTag}
          onTagClick={(tag) => {
            setSelectedTags((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
            setSelectedItemId(null);
          }}
          onUpdateDescription={handleUpdateDescription}
          onUpdateNotes={handleUpdateNotes}
          onAddAnnotation={handleAddAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onCopyItem={handleCopyItem}
          onToggleCollection={handleToggleCollection}
          onCreateCollectionForItem={handleCreateCollectionForItem}
          onReanalyze={handleReanalyze}
          onFindSimilar={
            embedStatus?.ready
              ? (target) => {
                  setSelectedItemId(null);
                  setSearchQuery("");
                  setSimilarSourceItem(target);
                }
              : undefined
          }
          onOpenSettings={() => {
            setSelectedItemId(null);
            setShowSettings(true);
          }}
          onDelete={(item) => setPendingDeleteItems([item])}
        />
      )}

      {/* CONFIRM PERMANENT DELETE MODAL (Single or Bulk) */}
      {pendingDeleteItems.length > 0 && (
        <ConfirmDeleteModal
          items={pendingDeleteItems}
          onCancel={() => setPendingDeleteItems([])}
          onConfirm={handleConfirmDelete}
        />
      )}

      {/* SETTINGS MODAL */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          embedStatus={embedStatus}
          onReindexEmbeddings={async (forceAll) => {
            try {
              const next = await api.reindexEmbeddings(forceAll);
              setEmbedStatus(next);
              showToast(forceAll ? "Re-indexing library with EmbeddingGemma 2…" : "Indexing library with EmbeddingGemma 2…");
            } catch (err) {
              showToast(String(err));
            }
          }}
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
