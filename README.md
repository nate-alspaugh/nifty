<div align="center">

# Nifty

**Local-first visual taste engine for macOS, powered by Rust, on-device Gemma 4, EmbeddingGemma 2, and MCP.**

Capture screenshots, screen recordings, and social posts in one keystroke. Search by pure visual vibe across pixels and notes, circle exact UI details, track how your taste evolves over time, and pipe grounded visual context straight into your AI coding agents.

[![Download for macOS](https://img.shields.io/badge/Download-macOS%20(Apple%20Silicon)-111113?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/nate-alspaugh/nifty/releases/latest/download/Nifty-macOS.dmg)
[![Rust + Tauri v2](https://img.shields.io/badge/Rust-Tauri%20v2-EE2E13?style=for-the-badge&logo=rust&logoColor=white)](#architecture)
[![MCP Server](https://img.shields.io/badge/MCP-Stdio%20Server-1F2937?style=for-the-badge)](#mcp-visual-taste-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-4B5563?style=for-the-badge)](./LICENSE)

<br />

<img src="./docs/assets/nifty-library.png" alt="Nifty macOS Library: Masonry Grid, Visual Search, and Curated Collections" width="100%" />

</div>

---

## Why Nifty Exists

Designers and builders constantly collect visual inspiration across screenshots, screen recordings, and X posts, then hit a wall the moment they try to translate that taste into shipped code with an AI agent. Dropping a single screenshot into a prompt lacks context, describing aesthetics in text loses fidelity, and cloud moodboard tools sit disconnected from your IDE.

**Nifty turns raw visual curation into structured, evolving context for AI engineering:**
- **Multimodal visual search (`EmbeddingGemma 2`):** Search your library by visual vibe (e.g. *"frosted glass card with warm orange glow"*) or jump straight to visually similar shots — runs Google's open 440M text+vision **EmbeddingGemma 2** locally on Apple Silicon MPS (`bfloat16`) and blends 768-d cosine similarity with keyword hits in pure Rust.
- **Zero-friction capture + progressive feedback:** Centered floating `+` action button, `⌘V` multi-image paste, drag & drop, FFmpeg-compressed screen recordings, and X/web URL ingestion with instant blurred ghost shimmer cards and a live streaming import progress bar.
- **Inline filtering & Curated AI Context Window:** Filter instantly by media type (Images / Videos) and multi-select tags right alongside search and grid sizing; multi-select shots into the floating **AI Context Window** (`nifty://context/<id>`), where `nifty-mcp` stitches full sets on the fly in Rust into a crisp masonry contact sheet.
- **Visual grounding (`Box` & `Draw`):** Circle or box exact elements on images or paused video frames, attach critiques, and burn those numbered callouts directly onto the pixels returned over MCP.
- **Longitudinal taste memory:** Every collection synthesizes a living **Taste Brief** on-device with **Gemma 4** and records a versioned **Taste Evolution Timeline** (`v1 → v2 → v3`) as your direction sharpens over days or weeks.
- **100% local & private:** Rust core + WAL SQLite + on-device Gemma 4 E2B + EmbeddingGemma 2 + standalone `nifty-mcp` stdio server. Zero cloud API keys, zero telemetry.

---

## Visual Grounding: Circling & Highlighting Exact Details

When you save a full landing page or UI screenshot, you rarely love *everything* in the frame. You might love one button finish, one typographic scale jump, or one easing curve at `00:02.4` of a screen recording.

<p align="center">
  <img src="./docs/assets/nifty-highlights.png" alt="Nifty Detail View: Freehand circle and box highlights with designer notes, true pixel swatches, and dynamic mesh backdrop" width="100%" />
</p>

- **Freehand Circles & Bounding Boxes:** Switch between `Pan`, `Box`, and `Draw` right below the canvas to circle or frame any UI element and attach a numbered note (`#1`, `#2`). On screen recordings, pause at any millisecond to pin frame-specific motion notes (`timestamp_ms`).
- **Burned-In MCP Image Grounding:** Passing normalized coordinates (`0.22, 0.42`) in raw JSON forces downstream coding agents to guess where a callout lands. Instead, [`nifty-mcp`](./src-tauri/src/bin/nifty_mcp.rs) renders your numbered highlight strokes directly onto the exported image bytes (and extracts exact paused video frames or multi-frame storyboards via [`media.rs`](./src-tauri/src/media.rs)) before returning them as MCP image blocks alongside the matching text comments.
- **Pixel-Sharp Zoom on Tall Web Captures:** Full-page web captures (e.g. `2400 × 15927`) blur under GPU-rasterized CSS `transform: scale()`. [`AnnotatableImage.tsx`](./src/components/AnnotatableImage.tsx) sizes the image at real target pixels and uses `translate3d` strictly for smooth panning, keeping annotations razor-sharp at 500%+ zoom.

---

## Taste Development & Evolution Over Time

Most AI workflows treat "design direction" as a static, one-shot prompt (*"make it minimal and dark"*). In practice, **taste is longitudinal**: you start a collection with two rough references, save five more over a week, circle details that resonate, edit out clichés you want to avoid, and converge on an unmistakable visual language.

Nifty models taste as a **versioned, inspectable, human-in-the-loop memory**:

<p align="center">
  <img src="./docs/assets/nifty-taste-brief.png" alt="Nifty Collection View with Living Taste Brief Banner and Curated Masonry Grid" width="100%" />
</p>

<p align="center">
  <img src="./docs/assets/nifty-taste-evolution.png" alt="Nifty Taste Evolution Timeline showing v1, v2, and v3 snapshots with AI Auto and Manual Edit attribution" width="100%" />
</p>

### How Longitudinal Taste Tracking Works Under the Hood
1. **Continuous On-Device Synthesis:** Whenever a collection changes (or when you click **Evolve**), [`ai.rs`](./src-tauri/src/ai.rs) feeds the collection's visual descriptions, deterministic color palettes, your personal notes, and your numbered highlight critiques into local **Gemma 4 E2B** to synthesize a cohesive **Taste Brief**.
2. **Versioned Snapshot History (`collection_taste_history`):** Every update appends an immutable snapshot to SQLite recording the version (`v1`, `v2`, `v3`), timestamp, item count at that moment, aggregated observed color palette, and provenance (`AI Auto` vs. `Edited by you`).
3. **Human-in-the-Loop Curation & Rollback:** You can edit the Taste Brief directly at any time to lock in sharp constraints (like *"avoid soft SaaS gradients, eyebrow pills, and serif-italic mixing"*). Manual edits live cleanly in the same timeline, and any earlier snapshot can be restored in one click.
4. **Debounced Concurrency Guard (`taste_generations`):** Pasting a batch of screenshots shouldn't thrash the local GPU or let an older inference pass overwrite a newer edit. [`lib.rs`](./src-tauri/src/lib.rs) coordinates debounced refreshes with a per-collection generation counter + Tokio semaphore so only the latest state commits.
5. **Compounding Agent Context:** When Antigravity, Cursor, or Claude Code calls `get_collection_taste("nifty://collection/website-taste")`, it inherits the *accumulated judgment* of that entire evolution, not just an isolated image dump.

---

## Architecture

Nifty ships two Rust binaries from a single workspace crate (`nifty` desktop app + `nifty-mcp` stdio server) sharing one local WAL-mode SQLite database (`~/Library/Application Support/com.nifty.app/nifty.db`).

```mermaid
flowchart LR
    subgraph Capture["Multimodal Ingestion"]
        A["⌘V Multi-Image / Drag & Drop"]
        B["Screen Recordings (MP4/MOV)"]
        C["X / Web URLs (FxTwitter + yt-dlp)"]
    end

    subgraph RustCore["Rust Core (Tauri v2)"]
        M["media.rs\nFFmpeg H.264 Compress +\nThumbnails + Masonry Stitcher"]
        K["colors.rs\nDeterministic K-Means\nPixel Color Extraction"]
        AI["ai.rs\nLocal Gemma 4 E2B\nvia litert-lm (GPU)"]
        EM["embed.rs\nEmbeddingGemma 2 (440M)\nText + Vision on Apple MPS"]
        DB[("SQLite (WAL)\nItems, 768-d Vectors, Context Packs,\nAnnotations, Taste History")]
    end

    subgraph Agents["AI Coding Agents"]
        MCP["nifty-mcp Binary\n(JSON-RPC over stdio)"]
        IDE["Antigravity / Cursor /\nClaude Code"]
    end

    A & B & C --> M
    M --> K --> DB
    M --> AI --> DB
    M --> EM --> DB
    DB <--> MCP <--> IDE
```

---

## Additional AI & Systems Engineering Highlights

### Hybrid Deterministic + Multimodal Pipeline (Knowing When *Not* to Use an LLM)
Early prototypes asked the on-device 2B vision model to output hex palettes alongside descriptions. Small vision models reliably hallucinate generic CSS hex codes (`#FFD700`, `#8B0000`) instead of measuring true surface colors.
- **Fix:** Pulled color extraction completely out of the LLM prompt and built deterministic **k-means pixel clustering in Rust** ([`src-tauri/src/colors.rs`](./src-tauri/src/colors.rs)) over sampled original pixels.
- **Outcome:** Instant, exact hex palettes and single-layer zero-flicker mesh backdrops ([`MeshBackdrop.tsx`](./src/components/MeshBackdrop.tsx)), while reserving Gemma 4 strictly for semantic layout critique, tagging, and taste synthesis.

### On-Device Multimodal Visual Search with EmbeddingGemma 2
Keyword search breaks down on visual inspiration libraries — you rarely remember the exact words in an AI description when you're hunting for *"glossy obsidian hardware with orange rim light"*.
- **Modular 440M Text + Vision Sidecar ([`embed_worker.py`](./src-tauri/scripts/embed_worker.py) & [`embed.rs`](./src-tauri/src/embed.rs)):** Loads `google/embeddinggemma-2` with `audio_config=None` (skipping the 300M audio encoder) on Apple Silicon MPS in `bfloat16` over private stdin/stdout (zero open ports).
- **Interleaved Pixel + Metadata Vectors (`item_embeddings`):** Every save encodes `<|image|>` (cropping the top hero cleanly on tall web pages) interleaved with its description, tags, designer notes, and highlight comments into a single 768-d L2-normalized `f32` vector stored compactly in SQLite.
- **Hybrid Rust Ranker + Instant "Similar" Discovery:** Blends EmbeddingGemma 2 cosine similarity (calibrated with an adaptive threshold) with lexical keyword boosts in `< 2ms` in pure Rust — powering `⌘K` live search, one-click **Similar** lookup inside [`DetailModal.tsx`](./src/components/DetailModal.tsx), and semantic `search_inspiration` over MCP.

### Curated AI Context Windows & On-the-Fly Rust Masonry Board Stitching
Sending 25 separate full-resolution screenshots over MCP blows up multimodal token budgets, while capping at 6 images drops the rest of a curated moodboard.
- **Curated Context Packs (`ContextTray.tsx` + `context_packs`):** Multi-select cards across your library or collections (with frosted hairline selection controls, shift-click range select, and persistent multi-collection tagging via [`BulkActionBar.tsx`](./src/components/BulkActionBar.tsx)), drop them into the floating **AI Context Window**, and copy one `nifty://context/<id>` reference.
- **Rust Masonry Contact-Sheet Stitcher (`media.rs`):** When an agent calls `get_collection_taste` or `get_context`, [`build_masonry_board_for_mcp`](./src-tauri/src/media.rs) dynamically composes the full set into a clean multi-column labeled masonry board image in Rust so the agent sees the *entire* visual constellation in one shot, paired with individual annotated crops for highlighted items.

### Streaming Progressive Imports & Top-to-Bottom Motion
- **Instant visual response:** Batch imports emit streaming `nifty://import-batch-*` events from [`lib.rs`](./src-tauri/src/lib.rs), rendering blurred ghost shimmer placeholders immediately as files compress/decode alongside a live bottom progress pill ([`ImportProgressBar.tsx`](./src/components/ImportProgressBar.tsx)).
- **Vertical cascade choreography:** [`MasonryGrid.tsx`](./src/components/MasonryGrid.tsx) measures each card's true vertical position so rows glide in smoothly top-to-bottom across all columns rather than sweeping column-by-column.

### Quiet Chrome, Inline Filtering & Floating Capture
- **Focused navigation:** Minimal top bar with centered `Library | Collections` pill switcher, a unified inline [`GridToolbar.tsx`](./src/components/GridToolbar.tsx) (`Search ⌘K`, `Filter` by Type + multi-select Tags, card size slider, and sort), and a centered floating circular `+` button ([`FloatingAddButton.tsx`](./src/components/FloatingAddButton.tsx)) that yields cleanly to the Bulk Action Bar during multi-select.

### Lean Video & Social Capture Pipeline
- **Screen recordings:** Auto-compressed to lean H.264 MP4 via `ffmpeg` with instant poster frames and silent 3-second hover previews in the masonry grid.
- **Social & web URLs:** Pasting an X/Twitter or web URL ([`url_import.rs`](./src-tauri/src/url_import.rs)) pulls images and videos via FxTwitter + `yt-dlp` + OpenGraph fallback right into your library.
- **Signed In-App Auto-Updater:** Ships with Tauri v2's updater plugin, cryptographic `.sig` verification, background update checks ([`UpdateBanner.tsx`](./src/components/UpdateBanner.tsx)), and automated GitHub Releases publishing.

---

## MCP Visual Taste Server

`nifty-mcp` implements the Model Context Protocol over JSON-RPC stdio and exposes 5 tools:

| Tool | Input | What It Returns |
| :--- | :--- | :--- |
| `list_collections` | *(none)* | All collections, item counts, taste summaries, and `nifty://collection/<slug>` URIs |
| `get_collection_taste` | `collection`, `max_images?`, `include_board?` | Living Taste Brief, aggregated pixel palette, top recurring tags, designer notes, numbered visual highlights, an on-the-fly stitched Rust masonry board of the full collection, and grounded individual reference screenshots |
| `get_context` | `ref` (`nifty://context/<id>` or ID prefix), `max_images?`, `include_board?` | Curated AI Context Pack assembled from multi-selected shots: combined palette, notes, burned-in highlights, stitched masonry board, and full-res annotated references |
| `get_item` | `ref` (`nifty://item/<id>` or UUID prefix) | Full visual description, personal notes, observed swatches, recreate prompt, highlight annotations, and the annotated image (or extracted paused video frame / storyboard) |
| `search_inspiration` | `query`, `limit?`, `include_images?` | Hybrid **EmbeddingGemma 2** multimodal visual+text search blended with keyword matching across pixels, descriptions, tags, notes, and annotations |

### Wiring `nifty-mcp` Into Your Agent (Antigravity / Cursor / Claude)

Build the standalone MCP binary:

```bash
cd src-tauri
cargo build --release --bin nifty-mcp
```

Add it to your MCP config (e.g. `~/.gemini/config/mcp_config.json` or Claude/Cursor MCP settings):

```json
{
  "mcpServers": {
    "nifty": {
      "command": "/path/to/nifty/src-tauri/target/release/nifty-mcp",
      "args": []
    }
  }
}
```

Then reference your evolving collections, curated context packs, and pinned shots directly in prompts:

> *"Build the hero and card grid using `nifty://context/4a9b1c20` and `nifty://collection/website-taste`, paying close attention to the typography scale pinned in `nifty://item/e3ff7a73`."*

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Runtime & Backend** | Rust, Tauri v2, Tokio, `rusqlite` (bundled WAL SQLite) |
| **Frontend & Motion** | React 19, TypeScript, Tailwind CSS, Anime.js v4 |
| **On-Device Multimodal AI** | Gemma 4 E2B (`.litertlm` via `litert-lm`) + **EmbeddingGemma 2** (440M text+vision on Apple Silicon MPS `bfloat16`) |
| **Media & Color Pipelines** | Rust `image` crate (k-means pixel swatches + annotation burn-in), `ffmpeg` / `ffprobe`, `yt-dlp`, FxTwitter API |
| **Agent Integration** | Custom standalone Rust MCP server (`nifty-mcp`) |
| **Distribution** | Signed `.dmg` + Tauri v2 auto-updater (`latest.json` + `.sig`) via GitHub Releases |

---

## Project Structure

```text
nifty/
├── src/                        # React + TypeScript + Tailwind UI
│   └── components/
│       ├── TopNav.tsx                # Minimal header with centered Library | Collections pill
│       ├── GridToolbar.tsx           # Inline Search (⌘K), Type/Tag filter popover, size slider & sort
│       ├── FloatingAddButton.tsx     # Centered bottom floating circular + capture menu
│       ├── MasonryGrid.tsx           # 2:3 tall-capture clamping, 3s video previews, vertical cascade & selection
│       ├── BulkActionBar.tsx         # Multi-select bar with persistent multi-collection toggle & bulk delete
│       ├── ContextTray.tsx           # Floating AI Context Window (`nifty://context/<id>`)
│       ├── ImportProgressBar.tsx     # Live streaming progress pill for batch/URL/video imports
│       ├── ConfirmDeleteModal.tsx    # Crisp direct-delete confirmation modal
│       ├── DetailModal.tsx           # Mesh backdrop, swatches, notes, tags, prompts, Find Similar
│       ├── AnnotatableImage.tsx      # Box/Draw highlights, paused video pins, crisp pan/zoom
│       ├── CollectionTasteBanner.tsx # Living Taste Brief + Evolution Timeline modal
│       └── UpdateBanner.tsx          # Signed Tauri v2 in-app auto-updater UI
├── src-tauri/
│   ├── scripts/
│   │   └── embed_worker.py     # Managed EmbeddingGemma 2 (text+vision, MPS bfloat16) stdio worker
│   └── src/
│       ├── lib.rs              # Tauri commands, streaming imports, auto-indexing, debounced taste refresh
│       ├── db.rs               # WAL SQLite schema, item_embeddings (768-d BLOBs), context_packs, taste history
│       ├── embed.rs            # Warm EmbedManager client + pure-Rust cosine similarity & hybrid ranker
│       ├── ai.rs               # Local Gemma 4 vision tagging & longitudinal taste synthesis
│       ├── colors.rs           # Deterministic Rust k-means pixel color extraction
│       ├── media.rs            # FFmpeg compression, annotation burn-in, MCP masonry board stitcher
│       ├── url_import.rs       # X/Twitter (FxTwitter + yt-dlp) & OpenGraph web ingestion
│       └── bin/nifty_mcp.rs    # Standalone JSON-RPC stdio MCP server (5 tools, semantic search)
├── scripts/publish-release.sh  # Signed DMG + updater bundle + GitHub Release publisher
├── .github/workflows/          # Automated macOS release workflow on v* tags
└── docs/
    ├── assets/                 # App screenshots (library, highlights, taste brief, timeline)
    └── V2-CANVAS.md            # V2 spatial freeform canvas architecture notes
```

---

## Running Locally

### Prerequisites
- **macOS (Apple Silicon)** with Rust toolchain (`rustup`) and Node.js 20+
- **Optional (for local vision tagging & taste synthesis):** `litert-lm` CLI + Gemma 4 E2B `.litertlm` weights
- **Optional (for multimodal visual search):** `uv venv --python 3.12 ~/.nifty/embed-venv && uv pip install --python ~/.nifty/embed-venv/bin/python "sentence-transformers[image]>=6.1.0" transformers torch pillow accelerate` (pulls `google/embeddinggemma-2` automatically on first run)
- **Optional (for video & X URL capture):** `brew install ffmpeg yt-dlp`

### Development

```bash
npm install
npm run tauri dev
```

### Production Build (Signed DMG + Auto-Updater Artifacts)

```bash
TAURI_SIGNING_PRIVATE_KEY=/path/to/nifty.key \
TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" \
npm run tauri build
```

---

## Roadmap

- [x] Multi-image `⌘V` paste, drag & drop, screen recordings, and X/web URL capture with progressive shimmer previews
- [x] Bulk multi-select, persistent multi-collection tagging, and floating AI Context Window (`nifty://context/<id>`)
- [x] On-the-fly Rust masonry contact-sheet stitcher + 5-tool standalone MCP server (`nifty-mcp`)
- [x] Deterministic pixel color extraction + dynamic mesh backdrops
- [x] On-device **EmbeddingGemma 2** multimodal visual+text search, **Find Similar**, and semantic MCP `search_inspiration`
- [x] Inline Type (Images/Videos) + multi-select Tag filters, centered top navigation, and floating bottom-center `+` capture button
- [x] On-device Gemma 4 vision tagging and versioned Taste Evolution Timeline
- [x] Freehand circle & box visual highlights (including paused video frames) burned into MCP outputs
- [x] Signed macOS `.dmg` builds + in-app auto-updater
- [ ] **V2 Freeform Spatial Canvas** per collection ([design spec](./docs/V2-CANVAS.md))

---

## License

MIT © [Nate Alspaugh](https://github.com/nate-alspaugh)
