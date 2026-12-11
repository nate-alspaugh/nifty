<div align="center">

# Nifty

**Local-first visual taste engine for macOS, powered by Rust, on-device Gemma 4, and MCP.**

Capture screenshots, screen recordings, and social posts in one keystroke. Synthesize evolving visual taste locally on Apple Silicon, annotate exact UI details, and pipe grounded visual context straight into your AI coding agents.

[![Download for macOS](https://img.shields.io/badge/Download-macOS%20(Apple%20Silicon)-111113?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/nate-alspaugh/nifty/releases/latest/download/Nifty-macOS.dmg)
[![Rust + Tauri v2](https://img.shields.io/badge/Rust-Tauri%20v2-EE2E13?style=for-the-badge&logo=rust&logoColor=white)](#architecture)
[![MCP Server](https://img.shields.io/badge/MCP-Stdio%20Server-1F2937?style=for-the-badge)](#mcp-visual-taste-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-4B5563?style=for-the-badge)](./LICENSE)

<br />

<img src="./docs/assets/nifty-library.png" alt="Nifty macOS Library — Collections, Masonry Grid, and On-Device AI Chat" width="100%" />

</div>

---

## Why Nifty Exists

Designers and builders constantly collect visual inspiration across screenshots, screen recordings, and X posts—then hit a wall the moment they try to translate that taste into code with an AI agent. Pasting a single screenshot lacks context, describing aesthetics in prose loses fidelity, and cloud moodboard tools sit completely disconnected from your IDE.

**Nifty bridges visual curation and AI-assisted engineering:**
- **Zero-friction capture** (`⌘V` multi-image paste, drag & drop, screen recordings, or X/web URLs)
- **100% local AI** running **Gemma 4 E2B** on Apple Silicon GPU via `litert-lm` (no cloud API keys, no telemetry)
- **Visual grounding over MCP** (`nifty-mcp`), letting agents like Antigravity, Cursor, and Claude Code query `nifty://collection/<slug>` or `nifty://item/<id>` and receive structured taste briefs, observed palettes, designer notes, and **annotated screenshots with numbered highlights burned directly onto the pixels**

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
        M["media.rs\nFFmpeg H.264 Compress +\nThumbnails + Frame Extract"]
        K["colors.rs\nDeterministic K-Means\nPixel Color Extraction"]
        AI["ai.rs\nLocal Gemma 4 E2B\nvia litert-lm (GPU)"]
        DB[("SQLite (WAL)\nItems, Collections,\nAnnotations, Taste History")]
    end

    subgraph Agents["AI Coding Agents"]
        MCP["nifty-mcp Binary\n(JSON-RPC over stdio)"]
        IDE["Antigravity / Cursor /\nClaude Code"]
    end

    A & B & C --> M
    M --> K --> DB
    M --> AI --> DB
    DB <--> MCP <--> IDE
```

---

## AI Engineering Highlights

Building Nifty surfaced several real-world multimodal systems challenges. A few of the core engineering decisions under the hood:

### 1. Hybrid Deterministic + Multimodal Pipeline (Knowing When *Not* to Use an LLM)
Early prototypes asked the on-device 2B vision model to return observed hex palettes alongside visual descriptions. Small vision models reliably hallucinate generic CSS hex codes (`#FFD700`, `#8B0000`) instead of reading true surface colors.
- **Solution:** Pulled color extraction completely out of the LLM prompt and built a deterministic pixel-sampling **k-means clustering pipeline in Rust** ([`src-tauri/src/colors.rs`](./src-tauri/src/colors.rs)) over resized original image pixels.
- **Result:** Instant, 100% accurate hex palettes and dynamic detail-view mesh backdrops, while reserving Gemma 4 strictly for what vision LLMs excel at: composition analysis, semantic tagging, recreate prompts, and taste synthesis.

### 2. Visual Grounding Over MCP (Burning Designer Highlights Into Image Bytes)
When a designer circles a specific button, typographic pairing, or paused animation frame and leaves a note, passing raw normalized coordinates as JSON forces downstream coding agents to guess where `(0.74, 0.18)` lands visually.
- **Solution:** [`src-tauri/src/bin/nifty_mcp.rs`](./src-tauri/src/bin/nifty_mcp.rs) renders numbered highlight boxes and freehand callouts **directly onto the exported JPEG/PNG image bytes** before returning them as MCP `image` content blocks alongside the matching numbered text annotations.
- **Video Support:** For screen recordings, `nifty-mcp` dynamically extracts exact paused video frames at each annotation's `timestamp_ms` (or builds a multi-frame visual storyboard via `media.rs`) so agents can inspect motion choreography frame-by-frame.

### 3. Living Collection Taste Synthesis & Versioned Memory
Instead of static folders, every Nifty collection maintains an evolving **Taste Brief** synthesized by on-device Gemma 4 from the collection's items, designer notes, and highlight comments.
- Every synthesis pass is versioned in SQLite (`taste_history`), giving designers a **Taste Evolution Timeline** to inspect how their direction shifted over time, manually refine the brief, and expose the latest truth directly through `get_collection_taste`.

### 4. Scoped On-Device RAG & Chat
The built-in chat drawer ([`ChatDrawer.tsx`](./src/components/ChatDrawer.tsx)) dynamically scopes its context to either the full library or the currently open collection—injecting item descriptions, palettes, personal notes, and highlight annotations into local Gemma 4 with clickable `nifty://item/...` citations.

### 5. Native Performance & Media Systems Engineering
- **Lean Video Capture:** Screen recordings and pasted X videos are auto-compressed to H.264 MP4 via `ffmpeg`, generating instant poster frames and playing 3-second hover previews in the masonry grid.
- **Pixel-Sharp Zoom on 16,000px Web Captures:** Replaced GPU-blurred CSS `transform: scale()` on tall full-page web screenshots with true native pixel sizing + `translate3d` panning in [`AnnotatableImage.tsx`](./src/components/AnnotatableImage.tsx).
- **Zero-Flicker Mesh Backdrops:** Single-layer radial-gradient backdrop sampling from true pixel palettes avoids multi-pass WebKit blur flicker when opening details.
- **Signed In-App Auto-Updater:** Ships with Tauri v2's updater plugin, cryptographic `.sig` verification, background update checks ([`UpdateBanner.tsx`](./src/components/UpdateBanner.tsx)), and automated GitHub Releases publishing.

---

## MCP Visual Taste Server

`nifty-mcp` implements the Model Context Protocol over JSON-RPC stdio and exposes 4 tools:

| Tool | Input | What It Returns |
| :--- | :--- | :--- |
| `list_collections` | *(none)* | All collections, item counts, taste summaries, and `nifty://collection/<slug>` URIs |
| `get_collection_taste` | `collection`, `max_images?` | Curated Taste Brief, aggregated pixel palette, top recurring tags, designer notes, numbered visual highlights, recreate prompts, and up to 10 grounded reference screenshots |
| `get_item` | `ref` (`nifty://item/<id>` or UUID prefix) | Full visual description, personal notes, observed swatches, recreate prompt, highlight annotations, and the annotated image (or extracted video frame / storyboard) |
| `search_inspiration` | `query`, `collection?`, `limit?` | Full-text search across descriptions, tags, notes, and annotations |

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

Then prompt your agent directly with URIs copied straight from Nifty:

> *"Build the hero and card grid using `nifty://collection/website-taste`, paying close attention to the typography treatment pinned in `nifty://item/f2659680`."*

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Runtime & Backend** | Rust, Tauri v2, Tokio, `rusqlite` (bundled WAL SQLite) |
| **Frontend & Motion** | React 19, TypeScript, Tailwind CSS, Anime.js v4 |
| **On-Device Multimodal AI** | Gemma 4 E2B (`.litertlm`) via `litert-lm` on Apple Silicon GPU |
| **Media & Color Pipelines** | Rust `image` crate (k-means pixel swatches + annotation burning), `ffmpeg` / `ffprobe`, `yt-dlp`, FxTwitter API |
| **Agent Integration** | Custom standalone Rust MCP server (`nifty-mcp`) |
| **Distribution** | Signed `.dmg` + Tauri v2 auto-updater (`latest.json` + `.sig`) via GitHub Releases |

---

## Project Structure

```text
nifty/
├── src/                        # React + TypeScript + Tailwind UI
│   └── components/
│       ├── MasonryGrid.tsx           # 2:3 tall-capture clamping + 3s video previews
│       ├── DetailModal.tsx           # Mesh backdrop, swatches, notes, tags, prompts
│       ├── AnnotatableImage.tsx      # Box/Draw highlights, paused video pins, crisp pan/zoom
│       ├── CollectionTasteBanner.tsx # Living Taste Brief + Evolution Timeline
│       ├── ChatDrawer.tsx            # Library & collection-scoped local Gemma 4 chat
│       └── UpdateBanner.tsx          # Signed Tauri v2 in-app auto-updater UI
├── src-tauri/src/
│   ├── lib.rs                  # Tauri commands, clipboard/drop handlers, updater wiring
│   ├── db.rs                   # WAL SQLite schema, migrations, collections, taste history
│   ├── ai.rs                   # Local Gemma 4 inference, taste synthesis, scoped chat
│   ├── colors.rs               # Deterministic Rust k-means pixel color extraction
│   ├── media.rs                # FFmpeg compression, frame extraction, MCP annotation burn-in
│   ├── url_import.rs           # X/Twitter (FxTwitter + yt-dlp) & OpenGraph web ingestion
│   └── bin/nifty_mcp.rs        # Standalone JSON-RPC stdio MCP server
├── scripts/publish-release.sh  # Signed DMG + updater bundle + GitHub Release publisher
├── .github/workflows/          # Automated macOS release workflow on v* tags
└── docs/V2-CANVAS.md           # V2 spatial freeform canvas architecture notes
```

---

## Running Locally

### Prerequisites
- **macOS (Apple Silicon)** with Rust toolchain (`rustup`) and Node.js 20+
- **Optional (for local AI):** `litert-lm` CLI + Gemma 4 E2B `.litertlm` weights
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

- [x] Multi-image `⌘V` paste, drag & drop, screen recordings, and X/web URL capture
- [x] Deterministic pixel color extraction + dynamic mesh backdrops
- [x] On-device Gemma 4 vision tagging, scoped chat, and collection Taste Evolution Timeline
- [x] Box & freehand visual highlights (including paused video frames) burned into MCP outputs
- [x] Standalone Rust MCP server (`nifty-mcp`)
- [x] Signed macOS `.dmg` builds + in-app auto-updater
- [ ] **V2 Freeform Spatial Canvas** per collection ([design spec](./docs/V2-CANVAS.md))

---

## License

MIT © [Nate Alspaugh](https://github.com/nate-alspaugh)
