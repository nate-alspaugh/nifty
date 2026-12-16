use crate::models::Item;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;

pub const EMBED_MODEL_ID: &str = "google/embeddinggemma-2";
pub const EMBED_DIM: usize = 768;

const EMBED_WORKER_SCRIPT: &str = include_str!("../scripts/embed_worker.py");

pub fn default_embed_python_bin() -> String {
    if let Ok(home) = std::env::var("HOME") {
        let candidate = PathBuf::from(home)
            .join(".nifty")
            .join("embed-venv")
            .join("bin")
            .join("python");
        if candidate.exists() {
            return candidate.to_string_lossy().to_string();
        }
    }
    String::new()
}

pub fn ensure_worker_script(app_dir: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(app_dir).map_err(|e| format!("Failed creating app dir: {e}"))?;
    let script_path = app_dir.join("embed_worker.py");
    let needs_write = match fs::read_to_string(&script_path) {
        Ok(existing) => existing != EMBED_WORKER_SCRIPT,
        Err(_) => true,
    };
    if needs_write {
        fs::write(&script_path, EMBED_WORKER_SCRIPT)
            .map_err(|e| format!("Failed writing embed_worker.py: {e}"))?;
    }
    Ok(script_path)
}

/// Converts a slice of f32 values to compact little-endian bytes for SQLite BLOB storage.
pub fn encode_vector_blob(vec: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vec.len() * 4);
    for &v in vec {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    bytes
}

/// Decodes little-endian f32 bytes back into a float vector.
pub fn decode_vector_blob(bytes: &[u8]) -> Option<Vec<f32>> {
    if bytes.is_empty() || bytes.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        let v = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        if !v.is_finite() {
            return None;
        }
        out.push(v);
    }
    Some(out)
}

/// Cosine similarity between two L2-normalized vectors (safe if unnormalized too).
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for i in 0..a.len() {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    let denom = (na * nb).sqrt();
    if denom > 1e-6 {
        (dot / denom).clamp(-1.0, 1.0)
    } else {
        0.0
    }
}

/// Builds a concise, high-signal text payload interleaved alongside `<|image|>` for EmbeddingGemma 2.
pub fn build_item_embed_text(item: &Item) -> String {
    let mut parts: Vec<String> = Vec::new();
    let title = item.title.trim();
    if !title.is_empty() && !title.eq_ignore_ascii_case("Screenshot") {
        parts.push(title.to_string());
    }
    if !item.description.trim().is_empty() {
        parts.push(item.description.trim().to_string());
    }
    if !item.tags.is_empty() {
        parts.push(format!("Tags: {}", item.tags.join(", ")));
    }
    if !item.colors.is_empty() {
        let palette: Vec<String> = item
            .colors
            .iter()
            .take(5)
            .map(|c| c.name.clone())
            .collect();
        parts.push(format!("Colors: {}", palette.join(", ")));
    }
    if !item.notes.trim().is_empty() {
        parts.push(format!("Designer notes: {}", item.notes.trim()));
    }
    if !item.annotations.is_empty() {
        let notes: Vec<String> = item
            .annotations
            .iter()
            .map(|a| a.comment.trim().to_string())
            .filter(|c| !c.is_empty())
            .take(6)
            .collect();
        if !notes.is_empty() {
            parts.push(format!("Highlights: {}", notes.join("; ")));
        }
    }
    parts.join(". ")
}

/// Chooses the cleanest image file to feed into EmbeddingGemma 2's vision encoder.
/// For tall web pages (ratio > 1.5), uses the original full file so `embed_worker.py`
/// crops the crisp top hero rather than a squashed full-page thumbnail.
pub fn item_image_path_for_embedding(item: &Item) -> Option<&str> {
    if item.media_type == "video" {
        if Path::new(&item.thumb_path).exists() {
            return Some(&item.thumb_path);
        }
        return None;
    }
    let ratio = if item.width > 0 {
        item.height as f32 / item.width as f32
    } else {
        1.0
    };
    if ratio > 1.5 && Path::new(&item.file_path).exists() {
        return Some(&item.file_path);
    }
    if Path::new(&item.thumb_path).exists() {
        return Some(&item.thumb_path);
    }
    if Path::new(&item.file_path).exists() {
        return Some(&item.file_path);
    }
    None
}

/// Computes an exact/partial lexical keyword relevance score in [0.0, 1.0].
pub fn keyword_match_score(item: &Item, raw_query: &str) -> f32 {
    let q = raw_query.trim().to_lowercase();
    if q.is_empty() {
        return 0.0;
    }

    let tokens: Vec<&str> = q
        .split(|c: char| c.is_whitespace() || c == ',' || c == '#')
        .filter(|t| t.len() >= 2)
        .collect();

    let title = item.title.to_lowercase();
    let desc = item.description.to_lowercase();
    let notes = item.notes.to_lowercase();
    let prompt = item.recreate_prompt.to_lowercase();
    let tags_lower: Vec<String> = item.tags.iter().map(|t| t.to_lowercase()).collect();
    let colors_lower: Vec<String> = item
        .colors
        .iter()
        .map(|c| format!("{} {}", c.name.to_lowercase(), c.hex.to_lowercase()))
        .collect();
    let ann_lower: Vec<String> = item
        .annotations
        .iter()
        .map(|a| a.comment.to_lowercase())
        .collect();

    let mut score = 0.0f32;

    // Exact phrase bonus
    if tags_lower.iter().any(|t| t == &q || t == q.trim_start_matches('#')) {
        score = score.max(1.0);
    }
    if title.contains(&q) {
        score = score.max(0.92);
    }
    if notes.contains(&q) || ann_lower.iter().any(|a| a.contains(&q)) {
        score = score.max(0.86);
    }
    if desc.contains(&q) || tags_lower.iter().any(|t| t.contains(&q)) {
        score = score.max(0.80);
    }
    if colors_lower.iter().any(|c| c.contains(&q)) || prompt.contains(&q) {
        score = score.max(0.68);
    }

    if score == 0.0 && !tokens.is_empty() {
        let mut matched = 0usize;
        for tok in &tokens {
            let hit = title.contains(tok)
                || desc.contains(tok)
                || notes.contains(tok)
                || prompt.contains(tok)
                || tags_lower.iter().any(|t| t.contains(tok))
                || colors_lower.iter().any(|c| c.contains(tok))
                || ann_lower.iter().any(|a| a.contains(tok));
            if hit {
                matched += 1;
            }
        }
        if matched > 0 {
            score = 0.35 + 0.45 * (matched as f32 / tokens.len() as f32);
        }
    }

    score
}

/// Blends EmbeddingGemma 2 visual+text cosine similarity with lexical keyword matches
/// so both exact tags ("#editorial") and pure visual vibes ("warm obsidian metal") rank cleanly.
pub fn hybrid_rank_items(
    items: Vec<Item>,
    query: &str,
    query_vec: Option<&[f32]>,
    embeddings: &HashMap<String, Vec<f32>>,
) -> Vec<Item> {
    let has_vec = query_vec.is_some();

    let mut raw: Vec<(f32, f32, usize, Item)> = Vec::with_capacity(items.len());
    let mut best_sim = 0.0f32;

    for (idx, item) in items.into_iter().enumerate() {
        let kw = keyword_match_score(&item, query);
        let sim = match (query_vec, embeddings.get(&item.id)) {
            (Some(qv), Some(iv)) => cosine_similarity(qv, iv),
            _ => 0.0,
        };
        if sim > best_sim {
            best_sim = sim;
        }
        raw.push((sim, kw, idx, item));
    }

    // EmbeddingGemma 2 multimodal cosine similarity sits ~0.48-0.55 for unrelated items
    // and ~0.64-0.88 for genuinely related visual/text matches. Use a floor + adaptive gap.
    let sim_threshold = (best_sim - 0.13).max(0.60);

    let mut scored: Vec<(f32, usize, Item)> = Vec::new();
    for (sim, kw, idx, item) in raw {
        let passes = if has_vec {
            kw > 0.0 || sim >= sim_threshold
        } else {
            kw > 0.0
        };

        if passes {
            let sem_norm = ((sim - 0.50) / 0.35).clamp(0.0, 1.2);
            let combined = if has_vec {
                sem_norm * 0.72 + kw * 0.58
            } else {
                kw
            };
            scored.push((combined, idx, item));
        }
    }

    scored.sort_by(|a, b| {
        b.0.partial_cmp(&a.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.1.cmp(&b.1))
    });

    scored.into_iter().map(|(_, _, item)| item).collect()
}

struct RunningWorker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    device: String,
    dtype: String,
    dim: usize,
}

pub struct EmbedManager {
    app_dir: PathBuf,
    worker: Mutex<Option<RunningWorker>>,
    last_error: Mutex<Option<String>>,
    next_id: AtomicU64,
    pub indexing: AtomicBool,
}

impl EmbedManager {
    pub fn new(app_dir: PathBuf) -> Self {
        Self {
            app_dir,
            worker: Mutex::new(None),
            last_error: Mutex::new(None),
            next_id: AtomicU64::new(1),
            indexing: AtomicBool::new(false),
        }
    }

    pub fn python_bin(&self) -> String {
        default_embed_python_bin()
    }

    pub fn is_env_ready(&self) -> bool {
        let bin = self.python_bin();
        !bin.is_empty() && Path::new(&bin).exists()
    }

    pub fn runtime_info(&self) -> (bool, String, String, usize, Option<String>) {
        let running_info = match self.worker.lock() {
            Ok(guard) => match guard.as_ref() {
                Some(w) => (true, w.device.clone(), w.dtype.clone(), w.dim),
                None => (false, String::new(), String::new(), EMBED_DIM),
            },
            Err(_) => (false, String::new(), String::new(), EMBED_DIM),
        };
        let err = self.last_error.lock().ok().and_then(|g| g.clone());
        (
            running_info.0,
            running_info.1,
            running_info.2,
            running_info.3,
            err,
        )
    }

    fn ensure_started<'a>(
        &self,
        guard: &'a mut Option<RunningWorker>,
    ) -> Result<&'a mut RunningWorker, String> {
        let alive = if let Some(w) = guard.as_mut() {
            matches!(w.child.try_wait(), Ok(None))
        } else {
            false
        };
        if alive {
            return Ok(guard.as_mut().unwrap());
        }
        *guard = None;

        let py_bin = self.python_bin();
        if py_bin.is_empty() || !Path::new(&py_bin).exists() {
            let msg = "EmbeddingGemma 2 environment not found at ~/.nifty/embed-venv".to_string();
            if let Ok(mut e) = self.last_error.lock() {
                *e = Some(msg.clone());
            }
            return Err(msg);
        }

        let script_path = ensure_worker_script(&self.app_dir)?;
        let mut child = Command::new(&py_bin)
            .arg("-u")
            .arg(&script_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed launching EmbeddingGemma 2 worker: {e}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed capturing embed worker stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed capturing embed worker stdout".to_string())?;
        let mut reader = BufReader::new(stdout);

        let mut line = String::new();
        reader
            .read_line(&mut line)
            .map_err(|e| format!("Failed reading embed worker ready handshake: {e}"))?;

        let handshake: Value = serde_json::from_str(line.trim()).map_err(|e| {
            let _ = child.kill();
            format!("Invalid embed worker handshake: {e}")
        })?;

        if handshake.get("event").and_then(|v| v.as_str()) != Some("ready") {
            let err_msg = handshake
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("EmbeddingGemma 2 failed to initialize")
                .to_string();
            let _ = child.kill();
            if let Ok(mut e) = self.last_error.lock() {
                *e = Some(err_msg.clone());
            }
            return Err(err_msg);
        }

        let device = handshake
            .get("device")
            .and_then(|v| v.as_str())
            .unwrap_or("mps")
            .to_string();
        let dtype = handshake
            .get("dtype")
            .and_then(|v| v.as_str())
            .unwrap_or("bfloat16")
            .to_string();
        let dim = handshake
            .get("dim")
            .and_then(|v| v.as_u64())
            .unwrap_or(EMBED_DIM as u64) as usize;

        if let Ok(mut e) = self.last_error.lock() {
            *e = None;
        }

        *guard = Some(RunningWorker {
            child,
            stdin,
            stdout: reader,
            device,
            dtype,
            dim,
        });
        Ok(guard.as_mut().unwrap())
    }

    fn send_request(&self, mut payload: Value) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("id".to_string(), Value::from(id));
        }

        let mut guard = self
            .worker
            .lock()
            .map_err(|_| "Embed worker lock poisoned".to_string())?;
        let worker = self.ensure_started(&mut guard)?;

        let encoded = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
        if let Err(e) = writeln!(worker.stdin, "{encoded}").and_then(|_| worker.stdin.flush()) {
            *guard = None;
            return Err(format!("Failed writing to embed worker: {e}"));
        }

        let mut resp_line = String::new();
        match worker.stdout.read_line(&mut resp_line) {
            Ok(0) => {
                *guard = None;
                return Err("Embed worker exited unexpectedly".to_string());
            }
            Ok(_) => {}
            Err(e) => {
                *guard = None;
                return Err(format!("Failed reading embed worker response: {e}"));
            }
        }

        let val: Value = serde_json::from_str(resp_line.trim())
            .map_err(|e| format!("Invalid embed worker JSON: {e}"))?;
        if val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let err = val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("Embedding failed")
                .to_string();
            return Err(err);
        }
        Ok(val)
    }

    pub fn embed_query(&self, query: &str) -> Result<Vec<f32>, String> {
        let resp = self.send_request(serde_json::json!({
            "cmd": "embed_query",
            "text": query,
        }))?;
        extract_vector(&resp)
    }

    pub fn embed_item(&self, item: &Item) -> Result<Vec<f32>, String> {
        let image_path = item_image_path_for_embedding(item);
        let text = build_item_embed_text(item);
        let resp = self.send_request(serde_json::json!({
            "cmd": "embed_item",
            "image_path": image_path,
            "text": text,
        }))?;
        extract_vector(&resp)
    }

    pub fn warm_up(&self) -> Result<(), String> {
        let _ = self.send_request(serde_json::json!({ "cmd": "ping" }))?;
        Ok(())
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.worker.lock() {
            if let Some(mut w) = guard.take() {
                let _ = writeln!(w.stdin, r#"{{"id":0,"cmd":"shutdown"}}"#);
                let _ = w.stdin.flush();
                let _ = w.child.kill();
                let _ = w.child.wait();
            }
        }
    }
}

impl Drop for EmbedManager {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn extract_vector(val: &Value) -> Result<Vec<f32>, String> {
    let arr = val
        .get("vector")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Missing vector in embed response".to_string())?;
    let mut out = Vec::with_capacity(arr.len());
    for v in arr {
        let f = v
            .as_f64()
            .ok_or_else(|| "Non-numeric entry in embedding vector".to_string())?
            as f32;
        if !f.is_finite() {
            return Err("Non-finite value in embedding vector".to_string());
        }
        out.push(f);
    }
    Ok(out)
}
