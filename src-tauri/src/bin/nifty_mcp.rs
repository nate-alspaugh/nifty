use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use nifty_lib::ai::{annotation_region_label, format_timestamp_ms};
use nifty_lib::db::{default_macos_db_path, slugify, Database};
use nifty_lib::embed::{hybrid_rank_items, EmbedManager, EMBED_MODEL_ID};
use nifty_lib::media::{
    build_masonry_board_for_mcp, build_video_storyboard, encode_annotated_for_mcp,
    encode_dynamic_annotated_for_mcp, extract_video_frame,
};
use nifty_lib::models::Item;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::path::Path;

fn main() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());
    let app_dir = default_macos_db_path()
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| std::env::temp_dir().join("nifty-mcp"));
    let embed = EmbedManager::new(app_dir);

    for line_res in stdin.lock().lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let err_resp = json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("Parse error: {e}") }
                });
                let _ = writeln!(out, "{err_resp}");
                let _ = out.flush();
                continue;
            }
        };

        let id = req.get("id").cloned();
        let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
        let params = req.get("params").cloned().unwrap_or(json!({}));

        if id.is_none() {
            continue;
        }
        let req_id = id.unwrap();

        let response = match method {
            "initialize" => {
                let protocol = params
                    .get("protocolVersion")
                    .and_then(|v| v.as_str())
                    .unwrap_or("2024-11-05");
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": protocol,
                        "capabilities": {
                            "tools": {}
                        },
                        "serverInfo": {
                            "name": "nifty-mcp",
                            "version": "0.2.0"
                        }
                    }
                })
            }
            "ping" => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {}
            }),
            "tools/list" => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "tools": tool_definitions()
                }
            }),
            "tools/call" => {
                let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let args = params.get("arguments").cloned().unwrap_or(json!({}));
                match handle_tool_call(name, &args, &embed) {
                    Ok(content) => json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "content": content,
                            "isError": false
                        }
                    }),
                    Err(msg) => json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "content": [{ "type": "text", "text": msg }],
                            "isError": true
                        }
                    }),
                }
            }
            _ => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {
                    "code": -32601,
                    "message": format!("Method not found: {method}")
                }
            }),
        };

        let _ = writeln!(out, "{response}");
        let _ = out.flush();
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "list_collections",
            "description": "List all visual inspiration collections saved in Nifty, including item counts, taste summaries, and nifty://collection/<slug> reference URIs.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "get_collection_taste",
            "description": "Inspect a Nifty collection to extract its complete visual taste and design direction. Accepts a collection name, ID, or nifty://collection/... URI. Returns the curated Taste Brief, aggregated pixel palette, top recurring tags, designer notes, visual highlight callouts, recreate prompts, stitched masonry board(s) covering the entire collection (12 items per flat board with numbered #1, #2... badges), plus full-res loupe images for items with circled highlights.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "collection": {
                        "type": "string",
                        "description": "Collection name, ID, slug, or nifty://collection/... URI (e.g. 'Branding' or 'nifty://collection/branding')"
                    },
                    "include_images": {
                        "type": "boolean",
                        "description": "Whether to attach stitched masonry board(s) and highlight loupes (default true)"
                    },
                    "max_images": {
                        "type": "integer",
                        "description": "Optional override: set 0 for text-only, or cap total image blocks returned (default 10)"
                    }
                },
                "required": ["collection"],
                "additionalProperties": false
            }
        },
        {
            "name": "get_context",
            "description": "Retrieve a curated AI Context Window pack created in Nifty via multi-select (`nifty://context/<id>` or `'latest'`). Returns the designer's optional context note, aggregated color palette, tags, detailed item notes & highlights, a flat stitched masonry board of the exact selected items, plus full-res burned-in highlight shots for any annotated picks.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "ref": {
                        "type": "string",
                        "description": "Context URI (`nifty://context/<id>`), short ID, or `'latest'` for the active Context Window"
                    },
                    "include_images": {
                        "type": "boolean",
                        "description": "Whether to attach stitched masonry board and highlight loupes (default true)"
                    }
                },
                "required": ["ref"],
                "additionalProperties": false
            }
        },
        {
            "name": "get_item",
            "description": "Retrieve a single design inspiration screenshot from Nifty by ID, short ID prefix, or nifty://item/... URI. Returns full AI description, designer's personal notes, numbered visual highlight comments, observed color swatches, tags, recreate prompt, file path, and the screenshot image (with numbered highlights burned in if annotated).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "ref": {
                        "type": "string",
                        "description": "Item reference URI (nifty://item/<id>), full UUID, or 8-character ID prefix"
                    },
                    "include_image": {
                        "type": "boolean",
                        "description": "Whether to attach the screenshot image block (default true)"
                    }
                },
                "required": ["ref"],
                "additionalProperties": false
            }
        },
        {
            "name": "search_inspiration",
            "description": "Search across all screenshots in Nifty by tags, personal notes, visual highlight comments, descriptions, color names, hex codes, or recreate prompts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Search query (e.g. 'dark-ui', 'editorial', 'coral', 'pricing')"
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Maximum items to return (default 8, max 20)",
                        "minimum": 1,
                        "maximum": 20
                    },
                    "include_images": {
                        "type": "boolean",
                        "description": "Attach thumbnails for top matches (default true, capped at 4 images)"
                    }
                },
                "required": ["query"],
                "additionalProperties": false
            }
        }
    ])
}

fn open_db() -> Result<Database, String> {
    let path = default_macos_db_path();
    Database::open(&path)
}

fn handle_tool_call(
    name: &str,
    args: &Value,
    embed: &EmbedManager,
) -> Result<Vec<Value>, String> {
    let db = open_db()?;
    match name {
        "list_collections" => tool_list_collections(&db),
        "get_collection_taste" => tool_get_collection_taste(&db, args),
        "get_context" => tool_get_context(&db, args),
        "get_item" => tool_get_item(&db, args),
        "search_inspiration" => tool_search_inspiration(&db, args, embed),
        _ => Err(format!("Unknown tool: {name}")),
    }
}

fn short_id(id: &str) -> &str {
    if id.len() >= 8 { &id[..8] } else { id }
}

fn item_ref(id: &str) -> String {
    format!("nifty://item/{}", short_id(id))
}

fn collection_ref(name: &str, id: &str) -> String {
    let slug = slugify(name);
    if slug.is_empty() {
        format!("nifty://collection/{}", short_id(id))
    } else {
        format!("nifty://collection/{slug}")
    }
}

fn tool_list_collections(db: &Database) -> Result<Vec<Value>, String> {
    let collections = db.list_collections()?;
    if collections.is_empty() {
        return Ok(vec![json!({
            "type": "text",
            "text": "No collections exist in Nifty yet. Create a collection in Nifty and add screenshots to reference it here."
        })]);
    }

    let mut lines = vec![format!("Nifty Collections ({}):", collections.len())];
    for c in collections {
        let taste_preview = c
            .latest_taste
            .as_ref()
            .map(|t| format!(" — taste: \"{}\"", t.summary))
            .unwrap_or_default();
        lines.push(format!(
            "- **{}** ({} saves) — ref: `{}`{}",
            c.name,
            c.item_count,
            collection_ref(&c.name, &c.id),
            taste_preview
        ));
    }

    Ok(vec![json!({
        "type": "text",
        "text": lines.join("\n")
    })])
}

fn tool_get_collection_taste(db: &Database, args: &Value) -> Result<Vec<Value>, String> {
    let query = args
        .get("collection")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing required argument: collection".to_string())?;
    let include_images = args
        .get("include_images")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let max_blocks = args
        .get("max_images")
        .and_then(|v| v.as_u64())
        .map(|n| n as usize);

    let col = db
        .find_collection_by_ref(query)?
        .ok_or_else(|| format!("Collection '{query}' not found in Nifty. Call list_collections to see available collections."))?;

    let items = db.list_items("all", Some(&col.id), None, "recent")?;
    if items.is_empty() {
        return Ok(vec![json!({
            "type": "text",
            "text": format!("Collection '{}' ({}) currently has 0 screenshots.", col.name, collection_ref(&col.name, &col.id))
        })]);
    }

    let mut md = String::new();
    md.push_str(&format!("# Visual Taste Brief — {}\n", col.name));
    md.push_str(&format!(
        "Ref: `{}` · {} saves\n\n",
        collection_ref(&col.name, &col.id),
        items.len()
    ));

    if let Some(taste) = &col.latest_taste {
        let origin = if taste.source == "manual" {
            "edited by designer"
        } else {
            "AI-synthesized"
        };
        md.push_str(&format!(
            "## Curated Taste Direction (v{}, {})\n{}\n\n",
            col.taste_version_count.max(1),
            origin,
            taste.summary
        ));
    }

    append_aggregated_taste_md(&mut md, &items);

    let mut content = vec![json!({
        "type": "text",
        "text": md
    })];

    let allow_images = include_images && max_blocks != Some(0);
    if allow_images {
        let budget = max_blocks.unwrap_or(10).min(12);
        append_masonry_and_loupes(&mut content, &items, budget);
    }

    Ok(content)
}

fn tool_get_context(db: &Database, args: &Value) -> Result<Vec<Value>, String> {
    let reference = args
        .get("ref")
        .and_then(|v| v.as_str())
        .unwrap_or("latest");
    let include_images = args
        .get("include_images")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let pack = db
        .get_context_pack(reference)?
        .ok_or_else(|| format!("Context window '{reference}' not found in Nifty. Select items in Nifty and click Add to Context first."))?;

    let mut items = Vec::new();
    for id in &pack.item_ids {
        if let Ok(Some(item)) = db.get_item(id) {
            if !item.is_trashed {
                items.push(item);
            }
        }
    }

    if items.is_empty() {
        return Ok(vec![json!({
            "type": "text",
            "text": format!("Context window `nifty://context/{}` currently has 0 items.", pack.id)
        })]);
    }

    let mut md = format!("# Nifty AI Context Window `nifty://context/{}`\n", pack.id);
    md.push_str(&format!("Curated selection · {} items\n\n", items.len()));

    if !pack.note.trim().is_empty() {
        md.push_str(&format!(
            "## Designer Context Note\n{}\n\n",
            pack.note.trim()
        ));
    }

    append_aggregated_taste_md(&mut md, &items);

    let mut content = vec![json!({
        "type": "text",
        "text": md
    })];

    if include_images {
        append_masonry_and_loupes(&mut content, &items, 10);
    }

    Ok(content)
}

fn append_aggregated_taste_md(md: &mut String, items: &[Item]) {
    let mut tag_counts: HashMap<String, usize> = HashMap::new();
    let mut color_counts: HashMap<String, (String, usize)> = HashMap::new();

    for item in items {
        for tag in &item.tags {
            *tag_counts.entry(tag.clone()).or_insert(0) += 1;
        }
        for c in &item.colors {
            let entry = color_counts
                .entry(c.hex.to_uppercase())
                .or_insert_with(|| (c.name.clone(), 0));
            entry.1 += 1;
        }
    }

    let mut ranked_tags: Vec<(String, usize)> = tag_counts.into_iter().collect();
    ranked_tags.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let mut ranked_colors: Vec<(String, String, usize)> = color_counts
        .into_iter()
        .map(|(hex, (name, cnt))| (hex, name, cnt))
        .collect();
    ranked_colors.sort_by(|a, b| b.2.cmp(&a.2));

    if !ranked_tags.is_empty() {
        let tag_str: Vec<String> = ranked_tags
            .iter()
            .take(15)
            .map(|(t, n)| if *n > 1 { format!("#{t} ({n})") } else { format!("#{t}") })
            .collect();
        md.push_str(&format!("## Dominant Style Tags\n{}\n\n", tag_str.join(", ")));
    }

    if !ranked_colors.is_empty() {
        let color_str: Vec<String> = ranked_colors
            .iter()
            .take(10)
            .map(|(hex, name, _)| format!("`{hex}` ({name})"))
            .collect();
        md.push_str(&format!("## Observed Color Palette\n{}\n\n", color_str.join(" · ")));
    }

    md.push_str("## Reference Items (numbered to match the attached masonry board)\n");
    for (idx, item) in items.iter().enumerate() {
        md.push_str(&format_item_summary(idx + 1, item));
        md.push('\n');
    }
}

/// Attaches 1 stitched masonry board per 12 items (covering 100% of the set visually)
/// plus full-res burned-in highlight shots for items that have circled annotations.
fn append_masonry_and_loupes(content: &mut Vec<Value>, items: &[Item], max_image_blocks: usize) {
    if max_image_blocks == 0 || items.is_empty() {
        return;
    }

    let mut attached = 0usize;

    // 1. Stitched masonry boards (12 items per flat board, up to 6 boards = 72 items)
    for (chunk_idx, chunk) in items.chunks(12).take(6).enumerate() {
        if attached >= max_image_blocks {
            break;
        }
        let start_num = chunk_idx * 12 + 1;
        let entries: Vec<(usize, &str)> = chunk
            .iter()
            .enumerate()
            .map(|(i, item)| {
                let raw_ratio = if item.width > 0 {
                    item.height as f32 / item.width as f32
                } else {
                    1.0
                };
                // Prefer full file on tall pages so top-crop stays crisp; otherwise thumb_path for speed
                let chosen = if item.media_type != "video" && raw_ratio > 1.5 && Path::new(&item.file_path).exists() {
                    item.file_path.as_str()
                } else if Path::new(&item.thumb_path).exists() {
                    item.thumb_path.as_str()
                } else {
                    item.file_path.as_str()
                };
                (start_num + i, chosen)
            })
            .collect();

        if let Some((bytes, mime)) = build_masonry_board_for_mcp(&entries, 1520) {
            content.push(json!({
                "type": "image",
                "data": BASE64.encode(bytes),
                "mimeType": mime
            }));
            attached += 1;
        }
    }

    // 2. Full-res loupe shots ONLY for items where the designer explicitly circled/boxed details
    for item in items.iter().filter(|it| !it.annotations.is_empty()) {
        if attached >= max_image_blocks {
            break;
        }
        if let Some(img_block) = make_image_block(item) {
            content.push(img_block);
            attached += 1;
        }
    }
}

fn tool_get_item(db: &Database, args: &Value) -> Result<Vec<Value>, String> {
    let reference = args
        .get("ref")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing required argument: ref".to_string())?;
    if reference.trim().starts_with("nifty://context/")
        || reference.trim().starts_with("nifty://pack/")
    {
        return tool_get_context(db, args);
    }
    let include_image = args
        .get("include_image")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let item = db
        .find_item_by_ref(reference)?
        .ok_or_else(|| format!("Screenshot '{reference}' not found in Nifty."))?;

    let collections = db.list_collections().unwrap_or_default();
    let col_names: Vec<String> = collections
        .iter()
        .filter(|c| item.collection_ids.contains(&c.id))
        .map(|c| format!("{} (`{}`)", c.name, collection_ref(&c.name, &c.id)))
        .collect();

    let media_label = if item.media_type == "video" {
        let dur = item
            .duration_ms
            .map(format_timestamp_ms)
            .unwrap_or_else(|| "video".into());
        format!("Video Screen Recording ({dur})")
    } else {
        "Image".to_string()
    };

    let mut md = format!("# Nifty Reference `{}`\n", item_ref(&item.id));
    md.push_str(&format!(
        "- **Type:** {media_label}\n- **Dimensions:** {}×{}\n- **File:** `{}`\n",
        item.width, item.height, item.file_path
    ));
    if let Some(src) = &item.source_url {
        md.push_str(&format!("- **Source:** {src}\n"));
    }
    if !col_names.is_empty() {
        md.push_str(&format!("- **Collections:** {}\n", col_names.join(", ")));
    }
    if !item.colors.is_empty() {
        let swatches: Vec<String> = item
            .colors
            .iter()
            .map(|c| format!("`{}` ({})", c.hex, c.name))
            .collect();
        md.push_str(&format!("- **Observed Colors:** {}\n", swatches.join(" · ")));
    }
    if !item.tags.is_empty() {
        let tags: Vec<String> = item.tags.iter().map(|t| format!("#{t}")).collect();
        md.push_str(&format!("- **Tags:** {}\n", tags.join(", ")));
    }
    if !item.notes.trim().is_empty() {
        md.push_str(&format!("\n### Designer Notes\n{}\n", item.notes.trim()));
    }
    if !item.annotations.is_empty() {
        md.push_str("\n### Visual Highlights (numbered directly on the attached image/frames)\n");
        for (idx, ann) in item.annotations.iter().enumerate() {
            let ts = ann
                .timestamp_ms
                .map(|ms| format!(" @ {}", format_timestamp_ms(ms)))
                .unwrap_or_default();
            md.push_str(&format!(
                "- **Pin #{}**{} ({}, {}): {}\n",
                idx + 1,
                ts,
                ann.kind,
                annotation_region_label(&ann.points),
                ann.comment
            ));
        }
    }
    if !item.description.is_empty() {
        md.push_str(&format!("\n### Visual Description\n{}\n", item.description));
    }
    if !item.recreate_prompt.is_empty() {
        md.push_str(&format!("\n### Recreate Prompt\n{}\n", item.recreate_prompt));
    }

    let mut content = vec![json!({
        "type": "text",
        "text": md
    })];

    if include_image {
        for img_block in make_item_image_blocks(&item, 4) {
            content.push(img_block);
        }
    }

    Ok(content)
}

fn tool_search_inspiration(
    db: &Database,
    args: &Value,
    embed: &EmbedManager,
) -> Result<Vec<Value>, String> {
    let query = args
        .get("query")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing required argument: query".to_string())?;
    let limit = args
        .get("limit")
        .and_then(|v| v.as_u64())
        .unwrap_or(8)
        .min(20) as usize;
    let include_images = args
        .get("include_images")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let embeddings = db.list_embeddings_for_model(EMBED_MODEL_ID).unwrap_or_default();
    let (items, used_semantic) = if !embeddings.is_empty() && embed.is_env_ready() {
        let all = db.list_items("all", None, None, "recent")?;
        if let Ok(qvec) = embed.embed_query(query) {
            (hybrid_rank_items(all, query, Some(&qvec), &embeddings), true)
        } else {
            (db.list_items("all", None, Some(query), "recent")?, false)
        }
    } else {
        (db.list_items("all", None, Some(query), "recent")?, false)
    };

    if items.is_empty() {
        return Ok(vec![json!({
            "type": "text",
            "text": format!("No Nifty screenshots matched '{query}'.")
        })]);
    }

    let shown: Vec<&Item> = items.iter().take(limit).collect();
    let mode_label = if used_semantic {
        "EmbeddingGemma 2 multimodal + keyword"
    } else {
        "keyword"
    };
    let mut md = format!(
        "# Search Results for \"{query}\" ({} matches, showing {} · {mode_label})\n\n",
        items.len(),
        shown.len()
    );
    for (idx, item) in shown.iter().enumerate() {
        md.push_str(&format_item_summary(idx + 1, item));
        md.push('\n');
    }

    let mut content = vec![json!({
        "type": "text",
        "text": md
    })];

    if include_images {
        for item in shown.iter().take(4) {
            if let Some(img_block) = make_image_block(item) {
                content.push(img_block);
            }
        }
    }

    Ok(content)
}

fn format_item_summary(index: usize, item: &Item) -> String {
    let media_tag = if item.media_type == "video" {
        let dur = item
            .duration_ms
            .map(format_timestamp_ms)
            .unwrap_or_else(|| "video".into());
        format!(" [VIDEO · {dur}]")
    } else {
        String::new()
    };
    let mut out = format!(
        "### {}. `{}`{} ({}×{})\n",
        index,
        item_ref(&item.id),
        media_tag,
        item.width,
        item.height
    );
    if !item.notes.trim().is_empty() {
        out.push_str(&format!("- **Designer Notes:** {}\n", item.notes.trim()));
    }
    if !item.annotations.is_empty() {
        let anns: Vec<String> = item
            .annotations
            .iter()
            .enumerate()
            .map(|(i, a)| {
                let ts = a
                    .timestamp_ms
                    .map(|ms| format!(" @ {}", format_timestamp_ms(ms)))
                    .unwrap_or_default();
                format!(
                    "Pin #{}{} ({}): \"{}\"",
                    i + 1,
                    ts,
                    annotation_region_label(&a.points),
                    a.comment
                )
            })
            .collect();
        out.push_str(&format!("- **Visual Highlights:** {}\n", anns.join(" · ")));
    }
    if !item.description.is_empty() {
        out.push_str(&format!("- **Description:** {}\n", item.description));
    }
    if !item.tags.is_empty() {
        let tags: Vec<String> = item.tags.iter().map(|t| format!("#{t}")).collect();
        out.push_str(&format!("- **Tags:** {}\n", tags.join(", ")));
    }
    if !item.colors.is_empty() {
        let cols: Vec<String> = item
            .colors
            .iter()
            .map(|c| format!("`{}` ({})", c.hex, c.name))
            .collect();
        out.push_str(&format!("- **Colors:** {}\n", cols.join(" · ")));
    }
    if !item.recreate_prompt.is_empty() {
        out.push_str(&format!("- **Recreate Prompt:** {}\n", item.recreate_prompt));
    }
    if let Some(src) = &item.source_url {
        out.push_str(&format!("- **Source:** {src}\n"));
    }
    out.push_str(&format!("- **File:** `{}`\n", item.file_path));
    out
}

fn make_image_block(item: &Item) -> Option<Value> {
    make_item_image_blocks(item, 1).into_iter().next()
}

fn make_item_image_blocks(item: &Item, max_frames: usize) -> Vec<Value> {
    if item.media_type == "video" {
        let video_path = Path::new(&item.file_path);
        if !video_path.exists() {
            return Vec::new();
        }
        let mut out = Vec::new();

        // If annotated at specific timestamps, extract each paused frame with its numbered pin burned in
        if !item.annotations.is_empty() {
            for (idx, ann) in item.annotations.iter().take(max_frames).enumerate() {
                let ts = ann.timestamp_ms.unwrap_or(0);
                if let Ok(frame) = extract_video_frame(video_path, ts) {
                    if let Ok((bytes, mime)) =
                        encode_dynamic_annotated_for_mcp(&frame, std::slice::from_ref(ann), idx + 1)
                    {
                        out.push(json!({
                            "type": "image",
                            "data": BASE64.encode(bytes),
                            "mimeType": mime
                        }));
                    }
                }
            }
            if !out.is_empty() {
                return out;
            }
        }

        // Otherwise build a 2x2 interaction storyboard so the agent sees the full motion arc
        let tmp = std::env::temp_dir().join(format!("nifty-mcp-sb-{}.jpg", item.id));
        let dur = item.duration_ms.unwrap_or(3000);
        if let Ok(sb_path) = build_video_storyboard(video_path, dur, &tmp) {
            if let Ok((bytes, mime)) = encode_annotated_for_mcp(&sb_path, &[]) {
                out.push(json!({
                    "type": "image",
                    "data": BASE64.encode(bytes),
                    "mimeType": mime
                }));
            }
            let _ = std::fs::remove_file(&tmp);
            return out;
        }
        return out;
    }

    let path = if !item.annotations.is_empty() && Path::new(&item.file_path).exists() {
        Path::new(&item.file_path)
    } else if Path::new(&item.thumb_path).exists() {
        Path::new(&item.thumb_path)
    } else {
        Path::new(&item.file_path)
    };
    encode_annotated_for_mcp(path, &item.annotations)
        .ok()
        .map(|(bytes, mime)| {
            vec![json!({
                "type": "image",
                "data": BASE64.encode(bytes),
                "mimeType": mime
            })]
        })
        .unwrap_or_default()
}
