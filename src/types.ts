export interface ColorSwatch {
  hex: string;
  name: string;
}

export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface Annotation {
  id: string;
  itemId: string;
  kind: "box" | "freehand" | string;
  points: AnnotationPoint[];
  comment: string;
  color: string;
  timestampMs: number | null;
  createdAt: number;
}

export interface Item {
  id: string;
  title: string;
  mediaType: "image" | "video" | string;
  durationMs: number | null;
  filePath: string;
  thumbPath: string;
  sourceUrl: string | null;
  width: number;
  height: number;
  description: string;
  notes: string;
  recreatePrompt: string;
  colors: ColorSwatch[];
  tags: string[];
  collectionIds: string[];
  annotations: Annotation[];
  aiStatus: "pending" | "analyzing" | "done" | "error" | "no_model" | string;
  aiError: string | null;
  isTrashed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface TasteEntry {
  id: string;
  collectionId: string;
  summary: string;
  palette: ColorSwatch[];
  itemCount: number;
  source: "ai" | "manual" | string;
  createdAt: number;
}

export interface Collection {
  id: string;
  name: string;
  itemCount: number;
  previewThumbs: string[];
  latestTaste: TasteEntry | null;
  tasteVersionCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  scopeKey: string;
  role: "user" | "assistant" | string;
  content: string;
  referencedItemIds: string[];
  createdAt: number;
}

export interface ChatReply {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  referencedItems: Item[];
}

export interface Settings {
  modelPath: string;
  litertBin: string;
  backend: "gpu" | "cpu" | string;
  modelReady: boolean;
  mcpBinaryPath: string;
}

export type TopTab = "library" | "collections";
export type LibraryScope = "all" | "unsorted" | "trash";
export type SortOrder = "recent" | "oldest";
export type CollectionViewMode = "grid" | "canvas";
