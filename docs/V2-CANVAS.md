# Nifty — V2 Freeform Canvas Specification

This document captures the planned **V2 Canvas** mode inside Collections so the V1 data model, navigation, and UI chrome stay forward-compatible without rewrites.

## Vision

Every Collection supports two synchronized views accessible from the collection sub-header segmented control:

- **Grid (V1):** Clean, chrome-free masonry grid with adjustable column density and sort order.
- **Canvas (V2):** Infinite pan-and-zoom moodboard where the collection's screenshots live in free space — freely arranged, scaled, overlapped, grouped, and annotated.

## Data Model (Already Provisioned in V1 SQLite)

The `collection_items` join table is created in V1 with nullable canvas layout columns ready for V2:

```sql
CREATE TABLE collection_items (
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    item_id       TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    added_at      INTEGER NOT NULL,
    -- V2 Freeform Canvas coordinates (per collection, so the same screenshot
    -- can sit in different spots across multiple collections)
    canvas_x      REAL,
    canvas_y      REAL,
    canvas_scale  REAL DEFAULT 1.0,
    canvas_z      INTEGER DEFAULT 0,
    PRIMARY KEY (collection_id, item_id)
);
```

## Planned V2 Interactions

1. **Auto-layout on first open:** Any item in the collection whose `canvas_x` / `canvas_y` is `NULL` is automatically arranged in a tidy masonry cluster around the viewport center on first switch to Canvas mode.
2. **Navigation:**
   - Trackpad two-finger scroll to pan; pinch-to-zoom (or `⌘+` / `⌘-` / `Space + drag`).
   - Bottom-right zoom pill (`- | 100% | + | Fit all`).
   - Optional subtle dot-grid background that scales gracefully with zoom level.
3. **Manipulation:**
   - Drag items to reposition; corner handles to scale while preserving aspect ratio.
   - Click to bring to front (`canvas_z = max + 1`); double-click to open the V1 Item Detail View (blurred mesh gradient + AI inspector).
   - Marquee multi-select to move clusters together.
4. **Persistence:**
   - Debounced `update_canvas_layout(collection_id, updates[])` Tauri command writes coordinates directly back to SQLite `collection_items`.
5. **Future Canvas Extras (V2.1):**
   - Lightweight section frames / text labels to cluster references (e.g. "Hero Type", "Color Refs").
   - Color palette strip pinned alongside a cluster.
