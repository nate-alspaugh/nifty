pub mod ai;
pub mod colors;
pub mod db;
pub mod embed;
pub mod media;
pub mod models;
pub mod url_import;

use db::Database;
use embed::{EmbedManager, EMBED_MODEL_ID};
use models::{
    AnnotationPoint, ChatMessage, ChatReply, Collection, ContextPack, EmbedStatus, Item, Settings,
    TasteEntry,
};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Semaphore;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportGhostPreview {
    slot_id: String,
    preview_path: Option<String>,
    is_video: bool,
    label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportBatchStartEvent {
    batch_id: String,
    total: usize,
    label: String,
    ghosts: Vec<ImportGhostPreview>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportBatchUpdateEvent {
    batch_id: String,
    total: usize,
    completed: usize,
    label: String,
    ghosts: Option<Vec<ImportGhostPreview>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportItemAddedEvent {
    batch_id: String,
    slot_id: Option<String>,
    completed: usize,
    total: usize,
    item: Item,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportBatchDoneEvent {
    batch_id: String,
    completed: usize,
    total: usize,
    error: Option<String>,
}

fn is_video_extension(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "mov" | "mp4" | "m4v" | "webm" | "mkv"
            )
        })
        .unwrap_or(false)
}

struct AppState {
    db: Arc<Mutex<Database>>,
    app_dir: PathBuf,
    ai_semaphore: Arc<Semaphore>,
    taste_generations: Arc<Mutex<HashMap<String, u64>>>,
    embed: Arc<EmbedManager>,
}

fn build_embed_status(db: &Arc<Mutex<Database>>, embed: &Arc<EmbedManager>) -> EmbedStatus {
    let (indexed_count, total_count) = db
        .lock()
        .map(|g| g.count_embeddings_for_model(EMBED_MODEL_ID))
        .unwrap_or((0, 0));
    let (running, device, dtype, dim, last_error) = embed.runtime_info();
    EmbedStatus {
        ready: embed.is_env_ready(),
        running,
        indexing: embed.indexing.load(std::sync::atomic::Ordering::Relaxed),
        model: EMBED_MODEL_ID.to_string(),
        device,
        dtype,
        dim,
        indexed_count,
        total_count,
        python_bin: embed.python_bin(),
        last_error,
    }
}

fn spawn_item_embedding(
    app: AppHandle,
    db: Arc<Mutex<Database>>,
    embed: Arc<EmbedManager>,
    item: Item,
) {
    if !embed.is_env_ready() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let embed_clone = Arc::clone(&embed);
        let item_clone = item.clone();
        let res = tokio::task::spawn_blocking(move || embed_clone.embed_item(&item_clone)).await;
        if let Ok(Ok(vec)) = res {
            if let Ok(guard) = db.lock() {
                let _ = guard.upsert_item_embedding(&item.id, EMBED_MODEL_ID, &vec);
            }
            let status = build_embed_status(&db, &embed);
            let _ = app.emit("nifty://embed-status", status);
        }
    });
}

fn spawn_background_index_missing(
    app: AppHandle,
    db: Arc<Mutex<Database>>,
    embed: Arc<EmbedManager>,
    force_all: bool,
) {
    if !embed.is_env_ready() {
        return;
    }
    if embed
        .indexing
        .compare_exchange(
            false,
            true,
            std::sync::atomic::Ordering::SeqCst,
            std::sync::atomic::Ordering::SeqCst,
        )
        .is_err()
    {
        return;
    }

    tauri::async_runtime::spawn(async move {
        let _ = app.emit("nifty://embed-status", build_embed_status(&db, &embed));

        let item_ids: Vec<String> = {
            let guard = match db.lock() {
                Ok(g) => g,
                Err(_) => {
                    embed.indexing.store(false, std::sync::atomic::Ordering::SeqCst);
                    return;
                }
            };
            if force_all {
                guard
                    .list_items("all", None, None, "recent")
                    .unwrap_or_default()
                    .into_iter()
                    .map(|it| it.id)
                    .collect()
            } else {
                guard
                    .list_unindexed_item_ids(EMBED_MODEL_ID)
                    .unwrap_or_default()
            }
        };

        // Warm up EmbeddingGemma 2 worker even if library is already indexed so search is instant
        let embed_warm = Arc::clone(&embed);
        let _ = tokio::task::spawn_blocking(move || embed_warm.warm_up()).await;
        let _ = app.emit("nifty://embed-status", build_embed_status(&db, &embed));

        for id in item_ids {
            let maybe_item = db.lock().ok().and_then(|g| g.get_item(&id).ok().flatten());
            let Some(item) = maybe_item else { continue };
            let embed_c = Arc::clone(&embed);
            let item_c = item.clone();
            if let Ok(Ok(vec)) =
                tokio::task::spawn_blocking(move || embed_c.embed_item(&item_c)).await
            {
                if let Ok(guard) = db.lock() {
                    let _ = guard.upsert_item_embedding(&item.id, EMBED_MODEL_ID, &vec);
                }
                let _ = app.emit("nifty://embed-status", build_embed_status(&db, &embed));
            }
        }

        embed.indexing.store(false, std::sync::atomic::Ordering::SeqCst);
        let _ = app.emit("nifty://embed-status", build_embed_status(&db, &embed));
    });
}

fn resolve_mcp_binary_path() -> String {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("nifty-mcp");
            if sibling.exists() {
                return sibling.to_string_lossy().to_string();
            }
        }
    }
    let bundled = PathBuf::from("/Applications/Nifty.app/Contents/MacOS/nifty-mcp");
    if bundled.exists() {
        return bundled.to_string_lossy().to_string();
    }
    "nifty-mcp".to_string()
}

fn schedule_collection_taste_refresh(
    app: AppHandle,
    db: Arc<Mutex<Database>>,
    semaphore: Arc<Semaphore>,
    taste_generations: Arc<Mutex<HashMap<String, u64>>>,
    collection_id: String,
    delay_ms: u64,
) {
    let gen = {
        let mut map = match taste_generations.lock() {
            Ok(m) => m,
            Err(_) => return,
        };
        let entry = map.entry(collection_id.clone()).or_insert(0);
        *entry += 1;
        *entry
    };

    tauri::async_runtime::spawn(async move {
        if delay_ms > 0 {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        }
        // Skip if a newer trigger superseded this one
        {
            let map = match taste_generations.lock() {
                Ok(m) => m,
                Err(_) => return,
            };
            if map.get(&collection_id).copied().unwrap_or(0) != gen {
                return;
            }
        }

        let _permit = match semaphore.acquire().await {
            Ok(p) => p,
            Err(_) => return,
        };

        let (col_name, previous_taste, items, litert_bin, model_path, backend, ready) = {
            let guard = match db.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            let s = guard.get_settings_dto(resolve_mcp_binary_path());
            let cols = match guard.list_collections() {
                Ok(c) => c,
                Err(_) => return,
            };
            let col = match cols.into_iter().find(|c| c.id == collection_id) {
                Some(c) => c,
                None => return,
            };
            let items = match guard.list_items("all", Some(&collection_id), None, "recent") {
                Ok(list) => list,
                Err(_) => return,
            };
            (
                col.name,
                col.latest_taste.map(|t| t.summary),
                items,
                s.litert_bin,
                s.model_path,
                s.backend,
                s.model_ready,
            )
        };

        if !ready || items.is_empty() {
            return;
        }

        let _ = app.emit("nifty://collection-taste-syncing", &collection_id);

        if let Ok((summary, palette)) = ai::synthesize_collection_taste_local(
            &col_name,
            previous_taste.as_deref(),
            &items,
            &litert_bin,
            &model_path,
            &backend,
        )
        .await
        {
            if let Ok(guard) = db.lock() {
                if let Ok(entry) = guard.append_taste_entry(
                    &collection_id,
                    &summary,
                    &palette,
                    items.len() as i64,
                    "ai",
                ) {
                    let _ = app.emit("nifty://collection-taste-updated", entry);
                }
            }
        }
    });
}

fn spawn_local_gemma_analysis(
    app: AppHandle,
    db: Arc<Mutex<Database>>,
    semaphore: Arc<Semaphore>,
    taste_generations: Arc<Mutex<HashMap<String, u64>>>,
    embed: Arc<EmbedManager>,
    item_id: String,
    media_type: String,
    file_path: String,
    thumb_path: String,
    duration_ms: Option<i64>,
) {
    tauri::async_runtime::spawn(async move {
        let _permit = match semaphore.acquire().await {
            Ok(p) => p,
            Err(_) => return,
        };

        let (litert_bin, model_path, backend, ready) = {
            let guard = match db.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            let s = guard.get_settings_dto(resolve_mcp_binary_path());
            (s.litert_bin, s.model_path, s.backend, s.model_ready)
        };

        if !ready {
            if let Ok(guard) = db.lock() {
                let _ = guard.set_item_ai_status(
                    &item_id,
                    "no_model",
                    Some("Select your local Gemma 4 .litertlm model path in Settings."),
                );
                if let Ok(Some(updated)) = guard.get_item(&item_id) {
                    let _ = app.emit("nifty://item-updated", updated);
                }
            }
            return;
        }

        if let Ok(guard) = db.lock() {
            let _ = guard.set_item_ai_status(&item_id, "analyzing", None);
            if let Ok(Some(updated)) = guard.get_item(&item_id) {
                let _ = app.emit("nifty://item-updated", updated);
            }
        }

        let is_video = media_type == "video";
        let mut temp_storyboard: Option<PathBuf> = None;
        let analysis_image_path = if is_video {
            let tmp = std::env::temp_dir().join(format!("nifty-sb-{}.jpg", item_id));
            let fp = PathBuf::from(&file_path);
            let dur = duration_ms.unwrap_or(3000);
            let tmp_clone = tmp.clone();
            match tokio::task::spawn_blocking(move || {
                media::build_video_storyboard(&fp, dur, &tmp_clone)
            })
            .await
            {
                Ok(Ok(sb_path)) => {
                    temp_storyboard = Some(sb_path.clone());
                    sb_path
                }
                _ => PathBuf::from(&thumb_path),
            }
        } else {
            PathBuf::from(&thumb_path)
        };

        let updated_collection_ids = match ai::analyze_screenshot_local(
            analysis_image_path.as_path(),
            &litert_bin,
            &model_path,
            &backend,
            is_video && temp_storyboard.is_some(),
        )
        .await
        {
            Ok(result) => {
                if let Ok(guard) = db.lock() {
                    if let Ok(updated) = guard.apply_ai_analysis(
                        &item_id,
                        &result.description,
                        &result.recreate_prompt,
                        &result.colors,
                        &result.tags,
                    ) {
                        let cids = updated.collection_ids.clone();
                        let updated_for_embed = updated.clone();
                        let _ = app.emit("nifty://item-updated", updated);
                        spawn_item_embedding(
                            app.clone(),
                            Arc::clone(&db),
                            Arc::clone(&embed),
                            updated_for_embed,
                        );
                        cids
                    } else {
                        Vec::new()
                    }
                } else {
                    Vec::new()
                }
            }
            Err(err) => {
                if let Ok(guard) = db.lock() {
                    let _ = guard.set_item_ai_status(&item_id, "error", Some(&err));
                    if let Ok(Some(updated)) = guard.get_item(&item_id) {
                        let _ = app.emit("nifty://item-updated", updated);
                    }
                }
                Vec::new()
            }
        };

        if let Some(sb) = temp_storyboard {
            let _ = std::fs::remove_file(sb);
        }

        drop(_permit);

        // Gently debounce-refresh taste briefs for any collections this item belongs to
        for cid in updated_collection_ids {
            schedule_collection_taste_refresh(
                app.clone(),
                Arc::clone(&db),
                Arc::clone(&semaphore),
                Arc::clone(&taste_generations),
                cid,
                3500,
            );
        }
    });
}

#[tauri::command]
fn list_items(
    state: State<'_, AppState>,
    scope: Option<String>,
    collection_id: Option<String>,
    search: Option<String>,
    sort: Option<String>,
) -> Result<Vec<Item>, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.list_items(
        scope.as_deref().unwrap_or("all"),
        collection_id.as_deref(),
        search.as_deref(),
        sort.as_deref().unwrap_or("recent"),
    )
}

#[tauri::command]
fn get_item(state: State<'_, AppState>, item_id: String) -> Result<Option<Item>, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.get_item(&item_id)
}

#[tauri::command]
async fn paste_from_clipboard(
    app: AppHandle,
    state: State<'_, AppState>,
    collection_id: Option<String>,
) -> Result<Vec<Item>, String> {
    // 1. Copied Finder files (images or videos)
    let copied_paths = tokio::task::spawn_blocking(media::read_clipboard_media_paths)
        .await
        .map_err(|e| format!("Clipboard task failed: {e}"))?;

    if !copied_paths.is_empty() {
        let path_strings: Vec<String> = copied_paths
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        return ingest_paths(app, &state, path_strings, collection_id, None).await;
    }

    // 2. Copied URL (e.g., X/Twitter post, YouTube/Vimeo, Dribbble, or direct media link)
    let copied_url = tokio::task::spawn_blocking(url_import::read_clipboard_url)
        .await
        .map_err(|e| format!("Clipboard task failed: {e}"))?;

    if let Some(url) = copied_url {
        return ingest_from_url(app, &state, url, collection_id).await;
    }

    // 3. Raw bitmap image on clipboard (e.g., Cmd+Shift+Ctrl+4 screenshot or Copy Image)
    let bytes = tokio::task::spawn_blocking(media::read_clipboard_image_bytes)
        .await
        .map_err(|e| format!("Clipboard task failed: {e}"))??;

    let batch_id = Uuid::new_v4().to_string();
    let slot_id = format!("{batch_id}-0");
    let _ = app.emit(
        "nifty://import-batch-start",
        ImportBatchStartEvent {
            batch_id: batch_id.clone(),
            total: 1,
            label: "Pasting screenshot…".to_string(),
            ghosts: vec![ImportGhostPreview {
                slot_id: slot_id.clone(),
                preview_path: None,
                is_video: false,
                label: "Pasting screenshot…".to_string(),
            }],
        },
    );

    let app_dir = state.app_dir.clone();
    let saved_res = tokio::task::spawn_blocking(move || media::save_image_bytes(&app_dir, &bytes))
        .await
        .map_err(|e| format!("Image processing failed: {e}"))?;

    let saved = match saved_res {
        Ok(s) => s,
        Err(err) => {
            let _ = app.emit(
                "nifty://import-batch-done",
                ImportBatchDoneEvent {
                    batch_id,
                    completed: 0,
                    total: 1,
                    error: Some(err.clone()),
                },
            );
            return Err(err);
        }
    };

    let item = match finalize_saved_item(&app, &state, saved, "Pasted screenshot", collection_id, None) {
        Ok(it) => it,
        Err(err) => {
            let _ = app.emit(
                "nifty://import-batch-done",
                ImportBatchDoneEvent {
                    batch_id,
                    completed: 0,
                    total: 1,
                    error: Some(err.clone()),
                },
            );
            return Err(err);
        }
    };

    let _ = app.emit(
        "nifty://import-item-added",
        ImportItemAddedEvent {
            batch_id: batch_id.clone(),
            slot_id: Some(slot_id),
            completed: 1,
            total: 1,
            item: item.clone(),
        },
    );
    let _ = app.emit(
        "nifty://import-batch-done",
        ImportBatchDoneEvent {
            batch_id,
            completed: 1,
            total: 1,
            error: None,
        },
    );
    Ok(vec![item])
}

#[tauri::command]
async fn import_from_url(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    collection_id: Option<String>,
) -> Result<Vec<Item>, String> {
    ingest_from_url(app, &state, url, collection_id).await
}

async fn ingest_from_url(
    app: AppHandle,
    state: &State<'_, AppState>,
    url: String,
    collection_id: Option<String>,
) -> Result<Vec<Item>, String> {
    let host = url_import::host_label(&url);
    let batch_id = Uuid::new_v4().to_string();
    let initial_slot = format!("{batch_id}-init");

    let _ = app.emit(
        "nifty://import-batch-start",
        ImportBatchStartEvent {
            batch_id: batch_id.clone(),
            total: 1,
            label: format!("Fetching media from {host}…"),
            ghosts: vec![ImportGhostPreview {
                slot_id: initial_slot,
                preview_path: None,
                is_video: false,
                label: format!("Fetching from {host}…"),
            }],
        },
    );

    let downloaded = match tokio::task::spawn_blocking(move || url_import::fetch_media_from_url(&url))
        .await
        .map_err(|e| format!("URL import task failed: {e}"))
    {
        Ok(Ok(d)) => d,
        Ok(Err(err)) | Err(err) => {
            let _ = app.emit(
                "nifty://import-batch-done",
                ImportBatchDoneEvent {
                    batch_id,
                    completed: 0,
                    total: 1,
                    error: Some(err.clone()),
                },
            );
            return Err(err);
        }
    };

    let total = downloaded.files.len();
    let ghosts: Vec<ImportGhostPreview> = downloaded
        .files
        .iter()
        .enumerate()
        .map(|(idx, (p, _))| {
            let is_vid = is_video_extension(p);
            ImportGhostPreview {
                slot_id: format!("{batch_id}-{idx}"),
                preview_path: if is_vid {
                    None
                } else {
                    Some(p.to_string_lossy().to_string())
                },
                is_video: is_vid,
                label: if is_vid {
                    "Compressing clip…".to_string()
                } else {
                    "Processing image…".to_string()
                },
            }
        })
        .collect();

    let _ = app.emit(
        "nifty://import-batch-update",
        ImportBatchUpdateEvent {
            batch_id: batch_id.clone(),
            total,
            completed: 0,
            label: if total == 1 {
                format!("Processing media from {host}…")
            } else {
                format!("Processing {total} items from {host}…")
            },
            ghosts: Some(ghosts.clone()),
        },
    );

    let mut created = Vec::new();
    for (idx, (temp_path, suggested_title)) in downloaded.files.iter().enumerate() {
        let slot_id = ghosts[idx].slot_id.clone();
        let is_vid = ghosts[idx].is_video;

        let _ = app.emit(
            "nifty://import-batch-update",
            ImportBatchUpdateEvent {
                batch_id: batch_id.clone(),
                total,
                completed: idx,
                label: if is_vid {
                    format!("Compressing clip {} of {}…", idx + 1, total)
                } else if total > 1 {
                    format!("Saving {} of {}…", idx + 1, total)
                } else {
                    format!("Saving from {host}…")
                },
                ghosts: None,
            },
        );

        let app_dir = state.app_dir.clone();
        let path_clone = temp_path.clone();

        let saved = match tokio::task::spawn_blocking(move || {
            media::save_media_from_path(&app_dir, &path_clone)
        })
        .await
        .map_err(|e| format!("Media processing failed: {e}"))
        {
            Ok(Ok(s)) => s,
            Ok(Err(err)) | Err(err) => {
                let _ = app.emit(
                    "nifty://import-batch-done",
                    ImportBatchDoneEvent {
                        batch_id,
                        completed: created.len(),
                        total,
                        error: Some(err.clone()),
                    },
                );
                return Err(err);
            }
        };

        let item = match finalize_saved_item(
            &app,
            &state,
            saved,
            suggested_title,
            collection_id.clone(),
            Some(&downloaded.source_url),
        ) {
            Ok(it) => it,
            Err(err) => {
                let _ = app.emit(
                    "nifty://import-batch-done",
                    ImportBatchDoneEvent {
                        batch_id,
                        completed: created.len(),
                        total,
                        error: Some(err.clone()),
                    },
                );
                return Err(err);
            }
        };

        created.push(item.clone());
        let _ = app.emit(
            "nifty://import-item-added",
            ImportItemAddedEvent {
                batch_id: batch_id.clone(),
                slot_id: Some(slot_id),
                completed: created.len(),
                total,
                item,
            },
        );
    }

    let _ = app.emit(
        "nifty://import-batch-done",
        ImportBatchDoneEvent {
            batch_id,
            completed: created.len(),
            total,
            error: None,
        },
    );

    Ok(created)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    url_import::open_external_url(&url)
}

#[tauri::command]
fn import_image_bytes(
    app: AppHandle,
    state: State<'_, AppState>,
    bytes: Vec<u8>,
    title: Option<String>,
    collection_id: Option<String>,
) -> Result<Item, String> {
    let label = title
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| "Screenshot".to_string());
    ingest_bytes(app, &state, &bytes, &label, collection_id, None)
}

#[tauri::command]
async fn import_image_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
    collection_id: Option<String>,
) -> Result<Vec<Item>, String> {
    ingest_paths(app, &state, paths, collection_id, None).await
}

async fn ingest_paths(
    app: AppHandle,
    state: &State<'_, AppState>,
    paths: Vec<String>,
    collection_id: Option<String>,
    source_url: Option<&str>,
) -> Result<Vec<Item>, String> {
    let total = paths.len();
    if total == 0 {
        return Ok(Vec::new());
    }

    let batch_id = Uuid::new_v4().to_string();
    let ghosts: Vec<ImportGhostPreview> = paths
        .iter()
        .enumerate()
        .map(|(idx, raw)| {
            let p = PathBuf::from(raw);
            let is_vid = is_video_extension(&p);
            ImportGhostPreview {
                slot_id: format!("{batch_id}-{idx}"),
                preview_path: if is_vid { None } else { Some(raw.clone()) },
                is_video: is_vid,
                label: if is_vid {
                    "Compressing video…".to_string()
                } else {
                    "Importing…".to_string()
                },
            }
        })
        .collect();

    let has_video = ghosts.iter().any(|g| g.is_video);
    let _ = app.emit(
        "nifty://import-batch-start",
        ImportBatchStartEvent {
            batch_id: batch_id.clone(),
            total,
            label: if total == 1 {
                if has_video {
                    "Compressing screen recording…".to_string()
                } else {
                    "Importing image…".to_string()
                }
            } else {
                format!("Importing {total} items…")
            },
            ghosts: ghosts.clone(),
        },
    );

    let mut created = Vec::new();
    for (idx, raw) in paths.into_iter().enumerate() {
        let slot_id = ghosts[idx].slot_id.clone();
        let is_vid = ghosts[idx].is_video;

        let _ = app.emit(
            "nifty://import-batch-update",
            ImportBatchUpdateEvent {
                batch_id: batch_id.clone(),
                total,
                completed: idx,
                label: if is_vid {
                    if total == 1 {
                        "Compressing screen recording…".to_string()
                    } else {
                        format!("Compressing clip {} of {}…", idx + 1, total)
                    }
                } else if total == 1 {
                    "Importing image…".to_string()
                } else {
                    format!("Importing {} of {}…", idx + 1, total)
                },
                ghosts: None,
            },
        );

        let path = PathBuf::from(&raw);
        let app_dir = state.app_dir.clone();
        let path_clone = path.clone();

        let saved = match tokio::task::spawn_blocking(move || {
            media::save_media_from_path(&app_dir, &path_clone)
        })
        .await
        .map_err(|e| format!("Media import task failed: {e}"))
        {
            Ok(Ok(s)) => s,
            Ok(Err(err)) | Err(err) => {
                let _ = app.emit(
                    "nifty://import-batch-done",
                    ImportBatchDoneEvent {
                        batch_id,
                        completed: created.len(),
                        total,
                        error: Some(err.clone()),
                    },
                );
                return Err(err);
            }
        };

        let title = path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "Media".to_string());

        let item = match finalize_saved_item(
            &app,
            &state,
            saved,
            &title,
            collection_id.clone(),
            source_url,
        ) {
            Ok(it) => it,
            Err(err) => {
                let _ = app.emit(
                    "nifty://import-batch-done",
                    ImportBatchDoneEvent {
                        batch_id,
                        completed: created.len(),
                        total,
                        error: Some(err.clone()),
                    },
                );
                return Err(err);
            }
        };

        created.push(item.clone());
        let _ = app.emit(
            "nifty://import-item-added",
            ImportItemAddedEvent {
                batch_id: batch_id.clone(),
                slot_id: Some(slot_id),
                completed: created.len(),
                total,
                item,
            },
        );
    }

    let _ = app.emit(
        "nifty://import-batch-done",
        ImportBatchDoneEvent {
            batch_id,
            completed: created.len(),
            total,
            error: None,
        },
    );

    Ok(created)
}

fn finalize_saved_item(
    app: &AppHandle,
    state: &State<'_, AppState>,
    saved: media::SavedMedia,
    title: &str,
    collection_id: Option<String>,
    source_url: Option<&str>,
) -> Result<Item, String> {
    let (item, model_ready) = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let ready = db.get_settings_dto(resolve_mcp_binary_path()).model_ready;
        let status = if ready { "analyzing" } else { "no_model" };
        let item = db.insert_item(
            &saved.id,
            title,
            &saved.media_type,
            saved.duration_ms,
            &saved.file_path,
            &saved.thumb_path,
            source_url,
            saved.width,
            saved.height,
            &saved.colors,
            status,
            collection_id.as_deref(),
        )?;
        (item, ready)
    };

    // Immediately index raw pixels into EmbeddingGemma 2 so visual search works even before Gemma 4 finishes
    spawn_item_embedding(
        app.clone(),
        Arc::clone(&state.db),
        Arc::clone(&state.embed),
        item.clone(),
    );

    if model_ready {
        spawn_local_gemma_analysis(
            app.clone(),
            Arc::clone(&state.db),
            Arc::clone(&state.ai_semaphore),
            Arc::clone(&state.taste_generations),
            Arc::clone(&state.embed),
            item.id.clone(),
            item.media_type.clone(),
            item.file_path.clone(),
            item.thumb_path.clone(),
            item.duration_ms,
        );
    }
    Ok(item)
}

fn ingest_bytes(
    app: AppHandle,
    state: &State<'_, AppState>,
    bytes: &[u8],
    title: &str,
    collection_id: Option<String>,
    source_url: Option<&str>,
) -> Result<Item, String> {
    let saved = media::save_image_bytes(&state.app_dir, bytes)?;
    finalize_saved_item(&app, state, saved, title, collection_id, source_url)
}

#[tauri::command]
fn copy_item_to_clipboard(state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let item = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.get_item(&item_id)?
            .ok_or_else(|| "Item not found".to_string())?
    };
    media::copy_file_to_clipboard(PathBuf::from(&item.file_path).as_path(), item.media_type == "video")
}

#[tauri::command]
fn reanalyze_item(app: AppHandle, state: State<'_, AppState>, item_id: String) -> Result<Item, String> {
    let item = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let settings = db.get_settings_dto(resolve_mcp_binary_path());
        if !settings.model_ready {
            return Err("Configure your local Gemma 4 model path in Settings first.".to_string());
        }
        db.set_item_ai_status(&item_id, "analyzing", None)?;
        db.get_item(&item_id)?
            .ok_or_else(|| "Item not found".to_string())?
    };

    spawn_local_gemma_analysis(
        app,
        Arc::clone(&state.db),
        Arc::clone(&state.ai_semaphore),
        Arc::clone(&state.taste_generations),
        Arc::clone(&state.embed),
        item.id.clone(),
        item.media_type.clone(),
        item.file_path.clone(),
        item.thumb_path.clone(),
        item.duration_ms,
    );
    Ok(item)
}

#[tauri::command]
fn add_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    tag: String,
) -> Result<Item, String> {
    let updated = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.add_tag_to_item(&item_id, &tag)?
    };
    spawn_item_embedding(app, Arc::clone(&state.db), Arc::clone(&state.embed), updated.clone());
    Ok(updated)
}

#[tauri::command]
fn remove_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    tag: String,
) -> Result<Item, String> {
    let updated = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.remove_tag_from_item(&item_id, &tag)?
    };
    spawn_item_embedding(app, Arc::clone(&state.db), Arc::clone(&state.embed), updated.clone());
    Ok(updated)
}

#[tauri::command]
fn update_description(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    description: String,
) -> Result<Item, String> {
    let updated = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.update_item_description(&item_id, &description)?
    };
    spawn_item_embedding(app, Arc::clone(&state.db), Arc::clone(&state.embed), updated.clone());
    Ok(updated)
}

#[tauri::command]
fn update_notes(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    notes: String,
) -> Result<Item, String> {
    let updated = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.update_item_notes(&item_id, &notes)?
    };
    spawn_item_embedding(app, Arc::clone(&state.db), Arc::clone(&state.embed), updated.clone());
    Ok(updated)
}

#[tauri::command]
fn add_annotation(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    kind: String,
    points: Vec<AnnotationPoint>,
    comment: String,
    color: Option<String>,
    timestamp_ms: Option<i64>,
) -> Result<Item, String> {
    let updated = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.add_annotation(
            &item_id,
            &kind,
            &points,
            &comment,
            color.as_deref().unwrap_or("#FF5A36"),
            timestamp_ms,
        )?
    };
    spawn_item_embedding(app, Arc::clone(&state.db), Arc::clone(&state.embed), updated.clone());
    Ok(updated)
}

#[tauri::command]
fn update_annotation_comment(
    app: AppHandle,
    state: State<'_, AppState>,
    annotation_id: String,
    comment: String,
) -> Result<Item, String> {
    let updated = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.update_annotation_comment(&annotation_id, &comment)?
    };
    spawn_item_embedding(app, Arc::clone(&state.db), Arc::clone(&state.embed), updated.clone());
    Ok(updated)
}

#[tauri::command]
fn delete_annotation(
    state: State<'_, AppState>,
    annotation_id: String,
) -> Result<Item, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.delete_annotation(&annotation_id)
}

#[tauri::command]
fn trash_item(state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.set_item_trashed(&item_id, true)
}

#[tauri::command]
fn restore_item(state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.set_item_trashed(&item_id, false)
}

#[tauri::command]
fn delete_item_permanently(state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    if let Some((orig, thumb)) = db.delete_item_permanently(&item_id)? {
        media::remove_media_files(&orig, &thumb);
    }
    Ok(())
}

#[tauri::command]
fn empty_trash(state: State<'_, AppState>) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    let paths = db.empty_trash()?;
    for (orig, thumb) in paths {
        media::remove_media_files(&orig, &thumb);
    }
    Ok(())
}

#[tauri::command]
fn list_collections(state: State<'_, AppState>) -> Result<Vec<Collection>, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.list_collections()
}

#[tauri::command]
fn create_collection(state: State<'_, AppState>, name: String) -> Result<Collection, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.create_collection(&name)
}

#[tauri::command]
fn rename_collection(state: State<'_, AppState>, id: String, name: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.rename_collection(&id, &name)
}

#[tauri::command]
fn delete_collection(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.delete_collection(&id)
}

#[tauri::command]
fn toggle_item_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    collection_id: String,
) -> Result<Item, String> {
    let item = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        db.toggle_item_collection(&item_id, &collection_id)?
    };

    // If item was added to this collection, schedule a gentle debounced taste synthesis
    if item.collection_ids.contains(&collection_id) {
        schedule_collection_taste_refresh(
            app,
            Arc::clone(&state.db),
            Arc::clone(&state.ai_semaphore),
            Arc::clone(&state.taste_generations),
            collection_id,
            2500,
        );
    }

    Ok(item)
}

#[tauri::command]
fn bulk_add_to_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    item_ids: Vec<String>,
    collection_id: String,
) -> Result<usize, String> {
    if item_ids.is_empty() {
        return Ok(0);
    }
    let count = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        for id in &item_ids {
            db.add_item_to_collection(id, &collection_id)?;
        }
        item_ids.len()
    };

    schedule_collection_taste_refresh(
        app,
        Arc::clone(&state.db),
        Arc::clone(&state.ai_semaphore),
        Arc::clone(&state.taste_generations),
        collection_id,
        2500,
    );

    Ok(count)
}

#[tauri::command]
fn bulk_remove_from_collection(
    state: State<'_, AppState>,
    item_ids: Vec<String>,
    collection_id: String,
) -> Result<usize, String> {
    if item_ids.is_empty() {
        return Ok(0);
    }
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    for id in &item_ids {
        db.remove_item_from_collection(id, &collection_id)?;
    }
    Ok(item_ids.len())
}

#[tauri::command]
fn bulk_delete_items_permanently(
    state: State<'_, AppState>,
    item_ids: Vec<String>,
) -> Result<usize, String> {
    if item_ids.is_empty() {
        return Ok(0);
    }
    let deleted_paths: Vec<(String, String)> = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let mut paths = Vec::new();
        for id in &item_ids {
            if let Ok(Some((orig, thumb))) = db.delete_item_permanently(id) {
                paths.push((orig, thumb));
            }
        }
        paths
    };

    for (orig, thumb) in &deleted_paths {
        media::remove_media_files(orig, thumb);
    }
    Ok(deleted_paths.len())
}

#[tauri::command]
fn save_context_pack(
    state: State<'_, AppState>,
    id: Option<String>,
    item_ids: Vec<String>,
    note: String,
) -> Result<ContextPack, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.upsert_context_pack(id.as_deref(), &item_ids, &note)
}

#[tauri::command]
fn get_active_context_pack(state: State<'_, AppState>) -> Result<Option<ContextPack>, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.get_latest_context_pack()
}

#[tauri::command]
fn clear_context_pack(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.delete_context_pack(&id)
}

// --- Collection Taste & Timeline ---

#[tauri::command]
fn list_taste_history(
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<Vec<TasteEntry>, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.list_taste_history(&collection_id)
}

#[tauri::command]
fn save_manual_taste(
    state: State<'_, AppState>,
    collection_id: String,
    summary: String,
) -> Result<TasteEntry, String> {
    let trimmed = summary.trim();
    if trimmed.is_empty() {
        return Err("Taste description cannot be empty.".to_string());
    }
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    let items = db.list_items("all", Some(&collection_id), None, "recent")?;
    let palette = ai::aggregate_palette(&items, 5);
    db.append_taste_entry(&collection_id, trimmed, &palette, items.len() as i64, "manual")
}

#[tauri::command]
fn restore_taste_version(
    state: State<'_, AppState>,
    collection_id: String,
    entry_id: String,
) -> Result<TasteEntry, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.restore_taste_entry(&collection_id, &entry_id)
}

#[tauri::command]
async fn refresh_collection_taste(
    app: AppHandle,
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<TasteEntry, String> {
    let _permit = state
        .ai_semaphore
        .acquire()
        .await
        .map_err(|_| "AI queue interrupted".to_string())?;

    let (col_name, previous_taste, items, litert_bin, model_path, backend, ready) = {
        let guard = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let s = guard.get_settings_dto(resolve_mcp_binary_path());
        let cols = guard.list_collections()?;
        let col = cols
            .into_iter()
            .find(|c| c.id == collection_id)
            .ok_or_else(|| "Collection not found".to_string())?;
        let items = guard.list_items("all", Some(&collection_id), None, "recent")?;
        (
            col.name,
            col.latest_taste.map(|t| t.summary),
            items,
            s.litert_bin,
            s.model_path,
            s.backend,
            s.model_ready,
        )
    };

    if !ready {
        return Err("Configure your local Gemma 4 model in Settings first.".to_string());
    }
    if items.is_empty() {
        return Err("Add at least one screenshot to this collection first.".to_string());
    }

    let (summary, palette) = ai::synthesize_collection_taste_local(
        &col_name,
        previous_taste.as_deref(),
        &items,
        &litert_bin,
        &model_path,
        &backend,
    )
    .await?;

    let entry = {
        let guard = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        guard.append_taste_entry(&collection_id, &summary, &palette, items.len() as i64, "ai")?
    };

    let _ = app.emit("nifty://collection-taste-updated", entry.clone());
    Ok(entry)
}

// --- Context-Aware Local Gemma 4 Chat ---

#[tauri::command]
fn list_chat_messages(
    state: State<'_, AppState>,
    scope_key: String,
) -> Result<Vec<ChatMessage>, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.list_chat_messages(&scope_key)
}

#[tauri::command]
fn clear_chat_messages(state: State<'_, AppState>, scope_key: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    db.clear_chat_messages(&scope_key)
}

#[tauri::command]
async fn send_chat_message(
    state: State<'_, AppState>,
    scope_type: String, // "library" | "collection"
    collection_id: Option<String>,
    message: String,
) -> Result<ChatReply, String> {
    let clean_msg = message.trim().to_string();
    if clean_msg.is_empty() {
        return Err("Message cannot be empty.".to_string());
    }

    let scope_key = match (scope_type.as_str(), collection_id.as_deref()) {
        ("collection", Some(cid)) => format!("collection:{cid}"),
        _ => "library".to_string(),
    };

    let (scope_label, taste_brief, items, history, user_msg, litert_bin, model_path, backend, ready) = {
        let guard = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let s = guard.get_settings_dto(resolve_mcp_binary_path());

        let (scope_label, taste_brief, items) = if scope_type == "collection" {
            let cid = collection_id
                .as_deref()
                .ok_or_else(|| "Missing collection_id for collection chat".to_string())?;
            let cols = guard.list_collections()?;
            let col = cols
                .into_iter()
                .find(|c| c.id == cid)
                .ok_or_else(|| "Collection not found".to_string())?;
            let items = guard.list_items("all", Some(cid), None, "recent")?;
            (
                format!("Collection: {}", col.name),
                col.latest_taste.map(|t| t.summary),
                items,
            )
        } else {
            let items = guard.list_items("all", None, None, "recent")?;
            ("Entire Library".to_string(), None, items)
        };

        let history = guard.list_chat_messages(&scope_key)?;
        let user_msg = guard.append_chat_message(&scope_key, "user", &clean_msg, &[])?;

        (
            scope_label,
            taste_brief,
            items,
            history,
            user_msg,
            s.litert_bin,
            s.model_path,
            s.backend,
            s.model_ready,
        )
    };

    if !ready {
        return Err("Configure your local Gemma 4 model path in Settings first.".to_string());
    }

    let _permit = state
        .ai_semaphore
        .acquire()
        .await
        .map_err(|_| "AI queue interrupted".to_string())?;

    let (reply_text, ref_ids) = ai::chat_with_context_local(
        &scope_label,
        taste_brief.as_deref(),
        &items,
        &history,
        &clean_msg,
        &litert_bin,
        &model_path,
        &backend,
    )
    .await?;

    let (assistant_msg, referenced_items) = {
        let guard = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let assistant_msg =
            guard.append_chat_message(&scope_key, "assistant", &reply_text, &ref_ids)?;
        let mut resolved = Vec::new();
        for id in &ref_ids {
            if let Ok(Some(it)) = guard.get_item(id) {
                resolved.push(it);
            }
        }
        (assistant_msg, resolved)
    };

    Ok(ChatReply {
        user_message: user_msg,
        assistant_message: assistant_msg,
        referenced_items,
    })
}

// --- Settings ---

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    Ok(db.get_settings_dto(resolve_mcp_binary_path()))
}

#[tauri::command]
fn save_settings(
    state: State<'_, AppState>,
    model_path: Option<String>,
    litert_bin: Option<String>,
    backend: Option<String>,
) -> Result<Settings, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    if let Some(mp) = model_path {
        db.set_setting("gemma_model_path", mp.trim())?;
    }
    if let Some(bin) = litert_bin {
        db.set_setting("litert_bin", bin.trim())?;
    }
    if let Some(b) = backend {
        db.set_setting("gemma_backend", b.trim())?;
    }
    Ok(db.get_settings_dto(resolve_mcp_binary_path()))
}

#[tauri::command]
async fn test_local_gemma(
    state: State<'_, AppState>,
    model_path_override: Option<String>,
    litert_bin_override: Option<String>,
    backend_override: Option<String>,
) -> Result<String, String> {
    let (litert_bin, model_path, backend) = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let s = db.get_settings_dto(resolve_mcp_binary_path());
        (
            litert_bin_override
                .filter(|v| !v.trim().is_empty())
                .unwrap_or(s.litert_bin),
            model_path_override
                .filter(|v| !v.trim().is_empty())
                .unwrap_or(s.model_path),
            backend_override
                .filter(|v| !v.trim().is_empty())
                .unwrap_or(s.backend),
        )
    };

    ai::test_local_gemma(&litert_bin, &model_path, &backend).await
}

#[tauri::command]
fn get_embed_status(state: State<'_, AppState>) -> EmbedStatus {
    build_embed_status(&state.db, &state.embed)
}

#[tauri::command]
fn reindex_embeddings(
    app: AppHandle,
    state: State<'_, AppState>,
    force_all: Option<bool>,
) -> Result<EmbedStatus, String> {
    if !state.embed.is_env_ready() {
        return Err(
            "EmbeddingGemma 2 environment not found at ~/.nifty/embed-venv".to_string(),
        );
    }
    spawn_background_index_missing(
        app,
        Arc::clone(&state.db),
        Arc::clone(&state.embed),
        force_all.unwrap_or(false),
    );
    Ok(build_embed_status(&state.db, &state.embed))
}

#[tauri::command]
async fn semantic_search_items(
    state: State<'_, AppState>,
    scope: Option<String>,
    collection_id: Option<String>,
    query: String,
    sort: Option<String>,
) -> Result<Vec<Item>, String> {
    let trimmed = query.trim().to_string();
    let (all_items, embeddings) = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let items = db.list_items(
            scope.as_deref().unwrap_or("all"),
            collection_id.as_deref(),
            None,
            sort.as_deref().unwrap_or("recent"),
        )?;
        let vecs = db.list_embeddings_for_model(EMBED_MODEL_ID)?;
        (items, vecs)
    };

    if trimmed.is_empty() {
        return Ok(all_items);
    }

    let query_vec = if !embeddings.is_empty() && state.embed.is_env_ready() {
        let embed_c = Arc::clone(&state.embed);
        let q_c = trimmed.clone();
        tokio::task::spawn_blocking(move || embed_c.embed_query(&q_c))
            .await
            .ok()
            .and_then(|r| r.ok())
    } else {
        None
    };

    Ok(embed::hybrid_rank_items(
        all_items,
        &trimmed,
        query_vec.as_deref(),
        &embeddings,
    ))
}

#[tauri::command]
async fn find_similar_items(
    state: State<'_, AppState>,
    item_id: String,
    collection_id: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<Item>, String> {
    let max_results = limit.unwrap_or(16).clamp(1, 50);

    let (source_item, mut source_vec, candidates, embeddings) = {
        let db = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        let src = db
            .get_item(&item_id)?
            .ok_or_else(|| "Item not found".to_string())?;
        let sv = db.get_item_embedding(&item_id, EMBED_MODEL_ID)?;
        let list = db.list_items("all", collection_id.as_deref(), None, "recent")?;
        let vecs = db.list_embeddings_for_model(EMBED_MODEL_ID)?;
        (src, sv, list, vecs)
    };

    if source_vec.is_none() && state.embed.is_env_ready() {
        let embed_c = Arc::clone(&state.embed);
        let src_c = source_item.clone();
        if let Ok(Ok(vec)) = tokio::task::spawn_blocking(move || embed_c.embed_item(&src_c)).await {
            if let Ok(db) = state.db.lock() {
                let _ = db.upsert_item_embedding(&source_item.id, EMBED_MODEL_ID, &vec);
            }
            source_vec = Some(vec);
        }
    }

    let Some(sv) = source_vec else {
        return Err("Index your library with EmbeddingGemma 2 first to find visually similar shots.".to_string());
    };

    let mut scored: Vec<(f32, Item)> = candidates
        .into_iter()
        .filter(|it| it.id != item_id)
        .filter_map(|it| {
            let v = embeddings.get(&it.id)?;
            let sim = embed::cosine_similarity(&sv, v);
            Some((sim, it))
        })
        .collect();

    scored.sort_by(|a, b| {
        b.0.partial_cmp(&a.0)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    Ok(scored
        .into_iter()
        .take(max_results)
        .map(|(_, it)| it)
        .collect())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let app_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app data dir: {e}"))?;
            let db_path = app_dir.join("nifty.db");
            let database = Database::open(&db_path)?;

            // One-time refresh: replace any previously AI-guessed hex palettes with true pixel extraction
            if database.get_setting("pixel_colors_v2").is_none() {
                if let Ok(existing) = database.list_items("all", None, None, "recent") {
                    for it in existing {
                        let source = if it.media_type == "video" {
                            &it.thumb_path
                        } else {
                            &it.file_path
                        };
                        if let Ok(img) = image::open(source) {
                            let fresh = colors::extract_dominant_colors(&img, 5);
                            let _ = database.update_item_colors(&it.id, &fresh);
                        }
                    }
                }
                let _ = database.set_setting("pixel_colors_v2", "1");
            }

            let db_arc = Arc::new(Mutex::new(database));
            let embed_arc = Arc::new(EmbedManager::new(app_dir.clone()));

            app.manage(AppState {
                db: Arc::clone(&db_arc),
                app_dir,
                ai_semaphore: Arc::new(Semaphore::new(1)),
                taste_generations: Arc::new(Mutex::new(HashMap::new())),
                embed: Arc::clone(&embed_arc),
            });

            // Warm up EmbeddingGemma 2 and gently index any unindexed items in the background
            spawn_background_index_missing(app.handle().clone(), db_arc, embed_arc, false);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_items,
            semantic_search_items,
            find_similar_items,
            get_embed_status,
            reindex_embeddings,
            get_item,
            paste_from_clipboard,
            import_from_url,
            open_external_url,
            import_image_bytes,
            import_image_paths,
            copy_item_to_clipboard,
            reanalyze_item,
            add_tag,
            remove_tag,
            update_description,
            update_notes,
            add_annotation,
            update_annotation_comment,
            delete_annotation,
            trash_item,
            restore_item,
            delete_item_permanently,
            bulk_delete_items_permanently,
            empty_trash,
            list_collections,
            create_collection,
            rename_collection,
            delete_collection,
            toggle_item_collection,
            bulk_add_to_collection,
            bulk_remove_from_collection,
            save_context_pack,
            get_active_context_pack,
            clear_context_pack,
            list_taste_history,
            save_manual_taste,
            restore_taste_version,
            refresh_collection_taste,
            list_chat_messages,
            clear_chat_messages,
            send_chat_message,
            get_settings,
            save_settings,
            test_local_gemma,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nifty");
}
