import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  AnnotationPoint,
  ChatMessage,
  ChatReply,
  Collection,
  ContextPack,
  EmbedStatus,
  Item,
  LibraryScope,
  Settings,
  SortOrder,
  TasteEntry,
} from "../types";

export function mediaUrl(path: string): string {
  if (!path) return "";
  return convertFileSrc(path);
}

export function formatItemRef(id: string): string {
  return `nifty://item/${id.slice(0, 8)}`;
}

export function formatCollectionRef(name: string, id: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `nifty://collection/${slug || id.slice(0, 8)}`;
}

export function formatContextRef(id: string): string {
  return `nifty://context/${id}`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return "0:00";
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatTimestamp(ms: number | null | undefined): string {
  if (ms == null || ms < 0) return "0:00.0";
  const tenths = Math.round(ms / 100);
  const mins = Math.floor(tenths / 600);
  const secs = Math.floor((tenths % 600) / 10);
  const frac = tenths % 10;
  return `${mins}:${secs.toString().padStart(2, "0")}.${frac}`;
}

export const api = {
  listItems: (params: {
    scope?: LibraryScope;
    collectionId?: string | null;
    search?: string;
    sort?: SortOrder;
  }) =>
    invoke<Item[]>("list_items", {
      scope: params.scope ?? "all",
      collectionId: params.collectionId ?? null,
      search: params.search ?? null,
      sort: params.sort ?? "recent",
    }),

  semanticSearchItems: (params: {
    scope?: LibraryScope;
    collectionId?: string | null;
    query: string;
    sort?: SortOrder;
  }) =>
    invoke<Item[]>("semantic_search_items", {
      scope: params.scope ?? "all",
      collectionId: params.collectionId ?? null,
      query: params.query,
      sort: params.sort ?? "recent",
    }),

  findSimilarItems: (params: {
    itemId: string;
    collectionId?: string | null;
    limit?: number;
  }) =>
    invoke<Item[]>("find_similar_items", {
      itemId: params.itemId,
      collectionId: params.collectionId ?? null,
      limit: params.limit ?? 16,
    }),

  getEmbedStatus: () => invoke<EmbedStatus>("get_embed_status"),

  reindexEmbeddings: (forceAll = false) =>
    invoke<EmbedStatus>("reindex_embeddings", { forceAll }),

  getItem: (itemId: string) => invoke<Item | null>("get_item", { itemId }),

  pasteFromClipboard: (collectionId?: string | null) =>
    invoke<Item[]>("paste_from_clipboard", { collectionId: collectionId ?? null }),

  importFromUrl: (url: string, collectionId?: string | null) =>
    invoke<Item[]>("import_from_url", {
      url,
      collectionId: collectionId ?? null,
    }),

  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

  importImageBytes: (bytes: number[], title?: string, collectionId?: string | null) =>
    invoke<Item>("import_image_bytes", {
      bytes,
      title: title ?? null,
      collectionId: collectionId ?? null,
    }),

  importImagePaths: (paths: string[], collectionId?: string | null) =>
    invoke<Item[]>("import_image_paths", {
      paths,
      collectionId: collectionId ?? null,
    }),

  copyItemToClipboard: (itemId: string) =>
    invoke<void>("copy_item_to_clipboard", { itemId }),

  reanalyzeItem: (itemId: string) => invoke<Item>("reanalyze_item", { itemId }),

  addTag: (itemId: string, tag: string) => invoke<Item>("add_tag", { itemId, tag }),

  removeTag: (itemId: string, tag: string) => invoke<Item>("remove_tag", { itemId, tag }),

  updateDescription: (itemId: string, description: string) =>
    invoke<Item>("update_description", { itemId, description }),

  updateNotes: (itemId: string, notes: string) =>
    invoke<Item>("update_notes", { itemId, notes }),

  addAnnotation: (params: {
    itemId: string;
    kind: "box" | "freehand";
    points: AnnotationPoint[];
    comment: string;
    color?: string;
    timestampMs?: number | null;
  }) =>
    invoke<Item>("add_annotation", {
      itemId: params.itemId,
      kind: params.kind,
      points: params.points,
      comment: params.comment,
      color: params.color ?? "#FF5A36",
      timestampMs: params.timestampMs ?? null,
    }),

  updateAnnotationComment: (annotationId: string, comment: string) =>
    invoke<Item>("update_annotation_comment", { annotationId, comment }),

  deleteAnnotation: (annotationId: string) =>
    invoke<Item>("delete_annotation", { annotationId }),

  trashItem: (itemId: string) => invoke<void>("trash_item", { itemId }),

  restoreItem: (itemId: string) => invoke<void>("restore_item", { itemId }),

  deleteItemPermanently: (itemId: string) =>
    invoke<void>("delete_item_permanently", { itemId }),

  bulkDeleteItemsPermanently: (itemIds: string[]) =>
    invoke<number>("bulk_delete_items_permanently", { itemIds }),

  emptyTrash: () => invoke<void>("empty_trash"),

  listCollections: () => invoke<Collection[]>("list_collections"),

  createCollection: (name: string) => invoke<Collection>("create_collection", { name }),

  renameCollection: (id: string, name: string) =>
    invoke<void>("rename_collection", { id, name }),

  deleteCollection: (id: string) => invoke<void>("delete_collection", { id }),

  toggleItemCollection: (itemId: string, collectionId: string) =>
    invoke<Item>("toggle_item_collection", { itemId, collectionId }),

  bulkAddToCollection: (itemIds: string[], collectionId: string) =>
    invoke<number>("bulk_add_to_collection", { itemIds, collectionId }),

  bulkRemoveFromCollection: (itemIds: string[], collectionId: string) =>
    invoke<number>("bulk_remove_from_collection", { itemIds, collectionId }),

  // Curated AI Context Packs
  saveContextPack: (params: { id?: string | null; itemIds: string[]; note: string }) =>
    invoke<ContextPack>("save_context_pack", {
      id: params.id ?? null,
      itemIds: params.itemIds,
      note: params.note,
    }),

  getActiveContextPack: () => invoke<ContextPack | null>("get_active_context_pack"),

  clearContextPack: (id: string) => invoke<void>("clear_context_pack", { id }),

  // Collection Taste & Timeline
  listTasteHistory: (collectionId: string) =>
    invoke<TasteEntry[]>("list_taste_history", { collectionId }),

  saveManualTaste: (collectionId: string, summary: string) =>
    invoke<TasteEntry>("save_manual_taste", { collectionId, summary }),

  restoreTasteVersion: (collectionId: string, entryId: string) =>
    invoke<TasteEntry>("restore_taste_version", { collectionId, entryId }),

  refreshCollectionTaste: (collectionId: string) =>
    invoke<TasteEntry>("refresh_collection_taste", { collectionId }),

  // Context-Aware Local Gemma 4 Chat
  listChatMessages: (scopeKey: string) =>
    invoke<ChatMessage[]>("list_chat_messages", { scopeKey }),

  clearChatMessages: (scopeKey: string) =>
    invoke<void>("clear_chat_messages", { scopeKey }),

  sendChatMessage: (params: {
    scopeType: "library" | "collection";
    collectionId?: string | null;
    message: string;
  }) =>
    invoke<ChatReply>("send_chat_message", {
      scopeType: params.scopeType,
      collectionId: params.collectionId ?? null,
      message: params.message,
    }),

  // Settings
  getSettings: () => invoke<Settings>("get_settings"),

  saveSettings: (params: {
    modelPath?: string;
    litertBin?: string;
    backend?: string;
  }) =>
    invoke<Settings>("save_settings", {
      modelPath: params.modelPath ?? null,
      litertBin: params.litertBin ?? null,
      backend: params.backend ?? null,
    }),

  testLocalGemma: (params?: {
    modelPathOverride?: string;
    litertBinOverride?: string;
    backendOverride?: string;
  }) =>
    invoke<string>("test_local_gemma", {
      modelPathOverride: params?.modelPathOverride ?? null,
      litertBinOverride: params?.litertBinOverride ?? null,
      backendOverride: params?.backendOverride ?? null,
    }),
};
